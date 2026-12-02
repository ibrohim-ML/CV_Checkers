// Kompyuter raqib: alfa-beta qidiruvi (negamax), iterativ chuqurlashtirish va majburiy urishlarni
// oxirigacha ko'rish. Brauzerga bog'liq emas — Web Worker (worker.js) ichida ham, Node testlarida ham ishlaydi.
import { generateMoves, applyMove, pieceColor, isKing, oppositeColor, lastSquare } from "../engine.js";

// depth — eng katta chuqurlik (yarim yurish), timeMs — o'ylash vaqti chegarasi,
// noise — har bir yurish bahosiga qo'shiladigan tasodifiy son (past darajada xato qiladi),
// blunder — butunlay tasodifiy yurish qilish ehtimoli.
export const LEVELS = {
  1: { depth: 1, timeMs: 150, noise: 120, blunder: 0.35 },
  2: { depth: 2, timeMs: 300, noise: 45, blunder: 0.1 },
  3: { depth: 4, timeMs: 600, noise: 14, blunder: 0 },
  4: { depth: 7, timeMs: 1000, noise: 3, blunder: 0 },
  5: { depth: 16, timeMs: 1700, noise: 0, blunder: 0 }
};

export function clampLevel(level) {
  const n = Math.round(Number(level));
  if (!Number.isFinite(n)) return 2;
  return Math.min(5, Math.max(1, n));
}

export const WIN_SCORE = 100000;
const MAN = 100;
const KING = 290;
const MAX_CAPTURE_EXTENSION = 10;

class SearchTimeout extends Error {}

// Pozitsiya bahosi `color` nuqtai nazaridan (musbat — `color` uchun yaxshi).
export function evaluate(board, color) {
  let score = 0;
  let pieces = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (!p) continue;
      pieces += 1;
      const white = pieceColor(p) === "w";
      let v;
      if (isKing(p)) {
        v = KING;
        if (r + c === 7) v += 12;           // katta yo'l (a1-h8): damka uchun eng kuchli diagonal
        if (r === c + 1 || r + 1 === c) v += 4; // "ikki karra" yo'llar
      } else {
        const advance = white ? 7 - r : r;   // necha qator oldinga yurgan
        v = MAN + advance * 4 + (advance === 6 ? 10 : 0);
        if (advance === 0) v += 6;           // orqa qatorni qo'riqlash: raqib damka ololmaydi
        if (r >= 3 && r <= 4 && c >= 2 && c <= 5) v += 6; // markaz
        if (c === 0 || c === 7) v -= 3;      // chetdagi dona kamroq harakatchan
      }
      score += white ? v : -v;
    }
  }
  // Donalar kam qolganda damka yanada qimmatli — farq oshiriladi (yutayotgan tomon almashuvni xohlaydi).
  if (pieces <= 8) score = Math.round(score * 1.15);
  return color === "w" ? score : -score;
}

// Bir xil natijali yurishlar (damka bir chiziqda turli kataklarga tushib, keyin bir xil uradi) bittaga qisqartiriladi.
function uniqueMoves(moves) {
  if (moves.length < 2 || moves[0].captures.length === 0) return moves;
  const seen = new Set();
  return moves.filter((m) => {
    const to = lastSquare(m);
    const key = m.from.row * 8 + m.from.col + ">" + (to.row * 8 + to.col) + ":"
      + m.captures.map((c) => c.row * 8 + c.col).sort((a, b) => a - b).join(",");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function orderMoves(moves) {
  return moves.slice().sort((a, b) => (b.captures.length - a.captures.length) || ((b.promotes ? 1 : 0) - (a.promotes ? 1 : 0)));
}

function negamax(board, color, depth, alpha, beta, ply, ext, ctx) {
  ctx.nodes += 1;
  if ((ctx.nodes & 1023) === 0 && ctx.now() > ctx.deadline) throw new SearchTimeout();

  const moves = generateMoves(board, color);
  if (moves.length === 0) return -WIN_SCORE + ply;
  const forced = moves[0].captures.length > 0;
  if (depth <= 0 && !(forced && ext < MAX_CAPTURE_EXTENSION)) return evaluate(board, color);

  const nextDepth = depth <= 0 ? 0 : depth - 1;
  const nextExt = depth <= 0 ? ext + 1 : ext;
  let best = -Infinity;
  for (const m of orderMoves(uniqueMoves(moves))) {
    const score = -negamax(applyMove(board, m), oppositeColor(color), nextDepth, -beta, -alpha, ply + 1, nextExt, ctx);
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

// Ildizdagi har bir yurish bahosi (shu chuqurlikda). Vaqt tugasa — SearchTimeout.
function scoreRoot(board, color, moves, depth, ctx) {
  return moves.map((m) => ({
    move: m,
    score: -negamax(applyMove(board, m), oppositeColor(color), depth - 1, -WIN_SCORE - 1, WIN_SCORE + 1, 1, 0, ctx)
  }));
}

// Kompyuter yurishini tanlaydi. now/random — testlar uchun almashtiriladi.
export function chooseMove(board, color, level, { now = () => Date.now(), random = Math.random } = {}) {
  const opts = LEVELS[clampLevel(level)];
  const moves = orderMoves(uniqueMoves(generateMoves(board, color)));
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];
  if (opts.blunder > 0 && random() < opts.blunder) return moves[Math.floor(random() * moves.length)];

  const ctx = { nodes: 0, now, deadline: now() + opts.timeMs };
  let scored = null;
  for (let depth = 1; depth <= opts.depth; depth += 1) {
    try {
      scored = scoreRoot(board, color, moves, depth, ctx);
    } catch (err) {
      if (!(err instanceof SearchTimeout)) throw err;
      break;
    }
    // Keyingi chuqurlikda avval eng yaxshilar ko'riladi.
    const order = scored.slice().sort((a, b) => b.score - a.score);
    moves.splice(0, moves.length, ...order.map((s) => s.move));
    if (order[0].score > WIN_SCORE / 2) break; // yutuq topildi
  }
  if (!scored) scored = moves.map((m) => ({ move: m, score: 0 }));

  let best = null;
  let bestScore = -Infinity;
  scored.forEach(({ move, score }) => {
    const s = score + (opts.noise > 0 ? (random() * 2 - 1) * opts.noise : 0);
    if (s > bestScore) {
      bestScore = s;
      best = move;
    }
  });
  return best;
}
