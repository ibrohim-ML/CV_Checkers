// O'yin oqimi testlari: main.js ni soxta brauzerda ishga tushirib, kamera kadrlarini qo'lda yuboramiz.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { loadGame, clock, hand, OPEN, CLOSED, BOARD_PX } from "./helpers/browser-stub.js";
import { initialPosition, boardFromRows } from "../js/engine.js";

let G;
before(async () => { G = await loadGame(); });

const EMPTY = "........";
const sq = (s) => ({ row: 8 - Number(s[1]), col: s.charCodeAt(0) - 97 });
const pieceAt = (s) => G.state.board[sq(s).row][sq(s).col];

// Bir kishilik rejim: taxta koordinatasi [0..1] -> kamera koordinatasi (ko'zgu, diapazon 0.62).
const soloCam = (nx, ny) => [0.5 + (0.5 - nx) * 0.62, 0.5 + (ny - 0.5) * 0.62];
const center = (s) => { const p = sq(s); return [(p.col + 0.5) / 8, (p.row + 0.5) / 8]; };
const centerFlipped = (s) => { const p = sq(s); return [(7 - p.col + 0.5) / 8, (7 - p.row + 0.5) / 8]; };

function frame(hands, dt = 33) {
  clock.now += dt;
  G.onHandResults({
    multiHandLandmarks: hands.map((h) => h.lm),
    multiHandedness: hands.map((h) => ({ label: h.label, score: 0.9 }))
  });
  G.state.tracking = G.activeTracker();
  G.updateCursorAndHover(clock.now);
  G.updateInteractionTransitions();
  G.drawHandShadows();
}
const solo = (x, y, gap) => frame([{ lm: hand(x, y, gap) }]);
function hold(x, y, gap, n) { for (let i = 0; i < n; i += 1) solo(x, y, gap); }

function soloMoveAt(centerFn, from, to) {
  let [x, y] = soloCam(...centerFn(from));
  hold(x, y, OPEN, 15);
  solo(x, y, CLOSED);
  [x, y] = soloCam(...centerFn(to));
  hold(x, y, CLOSED, 15);
  hold(x, y, OPEN, 2);
}
const soloMove = (from, to) => soloMoveAt(center, from, to);

function freshSolo() {
  clock.now += 5000;
  G.setMode(1);
  G.resetGame();
}

function position(rows, turn = "w") {
  G.setPosition(initialPosition(boardFromRows(rows), turn));
}

test("qo'l bilan c3-d4 va f6-g5 yurish", () => {
  freshSolo();
  soloMove("c3", "d4");
  assert.equal(pieceAt("d4"), "wM");
  assert.equal(pieceAt("c3"), null);
  assert.equal(G.state.turn, "b");
  soloMove("f6", "g5");
  assert.equal(pieceAt("g5"), "bM");
  assert.deepEqual(G.state.moves, ["c3-d4", "f6-g5"]);
  assert.deepEqual(G.state.lastMove.from, sq("f6"));
});

test("chimchish gisterezisi: oraliqda holat saqlanadi, qo'yib yuborish 2 kadrda tasdiqlanadi", () => {
  freshSolo();
  hold(0.5, 0.5, OPEN, 3);
  const t = G.trackers.solo;
  assert.equal(t.pinch, false);
  solo(0.5, 0.5, 0.03);              // nisbat 0.15
  assert.equal(t.pinch, true);
  solo(0.5, 0.5, 0.06);              // 0.30 — oraliq
  assert.equal(t.pinch, true);
  solo(0.5, 0.5, 0.09);              // 0.45 — 1-kadr
  assert.equal(t.pinch, true);
  solo(0.5, 0.5, 0.09);              // 2-kadr
  assert.equal(t.pinch, false);
});

test("chimchish qo'l uzoqligiga bog'liq emas (kichik kaft)", () => {
  freshSolo();
  const far = (gap) => {
    const lm = hand(0.5, 0.5, gap);
    lm[0] = { x: 0.5, y: 0.6, z: 0 };   // kaft 0.1 — qo'l ikki baravar uzoqda
    lm[9] = { x: 0.5, y: 0.5, z: 0 };
    frame([{ lm }]);
  };
  far(0.03);                          // nisbat 0.3 — chimchish emas
  assert.equal(G.trackers.solo.pinch, false);
  far(0.015);                         // nisbat 0.15
  assert.equal(G.trackers.solo.pinch, true);
});

