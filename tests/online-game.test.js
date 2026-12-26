// Online o'yin oqimi: main.js soxta brauzerda, tarmoq o'rnida soxta ulanish (hodisalarni test o'zi yuboradi).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { loadGame, clock, hand, element, OPEN, CLOSED } from "./helpers/browser-stub.js";
import { msg, MAX_PLIES } from "../js/net/protocol.js";
import { initialPosition, createInitialBoard } from "../js/engine.js";

let G;
before(async () => { G = await loadGame(); });

const sq = (s) => ({ row: 8 - Number(s[1]), col: s.charCodeAt(0) - 97 });
const pieceAt = (s) => G.state.board[sq(s).row][sq(s).col];
const soloCam = (nx, ny) => [0.5 + (0.5 - nx) * 0.62, 0.5 + (ny - 0.5) * 0.62];
const center = (s) => { const p = sq(s); return [(p.col + 0.5) / 8, (p.row + 0.5) / 8]; };
const centerFlipped = (s) => { const p = sq(s); return [(7 - p.col + 0.5) / 8, (7 - p.row + 0.5) / 8]; };

function solo(x, y, gap) {
  clock.now += 33;
  G.onHandResults({ multiHandLandmarks: [hand(x, y, gap)], multiHandedness: [{ label: "Right", score: 0.9 }] });
  G.state.tracking = G.activeTracker();
  G.updateCursorAndHover(clock.now);
  G.updateInteractionTransitions();
  G.drawHandShadows();
}
function hold(x, y, gap, n) { for (let i = 0; i < n; i += 1) solo(x, y, gap); }
function moveBy(centerFn, from, to) {
  let [x, y] = soloCam(...centerFn(from));
  hold(x, y, OPEN, 15);
  solo(x, y, CLOSED);
  [x, y] = soloCam(...centerFn(to));
  hold(x, y, CLOSED, 15);
  hold(x, y, OPEN, 2);
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

// Soxta tarmoq: main.js nima yuborganini yozib oladi, hodisalarni test o'zi beradi.
let nets = [];
function fakeNet(onEvent, options = {}) {
  const n = {
    onEvent, options, sent: [], role: null, code: null, closed: 0, retried: 0,
    host(code) { this.role = "host"; this.code = code; },
    join(code, opts) { this.role = "guest"; this.code = code; this.joinOptions = opts; },
    send(m) { this.sent.push(m); return true; },
    retry() { this.retried += 1; },
    close() { this.closed += 1; },
    emit(ev) { this.onEvent(ev); },
    sentOf(t) { return this.sent.filter((m) => m.t === t); }
  };
  nets.push(n);
  return n;
}
const lastNet = () => nets[nets.length - 1];

async function hostGame(color = "w") {
  clock.now += 5000;
  nets = [];
  G.setNetFactory(fakeNet);
  G.state.phase = "game";
  G.setPlay("self");
  G.setColorChoice(color);
  G.hostRoom();
  await flush();
  const n = lastNet();
  n.emit({ type: "status", status: "waiting" });
  n.emit({ type: "room", code: "K7Q2XM" });
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  return n;
}

async function guestGame(hostColor = "w", moves = []) {
  clock.now += 5000;
  nets = [];
  G.setNetFactory(fakeNet);
  G.state.phase = "game";
  G.setPlay("self");
  G.joinRoom("k7q2xm");
  await flush();
  const n = lastNet();
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  n.emit({ type: "message", msg: msg.start(hostColor, 1, moves, null) });
  return n;
}

function leave() {
  G.setPlay("self");
  G.setPlay("self");   // davom etayotgan o'yinda ikkinchi bosish kerak
  G.setColorChoice("w");
}

test("taklif qiluvchi: xona, havola va o'yin boshlanishi", async () => {
  const n = await hostGame("b");
  assert.equal(n.role, "host");
  assert.equal(G.state.opponent, "online");
  assert.equal(G.state.online.code, "K7Q2XM");
  assert.equal(G.state.online.link, "http://localhost:8000/?join=K7Q2XM");
  assert.deepEqual(n.sentOf("start"), [msg.start("b", 1, [], null)]);
  assert.equal(G.state.orientation, "b");
  assert.equal(G.state.online.started, true);
  leave();
  assert.equal(n.closed, 1);
  assert.equal(G.state.opponent, "self");
});

test("taklif qiluvchi: o'z navbatida yuradi, do'st yurishi qo'llanadi", async () => {
  const n = await hostGame("w");
  moveBy(center, "c3", "d4");
  assert.deepEqual(n.sentOf("move"), [msg.move("c3-d4", 1)]);
  moveBy(center, "e3", "f4");
  assert.equal(pieceAt("e3"), "wM", "do'st navbatida yurib bo'lmaydi");
  n.emit({ type: "message", msg: msg.move("f6-g5", 2) });
  assert.equal(pieceAt("g5"), "bM");
  assert.deepEqual(G.state.moves, ["c3-d4", "f6-g5"]);
  assert.equal(n.sentOf("move").length, 1, "do'stning yurishi qaytarib yuborilmaydi");
  leave();
});

test("noqonuniy yoki navbatsiz yurish: qo'llanmaydi, sync yuboriladi", async () => {
  const n = await hostGame("w");
  n.emit({ type: "message", msg: msg.move("f6-g5", 1) });
  assert.equal(pieceAt("f6"), "bM");
  assert.deepEqual(n.sentOf("sync"), [msg.sync([])]);
  moveBy(center, "c3", "d4");
  n.emit({ type: "message", msg: msg.move("f6-f5", 2) });
  assert.equal(pieceAt("f6"), "bM");
  assert.equal(n.sentOf("sync").length, 2);
  n.emit({ type: "message", msg: msg.move("c3-d4", 1) });
  assert.equal(n.sentOf("sync").length, 2, "takroriy yurish jim e'tiborsiz qoldiriladi");
  leave();
});

test("mehmon: kod bilan qo'shiladi, rangi va taxtasi start'dan olinadi", async () => {
  const n = await guestGame("w", ["c3-d4"]);
  assert.equal(n.role, "guest");
  assert.equal(n.code, "K7Q2XM");
  assert.equal(G.state.humanColor, "b");
  assert.equal(G.state.orientation, "b");
  assert.equal(pieceAt("d4"), "wM");
  moveBy(centerFlipped, "f6", "g5");
  assert.deepEqual(n.sentOf("move"), [msg.move("f6-g5", 2)]);
  leave();
});

test("mehmon: noto'g'ri kod — xabar, ulanish ochilmaydi", async () => {
  nets = [];
  G.setNetFactory(fakeNet);
  G.joinRoom("12");
  await flush();
  assert.equal(nets.length, 0);
  assert.match(G.state.online.error, /6 ta belgi/);
  leave();
});

test("qayta ulanish: yetib bormagan o'z yurishimiz qayta yuboriladi", async () => {
  const n = await guestGame("w", ["c3-d4"]);
  n.emit({ type: "status", status: "reconnecting" });
  moveBy(centerFlipped, "f6", "g5");                 // yuborildi, lekin yo'qoldi
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: true });
  n.emit({ type: "message", msg: msg.start("w", 1, ["c3-d4"], null) });
  assert.deepEqual(G.state.moves, ["c3-d4", "f6-g5"]);
  assert.deepEqual(n.sentOf("move"), [msg.move("f6-g5", 2), msg.move("f6-g5", 2)]);
  leave();
});

