// Tugallanmagan partiya: main.js uni qachon saqlaydi, o'chiradi va qanday davom ettiradi (soxta brauzerda).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadGame, clock, element } from "./helpers/browser-stub.js";
import { msg } from "../js/net/protocol.js";
import { createSaves, SAVE_TTL_MS } from "../js/saves.js";
import { findMove, initialPosition, boardFromRows } from "../js/engine.js";

// Boshidan oxirigacha o'ynalgan qisqa partiya: oxirgi yurishda oqning donalari tugaydi.
const WHOLE_GAME = ("e3-f4 b6-c5 a3-b4 c5:a3 f4-g5 h6:f4 g3:e5 d6:f4 h2-g3 f4:h2 c3-b4 a3:c5 d2-c3 e7-d6 f2-g3 h2:f4 "
  + "c3-d4 c5:e3 c1-d2 e3:c1:a3 a1-b2 a3:c1 e1-d2 c1:e3 g1-f2 e3:g1").split(" ");
const LAST = WHOLE_GAME.at(-1);
const UNFINISHED = WHOLE_GAME.slice(0, -1);

let G;
let saves;
let now;
let nets;
const flush = () => new Promise((resolve) => setImmediate(resolve));

before(async () => { G = await loadGame(); });

// Yangi, bo'sh xotira. Bir xil "mem" bilan qayta chaqirilsa — sahifa yangilangandek.
function openStorage() {
  const mem = new Map();
  now = 1_800_000_000_000;
  saves = createSaves({
    storage: () => ({
      getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k)
    }),
    now: () => now
  });
  G.setSaves(saves);
}

// Sahifa qayta ochilgandek: xotira qoladi, qolgan hamma narsa boshidan.
function reload() {
  G.state.phase = "start";
  G.state.online.started = false;
  G.setPlay("self");
  G.resetGame();
}

function fakeNet(onEvent, options = {}) {
  const n = {
    options, sent: [], role: null, alive: true,
    host(code) { this.role = "host"; this.code = code; },
    join(code, opts) { this.role = "guest"; this.code = code; this.joinOptions = opts; },
    send(m) { if (this.alive) this.sent.push(m); return this.alive; },
    retry() {}, close() {},
    emit(ev) { onEvent(ev); },
    sentOf(t) { return this.sent.filter((m) => m.t === t); }
  };
  nets.push(n);
  return n;
}

const silentComputer = () => ({ asked: [], requestMove(pos) { this.asked.push(pos.turn); return new Promise(() => {}); }, cancel() {} });

function play(...notations) {
  notations.forEach((n) => {
    const m = findMove(G.state.board, G.state.turn, n);
    assert.ok(m, n);
    G.commitMove(m);
  });
}

beforeEach(() => {
  clock.now += 10000;
  nets = [];
  G.setNetFactory(fakeNet);
  G.setComputerFactory(silentComputer);
  openStorage();
  reload();
  G.setColorChoice("w");
});

test("boshlanmagan o'yin saqlanmaydi, birinchi yurishdan keyin — saqlanadi", () => {
  G.resetGame();
  assert.equal(saves.list().length, 0);
  play("c3-d4");
  assert.deepEqual(saves.list().map((e) => [e.kind, e.moves]), [["self", ["c3-d4"]]]);
  play("f6-g5", "b2-c3");
  assert.deepEqual(saves.list().map((e) => e.moves), [["c3-d4", "f6-g5", "b2-c3"]], "bitta partiya — bitta yozuv");
});

test("tugagan o'yin saqlanmaydi: g'alaba bo'lishi bilan yozuv o'chadi", () => {
  play(...UNFINISHED);
  assert.equal(saves.list().length, 1);
  play(LAST);
  assert.equal(G.state.gameOver, true);
  assert.equal(saves.list().length, 0);
});

test("sahifa yangilandi: 2 kundan keyin qolgan joyidan davom etadi, tugagach darhol o'chadi", () => {
  play(...UNFINISHED);
  reload();
  assert.equal(G.state.moves.length, 0);
  now += 2 * 24 * 60 * 60 * 1000;
  assert.equal(element("savedGames").hidden, false);
  const [entry] = saves.list();
  assert.equal(G.resumeGame(entry.id), true);
  assert.deepEqual(G.state.moves, UNFINISHED);
  assert.equal(G.state.turn, "b");
  play(LAST);
  assert.equal(G.state.gameOver, true);
  assert.deepEqual(saves.list(), []);
});

