// Qo'llanma oynasidagi qo'l rasmlari. Shakl kompyuter qo'li bilan bir xil (handShadow.pinchPose),
// shuning uchun qo'llanmadagi qo'l o'yindagi soyaga o'xshaydi. DOM'ga bog'liq emas — tests/help.test.js.
import { pinchPose } from "./handShadow.js";
import { HAND_LINKS, PALM_POINTS } from "./tracking.js";
import { PIECE_SVGS } from "./pieces.js";

const PIECE_PX = 165;
const r1 = (n) => Math.round(n * 10) / 10;

// pinch: 0 — barmoqlar ochiq, 1 — chimchilangan. piece: "wM" kabi — barmoqlar orasida dona;
// ring: kursor halqasi; drop: dona pastga tushayotgani ko'rsatiladi (qo'yib yuborish).
export function handSvg(pinch, { piece = null, ring = false, drop = false } = {}) {
  const pts = pinchPose(pinch);
  const mx = (pts[4].x + pts[8].x) / 2;
  const my = (pts[4].y + pts[8].y) / 2;
  const parts = [];

  if (piece && PIECE_SVGS[piece]) {
    // Dona barmoqlar orasida; qo'yib yuborilganda biroz pastda.
    const x = mx - PIECE_PX / 2;
    const y = my - PIECE_PX * 0.12 + (drop ? 80 : 0);
    parts.push(PIECE_SVGS[piece].replace("<svg ", '<svg x="' + r1(x) + '" y="' + r1(y) + '" width="' + PIECE_PX + '" height="' + PIECE_PX + '" '));
    if (drop) {
      // Pastga ko'rsatuvchi o'q — donaning chap tomonida, qo'l uni yopmaydi.
      parts.push('<path class="help-drop" d="M' + r1(mx - PIECE_PX / 2 - 22) + " " + r1(my + 30) + "v80m-16-18 16 18 16-18" + '"/>');
    }
  }

  const palm = PALM_POINTS.map((i) => r1(pts[i].x) + "," + r1(pts[i].y)).join(" ");
  parts.push('<polygon class="help-palm" points="' + palm + '"/>');
  parts.push('<g class="help-bones">' + HAND_LINKS.map(([a, b]) =>
    '<line x1="' + r1(pts[a].x) + '" y1="' + r1(pts[a].y) + '" x2="' + r1(pts[b].x) + '" y2="' + r1(pts[b].y) + '"/>'
  ).join("") + "</g>");
  parts.push('<g class="help-joints">' + pts.map((p) => '<circle cx="' + r1(p.x) + '" cy="' + r1(p.y) + '" r="8"/>').join("") + "</g>");
  if (ring) parts.push('<circle class="help-ring" cx="' + r1(mx) + '" cy="' + r1(my) + '" r="34"/>');

  return '<svg class="help-hand" viewBox="170 150 470 440" aria-hidden="true">' + parts.join("") + "</svg>";
}

// index.html dagi <figure data-hand="0|1" data-piece="wM" data-ring data-drop> joylariga rasm qo'yadi.
export function renderHelpFigures(root) {
  root.querySelectorAll("[data-hand]").forEach((fig) => {
    fig.innerHTML = handSvg(Number(fig.dataset.hand), {
      piece: fig.dataset.piece || null,
      ring: "ring" in fig.dataset,
      drop: "drop" in fig.dataset
    });
  });
}