test("mehmon sync so'raydi va taklif qiluvchining ro'yxatini oladi", async () => {
  const n = await guestGame("w", ["c3-d4"]);
  n.emit({ type: "message", msg: msg.move("e3-f4", 5) });
  assert.deepEqual(n.sentOf("sync"), [msg.sync(["c3-d4"])]);
  n.emit({ type: "message", msg: msg.sync(["c3-d4", "f6-g5", "g3-f4"]) });
  assert.equal(pieceAt("f4"), "wM");
  assert.equal(G.state.turn, "b");
  leave();
});

test("taslim bo'lish ikki bosishda, keyin qayta o'ynash: ranglar almashadi", async () => {
  const n = await hostGame("w");
  G.onNewGameButton();
  assert.equal(G.state.gameOver, false, "birinchi bosish faqat so'raydi");
  G.onNewGameButton();
  assert.equal(G.state.gameOver, true);
  assert.match(G.state.gameOverText, /Siz taslim/);
  assert.deepEqual(n.sentOf("resign"), [msg.resign()]);
  G.onNewGameButton();
  assert.deepEqual(n.sentOf("rematch"), [msg.rematch()]);
  assert.equal(n.sentOf("start").length, 1, "do'st hali rozi emas");
  n.emit({ type: "message", msg: msg.rematch() });
  assert.deepEqual(n.sentOf("start").at(-1), msg.start("b", 2, [], null));
  assert.equal(G.state.humanColor, "b");
  assert.equal(G.state.orientation, "b");
  assert.equal(G.state.gameOver, false);
  leave();
});