test("1 hafta o'ynalmasa: ro'yxatda ham, xotirada ham yo'q", () => {
  play("c3-d4");
  const id = saves.list()[0].id;
  reload();
  now += SAVE_TTL_MS;
  G.renderSaves();
  assert.equal(element("savedGames").hidden, true);
  assert.equal(G.resumeGame(id), false);
  assert.match(element("savedError").textContent, /tiklab bo‘lmadi/);
});

test("kompyuterga qarshi: rang, daraja va taxta tomoni tiklanadi, kompyuter navbati bo'lsa o'ylaydi", () => {
  let computer;
  G.setComputerFactory(() => (computer = silentComputer()));
  G.setPlay("computer");
  G.setLevel(4);
  G.setColorChoice("b");
  play("c3-d4", "f6-g5");
  reload();
  G.setColorChoice("w");
  G.setLevel(1);
  G.resumeGame(saves.list()[0].id);
  assert.equal(G.state.opponent, "computer");
  assert.equal(G.state.humanColor, "b");
  assert.equal(G.state.orientation, "b");
  assert.equal(G.state.level, 4);
  G.state.phase = "game";
  G.maybeStartComputerTurn();
  assert.deepEqual(computer.asked, ["w"]);
});

test("ikki kishi bir kamerada: rejim ham tiklanadi", () => {
  G.setPlay("two");
  play("e3-f4");
  reload();
  G.resumeGame(saves.list()[0].id);
  assert.equal(G.state.mode, 2);
  assert.deepEqual(G.state.moves, ["e3-f4"]);
});

test("'Yangi o'yin' bosilsa eski partiya kerak emas; rejim almashsa — saqlanib qoladi", () => {
  play("c3-d4");
  G.onNewGameButton();
  assert.equal(saves.list().length, 0);
  play("e3-f4");
  G.setPlay("computer");            // yangi o'yin boshlanadi, tashlab ketilgani qoladi
  assert.deepEqual(saves.list().map((e) => e.moves), [["e3-f4"]]);
});

test("ro'yxatdagi × partiyani o'chiradi", () => {
  play("c3-d4");
  reload();
  G.renderSaves();
  const row = element("savedList").children[0];
  assert.match(row.children[0].children[1].textContent, /1-yurish · navbat qorada/);
  row.children[2].click();
  assert.equal(saves.list().length, 0);
  assert.equal(element("savedGames").hidden, true);
});

async function connectHost() {
  G.state.phase = "game";
  G.hostRoom();
  await flush();
  const n = nets.at(-1);
  n.emit({ type: "room", code: "K7Q2XM" });
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  return n;
}

test("online mezbon: o'sha kod bilan xona ochiladi va do'stga partiya holati yuboriladi", async () => {
  await connectHost();
  play("c3-d4");
  nets.at(-1).emit({ type: "message", msg: msg.move("f6-g5", 2) });
  assert.equal(saves.list()[0].online.code, "K7Q2XM");
  reload();
  G.resumeGame(saves.list()[0].id);
  await flush();
  const n = nets.at(-1);
  assert.equal(n.role, "host");
  assert.equal(n.code, "K7Q2XM");
  assert.equal(G.state.online.link, "http://localhost:8000/?join=K7Q2XM");
  assert.equal(G.state.online.started, false);
  n.emit({ type: "room", code: "K7Q2XM" });
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  assert.deepEqual(n.sentOf("start"), [msg.start("w", 1, ["c3-d4", "f6-g5"], null)]);
  n.emit({ type: "message", msg: msg.resign() });
  assert.equal(saves.list().length, 0, "do'st taslim bo'ldi — partiya tugadi");
});

async function connectGuest(moves = []) {
  G.state.phase = "game";
  G.joinRoom("K7Q2XM");
  await flush();
  const n = nets.at(-1);
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  n.emit({ type: "message", msg: msg.start("w", 1, moves, null) });
  return n;
}

test("online mehmon: o'sha belgi bilan qaytadi, mezbonga yetmagan yurishini qayta yuboradi", async () => {
  const first = await connectGuest(["c3-d4"]);
  first.alive = false;                       // internet uzildi, yurish yetib bormadi
  play("f6-g5");
  const token = saves.list()[0].online.token;
  assert.equal(token, first.options.token);
  reload();
  G.resumeGame(saves.list()[0].id);
  await flush();
  const n = nets.at(-1);
  assert.equal(n.code, "K7Q2XM");
  assert.deepEqual(n.joinOptions, { wait: true }, "do'st hali qaytmagan bo'lsa ham kutadi");
  assert.equal(n.options.token, token);
  assert.equal(G.state.orientation, "b");
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  n.emit({ type: "message", msg: msg.start("w", 1, ["c3-d4"], null) });
  assert.deepEqual(n.sentOf("move"), [msg.move("f6-g5", 2)]);
  assert.deepEqual(G.state.moves, ["c3-d4", "f6-g5"]);
});

