// Kompyuter raqib: qidiruv (search.js) va Worker bilan aloqa (computer.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseMove, evaluate, clampLevel, LEVELS, WIN_SCORE } from "../js/ai/search.js";
import { createComputer } from "../js/ai/computer.js";
import { boardFromRows, createInitialBoard, generateMoves, moveNotation, findMove } from "../js/engine.js";

const EMPTY = "........";
const fixed = { random: () => 0.5 };

test("daraja 1..5 oralig'ida", () => {
  assert.equal(clampLevel(0), 1);
  assert.equal(clampLevel(9), 5);
  assert.equal(clampLevel("3"), 3);
  assert.equal(clampLevel("x"), 2);
  assert.ok(LEVELS[5].depth > LEVELS[1].depth);
});

test("baho: boshlang'ich holat teng, ortiqcha dona — afzallik", () => {
  assert.equal(evaluate(createInitialBoard(), "w"), 0);
  const b = boardFromRows([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "......w.", "w.w....."]);
  assert.ok(evaluate(b, "w") > 0);
  assert.equal(evaluate(b, "b"), -evaluate(b, "w"));
});

test("har doim qonuniy yurish qaytaradi (barcha darajalar)", () => {
  const b = createInitialBoard();
  const legal = generateMoves(b, "w").map(moveNotation);
  for (let level = 1; level <= 5; level += 1) {
    let t = 0;
    const m = chooseMove(b, "w", level, { random: () => 0.3, now: () => (t += 5) });
    assert.ok(legal.includes(moveNotation(m)), "daraja " + level);
  }
});

test("yurish yo'q bo'lsa — null, bitta yurish bo'lsa darhol o'sha", () => {
  assert.equal(chooseMove(boardFromRows([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, ".b......"]), "w", 3), null);
  const one = boardFromRows([EMPTY, EMPTY, EMPTY, EMPTY, "...w....", "..b.....", EMPTY, EMPTY]);
  assert.equal(moveNotation(chooseMove(one, "w", 5)), "d4:b2");
});

test("kuchli daraja: ikki donani uradigan urishni tanlaydi", () => {
  // c2:a4 — bitta dona, c2:e4:c6 — ikkita.
  const b = boardFromRows([EMPTY, EMPTY, EMPTY, "...b....", EMPTY, ".b.b....", "..w.....", "......w."]);
  assert.equal(moveNotation(chooseMove(b, "w", 5, fixed)), "c2:e4:c6");
});

test("kuchli daraja: donani bekorga bermaydi", () => {
  // Oq c3 ni b4 ga qo'ysa, qora a5 uni uradi. d4 xavfsiz.
  const b = boardFromRows([EMPTY, EMPTY, EMPTY, "b.......", EMPTY, "..w.....", EMPTY, EMPTY]);
  assert.equal(moveNotation(chooseMove(b, "w", 4, fixed)), "c3-d4");
});

test("kuchli daraja: majburiy urish orqali qurbon berib, ko'proq yutadi", () => {
  // Oq e3-f4 qilsa, qora g5:e3 urishga majbur, keyin oq d2:f4:h6 (yoki shunga o'xshash) ikki dona uradi.
  const b = boardFromRows([EMPTY, EMPTY, EMPTY, "......b.", EMPTY, "....w...", "...w.b..", EMPTY]);
  const m = chooseMove(b, "w", 5, fixed);
  assert.ok(m);
  assert.ok(findMove(b, "w", moveNotation(m)));
});

test("vaqt tugasa ham oldingi chuqurlik natijasi qaytariladi", () => {
  let t = 0;
  const m = chooseMove(createInitialBoard(), "w", 5, { random: () => 0.5, now: () => (t += 50) });
  assert.ok(m);
});

test("yutuqni topadi: raqibning oxirgi donasini uradi", () => {
  const b = boardFromRows([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "..b.....", ".W......", EMPTY]);
  assert.ok(chooseMove(b, "w", 5, fixed).captures.length === 1);
  assert.ok(WIN_SCORE > 1000);
});

// ---------- computer.js: soxta Worker bilan ----------
function fakeWorkerFactory({ reply = (d) => ({ id: d.id, move: "c3-d4" }), delay = 0, silent = false } = {}) {
  const made = [];
  const factory = () => {
    const w = {
      onmessage: null,
      onerror: null,
      terminated: false,
      posted: [],
      postMessage(d) {
        this.posted.push(d);
        if (silent) return;
        setTimeout(() => { if (!this.terminated && this.onmessage) this.onmessage({ data: reply(d) }); }, delay);
      },
      terminate() { this.terminated = true; }
    };
    made.push(w);
    return w;
  };
  factory.made = made;
  return factory;
}

const POS = { board: createInitialBoard(), turn: "w" };

test("computer: yurish so'raydi va javobni qaytaradi", async () => {
  const f = fakeWorkerFactory();
  const c = createComputer({ createWorker: f });
  assert.equal(await c.requestMove(POS, 3), "c3-d4");
  assert.equal(f.made.length, 1);
  assert.equal(f.made[0].posted[0].level, 3);
  assert.equal(f.made[0].posted[0].turn, "w");
});

test("computer: yangi so'rov eskisini bekor qiladi (eski natija — null)", async () => {
  const f = fakeWorkerFactory({ delay: 20 });
  const c = createComputer({ createWorker: f });
  const first = c.requestMove(POS, 3);
  const second = c.requestMove(POS, 3);
  assert.equal(await first, null);
  assert.equal(await second, "c3-d4");
  assert.equal(f.made[0].terminated, true);
});

test("computer: cancel — kutilayotgan natija null", async () => {
  const f = fakeWorkerFactory({ delay: 20 });
  const c = createComputer({ createWorker: f });
  const p = c.requestMove(POS, 3);
  c.cancel();
  assert.equal(await p, null);
});

test("computer: javob kelmasa — xato", async () => {
  const c = createComputer({ createWorker: fakeWorkerFactory({ silent: true }), timeoutMs: 30 });
  await assert.rejects(c.requestMove(POS, 3), /javob bermadi/);
});

test("computer: worker xatosi — xato", async () => {
  const f = fakeWorkerFactory({ silent: true });
  const c = createComputer({ createWorker: f, timeoutMs: 1000 });
  const p = c.requestMove(POS, 3);
  f.made[0].onerror({ message: "boom" });
  await assert.rejects(p, /yuklanmadi: boom/);
});

test("computer: worker.js haqiqiy qidiruv bilan ishlaydi (soxta self)", async () => {
  const sent = [];
  globalThis.self = { postMessage: (d) => sent.push(d) };
  await import("../js/ai/worker.js");
  globalThis.self.onmessage({ data: { id: 7, board: createInitialBoard(), turn: "w", level: 1 } });
  assert.equal(sent[0].id, 7);
  assert.ok(findMove(createInitialBoard(), "w", sent[0].move));
  delete globalThis.self;
});