test("do'st taslim bo'ladi; mehmon qayta o'ynashga rozi bo'ladi", async () => {
  const n = await guestGame("w");
  n.emit({ type: "message", msg: msg.resign() });
  assert.equal(G.state.gameOver, true);
  assert.match(G.state.gameOverText, /Do‘stingiz taslim/);
  n.emit({ type: "message", msg: msg.rematch() });
  assert.equal(G.state.online.remoteRematch, true);
  G.onNewGameButton();
  assert.deepEqual(n.sentOf("rematch"), [msg.rematch()]);
  n.emit({ type: "message", msg: msg.start("b", 2, [], null) });
  assert.equal(G.state.humanColor, "w");
  assert.equal(G.state.orientation, "w");
  assert.equal(G.state.gameOver, false);
  assert.equal(G.state.online.localRematch, false);
  leave();
});

test("do'st qo'li: soya va ko'tarilgan dona", async () => {
  const n = await hostGame("w");
  moveBy(center, "c3", "d4");
  const lm = Array.from({ length: 42 }, () => 128);
  n.emit({ type: "message", msg: msg.hand(0.5, 0.2, lm, "f6") });
  assert.ok(G.state.friendHand.pts, "skelet ochildi");
  assert.deepEqual(G.friendCarry(), { square: sq("f6"), piece: "bM" });
  G.drawHandShadows();
  n.emit({ type: "message", msg: msg.hand(0.5, 0.2, null, "d4") });
  assert.equal(G.friendCarry(), null, "o'zimizning donani do'st ko'tara olmaydi");
  n.emit({ type: "message", msg: msg.noHand() });
  assert.equal(G.state.friendHand, null);
  leave();
});

test("o'z qo'limiz do'stga yuboriladi (o'zgarganda)", async () => {
  const n = await hostGame("w");
  G.state.cameraOn = true;              // animationLoop faqat kamera yoniq bo'lsa ishlaydi
  try {
    hold(0.5, 0.5, OPEN, 3);
    G.animationLoop(clock.now);
    const sent = n.sentOf("hand");
    assert.equal(sent.length, 1);
    assert.ok(sent[0].x >= 0 && sent[0].x <= 1 && sent[0].lm.length === 42);
    G.animationLoop(clock.now + 100);
    assert.equal(n.sentOf("hand").length, 1, "qo'l o'zgarmasa qayta yuborilmaydi");
  } finally {
    G.state.cameraOn = false;
    leave();
  }
});

