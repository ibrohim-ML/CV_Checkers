// main.js ni Node'da ishga tushirish uchun minimal "brauzer": DOM elementlari, soat va requestAnimationFrame.
// Haqiqiy chizish tekshirilmaydi — faqat o'yin mantig'i va qo'l kuzatuvi.

function makeElement() {
  const ctx = new Proxy({}, {
    get: (obj, key) => (key in obj ? obj[key] : () => {}),
    set: (obj, key, value) => { obj[key] = value; return true; }
  });
  return {
    style: {},
    dataset: {},
    textContent: "",
    width: 320,
    height: 480,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return true; } },
    set innerHTML(_v) {},
    appendChild() {},
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    focus() {},
    hasAttribute() { return false; },
    querySelector() { return makeElement(); },
    querySelectorAll() { return []; },
    getContext() { return ctx; },
    getBoundingClientRect() { return { width: BOARD_PX }; }
  };
}

export const BOARD_PX = 800;
export const clock = { now: 1000 };

export async function loadGame() {
  globalThis.window = { devicePixelRatio: 1, isSecureContext: true };
  globalThis.document = {
    getElementById: makeElement,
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
