// Taxta ustidagi qo'l "soyasi": o'yinchi qo'li (kamera nuqtalaridan) va kompyuter qo'li (tayyor shakldan),
// hamda kompyuter qo'li harakatining vaqt jadvali. DOM'ga bog'liq emas — tests/handShadow.test.js.
import { CAMERA_ASPECT, HAND_LINKS, PALM_POINTS, landmarkDistance } from "./tracking.js";

// Kaft uzunligi (bilak -> o'rta barmoq asosi) taxtada shuncha katakka teng chiziladi.
const PALM_CELLS = 1.15;

export const HAND_STYLES = {
  w: { palm: "rgba(255, 255, 255, 0.3)", outline: "rgba(0, 0, 0, 0.3)", line: "rgba(255, 255, 255, 0.8)" },
  b: { palm: "rgba(20, 20, 20, 0.28)", outline: "rgba(255, 255, 255, 0.35)", line: "rgba(25, 25, 25, 0.75)" },
  robot: { palm: "rgba(120, 150, 180, 0.32)", outline: "rgba(20, 35, 55, 0.45)", line: "rgba(205, 222, 240, 0.9)" },
  friend: { palm: "rgba(217, 154, 62, 0.3)", outline: "rgba(60, 30, 10, 0.4)", line: "rgba(245, 210, 150, 0.9)" }
};

// Kamera nuqtalari (0..1, ko'zgulanmagan kadr) -> taxtadagi piksellar. Barmoq uchlari o'rtasi (cx, cy) ga tushadi.
export function cameraHandPoints(lm, cx, cy, cell) {
  const palm = landmarkDistance(lm[0], lm[9]);
  if (palm < 1e-6) return null;
  const scale = (cell * PALM_CELLS) / palm;
  const ox = (lm[4].x + lm[8].x) / 2;
  const oy = (lm[4].y + lm[8].y) / 2;
  return lm.map((p) => ({
    x: cx - (p.x - ox) * CAMERA_ASPECT * scale,
    y: cy + (p.y - oy) * scale
  }));
}

// Kaft — yarim shaffof dog', barmoqlar — avval kontur, keyin asosiy chiziq.
export function paintHand(ctx, pts, cell, style) {
  ctx.beginPath();
  PALM_POINTS.forEach((i, k) => (k === 0 ? ctx.moveTo(pts[i].x, pts[i].y) : ctx.lineTo(pts[i].x, pts[i].y)));
  ctx.closePath();
  ctx.fillStyle = style.palm;
  ctx.fill();

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  [[cell * 0.15, style.outline], [cell * 0.1, style.line]].forEach(([width, color]) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    HAND_LINKS.forEach(([a, b]) => {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    });
    ctx.stroke();
  });
}

// Kompyuter qo'li: bosh sahifadagi ko'rsatma rasmidagi chimchishga tayyor qo'l (800x600 kadr pikseli).
const BASE_POSE = [
  [430, 560], [372, 522], [330, 476], [306, 428], [300, 382],
  [392, 402], [372, 338], [350, 306], [326, 352],
  [442, 388], [450, 306], [455, 254], [460, 208],
  [490, 398], [504, 326], [511, 280], [517, 240],
  [532, 420], [552, 366], [562, 332], [570, 300]
];
const PINCH_MID = { x: 313, y: 367 };

// amount: 0 — barmoqlar ochiq, 1 — chimchilangan. Bosh va ko'rsatkich barmoq uchlari (va bitta bo'g'ini) siljiydi.
export function pinchPose(amount) {
  const a = Math.min(1, Math.max(0, amount));
  const spread = 2.2 + (0.12 - 2.2) * a;
  const pts = BASE_POSE.map(([x, y]) => ({ x, y }));
  [[4, 3], [8, 7]].forEach(([tip, joint]) => {
    const nx = PINCH_MID.x + (pts[tip].x - PINCH_MID.x) * spread;
    const ny = PINCH_MID.y + (pts[tip].y - PINCH_MID.y) * spread;
    pts[joint].x += (nx - pts[tip].x) * 0.45;
    pts[joint].y += (ny - pts[tip].y) * 0.45;
    pts[tip].x = nx;
    pts[tip].y = ny;
  });
  return pts;
}

