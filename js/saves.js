// Tugallanmagan o'yinlar: internet uzilsa yoki sahifa qotib qolsa, partiya qolgan joyidan davom etadi.
// Faqat shu brauzerda (localStorage) turadi. Saqlash va o'chirish qoidalari shu yerda, qachon saqlash — main.js da.
import { NOTATION_RE } from "./engine.js";
import { normalizeRoomCode } from "./net/protocol.js";

// CV Chess ham shu manzilda (ibrohim-ml.github.io) turadi va xotirasi umumiy: kalit alohida bo'lishi shart.
export const SAVES_KEY = "cvshashka.games.v1";
// Oxirgi yurishdan keyin 1 hafta o'ynalmagan partiya o'chib ketadi.
export const SAVE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_SAVES = 20;
const MAX_MOVES = 12000;
const KINDS = ["self", "two", "computer", "online"];
const COLORS = ["w", "b"];

export function makeSaveId(now = Date.now(), random = Math.random) {
  return "game-" + now.toString(36) + "-" + Math.floor(random() * 36 ** 6).toString(36);
}

// Online partiyaning belgisi doim bir xil: qayta ulanganda ikkinchi nusxa paydo bo'lmaydi.
export function onlineSaveId({ code, role, game }) {
  return ["online", code, role, game].join("-");
}

const isNotation = (m) => typeof m === "string" && NOTATION_RE.test(m);
const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

function cleanOnline(o) {
  if (!o || typeof o !== "object") return null;
  if (!["host", "guest"].includes(o.role) || !COLORS.includes(o.hostColor) || !isInt(o.game, 1, 9999)) return null;
  if (typeof o.code !== "string" || normalizeRoomCode(o.code) !== o.code) return null;
  const token = typeof o.token === "string" && /^[a-z0-9]{8,32}$/.test(o.token) ? o.token : null;
  return { role: o.role, code: o.code, token, game: o.game, hostColor: o.hostColor };
}

// localStorage'ni har kim o'zgartirishi mumkin: yozuv shaklini tekshirib, toza nusxa qaytaramiz (yaroqsiz — null).
export function cleanEntry(e) {
  if (!e || typeof e !== "object" || typeof e.id !== "string" || !/^[\w-]{1,80}$/.test(e.id)) return null;
  if (!KINDS.includes(e.kind) || !COLORS.includes(e.humanColor) || !isInt(e.level, 1, 5)) return null;
  if (!Number.isFinite(e.savedAt)) return null;
  if (!Array.isArray(e.moves) || e.moves.length < 1 || e.moves.length > MAX_MOVES || !e.moves.every(isNotation)) return null;
  const online = e.kind === "online" ? cleanOnline(e.online) : null;
  if (e.kind === "online" && !online) return null;
  const entry = {
    id: e.id, kind: e.kind, moves: e.moves.slice(), humanColor: e.humanColor, level: e.level, savedAt: e.savedAt
  };
  if (online) entry.online = online;
  return entry;
}

// storage — localStorage'ni qaytaradigan funksiya (unga murojaatning o'zi ham xato berishi mumkin).
export function createSaves({ storage = () => globalThis.localStorage, now = () => Date.now() } = {}) {
  function write(entries) {
    try {
      if (entries.length) storage().setItem(SAVES_KEY, JSON.stringify(entries));
      else storage().removeItem(SAVES_KEY);
    } catch (_) {
      // Joy yo'q yoki saqlash taqiqlangan: o'yin baribir davom etadi.
    }
  }

  // Yaroqli partiyalar, yangisi birinchi. Muddati o'tgani va buzilgani shu yerning o'zida xotiradan o'chadi.
  function list() {
    let raw = null;
    let parsed = [];
    try {
      raw = storage().getItem(SAVES_KEY);
      parsed = raw ? JSON.parse(raw) : [];
    } catch (_) {
      parsed = [];
    }
    const time = now();
    const entries = (Array.isArray(parsed) ? parsed : [])
      .map(cleanEntry)
      .filter(Boolean)
      // Kompyuter soati orqaga qaytgan bo'lsa, kelajakdagi sana partiyani abadiy saqlab qolmasin.
      .map((e) => ({ ...e, savedAt: Math.min(e.savedAt, time) }))
      .filter((e) => time - e.savedAt < SAVE_TTL_MS)
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, MAX_SAVES);
    if (raw && JSON.stringify(entries) !== raw) write(entries);
    return entries;
  }

  function get(id) {
    return list().find((e) => e.id === id) || null;
  }

  // Muddat oxirgi yurishdan hisoblanadi: yurishlar o'zgarmagan bo'lsa, eski vaqt qoladi.
  function put(entry) {
    const all = list();
    const old = all.find((e) => e.id === entry.id);
    const same = old && old.moves.join() === entry.moves.join();
    const clean = cleanEntry({ ...entry, savedAt: same ? old.savedAt : now() });
    if (!clean) return null;
    write([clean, ...all.filter((e) => e.id !== entry.id)].sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_SAVES));
    return clean;
  }

  function removeWhere(pred) {
    const all = list();
    const rest = all.filter((e) => !pred(e));
    if (rest.length !== all.length) write(rest);
  }

  return { list, get, put, removeWhere, remove: (id) => removeWhere((e) => e.id === id) };
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function timeAgo(ms) {
  if (ms < MINUTE) return "hozirgina";
  if (ms < HOUR) return Math.floor(ms / MINUTE) + " daqiqa oldin";
  if (ms < DAY) return Math.floor(ms / HOUR) + " soat oldin";
  return Math.floor(ms / DAY) + " kun oldin";
}

export function saveTitle(entry) {
  if (entry.kind === "computer") return "Kompyuter · " + entry.level + "-daraja";
  if (entry.kind === "online") return "Online · do‘st bilan";
  return entry.kind === "two" ? "Ikki kishi · bir kamerada" : "Bir kishi · o‘zim";
}

// "12-yurish · navbat sizda · 2 kun oldin"
export function saveDetails(entry, now = Date.now()) {
  const turn = entry.moves.length % 2 === 0 ? "w" : "b";
  const vsOther = entry.kind === "computer" || entry.kind === "online";
  let whose = "navbat " + (turn === "w" ? "oqda" : "qorada");
  if (vsOther) whose = turn === entry.humanColor ? "navbat sizda" : "navbat raqibda";
  return [Math.floor(entry.moves.length / 2) + 1 + "-yurish", whose, timeAgo(now - entry.savedAt)].join(" · ");
}