test("filtr titrashni kamaytiradi va tez harakatda ortda qolmaydi", () => {
  freshSolo();
  hold(0.4, 0.4, OPEN, 30);
  const base = G.trackers.solo.smoothX;
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  let maxDev = 0;
  for (let i = 0; i < 60; i += 1) {
    solo(0.4 + rnd() * 0.004, 0.4 + rnd() * 0.004, OPEN);
    if (i > 20) maxDev = Math.max(maxDev, Math.abs(G.trackers.solo.smoothX - base));
  }
  const rawHalfJitter = (0.004 / 0.62 * BOARD_PX) / 2;
  assert.ok(maxDev < rawHalfJitter * 1.2, "titrash: " + maxDev.toFixed(2));
});

test("qo'l 0.5 s yo'qolsa dona tushmaydi, 0.8 s yo'qolsa bekor qilinadi", () => {
  freshSolo();
  let [x, y] = soloCam(...center("c3"));
  hold(x, y, OPEN, 15);
  solo(x, y, CLOSED);
  assert.ok(G.state.drag.active);
  frame([], 500);
  assert.ok(G.state.drag.active, "0.5 s dan keyin ham ushlab turibdi");
  [x, y] = soloCam(...center("d4"));
  hold(x, y, CLOSED, 15);
  hold(x, y, OPEN, 2);
  assert.equal(pieceAt("d4"), "wM");

  [x, y] = soloCam(...center("f6"));
  hold(x, y, OPEN, 15);
  solo(x, y, CLOSED);
  assert.ok(G.state.drag.active);
  frame([], 800);
  assert.ok(!G.state.drag.active);
  assert.equal(pieceAt("f6"), "bM");
});

test("noqonuniy joyga qo'yilsa dona joyiga qaytadi", () => {
  freshSolo();
  soloMove("c3", "c5");
  assert.equal(pieceAt("c3"), "wM");
  assert.equal(G.state.turn, "w");
  soloMove("c3", "e5");
  assert.equal(pieceAt("c3"), "wM");
});

test("urish majburiy: boshqa donani ushlab bo'lmaydi, eslatma chiqadi va halqa bilan belgilanadi", () => {
  freshSolo();
  position([EMPTY, EMPTY, EMPTY, "....b...", "...w....", EMPTY, EMPTY, "w......."]);
  assert.deepEqual(G.state.mustSquares, ["4,3"]);
  const [x, y] = soloCam(...center("a1"));
  hold(x, y, OPEN, 15);
  solo(x, y, CLOSED);
  assert.ok(!G.state.drag.active);
  assert.match(G.state.notice, /Urish majburiy/);
  hold(x, y, OPEN, 3);
  soloMove("d4", "f6");
  assert.equal(pieceAt("f6"), "wM");
  assert.equal(pieceAt("e5"), null);
  assert.equal(G.state.turn, "b");
  assert.ok(G.state.gameOver, "qorada dona qolmadi");
  assert.match(G.state.gameOverText, /Oq g‘alaba/);
});

test("ketma-ket urish qo'l bilan: har bir sakrashdan keyin dona qo'yiladi va yana ushlanadi", () => {
  freshSolo();
  position([EMPTY, EMPTY, ".....b..", EMPTY, "...b....", EMPTY, ".b......", "w......."]);
  soloMove("a1", "c3");
  assert.ok(G.state.chain, "urish davom etadi");
  assert.equal(G.state.turn, "w", "navbat o'zgarmadi");
  assert.equal(pieceAt("b2"), "bM", "turk zarbasi: urilgan dona yurish tugaguncha taxtada");
  assert.equal(G.displayBoard()[sq("c3").row][sq("c3").col], "wM");
  assert.deepEqual(G.getTargets(sq("c3").row, sq("c3").col), [sq("e5")]);
  assert.deepEqual(G.getTargets(sq("a1").row, sq("a1").col), []);

  soloMove("c3", "e5");
  assert.ok(G.state.chain);
  soloMove("e5", "h8");                // noqonuniy
  assert.ok(G.state.chain, "noto'g'ri joy — zanjir saqlanadi");
  soloMove("d4", "c5");                // urilgan dona — ushlanmaydi
  assert.ok(G.state.chain);

  const [x, y] = soloCam(...center("e5"));
  hold(x, y, OPEN, 15);
  solo(x, y, CLOSED);
  assert.ok(G.state.drag.active);
  const [tx, ty] = soloCam(...center("g7"));
  hold(tx, ty, CLOSED, 15);
  assert.equal(G.state.drag.active, true);
  hold(tx, ty, OPEN, 2);
  assert.ok(G.state.drag.active === false);
  assert.equal(G.state.chain, null);
  assert.equal(pieceAt("g7"), "wM");
  assert.equal(pieceAt("b2"), null);
  assert.equal(pieceAt("d4"), null);
  assert.equal(pieceAt("f6"), null);
  assert.deepEqual(G.state.moves, ["a1:c3:e5:g7"]);
  assert.equal(G.state.turn, "b");
});

