// Qo'l kuzatuvi: MediaPipe natijasidan kursor va chimchish holatini hisoblash.
// DOM'ga tegmaydi — faqat ma'lumot bilan ishlaydi (tests/tracking.test.js).

// Chimchish qo'l o'lchamiga nisbatan o'lchanadi (bosh-ko'rsatkich uchlari masofasi / kaft uzunligi),
// shuning uchun qo'l kameradan uzoq yoki yaqin bo'lsa ham bir xil ishlaydi.
const PINCH_ON_RATIO = 0.25;
const PINCH_OFF_RATIO = 0.36;
// Tasodifiy "tashlab yuborish"ning oldini olish: qo'yib yuborish ketma-ket shuncha kadr tasdiqlanishi kerak.
const PINCH_RELEASE_FRAMES = 2;
const CAMERA_ASPECT = 640 / 480;
// Qo'l shuncha ms ko'rinmasa "yo'qoldi" deb hisoblanadi (figura ushlanganda ko'proq kutiladi).
const HAND_LOST_MS = 300;
const HAND_LOST_DRAGGING_MS = 700;
// One Euro filtri: qo'l tinch turganda titrashni yo'qotadi, tez harakatda kechikishni kamaytiradi.
const FILTER_MIN_CUTOFF = 1.5;
const FILTER_BETA = 8;
const FILTER_D_CUTOFF = 1.0;
const INPUT_CENTER_Y = 0.5;
const INPUT_RANGE_Y = 0.62;
// Bir kishilik rejim: butun kadr ishlatiladi.
const SOLO_CENTER_X = 0.5;
const SOLO_RANGE_X = 0.62;
// Ikki kishilik rejim: har bir o'yinchi kadrning o'z yarmida harakat qiladi.
// (Kamera kadri ko'zgulanmagan: x < 0.5 — ekranda o'ng tomon.)
const DUO_CENTER_X = { w: 0.25, b: 0.75 };
const DUO_RANGE_X = 0.40;
// MediaPipe "Left/Right" belgilarini ko'zgulangan (selfie) kadr uchun beradi. Bizning kadr
// ko'zgulanmagan, shuning uchun belgilarni almashtiramiz. Oq/qora qo'llar teskari aniqlansa — false qiling.
const HANDEDNESS_SWAPPED = true;
// Qo'l skeleti: MediaPipe 21 nuqtasi orasidagi bog'lanishlar.
const HAND_LINKS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
];
const PALM_POINTS = [0, 1, 5, 9, 13, 17];

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function mapNormalizedToBoard(normValue, center, range) {
  const half = range / 2;
  const min = center - half;
  return clamp((normValue - min) / range, 0, 1);
}

function createOneEuroFilter(minCutoff, beta, dCutoff) {
  const alpha = (cutoff, dt) => 1 / (1 + (1 / (2 * Math.PI * cutoff)) / dt);
  let prev = null;
  let dPrev = 0;
  let tPrev = 0;
  return {
    reset() { prev = null; dPrev = 0; },
    filter(value, tsMs) {
      if (prev === null) {
        prev = value;
        tPrev = tsMs;
        return value;
      }
      const dt = Math.max((tsMs - tPrev) / 1000, 1e-3);
      tPrev = tsMs;
      const d = (value - prev) / dt;
      dPrev += alpha(dCutoff, dt) * (d - dPrev);
      const cutoff = minCutoff + beta * Math.abs(dPrev);
      prev += alpha(cutoff, dt) * (value - prev);
      return prev;
    }
  };
}

// Har bir qo'l (o'yinchi) uchun alohida kuzatuv holati.
function createTracker(id, color) {
  return {
    id,
    color,
    cursorEl: null, // main.js bog'laydi
    rawX: null,
    rawY: null,
    smoothX: null,
    smoothY: null,
    normX: null,
    normY: null,
    prevNorm: null,
    releaseNorm: null,
    hovered: null,
    landmarks: null,
    resultSeq: 0,
    pinchDistance: Infinity,
    pinch: false,
    prevPinch: false,
    releaseFrames: 0,
    handDetected: false,
    lastSeenTs: -Infinity,
    filterX: createOneEuroFilter(FILTER_MIN_CUTOFF, FILTER_BETA, FILTER_D_CUTOFF),
    filterY: createOneEuroFilter(FILTER_MIN_CUTOFF, FILTER_BETA, FILTER_D_CUTOFF)
  };
}

function resetTracker(t) {
  t.pinch = false;
  t.prevPinch = false;
  t.releaseFrames = 0;
  t.landmarks = null;
  t.handDetected = false;
  t.lastSeenTs = -Infinity;
  t.pinchDistance = Infinity;
  t.filterX.reset();
  t.filterY.reset();
}

// Kamera kadri 4:3, shuning uchun x ni aspect bo'yicha to'g'rilab, haqiqiy masofani olamiz.
function landmarkDistance(a, b) {
  return Math.hypot((a.x - b.x) * CAMERA_ASPECT, a.y - b.y, ((a.z || 0) - (b.z || 0)) * CAMERA_ASPECT);
}

