// Online ulanish: PeerJS (WebRTC data channel) ustida xona ochish/qo'shilish, salomlashish, ping,
// uzilishda qayta ulanish. O'yin qoidalarini bilmaydi — o'yin xabarlarini main.js ga uzatadi.
// PeerJS createPeer orqali beriladi, shuning uchun testlarda soxta tarmoq ishlatiladi (tests/online.test.js).
import { decode, encode, msg, makeRoomCode, makeToken, peerIdFor } from "./protocol.js";

export const PEER_LIB_URL = "vendor/peerjs/peerjs.min.js";
export const PEER_OPTIONS = { debug: 0 };
const CONNECT_OPTIONS = { reliable: true, serialization: "raw" };
const ID_ATTEMPTS = 3;

// pingMs — "tirikmisan" xabari oralig'i; deadMs — shuncha vaqt hech narsa kelmasa ulanish o'lik;
// retryMs — qayta ulanish urinishlari oralig'i; giveUpMs — shundan keyin "Aloqa uzildi";
// openMs — birinchi ulanish shu vaqtda bo'lmasa — xato.
export const NET_TIMING = { pingMs: 5000, deadMs: 15000, retryMs: 3000, giveUpMs: 30000, openMs: 20000 };

let libPromise = null;

// PeerJS faqat online tanlanganda yuklanadi (bosh sahifani sekinlashtirmaydi).
export function loadPeerLibrary(src = PEER_LIB_URL) {
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => (globalThis.Peer ? resolve(globalThis.Peer) : reject(new Error("PeerJS topilmadi")));
      script.onerror = () => {
        libPromise = null;
        reject(new Error("PeerJS yuklanmadi"));
      };
      document.head.appendChild(script);
    });
  }
  return libPromise;
}

