// Online o'yin protokoli: xona kodi va havola, xabarlarni yaratish va tekshirish, qo'l skeletini siqish,
// yurishlar ro'yxatini qayta o'ynash. Brauzerga bog'liq emas — tests/protocol.test.js.
import { initialPosition, findMove, playMove, NOTATION_RE } from "../engine.js";
import { CAMERA_ASPECT } from "../tracking.js";

// 2 — "replaced" xabari (eski sahifa uni bilmaydi).
export const PROTOCOL_VERSION = 2;
export const MAX_MESSAGE_CHARS = 16384;
// Shuncha yarim yurishga yetgan online o'yin ikkala tomonda durang bo'ladi (main.js): xabar chegarasi cheksiz emas.
export const MAX_PLIES = 1200;
export const PEER_PREFIX = "cvshashka-";
// Chalkash belgilarsiz: I, L, O, 0, 1 yo'q.
export const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;
// Qo'l nuqtalari kaft uzunligi birligida [-HAND_RANGE, HAND_RANGE] oralig'ida 0..255 ga siqiladi.
export const HAND_RANGE = 4;

const SQUARE_RE = /^[a-h][1-8]$/;
const TOKEN_RE = /^[a-z0-9]{8,32}$/;
const COLORS = ["w", "b"];

function cryptoRandom() {
  const c = globalThis.crypto;
  if (c && c.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  return Math.random();
}

export function makeRoomCode(random = cryptoRandom) {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_ALPHABET[Math.floor(random() * ROOM_ALPHABET.length)];
  }
  return code;
}

// Qayta ulanishda o'sha mehmonni tanish uchun tasodifiy belgi.
export function makeToken(random = cryptoRandom) {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  let token = "";
  for (let i = 0; i < 16; i += 1) token += abc[Math.floor(random() * abc.length)];
  return token;
}

// Foydalanuvchi kiritgan kod: kichik harf, bo'sh joy va chiziqcha kechiriladi. Yaroqsiz bo'lsa — null.
export function normalizeRoomCode(text) {
  const code = String(text == null ? "" : text).toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== ROOM_CODE_LENGTH) return null;
  return [...code].every((ch) => ROOM_ALPHABET.includes(ch)) ? code : null;
}

export function peerIdFor(code) {
  return PEER_PREFIX + code;
}