// Shakl -> taxtadagi piksellar. rotate = true: 180° aylantiriladi (qo'l taxtaning yuqori tomonidan keladi).
export function poseToBoard(pose, cx, cy, cell, rotate) {
  const palm = Math.hypot(pose[0].x - pose[9].x, pose[0].y - pose[9].y);
  const scale = (cell * PALM_CELLS) / palm;
  const ox = (pose[4].x + pose[8].x) / 2;
  const oy = (pose[4].y + pose[8].y) / 2;
  const s = rotate ? -scale : scale;
  return pose.map((p) => ({ x: cx + (p.x - ox) * s, y: cy + (p.y - oy) * s }));
}

// Kompyuter yurishi bosqichlari (ms). Ketma-ket urishda "carry" har bir qo'shimcha sakrash uchun uzayadi.
export const ROBOT_TIMING = { enter: 350, grab: 150, carry: 500, hop: 260, release: 120, exit: 300 };
const STEPS = ["enter", "grab", "carry", "release", "exit"];
export const ROBOT_PHASES = [...STEPS, "done"];
export const ROBOT_TOTAL_MS = STEPS.reduce((sum, p) => sum + ROBOT_TIMING[p], 0);

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
const lerpPt = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

// Qo'l taxtaning yuqori chetidan (raqib tomoni) kiradi va o'sha tomonga qaytadi. Nuqtalar — taxta pikselida.
// toPx — bitta nuqta yoki ketma-ket urishdagi barcha tushish nuqtalari.
export function planRobotMove(fromPx, toPx, cell) {
  const off = -cell * 1.6;
  const path = (Array.isArray(toPx) ? toPx : [toPx]).map((p) => ({ x: p.x, y: p.y }));
  const last = path[path.length - 1];
  return {
    start: { x: fromPx.x, y: off },
    from: { x: fromPx.x, y: fromPx.y },
    to: { x: last.x, y: last.y },
    points: [{ x: fromPx.x, y: fromPx.y }, ...path],
    carryMs: ROBOT_TIMING.carry + ROBOT_TIMING.hop * (path.length - 1),
    end: { x: last.x, y: off }
  };
}

function phaseMs(plan, phase) {
  return phase === "carry" ? plan.carryMs : ROBOT_TIMING[phase];
}

export function robotTotalMs(plan) {
  return STEPS.reduce((sum, p) => sum + phaseMs(plan, p), 0);
}

// Siniq chiziq bo'ylab: k (0..1) — butun yo'lning qismi; hop — nechanchi bo'lakda turibdi.
function alongPath(points, k) {
  const segs = points.length - 1;
  const pos = Math.min(segs, Math.max(0, k) * segs);
  const i = Math.min(segs - 1, Math.floor(pos));
  const local = pos - i;
  return { ...lerpPt(points[i], points[i + 1], ease(local)), hop: i };
}

// Animatsiya boshidan elapsed ms o'tgandagi holat: { phase, x, y, pinch (0..1), carrying, hop }.
export function robotFrame(plan, elapsed) {
  let t = Math.max(0, elapsed);
  const exitTo = plan.end;
  for (const phase of STEPS) {
    const d = phaseMs(plan, phase);
    if (t < d) {
      const k = t / d;
      if (phase === "enter") return { phase, ...lerpPt(plan.start, plan.from, ease(k)), pinch: 0, carrying: false, hop: 0 };
      if (phase === "grab") return { phase, x: plan.from.x, y: plan.from.y, pinch: k, carrying: false, hop: 0 };
      if (phase === "carry") return { phase, ...alongPath(plan.points, k), pinch: 1, carrying: true };
      if (phase === "release") return { phase, x: plan.to.x, y: plan.to.y, pinch: 1 - k, carrying: false, hop: plan.points.length - 2 };
      return { phase, ...lerpPt(plan.to, exitTo, ease(k)), pinch: 0, carrying: false, hop: plan.points.length - 2 };
    }
    t -= d;
  }
  return { phase: "done", x: exitTo.x, y: exitTo.y, pinch: 0, carrying: false, hop: plan.points.length - 2 };
}
