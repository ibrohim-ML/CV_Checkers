// main.js ni Node'da ishga tushirish uchun minimal "brauzer": DOM elementlari, soat va requestAnimationFrame.
// Haqiqiy chizish tekshirilmaydi — faqat o'yin mantig'i va qo'l kuzatuvi.

function makeElement() {
  const ctx = new Proxy({}, {
    get: (obj, key) => (key in obj ? obj[key] : () => {}),
    set: (obj, key, value) => { obj[key] = value; return true; }
  });
  const classes = new Map();   // aytilmagan sinf "bor" deb hisoblanadi (masalan, yashirin panel)
  const el = {
    children: [],
    listeners: {},
    style: {},
    dataset: {},
    textContent: "",
    width: 320,
    height: 480,
    classList: {
      add(c) { classes.set(c, true); },
      remove(c) { classes.set(c, false); },
      toggle(c, on = !this.contains(c)) { classes.set(c, Boolean(on)); },
      contains(c) { return classes.has(c) ? classes.get(c) : true; }
    },
    set innerHTML(_v) { el.children = []; },
    appendChild(child) { el.children.push(child); return child; },
    addEventListener(type, cb) { (el.listeners[type] ||= []).push(cb); },
    click() { (el.listeners.click || []).forEach((cb) => cb({ target: el })); },
    setAttribute() {},
    removeAttribute() {},
    focus() {},
    hasAttribute() { return false; },
    querySelector() { return makeElement(); },
    querySelectorAll() { return []; },
    getContext() { return ctx; },
    getBoundingClientRect() { return { width: BOARD_PX }; }
  };
  return el;
}

// id bo'yicha olingan elementlar: test ularning matni, hidden holati va bosilishini tekshiradi.
const byId = new Map();
export function element(id) {
  if (!byId.has(id)) byId.set(id, makeElement());
  return byId.get(id);
}

export const BOARD_PX = 800;
export const clock = { now: 1000 };

export async function loadGame() {
  globalThis.window = { devicePixelRatio: 1, isSecureContext: true };
  globalThis.document = {
    getElementById: element,
    createElement: makeElement,
    createDocumentFragment: makeElement,
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    body: makeElement()
  };
  Object.defineProperty(globalThis, "performance", { value: { now: () => clock.now }, configurable: true, writable: true });
  globalThis.requestAnimationFrame = () => {};
  const mod = await import("../../js/main.js");
  return mod.__test;
}

// Soxta qo'l: bosh (4) va ko'rsatkich (8) barmoq uchlari (cx, cy) atrofida gap masofada,
// kaft uzunligi (0 -> 9) 0.2. Chimchish nisbati = gap / 0.2.
export function hand(cx, cy, gap) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy + 0.1, z: 0 }));
  lm[0] = { x: cx, y: cy + 0.25, z: 0 };
  lm[9] = { x: cx, y: cy + 0.05, z: 0 };
  lm[4] = { x: cx - gap / 2 / (640 / 480), y: cy, z: 0 };
  lm[8] = { x: cx + gap / 2 / (640 / 480), y: cy, z: 0 };
  return lm;
}

export const OPEN = 0.12;   // nisbat 0.6 — qo'l ochiq
export const CLOSED = 0.02; // nisbat 0.1 — chimchilangan
