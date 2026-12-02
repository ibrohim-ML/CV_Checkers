import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createInitialBoard, generateMoves, moveNotation, boardFromRows, applyMove, findMove, countPieces,
  initialPosition, playMove, evaluatePosition, replayNotations, parseSquare, squareName, hasCapture,
  positionKey, NOTATION_RE, QUIET_KING_PLY_LIMIT
} from "../js/engine.js";

const notes = (rows, color) => generateMoves(boardFromRows(rows), color).map(moveNotation).sort();
const EMPTY = "........";

test("boshlang'ich holat: 12 tadan dona, faqat qora kataklarda, oqning 7 ta yurishi", () => {
  const b = createInitialBoard();
  assert.equal(countPieces(b, "w"), 12);
  assert.equal(countPieces(b, "b"), 12);
  b.forEach((row, r) => row.forEach((p, c) => { if (p) assert.equal((r + c) % 2, 1); }));
  assert.deepEqual(generateMoves(b, "w").map(moveNotation).sort(),
    ["a3-b4", "c3-b4", "c3-d4", "e3-d4", "e3-f4", "g3-f4", "g3-h4"]);
  assert.equal(b[7][0], "wM"); // a1 — oq dona, qora katak
});

test("katak nomlari", () => {
  assert.deepEqual(parseSquare("a1"), { row: 7, col: 0 });
  assert.deepEqual(parseSquare("h8"), { row: 0, col: 7 });
  assert.equal(squareName({ row: 4, col: 3 }), "d4");
  assert.equal(parseSquare("i9"), null);
});

test("oddiy dona orqaga ham uradi", () => {
  assert.deepEqual(notes([EMPTY, EMPTY, EMPTY, EMPTY, "...w....", "..b.....", EMPTY, EMPTY], "w"), ["d4:b2"]);
});

test("urish majburiy: urish bo'lsa oddiy yurishlar berilmaydi", () => {
  const rows = [EMPTY, EMPTY, EMPTY, "....b...", "...w....", EMPTY, EMPTY, "w......."];
  assert.deepEqual(notes(rows, "w"), ["d4:f6"]);
  assert.equal(hasCapture(boardFromRows(rows), "w"), true);
  assert.equal(hasCapture(createInitialBoard(), "w"), false);
});

test("ketma-ket urish oxirigacha davom etadi", () => {
  // a1 b2 ni, keyin d4 ni uradi.
  const rows = [EMPTY, EMPTY, EMPTY, EMPTY, "...b....", EMPTY, ".b......", "w......."];
  assert.deepEqual(notes(rows, "w"), ["a1:c3:e5"]);
  const move = generateMoves(boardFromRows(rows), "w")[0];
  const after = applyMove(boardFromRows(rows), move);
  assert.equal(countPieces(after, "b"), 0);
  assert.equal(after[3][4], "wM");
});

test("bir nechta urish bo'lsa — istalganini tanlash mumkin (eng ko'pi shart emas)", () => {
  const rows = [EMPTY, EMPTY, EMPTY, "...b....", EMPTY, ".b.b....", "..w.....", EMPTY];
  assert.deepEqual(notes(rows, "w"), ["c2:a4", "c2:e4:c6"]);
});

test("damka uzoqqa yuradi va urgandan keyin istalgan bo'sh katakka tushadi", () => {
  const rows = [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, ".b......", "W......."];
  assert.deepEqual(notes(rows, "w"), ["a1:c3", "a1:d4", "a1:e5", "a1:f6", "a1:g7", "a1:h8"]);
  const quiet = [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "W......."];
  assert.equal(notes(quiet, "w").length, 7);
});

test("damka: urishni davom ettirish mumkin bo'lsa, faqat o'sha kataklarga tushadi", () => {
  // a1 b2 ni uradi; c3, d4, e5 dan f6 ni urib bo'ladi, f6 ning o'zidan esa yo'q.
  const rows = [EMPTY, EMPTY, ".....b..", EMPTY, EMPTY, EMPTY, ".b......", "W......."];
  const list = notes(rows, "w");
  assert.ok(list.every((n) => n.split(":").length === 3), list.join(" "));
  assert.ok(!list.some((n) => n.startsWith("a1:f6")));
});

test("turk zarbasi: urilgan dona yo'lni to'sadi va qayta urilmaydi", () => {
  const rows = [EMPTY, EMPTY, EMPTY, EMPTY, ".....b..", "..b.....", "...b.b..", "W......."];
  const list = notes(rows, "w");
  assert.deepEqual(list, ["a1:d4:g1", "a1:e5:g3:e1"]);
  // e1 dan d2 ni urish uchun c3 ga tushish kerak, lekin c3 dagi urilgan dona hali taxtada.
  const moves = generateMoves(boardFromRows(rows), "w");
  moves.forEach((m) => {
    const keys = m.captures.map(squareName);
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(!keys.includes("d2"));
  });
});