test("havolani yana ochgan mehmon ham saqlangan partiyasiga qaytadi", async () => {
  await connectGuest(["c3-d4"]);
  play("f6-g5");
  reload();
  G.joinRoom("K7Q2XM");
  await flush();
  assert.deepEqual(nets.at(-1).joinOptions, { wait: true });
  assert.deepEqual(G.state.moves, ["c3-d4", "f6-g5"]);
});

test("mehmon yo'qligida o'yin tugab, yangisi boshlangan: eski yozuv o'chadi", async () => {
  await connectGuest(["c3-d4"]);
  play("f6-g5");
  reload();
  G.resumeGame(saves.list()[0].id);
  await flush();
  const n = nets.at(-1);
  n.emit({ type: "status", status: "connected" });
  n.emit({ type: "ready", reconnect: false });
  n.emit({ type: "message", msg: msg.start("b", 2, ["e3-f4"], null) });
  assert.deepEqual(saves.list().map((e) => [e.online.game, e.moves]), [[2, ["e3-f4"]]]);
  assert.equal(n.sentOf("move").length, 0);
});

test("online'dan chiqish: aloqa bor bo'lsa taslim va yozuv o'chadi, aloqa yo'q bo'lsa saqlanadi", async () => {
  const a = await connectHost();
  play("c3-d4");
  G.setPlay("self");
  G.setPlay("self");
  assert.equal(a.sentOf("resign").length, 1);
  assert.equal(saves.list().length, 0);

  const b = await connectHost();
  play("c3-d4");
  b.alive = false;
  b.emit({ type: "status", status: "lost" });
  G.setPlay("two");                          // "Bir kamerada o'ynash"
  assert.equal(G.state.mode, 2);
  assert.deepEqual(saves.list().map((e) => e.kind), ["online"]);
  play("f6-g5");
  assert.deepEqual(saves.list().map((e) => e.kind).sort(), ["online", "two"], "online nusxa ustiga yozilmaydi");
});

test("uch karra takror: o'yin durang, yozuv o'chadi", () => {
  G.setPosition(initialPosition(boardFromRows([".B......", ...Array(6).fill("........"), "......W."])));
  const round = ["g1-h2", "b8-a7", "h2-g1", "a7-b8"];
  play(...round, ...round.slice(0, 3));
  assert.equal(G.state.gameOver, false);
  assert.equal(saves.list().length, 1);
  play(round[3]);
  assert.equal(G.state.gameOver, true);
  assert.match(G.state.gameOverText, /uch marta takrorlandi/);
  assert.equal(saves.list().length, 0);
});

test("davom ettirilgan partiyada oxirgi yurish yoritiladi, yarim qolgan urish esa boshidan qilinadi", () => {
  play(...UNFINISHED.slice(0, 19));          // navbat qorada: e3:c1:a3 — ikki sakrashli urish
  assert.deepEqual(G.getTargets(5, 4), [{ row: 7, col: 2 }]);
  reload();
  G.resumeGame(saves.list()[0].id);
  assert.equal(G.state.chain, null);
  assert.deepEqual(G.state.lastMove, { from: { row: 7, col: 2 }, path: [{ row: 6, col: 3 }] });
  assert.deepEqual(G.getTargets(5, 4), [{ row: 7, col: 2 }]);
  play("e3:c1:a3");
  assert.equal(saves.list()[0].moves.length, 20);
});

test("kamera uzildi: xabar chiqadi, pozitsiya va yozuv joyida", () => {
  G.state.phase = "game";
  play("c3-d4");
  G.state.cameraOn = true;
  try {
    G.onCameraLost();
    assert.equal(element("camNotice").classList.contains("hidden"), false);
    assert.match(element("statusLine").textContent, /Kamera: UZILDI/);
    assert.deepEqual(G.state.moves, ["c3-d4"]);
    assert.equal(saves.list().length, 1);
  } finally {
    G.state.cameraOn = false;
    G.state.cameraLost = false;
  }
});