// onEvent ga keladigan hodisalar:
//   { type: "status", status }  — "opening" | "waiting" | "connecting" | "connected" | "reconnecting" | "lost" | "failed" | "closed"
//   { type: "room", code }      — xona ochildi (faqat taklif qiluvchida)
//   { type: "ready", reconnect } — salomlashish tugadi, o'yin xabarlarini yuborish mumkin
//   { type: "message", msg }    — o'yin xabari (start, move, hand, resign, rematch, sync)
//   { type: "error", code }     — "not-found" | "network" | "unsupported" | "full" | "version" | "id-taken"
export function createOnline({
  createPeer,
  onEvent = () => {},
  timing = {},
  makeCode = makeRoomCode,
  token = makeToken(),
  now = () => Date.now()
}) {
  const T = { ...NET_TIMING, ...timing };
  let peer = null;
  let conn = null;          // salomlashgan, ishlayotgan ulanish
  let pending = null;       // mehmon: ochilayotgan ulanish
  let role = null;
  let code = null;
  let status = "idle";
  let closed = false;
  let everReady = false;
  let guestToken = null;    // taklif qiluvchi: o'yindagi mehmonning belgisi
  let idAttempts = 0;
  let lastHeard = 0;
  let pingTimer = null;
  let retryTimer = null;
  let giveUpTimer = null;
  let openTimer = null;

  const emit = (ev) => onEvent(ev);
  function setStatus(next) {
    if (status === next) return;
    status = next;
    emit({ type: "status", status });
  }

  function clearTimers() {
    clearInterval(pingTimer);
    clearInterval(retryTimer);
    clearTimeout(giveUpTimer);
    clearTimeout(openTimer);
    pingTimer = retryTimer = giveUpTimer = openTimer = null;
  }

  function teardown() {
    clearTimers();
    const p = peer;
    peer = null;
    conn = null;
    pending = null;
    if (p && !p.destroyed) p.destroy();
  }

  function fail(errorCode) {
    if (closed) return;
    emit({ type: "error", code: errorCode });
    teardown();
    setStatus("failed");
  }

  function watchPeer(p) {
    p.on("disconnected", () => {
      // Broker bilan aloqa uzildi (o'yin ulanishi ishlashi mumkin): biroz kutib qayta ulanamiz.
      setTimeout(() => {
        if (peer === p && !p.destroyed && p.disconnected) p.reconnect();
      }, T.retryMs);
    });
    p.on("error", (err) => onPeerError(p, err && err.type));
  }

  function onPeerError(p, type) {
    if (peer !== p || closed) return;
    if (type === "unavailable-id" && role === "host" && !everReady) {
      if (idAttempts < ID_ATTEMPTS) openHost();
      else fail("id-taken");
    } else if (type === "browser-incompatible") {
      fail("unsupported");
    } else if (type === "peer-unavailable") {
      if (!everReady) fail("not-found");
    } else if (["network", "server-error", "socket-error", "socket-closed", "ssl-unavailable"].includes(type)) {
      if (!everReady) fail("network");
    }
  }

  function wireConnection(c) {
    c.on("data", (raw) => onData(c, raw));
    c.on("close", () => onConnClosed(c));
    c.on("error", () => {});
  }

  function sendOn(c, message) {
    if (c && c.open) c.send(encode(message));
  }

  // ---------- Taklif qiluvchi ----------
  function openHost() {
    idAttempts += 1;
    if (peer) {
      const old = peer;
      peer = null;
      old.destroy();
    }
    code = makeCode();
    setStatus("opening");
    const p = createPeer(peerIdFor(code));
    peer = p;
    watchPeer(p);
    p.on("open", () => {
      if (peer !== p) return;
      emit({ type: "room", code });
      if (!everReady) setStatus("waiting");
    });
    p.on("connection", (c) => {
      if (peer !== p) return;
      wireConnection(c);
    });
  }

  function hostHello(c, hello) {
    if (guestToken && hello.token !== guestToken) {
      // O'yinda boshqa mehmon bor: uchinchi odamga "band" deymiz.
      sendOn(c, msg.full());
      setTimeout(() => c.close(), 300);
      return;
    }
    guestToken = hello.token;
    const old = conn;
    conn = c;
    if (old && old !== c) old.close();
    sendOn(c, msg.hello(token));
    markReady();
  }

  // ---------- Mehmon ----------
  function dial() {
    if (!peer || peer.destroyed || peer.disconnected) return;
    if (pending && pending !== conn) pending.close();
    const c = peer.connect(peerIdFor(code), CONNECT_OPTIONS);
    pending = c;
    wireConnection(c);
    c.on("open", () => {
      if (pending === c) sendOn(c, msg.hello(token));
    });
  }

  // ---------- Umumiy ----------
  function markReady() {
    const reconnect = everReady;
    everReady = true;
    clearTimers();
    lastHeard = now();
    pingTimer = setInterval(pingTick, T.pingMs);
    setStatus("connected");
    emit({ type: "ready", reconnect });
  }

  function pingTick() {
    if (!conn) return;
    if (now() - lastHeard > T.deadMs) {
      const dead = conn;
      conn = null;
      dead.close();
      beginReconnect();
      return;
    }
    sendOn(conn, msg.ping(now()));
  }

  function onData(c, raw) {
    if (closed) return;
    const r = decode(raw);
    if (!r.ok) {
      if (r.reason === "version") onVersionMismatch(c);
      return;
    }
    const m = r.msg;
    if (c !== conn) {
      // Hali salomlashmagan ulanish: faqat hello (yoki mehmonga "band") qabul qilinadi.
      if (m.t === "hello") {
        if (role === "host") hostHello(c, m);
        else if (c === pending) {
          conn = c;
          markReady();
        }
      } else if (m.t === "full" && role === "guest" && c === pending) {
        fail("full");
      }
      return;
    }
    lastHeard = now();
    if (m.t === "ping") sendOn(c, msg.pong(m.ts));
    else if (m.t !== "pong" && m.t !== "hello" && m.t !== "full") emit({ type: "message", msg: m });
  }

  function onVersionMismatch(c) {
    if (role === "host") {
      // Mehmon ham bilsin: o'z salomimizni yuborib, ulanishni yopamiz. Xona ochiq qoladi.
      emit({ type: "error", code: "version" });
      sendOn(c, msg.hello(token));
      setTimeout(() => c.close(), 300);
    } else {
      fail("version");
    }
  }

  function onConnClosed(c) {
    if (c === pending && c !== conn) pending = null;
    if (c !== conn || closed) return;
    conn = null;
    beginReconnect();
  }

  function beginReconnect() {
    clearTimers();
    setStatus("reconnecting");
    giveUpTimer = setTimeout(() => {
      clearTimers();
      if (pending) pending.close();
      pending = null;
      setStatus("lost");
    }, T.giveUpMs);
    if (role === "guest") {
      retryTimer = setInterval(() => {
        if (!conn) dial();
      }, T.retryMs);
      dial();
    }
  }

  return {
    get role() { return role; },
    get code() { return code; },
    get status() { return status; },

    host() {
      role = "host";
      idAttempts = 0;
      openHost();
    },

    join(roomCode) {
      role = "guest";
      code = roomCode;
      setStatus("connecting");
      const p = createPeer(undefined);
      peer = p;
      watchPeer(p);
      p.on("open", () => {
        if (peer === p && !conn) dial();
      });
      openTimer = setTimeout(() => {
        if (!everReady) fail("network");
      }, T.openMs);
    },

    send(message) {
      if (!conn || !conn.open) return false;
      conn.send(encode(message));
      return true;
    },

    // "Aloqa uzildi" oynasidagi "Qayta urinish".
    retry() {
      if (status === "lost" && peer) beginReconnect();
    },

    close() {
      if (closed) return;
      closed = true;
      if (conn) conn.close();
      teardown();
      setStatus("closed");
    }
  };
}