test("oxirgi qatorga yetgan dona damka bo'ladi", () => {
  const rows = [EMPTY, "..w.....", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY];
  const moves = generateMoves(boardFromRows(rows), "w");
  assert.ok(moves.every((m) => m.promotes));
  const after = applyMove(boardFromRows(rows), moves[0]);
  assert.equal(after[0][1] || after[0][3], "wK");
});

test("urish paytida damka bo'lgan dona damka bo'lib urishni davom ettiradi", () => {
  // b6 c7 ni urib d8 da damka bo'ladi, keyin e7 ni uzoqdan uradi.
  const rows = [EMPTY, "..b.b...", ".w......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY];
  assert.deepEqual(notes(rows, "w"), ["b6:d8:f6", "b6:d8:g5", "b6:d8:h4"]);
  const m = generateMoves(boardFromRows(rows), "w")[0];
  assert.equal(m.promotes, true);
  assert.equal(m.captures.length, 2);
});

test("qora ham to'g'ri yo'nalishda yuradi va 1-qatorda damka bo'ladi", () => {
  const rows = [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "...b....", EMPTY];
  const moves = generateMoves(boardFromRows(rows), "b");
  assert.deepEqual(moves.map(moveNotation).sort(), ["d2-c1", "d2-e1"]);
  assert.ok(moves.every((m) => m.promotes));
});

test("yozuv va findMove", () => {
  const b = createInitialBoard();
  assert.ok(findMove(b, "w", "c3-d4"));
  assert.equal(findMove(b, "w", "c3-c4"), null);
  assert.equal(findMove(b, "b", "c3-d4"), null);
  assert.equal(findMove(b, "w", "garbage"), null);
  assert.ok(NOTATION_RE.test("a1:c3:e5"));
  assert.ok(!NOTATION_RE.test("a1-c3-e5"));
  assert.ok(!NOTATION_RE.test("a1:c3-e5"));
});

test("yurolmagan tomon yutqazadi", () => {
  // b1 ning oldi a2 va c2 bilan to'silgan, c2 ni urib bo'lmaydi (d3 band), a2 ning orqasi — taxta tashqarisi.
  const pos = initialPosition(boardFromRows([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "...b....", "b.b.....", ".w......"]), "w");
  const res = evaluatePosition(pos);
  assert.equal(res.status, "win");
  assert.equal(res.winner, "b");
  assert.equal(res.reason, "blocked");
  const none = evaluatePosition(initialPosition(boardFromRows([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, ".b......"]), "w"));
  assert.equal(none.reason, "no-pieces");
  assert.equal(none.winner, "b");
});

test("uch marta takrorlangan pozitsiya — durang", () => {
  let pos = initialPosition(boardFromRows([".B......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "......W."]), "w");
  const cycle = ["g1-h2", "b8-a7", "h2-g1", "a7-b8"];
  for (let i = 0; i < 2; i += 1) {
    cycle.forEach((n) => {
      pos = playMove(pos, findMove(pos.board, pos.turn, n));
    });
  }
  assert.equal(pos.history[positionKey(pos.board, pos.turn)], 3);
  const res = evaluatePosition(pos);
  assert.equal(res.status, "draw");
  assert.equal(res.reason, "repetition");
});

test("15 yurish faqat damkalar bilan, urishsiz — durang; oddiy dona yurishi hisobni nolga tushiradi", () => {
  let pos = initialPosition(boardFromRows([".B......", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "......w.", "W......."]), "w");
  pos = playMove(pos, findMove(pos.board, "w", "a1-b2"));
  assert.equal(pos.quietKingPlies, 1);
  pos = playMove(pos, findMove(pos.board, "b", "b8-a7"));
  assert.equal(pos.quietKingPlies, 2);
  pos = playMove(pos, findMove(pos.board, "w", "g2-h3"));
  assert.equal(pos.quietKingPlies, 0);
  const forced = { ...pos, quietKingPlies: QUIET_KING_PLY_LIMIT };
  assert.equal(evaluatePosition(forced).reason, "kings");
});

test("yurishlar ro'yxatini qayta o'ynash", () => {
  const pos = replayNotations(["c3-d4", "f6-g5", "g3-h4"]);
  assert.equal(pos.turn, "b");
  assert.equal(pos.moves.length, 3);
  assert.equal(replayNotations(["c3-d4", "c3-d4"]), null);
});
