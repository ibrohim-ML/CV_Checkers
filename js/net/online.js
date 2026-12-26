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
// openMs — birinchi ulanish shu vaqtda bo'lmasa — xato; dialMs — bitta terish urinishiga beriladigan vaqt
// (TURN orqali ulanish sekin internetda bir necha soniya oladi); probeMs — yangi mehmon kelganda eskisining
// "tirikmisan"ga javobini kutish; idleRetryMs — "Aloqa uzildi"dan keyin ham jim qayta terish oralig'i;
// resumeMs — davom ettirilayotgan xonaning kodi server xotirasidan bo'shashini shuncha vaqt kutamiz.
export const NET_TIMING = {
  pingMs: 5000, deadMs: 15000, retryMs: 3000, giveUpMs: 30000, openMs: 20000,
  dialMs: 10000, probeMs: 2000, idleRetryMs: 15000, resumeMs: 90000
};
// Oxirgi xabar yetib borishi uchun ulanish shuncha kutib yopiladi.
const CLOSE_DELAY_MS = 300;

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
//   { type: "status", status }  — "opening" | "waiting" | "offline" | "connecting" | "connected" | "reconnecting"
//                                 | "lost" | "failed" | "closed"
//     "waiting" — do'st kutilmoqda (mehmonda — faqat saqlangan o'yin davom ettirilayotganda);
//     "offline" — kutish paytida internet uzildi: xona o'sha kod bilan o'zi qayta ochiladi.
//   { type: "room", code }      — xona ochildi (faqat taklif qiluvchida)
//   { type: "ready", reconnect } — salomlashish tugadi, o'yin xabarlarini yuborish mumkin
//   { type: "message", msg }    — o'yin xabari (start, move, hand, resign, rematch, sync)
//   { type: "error", code }     — "not-found" | "network" | "unsupported" | "full" | "version" | "id-taken" | "replaced"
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
  let pendingAt = 0;
  let role = null;
  let code = null;
  let status = "idle";
  let closed = false;
  let everReady = false;
  let opened = false;       // PeerJS serveri bizni bir marta bo'lsa ham qabul qilgan (mezbonda — xona ochilgan)
  let patient = false;      // mehmon: do'st xonani keyinroq ochishi mumkin, topilmasa ham kutamiz
  let keepCode = null;      // davom ettirilayotgan o'yin: xona aynan shu kod bilan ochiladi
  let resumeUntil = 0;
  let guestToken = null;    // taklif qiluvchi: o'yindagi mehmonning belgisi
  let idAttempts = 0;
  let lastHeard = 0;
  let heard = 0;            // ishlayotgan ulanishdan kelgan xabarlar soni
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
      if (peer !== p || closed) return;
      if (status === "waiting") setStatus("offline");
      // Broker bilan aloqa uzildi (o'yin ulanishi ishlashi mumkin): biroz kutib qayta ulanamiz.
      setTimeout(() => {
        if (peer === p && !p.destroyed && p.disconnected) p.reconnect();   // o'sha id bilan
      }, T.retryMs);
    });
    p.on("error", (err) => onPeerError(p, err && err.type));
  }

  function onPeerError(p, type) {
    if (peer !== p || closed) return;
    if (type === "unavailable-id" && role === "host") {
      // Ochilgan xona: server eski ulanishimizni hali unutmagan, "disconnected" dan keyin yana urinamiz.
      if (opened) return;
      if (keepCode) {
        // Sahifa yangilandi: eski xona serverdan bir daqiqagacha o'chmay turishi mumkin.
        if (now() >= resumeUntil) fail("id-taken");
        else setTimeout(() => { if (peer === p && !closed) openHost(); }, T.retryMs);
      } else if (idAttempts < ID_ATTEMPTS) openHost();
      else fail("id-taken");
    } else if (type === "browser-incompatible") {
      fail("unsupported");
    } else if (type === "peer-unavailable") {
      if (!everReady && !patient) {
        fail("not-found");
        return;
      }
      dropPending();
      if (!everReady) setStatus("waiting");
    } else if (["network", "server-error", "socket-error", "socket-closed", "ssl-unavailable"].includes(type)) {
      // Bir marta ochilgan xona tarmoq bir lahza uzilgani uchun o'chmaydi: "disconnected" uni qayta ochadi.
      if (!everReady && !opened) fail("network");
    }
  }

  function wireConnection(c) {
    c.on("data", (raw) => onData(c, raw));
    c.on("close", () => onConnClosed(c));
    c.on("error", () => { if (c === pending && c !== conn) dropPending(); });
  }

  function closeSoon(c) {
    setTimeout(() => c.close(), CLOSE_DELAY_MS);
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
    code = keepCode || makeCode();
    setStatus("opening");
    const p = createPeer(peerIdFor(code));
    peer = p;
    watchPeer(p);
    p.on("open", () => {
      if (peer !== p) return;
      clearTimeout(openTimer);
      if (!opened) emit({ type: "room", code });
      opened = true;
      if (!everReady) setStatus("waiting");
    });
    clearTimeout(openTimer);
    openTimer = setTimeout(() => {
      if (peer === p && !opened) fail("network");
    }, T.openMs);
    p.on("connection", (c) => {
      if (peer !== p) return;
      wireConnection(c);
    });
  }

  function hostHello(c, hello) {
    // Belgi har tabda alohida, shuning uchun havolani qaytadan ochgan do'st ham "boshqa" bo'lib ko'rinadi.
    // O'yindagi ulanish tirikligini tekshiramiz: javob bersa — yangi kelgan uchinchi odam.
    if (conn && conn !== c && hello.token !== guestToken) probeThenAdmit(c, hello);
    else admit(c, hello);
  }

  function probeThenAdmit(c, hello) {
    const live = conn;
    const before = heard;
    sendOn(live, msg.ping(now()));
    setTimeout(() => {
      if (closed || !c.open) return;
      if (conn && (conn !== live || heard !== before)) {
        sendOn(c, msg.full());
        closeSoon(c);
      } else {
        admit(c, hello);
      }
    }, T.probeMs);
  }

  function admit(c, hello) {
    guestToken = hello.token;
    const old = conn;
    conn = c;
    if (old && old !== c) {
      // Nusxalangan tab: eskisi "o'rningizga boshqa oyna ochildi" deb bilsin va qayta termasin.
      sendOn(old, msg.replaced());
      closeSoon(old);
    }
    sendOn(c, msg.hello(token));
    markReady();
  }

  // ---------- Mehmon ----------
  function dial() {
    if (conn || !peer || peer.destroyed || peer.disconnected) return;
    // Ochilayotgan urinishni erta uzmaymiz: sekin tarmoqda birortasi ham oxiriga yetmay qolardi.
    if (pending && now() - pendingAt < T.dialMs) return;
    dropPending();
    const c = peer.connect(peerIdFor(code), CONNECT_OPTIONS);
    if (!c) return;
    pending = c;
    pendingAt = now();
    wireConnection(c);
    c.on("open", () => {
      if (pending === c) sendOn(c, msg.hello(token));
    });
  }

  function dropPending() {
    const old = pending;
    pending = null;
    if (old && old !== conn) old.close();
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
          pending = null;
          markReady();
        }
      } else if (m.t === "full" && role === "guest" && c === pending) {
        fail("full");
      }
      return;
    }
    lastHeard = now();
    heard += 1;
    if (m.t === "replaced") {
      if (role === "guest") fail("replaced");
      return;
    }
    if (m.t === "ping") sendOn(c, msg.pong(m.ts));
    else if (m.t !== "pong" && m.t !== "hello" && m.t !== "full") emit({ type: "message", msg: m });
  }

  function onVersionMismatch(c) {
    if (role === "host") {
      // Mehmon ham bilsin: o'z salomimizni yuborib, ulanishni yopamiz. Xona ochiq qoladi.
      emit({ type: "error", code: "version" });
      sendOn(c, msg.hello(token));
      closeSoon(c);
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
      dropPending();
      setStatus("lost");
      // Do'st partiyani keyinroq davom ettirishi mumkin: oyna ochiq tursa, o'zi qayta ulanadi.
      if (role === "guest") retryTimer = setInterval(dial, T.idleRetryMs);
    }, T.giveUpMs);
    if (role === "guest") {
      dropPending();
      retryTimer = setInterval(dial, T.retryMs);
      dial();
    }
  }

  return {
    get role() { return role; },
    get code() { return code; },
    get status() { return status; },

    // fixedCode — saqlangan o'yin davom ettirilayotganda eski xona kodi.
    host(fixedCode = null) {
      role = "host";
      idAttempts = 0;
      keepCode = fixedCode;
      resumeUntil = now() + T.resumeMs;
      openHost();
    },

    // wait — saqlangan o'yin: do'st xonasini hali qayta ochmagan bo'lsa, xato bermay kutamiz.
    join(roomCode, { wait = false } = {}) {
      role = "guest";
      code = roomCode;
      patient = wait;
      setStatus("connecting");
      const p = createPeer(undefined);
      peer = p;
      watchPeer(p);
      p.on("open", () => {
        if (peer !== p || closed) return;
        opened = true;
        if (status === "offline") setStatus("waiting");
        if (conn) return;
        dial();
        if (patient && !everReady && !retryTimer) retryTimer = setInterval(dial, T.retryMs);
      });
      openTimer = setTimeout(() => {
        if (!everReady && !(patient && opened)) fail("network");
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
