// Yog'och shashka donalari (SVG). Oq — shimshod, qora — qora daraxt; damkada oltin toj.
// Gradientlar (#pcFillW, #pcFillB) index.html da. Shakllar shu loyiha uchun chizilgan.

const COLORS = {
  w: { face: "url(#pcFillW)", side: "#b69466", stroke: "#3b2a1a", groove: "rgba(59, 42, 26, 0.42)", shine: "rgba(255, 255, 255, 0.55)" },
  b: { face: "url(#pcFillB)", side: "#070605", stroke: "#000000", groove: "rgba(230, 220, 200, 0.28)", shine: "rgba(255, 255, 255, 0.18)" }
};

// Toj: uch tishli, asosi bilan — damka belgisi.
const CROWN =
  '<g fill="#e2b04a" stroke="#5a3a0e" stroke-width="0.9" stroke-linejoin="round">' +
  '<path d="M14.6 25.4h15.8l1.6-9.4-4.6 4.1-4.9-6.6-4.9 6.6-4.6-4.1z"/>' +
  '<rect x="14.6" y="25.4" width="15.8" height="2.6" rx="0.8"/>' +
  "</g>" +
  '<g fill="#fff3cf" stroke="none"><circle cx="13" cy="15.6" r="1.4"/><circle cx="22.5" cy="13" r="1.5"/><circle cx="32" cy="15.6" r="1.4"/></g>';

function disc(color, king) {
  const c = COLORS[color];
  return '<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<ellipse cx="22.5" cy="39.4" rx="17.5" ry="3.4" fill="rgba(0,0,0,0.28)"/>' +
    // Yon tomoni (qalinligi) — yuzidan biroz pastda.
    '<circle cx="22.5" cy="24.4" r="17.2" fill="' + c.side + '" stroke="' + c.stroke + '" stroke-width="1.1"/>' +
    // Yuzi va ikki ariqcha.
    '<circle cx="22.5" cy="21.2" r="17.2" fill="' + c.face + '" stroke="' + c.stroke + '" stroke-width="1.1"/>' +
    '<circle cx="22.5" cy="21.2" r="12.6" fill="none" stroke="' + c.groove + '" stroke-width="1.2"/>' +
    '<circle cx="22.5" cy="21.2" r="7.6" fill="none" stroke="' + c.groove + '" stroke-width="1"/>' +
    '<path d="M10.6 14.4a13.6 13.6 0 0 1 9-6.6" fill="none" stroke="' + c.shine + '" stroke-width="1.6" stroke-linecap="round"/>' +
    (king ? CROWN : "") +
    "</svg>";
}

const PIECE_SVGS = {
  wM: disc("w", false),
  wK: disc("w", true),
  bM: disc("b", false),
  bK: disc("b", true)
};

// Dona faqat o'zgarganda qayta chiziladi.
function setPiece(el, piece) {
  const key = piece || "";
  if (el.dataset.p === key) return;
  el.dataset.p = key;
  el.innerHTML = piece ? PIECE_SVGS[piece] : "";
}

export { PIECE_SVGS, setPiece };
