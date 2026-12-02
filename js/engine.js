// Shashka qoidalari (rus shashkasi — O'zbekistonda o'ynaladigan variant). Brauzerga bog'liq emas,
// shuning uchun Node'da test qilinadi (tests/engine.test.js) va kompyuter raqibi (Web Worker) ham ishlatadi.
//
// Qoidalar:
// - 8x8 taxta, har tomonda 12 ta dona, faqat qora kataklarda; birinchi bo'lib oq yuradi.
// - Oddiy dona oldinga bir katak yuradi, urish esa oldinga ham, orqaga ham.
// - Urish majburiy. Bir nechta urish bo'lsa — istalganini tanlash mumkin (eng ko'pini emas),
//   lekin boshlangan urishni oxirigacha davom ettirish shart.
// - Damka (dama) diagonal bo'yicha istalgan masofaga yuradi va uzoqdan uradi. Urgandan keyin
//   orqadagi istalgan bo'sh katakka tushadi; lekin qaysidir katakdan urishni davom ettirish mumkin
//   bo'lsa — faqat o'shalarga.
// - "Turk zarbasi": urilgan donalar yurish tugagandan keyin olinadi, shuning uchun bitta donani
//   ikki marta urib bo'lmaydi va urilgan dona yo'lni to'sadi.
// - Urish paytida oxirgi qatorga yetgan dona shu zahoti damkaga aylanadi va damka bo'lib urishni davom ettiradi.
// - Yurolmaydigan (yoki donasi qolmagan) tomon yutqazadi.
// - Durang: bir pozitsiya uch marta takrorlansa yoki 15 yurish (30 yarim yurish) davomida
//   faqat damkalar yursa va hech narsa urilmasa.
//
// Donalar: "wM" / "bM" — oddiy dona, "wK" / "bK" — damka. board[0] — 8-qator (qora tomoni), board[7] — 1-qator.

export const FILES = "abcdefgh";
export const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
export const REPETITION_LIMIT = 3;
export const QUIET_KING_PLY_LIMIT = 30;

export function createEmptyBoard() {
  return Array.from({ length: 8 }, () => Array(8).fill(null));
}

export function createInitialBoard() {
  const board = createEmptyBoard();
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if (!isDarkSquare(row, col)) continue;
      if (row < 3) board[row][col] = "bM";
      else if (row > 4) board[row][col] = "wM";
    }
  }
  return board;
}

export function cloneBoard(board) {
  return board.map((r) => r.slice());
}

export function inBounds(row, col) {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

export function isDarkSquare(row, col) {
  return (row + col) % 2 === 1;
}

export function pieceColor(piece) {
  return piece ? piece[0] : null;
}

export function isKing(piece) {
  return Boolean(piece) && piece[1] === "K";
}

export function oppositeColor(color) {
  return color === "w" ? "b" : "w";
}

// Shu rangdagi oddiy dona qaysi qatorga yetsa damka bo'ladi.
export function promotionRow(color) {
  return color === "w" ? 0 : 7;
}

export function squareName(sq) {
  return FILES[sq.col] + String(8 - sq.row);
}

export function parseSquare(name) {
  const m = /^([a-h])([1-8])$/.exec(String(name || ""));
  if (!m) return null;
  return { row: 8 - Number(m[2]), col: FILES.indexOf(m[1]) };
}

export function countPieces(board, color) {
  let n = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (pieceColor(board[r][c]) === color) n += 1;
    }
  }
  return n;
}

const sqKey = (row, col) => row * 8 + col;

// ---------- Yurishlarni hosil qilish ----------