test("havola orqali kelgan do'st kamerani yoqqach ulanadi", async () => {
  nets = [];
  G.setNetFactory(fakeNet);
  G.applyJoinCode("K7Q2XM");
  assert.equal(G.state.opponent, "online");
  assert.equal(G.state.online.joinCode, "K7Q2XM");
  assert.equal(nets.length, 0);
  G.startWarmup();
  await flush();
  assert.equal(lastNet().role, "guest");
  assert.equal(lastNet().code, "K7Q2XM");
  G.state.phase = "game";
  leave();
});

test("mehmon belgisi shu tabda saqlanadi: qayta qo'shilganda o'sha mehmon", async () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) };
  try {
    nets = [];
    G.setNetFactory(fakeNet);
    G.joinRoom("K7Q2XM");
    G.joinRoom("K7Q2XM");
    G.joinRoom("AAAAAA");
    await flush();
    const [a, b, c] = nets.map((n) => n.options.token);
    assert.match(a, /^[a-z0-9]{16}$/);
    assert.equal(a, b);
    assert.notEqual(a, c, "boshqa xona — boshqa belgi");
  } finally {
    delete globalThis.sessionStorage;
    leave();
  }
});

test("aloqa uzildi: qayta urinish online.retry() ni chaqiradi", async () => {
  const n = await guestGame("w");
  n.emit({ type: "status", status: "lost" });
  G.retryOnline();
  assert.equal(n.retried, 1);
  leave();
});

test("kartalar: 'Ikki kishi' oxirgi tanlangan variantga, 'Bir kishi' saqlangan raqibga qaytadi", async () => {
  await hostGame("w");
  G.chooseCard(1);
  G.chooseCard(1);
  assert.equal(G.state.opponent, "self");
  assert.equal(G.state.mode, 1);
  G.chooseCard(2);
  assert.equal(G.state.opponent, "online");
  G.setPlay("two");
  G.chooseCard(1);
  G.chooseCard(2);
  assert.equal(G.state.mode, 2);
  leave();
});

const visible = (id) => !element(id).hidden;

test("davom etayotgan o'yinda rejim tugmasi: birinchi bosish so'raydi, ikkinchisi taslim qiladi", async () => {
  const n = await hostGame("w");
  G.setPlay("two");
  assert.equal(G.state.opponent, "online", "bitta tasodifiy bosish hech narsa qilmaydi");
  assert.equal(n.sentOf("resign").length, 0);
  assert.match(element("statusLine").textContent, /taslim bo‘lasiz/);
  G.setPlay("computer");
  assert.equal(G.state.opponent, "online", "boshqa tugma — yangi savol");
  clock.now += 3100;
  G.setPlay("computer");
  assert.equal(G.state.opponent, "online", "vaqti o'tgan tasdiq hisoblanmaydi");
  G.setPlay("computer");
  assert.equal(G.state.opponent, "computer");
  assert.equal(n.sentOf("resign").length, 1);
  G.setPlay("self");
});

test("uzilish paytidagi 'Qayta o'ynash' qayta ulangach yana yuboriladi (mezbon va mehmon)", async () => {
  const h = await hostGame("w");
  h.emit({ type: "message", msg: msg.resign() });
  h.emit({ type: "status", status: "reconnecting" });
  G.onNewGameButton();
  const before = h.sentOf("rematch").length;
  h.emit({ type: "status", status: "connected" });
  h.emit({ type: "ready", reconnect: true });
  assert.equal(h.sentOf("rematch").length, before + 1);
  assert.equal(h.sent.at(-2).t, "start", "avval holat, keyin rozilik");
  h.emit({ type: "message", msg: msg.rematch() });
  assert.equal(G.state.online.game, 2);
  leave();

  const g = await guestGame("w");
  g.emit({ type: "message", msg: msg.resign() });
  g.emit({ type: "status", status: "reconnecting" });
  G.onNewGameButton();
  g.emit({ type: "status", status: "connected" });
  g.emit({ type: "ready", reconnect: true });
  g.emit({ type: "message", msg: msg.start("w", 1, [], "w") });
  assert.equal(g.sentOf("rematch").length, 2);
  assert.equal(G.state.online.localRematch, true);
  leave();
});

