// Qo'llanma rasmlari: qo'l skeleti, dona, halqa va "qo'yib yuborish" belgisi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handSvg, renderHelpFigures } from "../js/help.js";
import { HAND_LINKS } from "../js/tracking.js";

const count = (s, re) => (s.match(re) || []).length;

test("qo'l: 21 bo'g'in va barcha suyaklar", () => {
  const svg = handSvg(0);
  assert.ok(svg.startsWith('<svg class="help-hand"'));
  assert.equal(count(svg, /<circle cx=/g), 21);
  assert.equal(count(svg, /<line /g), HAND_LINKS.length);
  assert.equal(count(svg, /help-palm/g), 1);
  assert.ok(!svg.includes("help-ring"));
  assert.ok(!svg.includes("help-drop"));
});

test("ochiq va chimchilangan qo'l farq qiladi", () => {
  assert.notEqual(handSvg(0), handSvg(1));
});

test("dona barmoqlar orasida, halqa va qo'yib yuborish belgisi", () => {
  const held = handSvg(1, { piece: "wM" });
  assert.equal(count(held, /<svg /g), 2);
  assert.match(held, /<svg x="[\d.-]+" y="[\d.-]+" width="165" height="165" /);
  assert.ok(handSvg(0, { ring: true }).includes('class="help-ring"'));
  const dropped = handSvg(0, { piece: "wM", drop: true });
  assert.ok(dropped.includes('class="help-drop"'));
  assert.ok(!handSvg(0, { piece: "zz" }).includes("<svg x="), "noma'lum dona chizilmaydi");
});

test("renderHelpFigures data-* bo'yicha rasm qo'yadi", () => {
  const figs = [
    { dataset: { hand: "0", ring: "" }, innerHTML: "" },
    { dataset: { hand: "1", piece: "wM" }, innerHTML: "" }
  ];
  renderHelpFigures({ querySelectorAll: () => figs });
  assert.ok(figs[0].innerHTML.includes("help-ring"));
  assert.ok(figs[1].innerHTML.includes("width=\"165\""));
});