// Yurish: { from, path: [tushgan kataklar...], captures: [urilgan donalar...], piece, promotes }.
// Oddiy yurishda path bitta katak, captures bo'sh.
function simpleMovesFrom(board, row, col, out) {
  const piece = board[row][col];
  const color = pieceColor(piece);
  if (isKing(piece)) {
    DIAGONALS.forEach(([dr, dc]) => {
      let r = row + dr;
      let c = col + dc;
      while (inBounds(r, c) && board[r][c] === null) {
        out.push({ from: { row, col }, path: [{ row: r, col: c }], captures: [], piece, promotes: false });
        r += dr;
        c += dc;
      }
    });
    return;
  }
  const dr = color === "w" ? -1 : 1;
  [-1, 1].forEach((dc) => {
    const r = row + dr;
    const c = col + dc;
    if (inBounds(r, c) && board[r][c] === null) {
      out.push({ from: { row, col }, path: [{ row: r, col: c }], captures: [], piece, promotes: r === promotionRow(color) });
    }
  });
}

// Bir yo'nalishdagi urish: { cap, lands } yoki null. captured — shu yurishda allaqachon urilgan donalar
// (ular taxtada qoladi, yo'lni to'sadi va qayta urilmaydi).
function jumpInDirection(board, row, col, dr, dc, king, color, captured) {
  let r = row + dr;
  let c = col + dc;
  if (king) {
    while (inBounds(r, c) && board[r][c] === null) {
      r += dr;
      c += dc;
    }
  }
  if (!inBounds(r, c)) return null;
  const target = board[r][c];
  if (!target || pieceColor(target) === color || captured.has(sqKey(r, c))) return null;
  const cap = { row: r, col: c };
  const lands = [];
  r += dr;
  c += dc;
  while (inBounds(r, c) && board[r][c] === null) {
    lands.push({ row: r, col: c });
    if (!king) break;
    r += dr;
    c += dc;
  }
  return lands.length > 0 ? { cap, lands } : null;
}

function canCapture(board, row, col, king, color, captured) {
  return DIAGONALS.some(([dr, dc]) => jumpInDirection(board, row, col, dr, dc, king, color, captured) !== null);
}

function captureMovesFrom(board, row, col, out) {
  const piece = board[row][col];
  const color = pieceColor(piece);
  const startKing = isKing(piece);
  const captured = new Set();
  const path = [];
  const caps = [];
  // Yuruvchi dona o'z katagini bo'shatadi (damka aylanib o'sha katak orqali o'tishi mumkin).
  board[row][col] = null;

  const dfs = (r, c, king) => {
    let extended = false;
    DIAGONALS.forEach(([dr, dc]) => {
      const jump = jumpInDirection(board, r, c, dr, dc, king, color, captured);
      if (!jump) return;
      const key = sqKey(jump.cap.row, jump.cap.col);
      captured.add(key);
      caps.push(jump.cap);
      const options = jump.lands.map((l) => ({ l, king: king || l.row === promotionRow(color) }));
      const continuing = options.filter((o) => canCapture(board, o.l.row, o.l.col, o.king, color, captured));
      (continuing.length > 0 ? continuing : options).forEach((o) => {
        extended = true;
        path.push(o.l);
        dfs(o.l.row, o.l.col, o.king);
        path.pop();
      });
      caps.pop();
      captured.delete(key);
    });
    if (!extended && path.length > 0) {
      out.push({
        from: { row, col },
        path: path.slice(),
        captures: caps.slice(),
        piece,
        promotes: !startKing && king
      });
    }
  };
  dfs(row, col, startKing);
  board[row][col] = piece;
}

// Shu rangning barcha qonuniy yurishlari. Urish bo'lsa — faqat urishlar.
export function generateMoves(board, color) {
  const captures = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (pieceColor(board[r][c]) === color) captureMovesFrom(board, r, c, captures);
    }
  }
  if (captures.length > 0) return captures;
  const simple = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (pieceColor(board[r][c]) === color) simpleMovesFrom(board, r, c, simple);
    }
  }
  return simple;
}

export function hasCapture(board, color) {
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (pieceColor(p) !== color) continue;
      board[r][c] = null;
      const can = canCapture(board, r, c, isKing(p), color, new Set());
      board[r][c] = p;
      if (can) return true;
    }
  }
  return false;
}

