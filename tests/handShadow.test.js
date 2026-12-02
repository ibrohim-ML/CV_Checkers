// Qo'l soyasi va kompyuter qo'li: nuqtalar geometriyasi va vaqt jadvali.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HAND_STYLES, cameraHandPoints, pinchPose, poseToBoard, planRobotMove, robotFrame,
  ROBOT_TIMING, ROBOT_TOTAL_MS, ROBOT_PHASES, robotTotalMs
} from "../js/handShadow.js";
import { hand, OPEN } from "./helpers/browser-stub.js";

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pinchRatio = (pts) => dist(pts[4], pts[8]) / dist(pts[0], pts[9]);
const CELL = 100;

test("cameraHandPoints: barmoq uchlari o'rtasi kursorga, kaft 1.15 katakka teng", () => {
  const pts = cameraHandPoints(hand(0.5, 0.5, OPEN), 300, 200, CELL);
  assert.ok(Math.abs((pts[4].x + pts[8].x) / 2 - 300) < 1e-6);
  assert.ok(Math.abs((pts[4].y + pts[8].y) / 2 - 200) < 1e-6);
  assert.ok(Math.abs(dist(pts[0], pts[9]) - 1.15 * CELL) < 1e-6);
});

test("pinchPose: 0 — ochiq, 1 — chimchilangan (tracking.js chegaralari bo'yicha)", () => {
  assert.ok(pinchRatio(pinchPose(0)) > 0.36);
  assert.ok(pinchRatio(pinchPose(1)) < 0.25);
  assert.ok(pinchRatio(pinchPose(0.5)) < pinchRatio(pinchPose(0)));
});

test("poseToBoard: chimchish nuqtasi (cx, cy) da; aylantirilganda bilak yuqorida", () => {
  const up = poseToBoard(pinchPose(1), 400, 400, CELL, false);
  const down = poseToBoard(pinchPose(1), 400, 400, CELL, true);
  [up, down].forEach((pts) => {
    assert.ok(Math.abs((pts[4].x + pts[8].x) / 2 - 400) < 1e-6);
    assert.ok(Math.abs((pts[4].y + pts[8].y) / 2 - 400) < 1e-6);
    assert.ok(Math.abs(dist(pts[0], pts[9]) - 1.15 * CELL) < 1e-6);
  });
  assert.ok(up[0].y > 400, "oddiy holatda bilak pastda");
  assert.ok(down[0].y < 400, "aylantirilganda bilak yuqorida (qo'l raqib tomonidan keladi)");
});

test("robotFrame: kirish -> ushlash -> olib borish -> qo'yish -> chiqish", () => {
  const plan = planRobotMove({ x: 50, y: 650 }, { x: 50, y: 450 }, CELL);
  assert.ok(plan.start.y < 0 && plan.end.y < 0, "qo'l taxtaning yuqori chetidan tashqarida boshlanadi va tugaydi");

  const f0 = robotFrame(plan, 0);
  assert.equal(f0.phase, "enter");
  assert.deepEqual({ x: f0.x, y: f0.y }, plan.start);
  assert.equal(f0.pinch, 0);

  const grab = robotFrame(plan, ROBOT_TIMING.enter);
  assert.equal(grab.phase, "grab");
  assert.deepEqual({ x: grab.x, y: grab.y }, plan.from);

  const mid = robotFrame(plan, ROBOT_TIMING.enter + ROBOT_TIMING.grab + ROBOT_TIMING.carry / 2);
  assert.equal(mid.phase, "carry");
  assert.equal(mid.carrying, true);
  assert.equal(mid.pinch, 1);
  assert.ok(mid.y < 650 && mid.y > 450);

  const rel = robotFrame(plan, ROBOT_TIMING.enter + ROBOT_TIMING.grab + ROBOT_TIMING.carry);
  assert.equal(rel.phase, "release");
  assert.deepEqual({ x: rel.x, y: rel.y }, plan.to);
  assert.equal(rel.carrying, false);

  const done = robotFrame(plan, ROBOT_TOTAL_MS);
  assert.equal(done.phase, "done");
  assert.deepEqual({ x: done.x, y: done.y }, plan.end);
  assert.deepEqual(ROBOT_PHASES, ["enter", "grab", "carry", "release", "exit", "done"]);
});

test("do'st qo'li o'z rangida chiziladi", () => {
  assert.ok(HAND_STYLES.friend);
  ["palm", "outline", "line"].forEach((k) => assert.equal(typeof HAND_STYLES.friend[k], "string"));
  assert.notDeepEqual(HAND_STYLES.friend, HAND_STYLES.w);
  assert.notDeepEqual(HAND_STYLES.friend, HAND_STYLES.robot);
});

test("ketma-ket urish: qo'l har bir tushish nuqtasidan o'tadi, olib borish uzayadi", () => {
  const plan = planRobotMove({ x: 50, y: 750 }, [{ x: 250, y: 550 }, { x: 450, y: 350 }], CELL);
  assert.deepEqual(plan.to, { x: 450, y: 350 });
  assert.equal(plan.carryMs, ROBOT_TIMING.carry + ROBOT_TIMING.hop);
  const carryStart = ROBOT_TIMING.enter + ROBOT_TIMING.grab;
  const half = robotFrame(plan, carryStart + plan.carryMs / 2 - 1);
  assert.equal(half.phase, "carry");
  assert.equal(half.hop, 0);
  assert.ok(Math.abs(half.x - 250) < 5 && Math.abs(half.y - 550) < 5, "yarmida — birinchi tushish nuqtasida");
  assert.equal(robotFrame(plan, carryStart + plan.carryMs * 0.75).hop, 1);
  assert.equal(robotFrame(plan, robotTotalMs(plan)).phase, "done");
  assert.equal(robotTotalMs(planRobotMove({ x: 0, y: 0 }, { x: 1, y: 1 }, CELL)), ROBOT_TOTAL_MS);
});
