// Kompyuter raqib o'z Web Worker'ida o'ylaydi: qo'l kuzatuvi (asosiy oqim) sekinlashmaydi.
// Kiruvchi: { id, board, turn, level } -> chiquvchi: { id, move: "c3-d4" | null }.
import { chooseMove } from "./search.js";
import { moveNotation } from "../engine.js";

self.onmessage = (e) => {
  const { id, board, turn, level } = e.data || {};
  let move = null;
  try {
    const m = chooseMove(board, turn, level);
    move = m ? moveNotation(m) : null;
  } catch (err) {
    self.postMessage({ id, move: null, error: String(err && err.message ? err.message : err) });
    return;
  }
  self.postMessage({ id, move });
};
