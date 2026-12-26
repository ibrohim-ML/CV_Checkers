// Qo'l kuzatuvining toza funksiyalari (DOM kerak emas).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../js/tracking.js";

test("One Euro filtri: birinchi qiymat o'zgarmaydi, keyin silliqlaydi", () => {
  const f = T.createOneEuroFilter(1.5, 8, 1);
  assert.equal(f.filter(0.5, 0), 0.5);
  const v = f.filter(0.6, 33);
  assert.ok(v > 0.5 && v < 0.6);
  f.reset();
  assert.equal(f.filter(0.9, 66), 0.9);
});

test("mapNormalizedToBoard: diapazon chegaralari va qisish", () => {
  assert.equal(T.mapNormalizedToBoard(0.5, 0.5, 0.62), 0.5);
  assert.equal(T.mapNormalizedToBoard(0.19, 0.5, 0.62), 0);
  assert.equal(T.mapNormalizedToBoard(0.0, 0.5, 0.62), 0);
  assert.equal(T.mapNormalizedToBoard(1.0, 0.5, 0.62), 1);
});

test("landmarkDistance kadr nisbatini (4:3) hisobga oladi", () => {
  const dx = T.landmarkDistance({ x: 0, y: 0 }, { x: 0.3, y: 0 });
  const dy = T.landmarkDistance({ x: 0, y: 0 }, { x: 0, y: 0.4 });
  assert.ok(Math.abs(dx - dy) < 1e-9);
});

test("handLabel: ko'zgulanmagan kadr uchun belgilar almashtiriladi", () => {
  assert.equal(T.handLabel({ label: "Left" }), T.HANDEDNESS_SWAPPED ? "right" : "left");
  assert.equal(T.handLabel({ label: "Right" }), T.HANDEDNESS_SWAPPED ? "left" : "right");
  assert.equal(T.handLabel(null), null);
  assert.equal(T.handLabel({ label: "?" }), null);
});

test("qo'l yo'qolib ochiq holda qaytsa: qo'yish joyi — yangi kursor, yo'qolishdan oldingi joy emas", () => {
  const t = T.createTracker("solo", null);
  const lm = (x, y, gap) => {
    const p = Array.from({ length: 21 }, () => ({ x, y, z: 0 }));
    p[0] = { x, y: y + 0.25, z: 0 };
    p[9] = { x, y: y + 0.05, z: 0 };
    p[4] = { x: x - gap / 2 / T.CAMERA_ASPECT, y, z: 0 };
    p[8] = { x: x + gap / 2 / T.CAMERA_ASPECT, y, z: 0 };
    return p;
  };
  let now = 1000;
  T.processHand(t, lm(0.5, 0.6, 0.02), now, 800);
  T.processHand(t, lm(0.5, 0.6, 0.02), now += 33, 800);
  assert.equal(t.pinch, true);
  T.processHand(t, lm(0.5, 0.6, 0.12), now += 33, 800);   // qo'yib yuborish boshlandi va qo'l yo'qoldi
  now += 400;
  T.processHand(t, lm(0.5, 0.4, 0.12), now, 800);
  assert.equal(t.pinch, true, "bitta kadr hali tasdiq emas");
  assert.equal(t.releaseNorm, null);
  T.processHand(t, lm(0.5, 0.4, 0.12), now += 33, 800);
  assert.equal(t.pinch, false);
  assert.ok(!t.releaseNorm || Math.abs(t.releaseNorm.y - t.normY) < 0.02);
});

test("updatePinchState: qo'yib yuborish boshlangan joy eslab qolinadi", () => {
  const t = T.createTracker("x", null);
  T.updatePinchState(t, 0.1);
  assert.equal(t.pinch, true);
  t.prevNorm = { x: 0.3, y: 0.4 };
  T.updatePinchState(t, 0.5);
  assert.deepEqual(t.releaseNorm, { x: 0.3, y: 0.4 });
  assert.equal(t.pinch, true);
  t.prevNorm = { x: 0.9, y: 0.9 };
  T.updatePinchState(t, 0.5);
  assert.equal(t.pinch, false);
  assert.deepEqual(t.releaseNorm, { x: 0.3, y: 0.4 });
});