function updatePinchState(tracking, ratio) {
  if (!tracking.pinch) {
    tracking.releaseFrames = 0;
    if (ratio < PINCH_ON_RATIO) {
      tracking.pinch = true;
      tracking.releaseNorm = null;
    }
    return;
  }
  if (ratio > PINCH_OFF_RATIO) {
    // Barmoqlar ochila boshlagan paytdagi joy eslab qolinadi: figura aynan shu yerga qo'yiladi,
    // qo'l ochilayotganda kursor biroz siljisa ham.
    if (tracking.releaseFrames === 0) tracking.releaseNorm = tracking.prevNorm;
    tracking.releaseFrames += 1;
    if (tracking.releaseFrames >= PINCH_RELEASE_FRAMES) {
      tracking.pinch = false;
      tracking.releaseFrames = 0;
    }
  } else {
    tracking.releaseFrames = 0;
    tracking.releaseNorm = null;
  }
}

// MediaPipe belgisi -> odamning haqiqiy qo'li ("left" / "right").
function handLabel(handedness) {
  if (!handedness) return null;
  const label = String(handedness.label || handedness.categoryName || "").toLowerCase();
  if (label !== "left" && label !== "right") return null;
  if (!HANDEDNESS_SWAPPED) return label;
  return label === "left" ? "right" : "left";
}

// Ikki kishilik rejim: qaysi qo'l qaysi o'yinchiniki. Oq — o'ng qo'l, qora — chap qo'l.
// Ikkala qo'l bir xil aniqlansa yoki belgi bo'lmasa, kadrdagi joylashuvga qaraladi
// (ekranning o'ng yarmi — oq, chap yarmi — qora).
// labels — nosozlik paneli uchun: har bir qo'lning MediaPipe belgisi va tayinlangan rangi.
function assignHandsToPlayers(results) {
  const list = (results.multiHandLandmarks || []).map((lm, i) => {
    const label = handLabel(results.multiHandedness && results.multiHandedness[i]);
    const rawX = (lm[4].x + lm[8].x) / 2;
    return { lm, label, rawX, color: label === "right" ? "w" : (label === "left" ? "b" : null) };
  });
  const labels = list.map((h) => ({ label: h.label, color: h.color }));

  const bySide = (h) => (h.rawX < 0.5 ? "w" : "b");
  const out = { w: null, b: null };
  if (list.length === 1) {
    const h = list[0];
    out[h.color || bySide(h)] = h.lm;
  } else if (list.length >= 2) {
    const [h1, h2] = list;
    if (h1.color && h2.color && h1.color !== h2.color) {
      out[h1.color] = h1.lm;
      out[h2.color] = h2.lm;
    } else {
      const [right, left] = h1.rawX < h2.rawX ? [h1, h2] : [h2, h1];
      out.w = right.lm;
      out.b = left.lm;
    }
  }
  return { assigned: out, labels };
}

// boardSize — taxtaning piksel o'lchami (faqat nosozlik paneli uchun xom koordinatalarni hisoblashda).
function processHand(t, landmarks, now, boardSize) {
  const reappeared = now - t.lastSeenTs > HAND_LOST_MS;
  if (reappeared) {
    // Qo'l qayta paydo bo'ldi: eski holatdan "suzib kelmasligi" uchun filtrni boshidan boshlaymiz.
    t.filterX.reset();
    t.filterY.reset();
    // Yo'qolishdan oldin boshlangan qo'yib yuborish ham bekor: joyi eskirgan.
    t.releaseFrames = 0;
    t.releaseNorm = null;
  }
  t.lastSeenTs = now;
  t.landmarks = landmarks;
  t.resultSeq += 1;

  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];

  // Kursor nuqtasi — bosh va ko'rsatkich barmoq uchlari o'rtasi: chimchilaganda ham joyidan qimirlamaydi.
  const pointX = (thumbTip.x + indexTip.x) / 2;
  const pointY = (thumbTip.y + indexTip.y) / 2;

  // Kamera koordinatalarini [0..1] taxta koordinatalariga o'tkazamiz (ko'zgu ko'rinishida).
  const centerX = t.color ? DUO_CENTER_X[t.color] : SOLO_CENTER_X;
  const rangeX = t.color ? DUO_RANGE_X : SOLO_RANGE_X;
  const mappedX = 1 - mapNormalizedToBoard(pointX, centerX, rangeX);
  const mappedY = mapNormalizedToBoard(pointY, INPUT_CENTER_Y, INPUT_RANGE_Y);
  // Yo'qolishdan oldingi joy "oldingi kadr" emas: qo'l ochiq qaytsa, dona kursor turgan joyga qo'yiladi.
  t.prevNorm = t.normX != null && !reappeared ? { x: t.normX, y: t.normY } : null;
  t.normX = t.filterX.filter(mappedX, now);
  t.normY = t.filterY.filter(mappedY, now);

  t.rawX = mappedX * boardSize;
  t.rawY = mappedY * boardSize;

  // Chimchish: uchlar masofasi kaft uzunligiga (bilak -> o'rta barmoq asosi) nisbatan.
  const handScale = landmarkDistance(landmarks[0], landmarks[9]);
  const ratio = handScale > 1e-6 ? landmarkDistance(thumbTip, indexTip) / handScale : Infinity;
  t.pinchDistance = ratio;
  updatePinchState(t, ratio);
}

export {
  PINCH_ON_RATIO,
  PINCH_OFF_RATIO,
  PINCH_RELEASE_FRAMES,
  CAMERA_ASPECT,
  HAND_LOST_MS,
  HAND_LOST_DRAGGING_MS,
  HANDEDNESS_SWAPPED,
  HAND_LINKS,
  PALM_POINTS,
  clamp,
  mapNormalizedToBoard,
  createOneEuroFilter,
  createTracker,
  resetTracker,
  landmarkDistance,
  updatePinchState,
  handLabel,
  assignHandsToPlayers,
  processHand
};