export function inviteUrl(href, code) {
  const url = new URL(href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("join", code);
  return url.toString();
}

export function readJoinCode(search) {
  return normalizeRoomCode(new URLSearchParams(search || "").get("join"));
}

// ---------- Xabarlar ----------
const base = (t) => ({ v: PROTOCOL_VERSION, t });

export const msg = {
  hello: (token) => ({ ...base("hello"), app: "cvshashka", token }),
  start: (hostColor, game, moves, resigned = null) => ({ ...base("start"), hostColor, game, moves: moves.slice(), resigned }),
  move: (mv, ply) => ({ ...base("move"), mv, ply }),
  hand: (x, y, lm, g) => ({ ...base("hand"), x, y, lm, g }),
  noHand: () => ({ ...base("hand"), x: null, y: null, lm: null, g: null }),
  resign: () => base("resign"),
  rematch: () => base("rematch"),
  sync: (moves) => ({ ...base("sync"), moves: moves ? moves.slice() : null }),
  full: () => base("full"),
  replaced: () => base("replaced"),
  ping: (ts) => ({ ...base("ping"), ts }),
  pong: (ts) => ({ ...base("pong"), ts })
};

export function encode(message) {
  return JSON.stringify(message);
}

const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const isUnit = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
const isMoveList = (a) => Array.isArray(a) && a.length <= MAX_PLIES && a.every((m) => typeof m === "string" && NOTATION_RE.test(m));
const isPackedHand = (a) => Array.isArray(a) && a.length === 42 && a.every((n) => isInt(n, 0, 255));

// Har tur uchun: maydonlarni tekshiradi va toza nusxa qaytaradi (ortiqcha maydonlar tashlanadi), yaroqsiz bo'lsa — null.
const READERS = {
  hello: (o) => (o.app === "cvshashka" && typeof o.token === "string" && TOKEN_RE.test(o.token) ? msg.hello(o.token) : null),
  start: (o) => (COLORS.includes(o.hostColor) && isInt(o.game, 1, 9999) && isMoveList(o.moves)
    && (o.resigned === null || o.resigned === undefined || COLORS.includes(o.resigned))
    ? msg.start(o.hostColor, o.game, o.moves, o.resigned || null) : null),
  move: (o) => (typeof o.mv === "string" && NOTATION_RE.test(o.mv) && isInt(o.ply, 1, MAX_PLIES) ? msg.move(o.mv, o.ply) : null),
  hand: (o) => {
    if (o.x === null && o.y === null) return msg.noHand();
    if (!isUnit(o.x) || !isUnit(o.y)) return null;
    if (o.lm !== null && !isPackedHand(o.lm)) return null;
    if (o.g !== null && !(typeof o.g === "string" && SQUARE_RE.test(o.g))) return null;
    return msg.hand(o.x, o.y, o.lm === null ? null : o.lm.slice(), o.g);
  },
  resign: () => msg.resign(),
  rematch: () => msg.rematch(),
  sync: (o) => (o.moves === null ? msg.sync(null) : (isMoveList(o.moves) ? msg.sync(o.moves) : null)),
  full: () => msg.full(),
  replaced: () => msg.replaced(),
  ping: (o) => (typeof o.ts === "number" && Number.isFinite(o.ts) ? msg.ping(o.ts) : null),
  pong: (o) => (typeof o.ts === "number" && Number.isFinite(o.ts) ? msg.pong(o.ts) : null)
};

// Kelgan har bir xabar ishonchsiz: { ok: true, msg } yoki { ok: false, reason: "size" | "json" | "shape" | "version" | "type" }.
export function decode(raw) {
  if (typeof raw !== "string" || raw.length > MAX_MESSAGE_CHARS) return { ok: false, reason: "size" };
  let o;
  try {
    o = JSON.parse(raw);
  } catch (_) {
    return { ok: false, reason: "json" };
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, reason: "shape" };
  if (o.v !== PROTOCOL_VERSION) return { ok: false, reason: "version" };
  const read = Object.prototype.hasOwnProperty.call(READERS, o.t) ? READERS[o.t] : null;
  if (!read) return { ok: false, reason: "type" };
  const clean = read(o);
  return clean ? { ok: true, msg: clean } : { ok: false, reason: "shape" };
}

// ---------- Qo'l skeleti ----------
// Kamera nuqtalari (0..1, ko'zgulanmagan kadr) -> 42 ta 0..255 son. Nuqtalar chimchish markaziga nisbatan,
// kaft uzunligi birligida va o'yinchining o'z ekranidagidek (ko'zgulangan) yoziladi.
export function packHand(lm) {
  const palm = Math.hypot((lm[0].x - lm[9].x) * CAMERA_ASPECT, lm[0].y - lm[9].y);
  if (!(palm > 1e-6)) return null;
  const ox = (lm[4].x + lm[8].x) / 2;
  const oy = (lm[4].y + lm[8].y) / 2;
  const q = (r) => Math.round(((Math.max(-HAND_RANGE, Math.min(HAND_RANGE, r)) + HAND_RANGE) / (2 * HAND_RANGE)) * 255);
  const out = [];
  lm.forEach((p) => {
    out.push(q((-(p.x - ox) * CAMERA_ASPECT) / palm), q((p.y - oy) / palm));
  });
  return out;
}

// 42 son -> 21 nuqta (kaft birligida). Natija handShadow.poseToBoard ga to'g'ridan-to'g'ri beriladi.
export function unpackHand(packed) {
  const r = (n) => (n / 255) * 2 * HAND_RANGE - HAND_RANGE;
  const pts = [];
  for (let i = 0; i < 42; i += 2) pts.push({ x: r(packed[i]), y: r(packed[i + 1]) });
  return pts;
}

// Taxtadagi nuqta (0..1): ko'rsatish koordinatasi <-> oq tomondan koordinata. O'z-o'ziga teskari.
export function orientPoint(x, y, orientation) {
  return orientation === "b" ? { x: 1 - x, y: 1 - y } : { x, y };
}

// ---------- Pozitsiya ----------
export { initialPosition };

// Pozitsiyaga bitta yurish yozuvini qo'llaydi; noqonuniy bo'lsa — null.
export function applyNotation(pos, notation) {
  const move = findMove(pos.board, pos.turn, notation);
  return move ? playMove(pos, move) : null;
}

export function replayMoves(moves) {
  let pos = initialPosition();
  for (const n of moves) {
    pos = applyNotation(pos, n);
    if (!pos) return null;
  }
  return pos;
}

// ply-yurishni qaysi rang qiladi (1 — oqning birinchi yurishi).
export function moverOf(ply) {
  return ply % 2 === 1 ? "w" : "b";
}

// Do'stdan kelgan yurish: { action: "apply", move } | { action: "duplicate" } | { action: "sync" }.
// pos — joriy holat ({ board, turn, moves, ... }), myColor — shu o'yinchining rangi.
export function checkIncomingMove(pos, message, myColor) {
  const { mv, ply } = message;
  if (ply <= pos.moves.length && pos.moves[ply - 1] === mv) return { action: "duplicate" };
  if (pos.turn === myColor || ply !== pos.moves.length + 1) return { action: "sync" };
  const move = findMove(pos.board, pos.turn, mv);
  return move ? { action: "apply", move } : { action: "sync" };
}

// Qayta ulanganda: o'zimizdagi ro'yxat do'stnikidan aynan bitta o'z yurishimiz bilan uzun bo'lsa,
// o'sha yurish yetib bormagan — uni qayta yuborish kerak. Aks holda do'stning ro'yxati to'g'ri.
export function reconcile(localMoves, remoteMoves, myColor) {
  const extra = localMoves.length === remoteMoves.length + 1
    && remoteMoves.every((m, i) => m === localMoves[i])
    && moverOf(localMoves.length) === myColor;
  return { resend: extra ? localMoves[localMoves.length - 1] : null };
}