test("taslim xabari faqat o'z o'yiniga tegishli: yangi o'yin boshlangan bo'lsa qayta yuborilmaydi", async () => {
  const n = await guestGame("w");
  G.onNewGameButton();
  G.onNewGameButton();
  assert.equal(n.sentOf("resign").length, 1);
  G.onNewGameButton();                                   // qayta o'ynash
  n.emit({ type: "status", status: "reconnecting" });
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: true });
  n.emit({ type: "message", msg: msg.start("b", 2, [], null) });
  assert.equal(n.sentOf("resign").length, 1, "2-o'yinga eski taslim ketmaydi");
  assert.equal(n.sentOf("rematch").length, 1);
  assert.equal(G.state.gameOver, false);
  leave();
});

test("taslim xabari yo'qolgan bo'lsa, o'sha o'yin uchun qayta yuboriladi", async () => {
  const n = await guestGame("w");
  n.emit({ type: "status", status: "reconnecting" });
  G.onNewGameButton();
  G.onNewGameButton();
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: true });
  n.emit({ type: "message", msg: msg.start("w", 1, [], null) });
  assert.equal(n.sentOf("resign").length, 2);
  assert.equal(G.state.gameOver, true);
  leave();
});

test("xona ochilmasa: bosh sahifada taklif va kod maydoni qaytadi", async () => {
  nets = [];
  G.setNetFactory(fakeNet);
  G.state.phase = "start";
  G.hostRoom();
  await flush();
  assert.equal(visible("inviteBtn"), false);
  lastNet().emit({ type: "error", code: "network" });
  lastNet().emit({ type: "status", status: "failed" });
  assert.equal(visible("inviteBtn"), true);
  assert.equal(visible("joinForm"), true);
  assert.equal(visible("roomBox"), false);
  assert.match(element("lobbyStatus").textContent, /Ulanib bo‘lmadi/);
  leave();
});

test("taklifsiz o'yin ekrani: taxta ustida taklif, kod, havola va bekor qilish bor", async () => {
  nets = [];
  G.setNetFactory(fakeNet);
  G.state.phase = "game";
  G.setPlay("online");
  const shown = () => !element("netNotice").classList.contains("hidden");
  assert.equal(shown(), true);
  assert.equal(visible("netInviteBtn") && visible("netJoinForm"), true);
  assert.equal(visible("netRetryBtn") || visible("netCopyBtn") || visible("netCancelBtn"), false);
  element("netInviteBtn").click();
  await flush();
  const n = lastNet();
  n.emit({ type: "room", code: "K7Q2XM" });
  n.emit({ type: "status", status: "waiting" });
  assert.equal(visible("netCopyBtn") && visible("netCancelBtn"), true);
  assert.equal(visible("netInviteBtn"), false);
  assert.match(element("netNoticeText").textContent, /K7Q2XM/);
  assert.equal(element("netLink").value, "http://localhost:8000/?join=K7Q2XM");
  n.emit({ type: "status", status: "offline" });
  assert.match(element("netNoticeText").textContent, /havola o‘zgarmaydi/);
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  assert.equal(shown(), false, "o'yin boshlandi — oyna yopildi");
  leave();
});

test("juda uzun online o'yin ikkala tomonda durang bo'ladi, qotib qolmaydi", async () => {
  const n = await hostGame("w");
  // Takror va damka hisobini chetlab, faqat uzunlik chegarasini tekshiramiz.
  const long = { ...initialPosition(createInitialBoard(), "b"), moves: Array(MAX_PLIES - 1).fill("c3-d4") };
  G.setPosition(long);
  n.emit({ type: "message", msg: msg.move("f6-g5", MAX_PLIES) });
  assert.equal(G.state.moves.length, MAX_PLIES);
  assert.equal(G.state.gameOver, true);
  assert.match(G.state.gameOverText, /Durang/);
  leave();
});