export function lastSquare(move) {
  return move.path[move.path.length - 1];
}

export function applyMove(board, move) {
  const next = cloneBoard(board);
  next[move.from.row][move.from.col] = null;
  move.captures.forEach((c) => { next[c.row][c.col] = null; });
  const to = lastSquare(move);
  next[to.row][to.col] = move.promotes ? pieceColor(move.piece) + "K" : move.piece;
  return next;
}

// ---------- Yozuv: "c3-d4" (oddiy), "c3:e5:g3" (urish) ----------

export function moveNotation(move) {
  const sep = move.captures.length > 0 ? ":" : "-";
  return [move.from, ...move.path].map(squareName).join(sep);
}

export const NOTATION_RE = /^[a-h][1-8](?:-[a-h][1-8]|(?::[a-h][1-8]){1,20})$/;

export function findMove(board, color, notation) {
  if (typeof notation !== "string" || !NOTATION_RE.test(notation)) return null;
  return generateMoves(board, color).find((m) => moveNotation(m) === notation) || null;
}

// ---------- Pozitsiya va o'yin natijasi ----------

export function positionKey(board, turn) {
  let s = turn;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (isDarkSquare(r, c)) s += board[r][c] ? board[r][c] : "..";
    }
  }
  return s;
}

// history — pozitsiya kaliti -> necha marta uchragani; quietKingPlies — ketma-ket "faqat damka, urishsiz" yarim yurishlar.
export function initialPosition(board = createInitialBoard(), turn = "w") {
  return {
    board,
    turn,
    moves: [],
    quietKingPlies: 0,
    history: { [positionKey(board, turn)]: 1 }
  };
}

export function playMove(pos, move) {
  const board = applyMove(pos.board, move);
  const turn = oppositeColor(pos.turn);
  const key = positionKey(board, turn);
  const quiet = isKing(move.piece) && move.captures.length === 0;
  return {
    board,
    turn,
    moves: [...pos.moves, moveNotation(move)],
    quietKingPlies: quiet ? pos.quietKingPlies + 1 : 0,
    history: { ...pos.history, [key]: (pos.history[key] || 0) + 1 }
  };
}

// { status: "ongoing" | "win" | "draw", winner, reason, moves }
// reason: "no-pieces" | "blocked" (yutqazgan tomonda dona yoki yurish yo'q), "repetition", "kings".
export function evaluatePosition(pos) {
  const moves = generateMoves(pos.board, pos.turn);
  if (moves.length === 0) {
    return {
      status: "win",
      winner: oppositeColor(pos.turn),
      reason: countPieces(pos.board, pos.turn) === 0 ? "no-pieces" : "blocked",
      moves
    };
  }
  if ((pos.history[positionKey(pos.board, pos.turn)] || 0) >= REPETITION_LIMIT) {
    return { status: "draw", winner: null, reason: "repetition", moves };
  }
  if (pos.quietKingPlies >= QUIET_KING_PLY_LIMIT) {
    return { status: "draw", winner: null, reason: "kings", moves };
  }
  return { status: "ongoing", winner: null, reason: null, moves };
}

export function replayNotations(notations, start = initialPosition()) {
  let pos = start;
  for (const n of notations) {
    const move = findMove(pos.board, pos.turn, n);
    if (!move) return null;
    pos = playMove(pos, move);
  }
  return pos;
}

// Matn ko'rinishidagi taxta (testlar uchun): 8 qator, "w"/"b" — dona, "W"/"B" — damka, "." — bo'sh.
export function boardFromRows(rows) {
  const board = createEmptyBoard();
  rows.forEach((line, r) => {
    [...line.replace(/\s+/g, "")].forEach((ch, c) => {
      if (ch === "w") board[r][c] = "wM";
      else if (ch === "b") board[r][c] = "bM";
      else if (ch === "W") board[r][c] = "wK";
      else if (ch === "B") board[r][c] = "bK";
    });
  });
  return board;
}