test("damka bo'lish: oxirgi qatorga yetgan dona damka", () => {
  freshSolo();
  position([EMPTY, "..w.....", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "......b."]);
  soloMove("c7", "d8");
  assert.equal(pieceAt("d8"), "wK");
});

test("aylantirilgan taxta: ekrandagi joy to'g'ri katakka mos keladi", () => {
  freshSolo();
  G.setOrientation("b");
  soloMoveAt(centerFlipped, "c3", "d4");
  assert.equal(pieceAt("d4"), "wM");
  soloMoveAt(centerFlipped, "f6", "e5");
  assert.equal(pieceAt("e5"), "bM");
  G.setOrientation("w");
});

test("durang: uch marta takrorlansa", () => {
  freshSolo();
  position([".B......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "......W."]);
  for (let i = 0; i < 2; i += 1) {
    soloMove("g1", "h2");
    soloMove("b8", "a7");
    soloMove("h2", "g1");
    soloMove("a7", "b8");
  }
  assert.ok(G.state.gameOver);
  assert.match(G.state.gameOverText, /uch marta/);
  G.resetGame();
  assert.ok(!G.state.gameOver);
  assert.equal(G.state.legal.length, 7);
});

// ---------- Ikki kishilik rejim ----------
const R = "Left";  // odamning o'ng qo'li (kadr ko'zgulanmagani uchun MediaPipe "Left" deydi)
const L = "Right";
const duoCam = (color, nx, ny) => [({ w: 0.25, b: 0.75 })[color] + (0.5 - nx) * 0.40, 0.5 + (ny - 0.5) * 0.62];

test("ikki kishi: har bir o'yinchi o'z qo'li bilan, faqat o'z navbatida yuradi", () => {
  clock.now += 5000;
  G.resetGame();
  G.setMode(2);
  assert.equal(G.activeTracker(), G.trackers.w);
  let [wx, wy] = duoCam("w", ...center("c3"));
  let [bx, by] = duoCam("b", ...center("f6"));
  const both = (wg, bg) => frame([{ lm: hand(wx, wy, wg), label: R }, { lm: hand(bx, by, bg), label: L }]);
  for (let i = 0; i < 20; i += 1) both(OPEN, OPEN);

  both(OPEN, CLOSED);                         // qora navbatsiz chimchiladi
  assert.ok(!G.state.drag.active);
  both(OPEN, OPEN); both(OPEN, OPEN);

  both(CLOSED, OPEN);
  assert.equal(G.state.drag.piece, "wM");
  [wx, wy] = duoCam("w", ...center("d4"));
  for (let i = 0; i < 15; i += 1) both(CLOSED, OPEN);
  both(OPEN, OPEN); both(OPEN, OPEN);
  assert.equal(pieceAt("d4"), "wM");
  both(OPEN, OPEN);
  assert.equal(G.activeTracker(), G.trackers.b);

  both(OPEN, CLOSED);
  assert.equal(G.state.drag.piece, "bM");
  [bx, by] = duoCam("b", ...center("g5"));
  for (let i = 0; i < 15; i += 1) both(OPEN, CLOSED);
  both(OPEN, OPEN); both(OPEN, OPEN);
  assert.equal(pieceAt("g5"), "bM");
  assert.equal(G.state.turn, "w");
  G.setMode(1);
});

// ---------- Bosh sahifa: kamera yoqilgandan keyingi mashq ----------
test("mashq: qo'l topiladi -> chimchiladi -> qo'yib yuboriladi -> o'yin ochiladi, dona ushlanmaydi", () => {
  clock.now += 5000;
  G.setMode(1);
  G.resetGame();
  G.state.cameraOn = true;
  G.startWarmup();
  assert.equal(G.state.phase, "warmup");
  const tick = (gap, dt = 33) => {
    clock.now += dt;
    G.onHandResults({ multiHandLandmarks: [hand(0.5, 0.5, gap)], multiHandedness: [{ label: "Left" }] });
    G.animationLoop(clock.now);
  };
  tick(OPEN);
  assert.equal(G.state.warmup.step, 1);
  tick(CLOSED);
  assert.equal(G.state.warmup.step, 2);
  tick(OPEN);
  tick(OPEN);
  assert.equal(G.state.warmup.step, 3);
  tick(OPEN, 800);
  assert.equal(G.state.phase, "game");
  assert.ok(!G.state.drag.active);
  G.state.cameraOn = false;
});

test("qo'llanma ochiq bo'lsa chimchish dona ushlamaydi; yopilgach yana ushlaydi", () => {
  freshSolo();
  const [x, y] = soloCam(...center("c3"));
  G.openHelp();
  hold(x, y, OPEN, 15);
  solo(x, y, CLOSED);
  assert.equal(G.state.drag.active, false);
  hold(x, y, OPEN, 3);
  G.toggleHelp();
  soloMove("c3", "d4");
  assert.equal(pieceAt("d4"), "wM");
});

// ---------- Kompyuter ----------
function fakeComputer(replies = []) {
  return {
    calls: [],
    cancelled: 0,
    warmups: 0,
    warmup() { this.warmups += 1; },
    requestMove(pos, level) {
      this.calls.push({ turn: pos.turn, level });
      const r = replies.shift();
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r === undefined ? null : r);
    },
    cancel() { this.cancelled += 1; },
    dispose() {}
  };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
function playRobot() {
  for (let i = 0; i < 90; i += 1) {
    clock.now += 33;
    G.updateRobot(clock.now);
  }
}
function startComputerGame(fake, color, level = 3) {
  clock.now += 5000;
  G.setComputerFactory(() => fake);
  G.state.phase = "game";
  G.setMode(1);
  G.setLevel(level);
  G.setColorChoice(color);
  G.setOpponent("computer");
}
function endComputerGame() {
  G.setOpponent("self");
  G.setColorChoice("w");
  G.setLevel(2);
}

test("kompyuter: o'yinchi yurgach so'rov ketadi, qo'l donani olib borib qo'yadi", async () => {
  const fake = fakeComputer(["f6-g5"]);
  startComputerGame(fake, "w");
  assert.equal(fake.calls.length, 0, "oq o'yinchida kompyuter birinchi yurmaydi");
  assert.ok(fake.warmups >= 1, "dvijok oldindan yuklanadi");
  soloMove("c3", "d4");
  assert.deepEqual(fake.calls[0], { turn: "b", level: 3 });
  await flush();
  assert.ok(G.state.robot);
  assert.equal(G.state.turn, "b", "dona qo'yilmaguncha navbat o'zgarmaydi");
  playRobot();
  assert.equal(pieceAt("g5"), "bM");
  assert.equal(G.state.turn, "w");
  assert.equal(G.state.robot, null);
  endComputerGame();
});

test("kompyuter: ketma-ket urishni qo'li bilan sakrab bajaradi", async () => {
  const fake = fakeComputer(["h8:f6:d4"]);
  startComputerGame(fake, "w");
  position([".......b", "......w.", EMPTY, "....w...", EMPTY, EMPTY, EMPTY, "w......."], "b");
  G.maybeStartComputerTurn();
  await flush();
  assert.ok(G.state.robot);
  assert.equal(G.state.robot.move.path.length, 2);
  playRobot();
  assert.equal(pieceAt("d4"), "bM");
  assert.equal(pieceAt("g7"), null);
  assert.equal(pieceAt("e5"), null);
  assert.equal(G.state.turn, "w");
  endComputerGame();
});

test("kompyuter: o'yinchi qora bo'lsa taxta aylanadi va kompyuter birinchi yuradi", async () => {
  const fake = fakeComputer(["c3-d4"]);
  startComputerGame(fake, "b", 1);
  assert.equal(G.state.orientation, "b");
  assert.deepEqual(fake.calls[0], { turn: "w", level: 1 });
  await flush();
  playRobot();
  assert.equal(pieceAt("d4"), "wM");
  soloMoveAt(centerFlipped, "f6", "g5");
  assert.equal(pieceAt("g5"), "bM");
  endComputerGame();
});

test("kompyuter navbatida o'yinchi uning donasini ushlay olmaydi; yangi o'yin eski javobni tashlaydi", async () => {
  const fake = fakeComputer(["f6-g5"]);
  startComputerGame(fake, "w");
  soloMove("c3", "d4");
  soloMove("f6", "e5");
  assert.equal(pieceAt("f6"), "bM");
  G.resetGame();
  await flush();
  assert.equal(G.state.robot, null);
  assert.equal(pieceAt("c3"), "wM");
  assert.ok(fake.cancelled >= 1);
  endComputerGame();
});

test("kompyuter: noqonuniy javob — bir marta qayta so'raladi, keyin O'zim rejimi", async () => {
  const fake = fakeComputer(["a1-a2", null]);
  startComputerGame(fake, "w");
  soloMove("c3", "d4");
  await flush();
  await flush();
  assert.equal(fake.calls.length, 2);
  assert.equal(G.state.opponent, "self");
  assert.match(G.state.computerError, /javob bera olmadi/);
  soloMove("f6", "g5");
  assert.equal(pieceAt("g5"), "bM", "o'yin O'zim rejimida davom etadi");
  endComputerGame();
});

test("kompyuter: Worker xatosi — O'zim rejimiga qaytadi", async () => {
  const fake = fakeComputer([new Error("boom")]);
  startComputerGame(fake, "b");
  await flush();
  assert.equal(G.state.opponent, "self");
  assert.match(G.state.computerError, /ishga tushirib bo‘lmadi/);
  endComputerGame();
});
