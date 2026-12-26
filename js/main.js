// Interfeys: sahifa elementlari, o'yin holati, chizish, kamera va hammasini bog'lash.
// Qoidalar — engine.js, qo'l kuzatuvi — tracking.js, donalar — pieces.js, ovoz — sound.js.

import {
  FILES,
  initialPosition,
  playMove,
  evaluatePosition,
  findMove,
  moveNotation,
  pieceColor,
  isKing,
  lastSquare,
  promotionRow,
  squareName,
  parseSquare,
  oppositeColor
} from "./engine.js";
import {
  PINCH_ON_RATIO,
  PINCH_OFF_RATIO,
  HAND_LOST_MS,
  HAND_LOST_DRAGGING_MS,
  HAND_LINKS,
  clamp,
  createTracker,
  resetTracker,
  assignHandsToPlayers,
  processHand
} from "./tracking.js";
import {
  HAND_STYLES, cameraHandPoints, paintHand,
  pinchPose, poseToBoard, planRobotMove, robotFrame, ROBOT_PHASES
} from "./handShadow.js";
import { clampLevel } from "./ai/search.js";
import { createComputer } from "./ai/computer.js";
import { createOnline, loadPeerLibrary, PEER_OPTIONS } from "./net/online.js";
import {
  msg as netMsg, inviteUrl, readJoinCode, normalizeRoomCode, makeToken, packHand, unpackHand, orientPoint,
  replayMoves, checkIncomingMove, reconcile, MAX_PLIES
} from "./net/protocol.js";
import { createSaves, makeSaveId, onlineSaveId, saveTitle, saveDetails } from "./saves.js";
import { setPiece } from "./pieces.js";
import { sfx } from "./sound.js";
import { renderHelpFigures } from "./help.js";

// index.html dagi hands.js skript tegidagi versiya bilan bir xil bo'lishi shart.
const HANDS_VERSION = "0.4.1675469240";
// Dona qo'yilayotganda kursor qonuniy katak markaziga shu masofadan (katak ulushida) yaqin bo'lsa,
// dona o'sha katakka "magnit" bilan tushadi — katak chegarasida qo'yib yuborilganda adashmaslik uchun.
const SNAP_RADIUS_CELLS = 0.68;
// "Urish majburiy" kabi qisqa eslatma shuncha vaqt ko'rinadi.
const NOTICE_MS = 2600;

const startScreen = document.getElementById("startScreen");
const gameScreen = document.getElementById("gameScreen");
const videoOverlay = document.getElementById("videoOverlay");
const enableCameraBtn = document.getElementById("enableCameraBtn");
const mirrorEl = document.getElementById("mirror");
const mirrorVideo = document.getElementById("mirrorVideo");
const mirrorCanvas = document.getElementById("mirrorCanvas");
const mirrorCtx = mirrorCanvas.getContext("2d");
const mirrorState = document.getElementById("mirrorState");
const stepEls = Array.from(document.querySelectorAll(".step"));
const startError = document.getElementById("startError");

const boardWrap = document.getElementById("boardWrap");
const boardEl = document.getElementById("board");
const dragPieceEl = document.getElementById("dragPiece");
const hoverMarkEl = document.getElementById("hoverMark");
const gameOverBannerEl = document.getElementById("gameOverBanner");
const newGameBtn = document.getElementById("newGameBtn");
const soundBtn = document.getElementById("soundBtn");
const debugBtn = document.getElementById("debugBtn");
const helpBtn = document.getElementById("helpBtn");
const helpDialog = document.getElementById("helpDialog");
const helpCloseBtn = document.getElementById("helpCloseBtn");
const helpOkBtn = document.getElementById("helpOkBtn");
const shadowBtn = document.getElementById("shadowBtn");
const debugPanel = document.getElementById("debugPanel");
const shadowCanvas = document.getElementById("shadowCanvas");
const shadowCtx = shadowCanvas.getContext("2d");

const statusLine = document.getElementById("statusLine");
const turnBadge = document.getElementById("turnBadge");
const turnText = document.getElementById("turnText");
const opponentTagEl = document.getElementById("opponentTag");
const debugText = document.getElementById("debugText");

const webcamEl = document.getElementById("webcam");
const handCanvas = document.getElementById("handCanvas");
const handCtx = handCanvas.getContext("2d");

const camPanels = {
  w: document.getElementById("camWhite"),
  b: document.getElementById("camBlack")
};

// Online: bosh sahifadagi taklif paneli va o'yin ekranidagi "Aloqa uzildi" oynasi.
const lobbyEls = {
  inviteCard: document.getElementById("inviteCard"),
  inviteCode: document.getElementById("inviteCode"),
  inviteBtn: document.getElementById("inviteBtn"),
  colorRow: document.getElementById("onlineColorRow"),
  roomBox: document.getElementById("roomBox"),
  roomCode: document.getElementById("roomCode"),
  roomLink: document.getElementById("roomLink"),
  copyBtn: document.getElementById("copyLinkBtn"),
  shareBtn: document.getElementById("shareLinkBtn"),
  cancelBtn: document.getElementById("cancelRoomBtn"),
  joinForm: document.getElementById("joinForm"),
  joinInput: document.getElementById("joinInput"),
  status: document.getElementById("lobbyStatus")
};
const netNoticeEl = document.getElementById("netNotice");
const netNoticeText = document.getElementById("netNoticeText");
const netRetryBtn = document.getElementById("netRetryBtn");
const netLocalBtn = document.getElementById("netLocalBtn");
// O'sha oynaning o'yin boshlanmagan paytdagi qismi: taklif, kod, havola.
const netInviteBtn = document.getElementById("netInviteBtn");
const netCancelBtn = document.getElementById("netCancelBtn");
const netCopyBtn = document.getElementById("netCopyBtn");
const netLink = document.getElementById("netLink");
const netJoinForm = document.getElementById("netJoinForm");
const netJoinInput = document.getElementById("netJoinInput");

const camNoticeEl = document.getElementById("camNotice");
const camNoticeText = document.getElementById("camNoticeText");
const camRetryBtn = document.getElementById("camRetryBtn");

const savedGamesEl = document.getElementById("savedGames");
const savedListEl = document.getElementById("savedList");
const savedErrorEl = document.getElementById("savedError");

const squareEls = [];

let hands = null;
let camera = null;
let animationRunning = false;

const trackers = {
  solo: createTracker("solo", null),
  w: createTracker("w", "w"),
  b: createTracker("b", "b")
};
trackers.solo.cursorEl = document.getElementById("cursorSolo");
trackers.w.cursorEl = document.getElementById("cursorW");
trackers.b.cursorEl = document.getElementById("cursorB");

const state = {
  mode: 1,
  helpOpen: false,        // qo'llanma ochiq — dona ushlash to'xtatiladi
  // Bir kishilik rejimda raqib: "self" — o'yinchi ikkala tomon uchun, "computer" — shashka dvijogi,
  // "online" — boshqa kompyuterdagi do'st (bitta qo'l bilan kuzatiladi, shuning uchun mode 1).
  opponent: "self",
  soloOpponent: "self",   // saqlanadigan bir kishilik tanlov ("self" | "computer")
  twoChoice: "two",       // "Ikki kishi" ichidagi tanlov: "two" (bir kamerada) | "online"
  online: freshOnline(),
  friendHand: null,       // do'st qo'li: { x, y (0..1, ko'rsatish), pts, g, at, seq }
  resignedBy: null,       // online: taslim bo'lgan rang
  colorChoice: "w",   // "w" | "b" | "random" — o'yinchi tanlovi
  humanColor: "w",    // shu o'yinda o'yinchining haqiqiy rangi
  level: 2,
  thinking: false,      // kompyuter hozir o'ylayapti
  robot: null,          // kompyuter qo'li animatsiyasi: { plan, startTs, move, piece, phase, frame }
  computerError: "",
  // "start" — bosh sahifa, "warmup" — kamera yoqilgan, qo'l harakati sinab ko'rilmoqda, "game" — o'yin.
  phase: "start",
  warmup: { step: 0, enterAt: 0 },
  boardVersion: 0,
  // Taxtaning pastida turgan rang: "b" bo'lsa taxta 180° aylantirib ko'rsatiladi.
  orientation: "w",
  showShadow: true,
  // Tezlik o'lchovi: ekran kadrlari va qo'l modeli natijalari soni (sekundiga).
  perf: { frames: 0, results: 0, since: 0, renderFps: 0, modelFps: 0 },
  // Pozitsiya: { board, turn, moves (yozuvlar: "c3-d4", "c3:e5:g7"), quietKingPlies, history } — engine.js.
  pos: initialPosition(),
  get board() { return this.pos.board; },
  get turn() { return this.pos.turn; },
  get moves() { return this.pos.moves; },
  legal: [],            // joriy navbatdagi barcha qonuniy yurishlar (to'liq, ketma-ket urish bilan)
  mustSquares: [],      // urish majburiy bo'lganda ura oladigan donalar ("r,c")
  // Ketma-ket urish qo'l bilan sakrashma-sakrash qilinadi: { from, path, piece, candidates } yoki null.
  chain: null,
  saveId: null,         // tugallanmagan partiya xotirada shu belgi bilan turadi (saves.js)
  lastMove: null,       // oxirgi yurish (yoritish uchun): { from, path }
  notice: "",
  noticeUntil: 0,
  cameraOn: false,
  cameraLost: false,    // o'yin paytida kamera uzildi (sug'urildi, ruxsat olindi)
  modelReady: false,    // qo'l modeli yuklanib, birinchi natijani berdi
  trackingError: "",
  hoveredSquare: null,
  lastHoverKey: null,
  validTargets: [],
  gameOver: false,
  gameOverText: "",
  drag: {
    active: false,
    from: null,
    piece: null,
    offsetX: 0,
    offsetY: 0
  },
  // Hozir yurish huquqiga ega bo'lgan qo'l (bir kishilik rejimda doim "solo").
  tracking: trackers.solo
};

function freshOnline() {
  return {
    role: null,          // "host" (taklif qiluvchi) | "guest"
    status: "idle",      // online.js holati
    code: "",
    link: "",
    error: "",
    notice: "",
    joinCode: "",        // havoladagi ?join= kodi
    game: 0,             // nechanchi o'yin (qayta o'ynashda oshadi)
    hostColor: "w",
    started: false,      // "start" xabari yuborilgan/olingan
    resumeGame: 0,       // saqlangan partiya davom ettirilyapti: uning o'yin raqami
    token: null,         // mehmonning shu xonadagi belgisi
    localRematch: false,
    remoteRematch: false,
    confirmResignUntil: 0,
    confirmLeave: null   // davom etayotgan o'yindan chiqish tasdig'i: { play, until }
  };
}

function trackersInUse() {
  return state.mode === 2 ? [trackers.w, trackers.b] : [trackers.solo];
}

function activeTracker() {
  return state.mode === 2 ? trackers[state.turn] : trackers.solo;
}

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

const SETTINGS_KEY = "cvshashka.settings.v1";

function loadSettings() {
  try {
    const saved = JSON.parse(globalThis.localStorage.getItem(SETTINGS_KEY) || "{}");
    if (saved.opponent === "computer" || saved.opponent === "self") state.opponent = state.soloOpponent = saved.opponent;
    if (["w", "b", "random"].includes(saved.colorChoice)) state.colorChoice = saved.colorChoice;
    if (saved.level != null) state.level = clampLevel(saved.level);
  } catch (_) {
    // localStorage yo'q yoki buzilgan — standart sozlamalar qoladi.
  }
}

function saveSettings() {
  try {
    globalThis.localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      opponent: state.soloOpponent, colorChoice: state.colorChoice, level: state.level
    }));
  } catch (_) {
    // Saqlab bo'lmasa ham o'yin ishlayveradi.
  }
}

function isComputerGame() {
  return state.mode === 1 && state.opponent === "computer";
}

function isOnlineGame() {
  return state.mode === 1 && state.opponent === "online";
}

function playKey() {
  if (state.mode === 2) return "two";
  if (state.opponent === "online") return "online";
  return state.opponent === "computer" ? "computer" : "self";
}

// Pastda turadigan rang: kompyuter va online o'yinda — o'yinchining rangi, aks holda oq.
function seatColor() {
  return (isComputerGame() || isOnlineGame()) ? state.humanColor : "w";
}

// Hamma tanlov tugmalarining belgilanishi va yuqori paneldagi "Kompyuter · N-daraja" yorlig'i.
function updateSelectionUi() {
  document.body.dataset.opponent = state.opponent;
  document.body.dataset.play = playKey();
  const mark = (selector, isOn) => document.querySelectorAll(selector).forEach((btn) => {
    const on = isOn(btn);
    btn.classList.toggle("selected", on);
    if (btn.hasAttribute("aria-checked")) btn.setAttribute("aria-checked", String(on));
  });
  mark("button[data-mode]", (b) => Number(b.dataset.mode) === (state.mode === 2 || isOnlineGame() ? 2 : 1));
  mark("button[data-play]", (b) => b.dataset.play === playKey());
  document.querySelectorAll(".mode-switch button[data-play]").forEach((b) => {
    if (!b.dataset.label) b.dataset.label = b.textContent;
    setText(b, leaveAsked(b.dataset.play) ? "Rostdan?" : b.dataset.label);
  });
  mark("button[data-opponent]", (b) => b.dataset.opponent === state.opponent);
  // Boshlangan (yoki davom ettirilayotgan) o'yinda — haqiqiy rang, aks holda tanlov.
  const color = isComputerGame() && state.moves.length ? state.humanColor : state.colorChoice;
  mark("button.opt[data-color]", (b) => b.dataset.color === color);
  mark("button[data-level]", (b) => Number(b.dataset.level) === state.level);
  let tag = "";
  if (isComputerGame()) tag = "Kompyuter · " + state.level + "-daraja";
  else if (isOnlineGame()) tag = "Online · do‘st bilan";
  setText(opponentTagEl, tag);
  opponentTagEl.hidden = !tag;
  opponentTagEl.dataset.net = isOnlineGame() ? state.online.status : "";
  renderLobby();
}

function setOpponent(opponent) {
  state.opponent = state.soloOpponent = opponent === "computer" ? "computer" : "self";
  saveSettings();
  resetGame();
}

function setColorChoice(choice) {
  state.colorChoice = ["w", "b", "random"].includes(choice) ? choice : "w";
  saveSettings();
  // Online'da rang faqat o'yin boshlanmaguncha (taklif qiluvchi uchun) o'zgaradi.
  if (isComputerGame() || (isOnlineGame() && !state.online.started && !state.online.resumeGame)) resetGame();
  else updateSelectionUi();
}

// Daraja o'yin davomida ham o'zgarishi mumkin: kompyuterning keyingi yurishiga ta'sir qiladi.
function setLevel(level) {
  state.level = clampLevel(level);
  saveSettings();
  updateSelectionUi();
}

// Do'st bilan o'yin ketayotganda boshqa rejimga o'tish — taslim bo'lish. Tasodifiy bosish partiyani
// topshirib qo'ymasin: "Taslim bo'lish" tugmasidagi kabi ikkinchi bosish so'raladi.
const LEAVE_CONFIRM_MS = 3000;

function leaveAsked(play = null) {
  const c = state.online.confirmLeave;
  return Boolean(c && performance.now() < c.until && (play === null || c.play === play));
}

function confirmLeaveOnline(play) {
  const o = state.online;
  if (!isOnlineGame() || !o.started || state.gameOver || o.status !== "connected" || leaveAsked(play)) return true;
  o.confirmLeave = { play, until: performance.now() + LEAVE_CONFIRM_MS };
  const timer = setTimeout(refreshOnlineUi, LEAVE_CONFIRM_MS + 50);
  if (timer && timer.unref) timer.unref();   // faqat testlarda (Node): jarayon shu taymerni kutmasin
  refreshOnlineUi();
  return false;
}

function setPlay(play) {
  if (play === playKey() || !confirmLeaveOnline(play)) return;
  // Boshlanmagan online o'yin (masalan, do'sti qaytmagan saqlangan partiya) boshqa rejimga ko'chmaydi.
  const unstarted = isOnlineGame() && !state.online.started;
  if (isOnlineGame()) leaveOnline();
  if (unstarted && play !== "online") resetGame();
  if (play === "two") {
    state.twoChoice = "two";
    setMode(2);
  } else if (play === "online") {
    state.twoChoice = "online";
    state.opponent = "online";
    setMode(1);
    resetGame();
  } else if (play === "computer") {
    state.opponent = state.soloOpponent = "computer";
    saveSettings();
    setMode(1);
    resetGame();   // kompyuterga qarshi o'yin har doim noldan boshlanadi
  } else {
    state.opponent = state.soloOpponent = "self";
    saveSettings();
    setMode(1);    // pozitsiya saqlanadi
  }
}

// Bosh sahifadagi "Bir kishi" / "Ikki kishi" kartalari: oxirgi tanlangan ichki variantga qaytadi.
function chooseCard(mode) {
  setPlay(mode === 2 ? state.twoChoice : state.soloOpponent);
}

// ---------- Kompyuter (shashka dvijogi, js/ai) ----------
let createComputerImpl = () => createComputer();
let computer = null;
let computerReq = 0;

function setComputerFactory(factory) {
  createComputerImpl = factory;
  computer = null;
}

function getComputer() {
  if (!computer) computer = createComputerImpl();
  return computer;
}

function isHumanTurn() {
  if (isOnlineGame()) return state.online.started && !state.resignedBy && state.turn === state.humanColor;
  return !isComputerGame() || state.turn === state.humanColor;
}

function cancelComputer() {
  computerReq += 1;
  state.thinking = false;
  state.robot = null;
  if (computer) computer.cancel();
}

// Kompyuter Worker'i kompyuter rejimi tanlangan zahoti yuklana boshlaydi — birinchi yurishgacha tayyor bo'ladi.
function warmupComputer() {
  const c = getComputer();
  if (c.warmup) c.warmup();
}

function maybeStartComputerTurn() {
  if (isComputerGame()) warmupComputer();
  if (!isComputerGame() || isHumanTurn() || state.gameOver) return;
  if (state.phase !== "game" || state.thinking || state.robot) return;
  requestComputerMove(0);
}

// Dvijok ishlamay qolsa "O'zim" rejimiga o'tamiz (saqlangan sozlama o'zgarmaydi: keyingi safar yana urinib ko'riladi).
function fallBackToSelf(message) {
  state.thinking = false;
  if (computer && computer.dispose) computer.dispose();
  computer = null;
  state.opponent = "self";
  state.computerError = message;
  updateSelectionUi();
}

function requestComputerMove(attempt) {
  computerReq += 1;
  const reqId = computerReq;
  state.thinking = true;
  // Bo'sh yoki noqonuniy javob: bir marta qayta so'raymiz, yana yaroqsiz bo'lsa — "O'zim" rejimi.
  const bad = (what) => {
    console.error("Kompyuter yaroqsiz javob qaytardi:", what);
    if (attempt < 1) requestComputerMove(attempt + 1);
    else fallBackToSelf("Kompyuter javob bera olmadi — «O‘zim» rejimiga o‘tildi");
  };
  getComputer().requestMove({ board: state.board, turn: state.turn }, state.level).then((notation) => {
    if (reqId !== computerReq) return;
    const move = notation && findMove(state.board, state.turn, notation);
    if (!move) {
      bad(notation);
      return;
    }
    state.thinking = false;
    startRobotMove(move);
  }).catch((err) => {
    if (reqId !== computerReq) return;
    console.error("Kompyuter dvijogi xatosi:", err);
    fallBackToSelf("Kompyuterni ishga tushirib bo‘lmadi — «O‘zim» rejimiga o‘tildi");
  });
}

function startRobotMove(move) {
  const cell = boardSizePx() / 8;
  const plan = planRobotMove(
    squareCenterPx(move.from.row, move.from.col),
    move.path.map((p) => squareCenterPx(p.row, p.col)),
    cell
  );
  state.robot = {
    plan,
    startTs: null,
    move,
    piece: move.piece,
    phase: "enter",
    hop: 0,
    frame: robotFrame(plan, 0)
  };
}

// Har kadrda: qo'l holatini hisoblaydi; bosqich almashganda ovoz va yurish (kadr o'tkazib yuborilsa ham tartib bilan).
function updateRobot(ts) {
  const r = state.robot;
  if (!r) return;
  if (r.startTs == null) r.startTs = ts;
  const f = robotFrame(r.plan, ts - r.startTs);
  const from = ROBOT_PHASES.indexOf(r.phase);
  const to = ROBOT_PHASES.indexOf(f.phase);
  for (let i = from + 1; i <= to; i += 1) {
    if (ROBOT_PHASES[i] === "grab") sfx.grab();
    if (ROBOT_PHASES[i] === "release") commitMove(r.move);
  }
  if (state.robot !== r) return;   // commitMove ichida o'yin qayta boshlangan bo'lishi mumkin
  // Ketma-ket urishda har bir sakrash yengil "tiq" bilan.
  if (f.phase === "carry" && f.hop > r.hop) sfx.tick();
  r.hop = f.hop;
  r.phase = f.phase;
  r.frame = f;
  if (f.phase === "done") state.robot = null;
}

function robotCarrying() {
  return Boolean(state.robot && state.robot.frame && state.robot.frame.carrying);
}

// Kompyuter qo'li hozirgacha "sakrab o'tgan" donalar (taxtada xira ko'rsatiladi).
function robotPassedCaptures() {
  const r = state.robot;
  if (!r || !r.frame || r.frame.phase !== "carry") return [];
  return r.move.captures.slice(0, r.frame.hop);
}

// ---------- Online (do'st bilan) ----------
const NET_ERRORS = {
  "not-found": "Bunday o‘yin topilmadi. Kodni tekshiring yoki do‘stingizdan yangi havola so‘rang.",
  network: "Ulanib bo‘lmadi. Internetni tekshiring yoki «Bir kamerada» o‘ynang.",
  unsupported: "Brauzeringiz online o‘yinni qo‘llab-quvvatlamaydi.",
  full: "Bu o‘yin allaqachon boshlangan.",
  version: "Do‘stingiz saytning boshqa versiyasida — ikkalangiz ham sahifani yangilang.",
  "id-taken": "Xona ochib bo‘lmadi — bu o‘yin boshqa oynada ochiq bo‘lishi mumkin. Qayta urinib ko‘ring.",
  replaced: "O‘yin boshqa oynada ochildi. Shu yerda davom ettirish uchun «Qayta urinish»ni bosing.",
  lib: "Online kutubxonasini yuklab bo‘lmadi. Sahifani yangilang.",
  "bad-code": "Kod 6 ta belgidan iborat (masalan, K7Q2XM)."
};
const HAND_SEND_MS = 66;          // qo'l ma'lumoti sekundiga ko'pi bilan ~15 marta
const FRIEND_HAND_TTL_MS = 1500;  // shuncha vaqt yangilanmasa do'st qo'li yashiriladi

let createNetImpl = (onEvent, options = {}) => loadPeerLibrary().then((Peer) => createOnline({
  createPeer: (id) => new Peer(id, PEER_OPTIONS),
  onEvent,
  ...options
}));
let net = null;
let netSeq = 0;
let lastHandKey = "";
let lastHandSentAt = -Infinity;

function setNetFactory(factory) {
  createNetImpl = factory;
}

function sendNet(message) {
  return Boolean(net && net.send(message));
}

function pageHref() {
  return typeof location !== "undefined" ? location.href : "http://localhost:8000/";
}

// Eski ulanishni yopib, yangisini ochadi. netSeq — eskirgan ulanish hodisalarini e'tiborsiz qoldirish uchun.
// Mehmon belgisi shu tab uchun saqlanadi: sahifa yangilansa ham taklif qiluvchi uni o'sha mehmon deb taniydi.
function guestToken(code) {
  const key = "cvshashka.token." + code;
  try {
    const saved = globalThis.sessionStorage.getItem(key);
    if (saved) return saved;
    const token = makeToken();
    globalThis.sessionStorage.setItem(key, token);
    return token;
  } catch (_) {
    return makeToken();
  }
}

function openNet(role, start, extra = {}, netOptions = {}) {
  closeNet();
  state.online = {
    ...freshOnline(), joinCode: state.online.joinCode, ...extra,
    role, status: role === "host" ? "opening" : "connecting"
  };
  const id = ++netSeq;
  Promise.resolve()
    .then(() => createNetImpl((ev) => { if (id === netSeq) onNetEvent(ev); }, netOptions))
    .then((n) => {
      if (id !== netSeq) {
        n.close();
        return;
      }
      net = n;
      start(n);
    })
    .catch((err) => {
      if (id !== netSeq) return;
      console.error("Online kutubxonasi xatosi:", err);
      state.online.status = "failed";
      state.online.error = NET_ERRORS.lib;
      refreshOnlineUi();
    });
  refreshOnlineUi();
}

function closeNet() {
  netSeq += 1;
  if (net) net.close();
  net = null;
  state.friendHand = null;
  lastHandKey = "";
}

function hostRoom() {
  if (!isOnlineGame()) setPlay("online");
  resetGame();   // "Tasodifiy" rang shu yerda tanlanadi
  openNet("host", (n) => n.host());
}

// Boshlangan o'yin xonasini o'sha kod bilan qayta ochadi: do'stidagi havola va kod o'zgarmaydi.
function reopenRoom(code, game, hostColor) {
  openNet("host", (n) => n.host(code), {
    code, link: inviteUrl(pageHref(), code), resumeGame: game, hostColor
  });
}

// resumeGame — saqlangan yoki uzilgan partiya raqami: do'st xonani hali ochmagan bo'lsa ham kutamiz.
function enterRoom(code, resumeGame = 0, token = guestToken(code)) {
  openNet("guest", (n) => n.join(code, { wait: resumeGame > 0 }), { code, joinCode: code, token, resumeGame }, { token });
}

function joinRoom(text) {
  const code = normalizeRoomCode(text);
  if (!code) {
    state.online.error = NET_ERRORS["bad-code"];
    refreshOnlineUi();
    return;
  }
  // Sahifa yangilangan, do'sti havolani yana bosdi: shu xonadagi tugallanmagan partiya davom etadi.
  const saved = saves.list().find((e) => e.kind === "online" && e.online.role === "guest" && e.online.code === code);
  if (saved && !state.online.started) {
    resumeGame(saved.id);
    return;
  }
  if (!isOnlineGame()) setPlay("online");
  enterRoom(code);
}

function cancelRoom() {
  closeNet();
  state.online = freshOnline();
  resetGame();
}

// Online'dan chiqish (boshqa rejim tanlanganda): o'yin davom etayotgan bo'lsa — taslim.
// Aloqa yo'q bo'lsa do'st buni bilmaydi: partiya saqlanib qoladi va keyin davom ettirsa bo'ladi.
function leaveOnline() {
  if (state.online.started && !state.gameOver && sendNet(netMsg.resign())) dropSave();
  state.saveId = null;
  closeNet();
  state.online = freshOnline();
  state.opponent = state.soloOpponent;
}

function applyJoinCode(code) {
  setPlay("online");
  state.online.joinCode = code;
  lobbyEls.joinInput.value = code;
  refreshOnlineUi();
}

function retryOnline() {
  const o = state.online;
  const game = o.started ? o.game : o.resumeGame;
  if (o.status === "lost" && net) net.retry();
  else if (o.role === "guest" && o.code) enterRoom(o.code, game, o.token || undefined);
  else if (o.role === "host" && game) reopenRoom(o.code, game, o.hostColor);
  else hostRoom();
}

function onNetEvent(ev) {
  const o = state.online;
  o.notice = "";
  if (ev.type === "status") {
    o.status = ev.status;
    if (ev.status === "connected") o.error = "";
    renderSaves();
  } else if (ev.type === "room") {
    o.code = ev.code;
    o.link = inviteUrl(pageHref(), ev.code);
  } else if (ev.type === "ready") {
    onNetReady();
  } else if (ev.type === "message") {
    onNetMessage(ev.msg);
  } else if (ev.type === "error") {
    o.error = NET_ERRORS[ev.code] || NET_ERRORS.network;
  }
  refreshOnlineUi();
}

// Salomlashish tugadi (birinchi marta yoki qayta ulanganda).
function onNetReady() {
  const o = state.online;
  if (o.role === "host") {
    if (!o.started) {
      o.started = true;
      o.game = o.resumeGame || 1;
      if (!o.resumeGame) o.hostColor = state.humanColor;
    }
    sendNet(netMsg.start(o.hostColor, o.game, state.moves, state.resignedBy));
    // "Qayta o'ynash" uzilish paytida bosilgan bo'lsa, u do'stga yetib bormagan.
    if (o.localRematch) sendNet(netMsg.rematch());
  }
  // Mehmon yo'qolgan xabarlarini "start" kelgach yuboradi (applyStart): o'yin almashgan bo'lishi mumkin.
}

function onNetMessage(m) {
  const o = state.online;
  if (m.t === "start") {
    if (o.role === "guest") applyStart(m);
    return;
  }
  if (m.t === "sync") {
    // Taklif qiluvchi — asosiy: so'rovga o'z ro'yxati bilan javob beradi. Mehmon kelgan ro'yxatni oladi.
    if (o.role === "host") sendNet(netMsg.sync(state.moves));
    else if (m.moves) loadOnlinePosition(m.moves, true);
    return;
  }
  if (!o.started) return;
  if (m.t === "move") {
    if (state.resignedBy) return;
    const d = checkIncomingMove(state.pos, m, state.humanColor);
    if (d.action === "apply") {
      if (state.friendHand) state.friendHand.g = null;
      commitMove(d.move);
    } else if (d.action === "sync") {
      sendNet(netMsg.sync(state.moves));
    }
  } else if (m.t === "hand") {
    setFriendHand(m);
  } else if (m.t === "resign") {
    if (state.resignedBy || state.gameOver) return;
    state.resignedBy = oppositeColor(state.humanColor);
    cancelGrab();
    state.chain = null;
    updateGameStateFlags();
    sfx.gameOver(true);
  } else if (m.t === "rematch") {
    o.remoteRematch = true;
    if (o.role === "host" && o.localRematch) startNextOnlineGame();
  }
}

// Mehmon: o'yin boshlandi yoki qayta ulangandan keyin holat keldi.
function applyStart(m) {
  const o = state.online;
  const sameGame = m.game === (o.started ? o.game : o.resumeGame);
  const local = state.moves.slice();
  // Uzilish paytidagi taslim va "qayta o'ynash" yo'qolgan bo'lishi mumkin, lekin ular faqat o'sha o'yinga tegishli.
  const lostResign = sameGame && !m.resigned && state.resignedBy === state.humanColor;
  const lostRematch = sameGame && o.localRematch;
  o.started = true;
  o.game = m.game;
  o.hostColor = m.hostColor;
  if (!sameGame) {
    o.localRematch = false;
    o.remoteRematch = false;
    // Xonada endi boshqa o'yin: oldingisi bizsiz tugagan.
    saves.removeWhere((e) => e.kind === "online" && e.online.code === o.code && e.online.role === o.role);
  }
  state.humanColor = oppositeColor(m.hostColor);
  state.resignedBy = m.resigned || (sameGame ? state.resignedBy : null);
  loadOnlinePosition(m.moves, sameGame, local);
  setOrientation(state.humanColor);
  if (lostResign) sendNet(netMsg.resign());
  if (lostRematch) sendNet(netMsg.rematch());
  renderSaves();
}

// Pozitsiyani yurishlar ro'yxatidan tiklaydi. allowResend: bizdagi bitta o'z yurishimiz do'stga
// yetib bormagan bo'lsa, uni qayta qilamiz (commitMove uni yana yuboradi).
function loadOnlinePosition(moves, allowResend, local = state.moves.slice()) {
  const pos = replayMoves(moves);
  if (!pos) return;
  cancelGrab();
  setPosition(pos);
  updateGameStateFlags();
  renderBoard();
  if (!allowResend) return;
  const { resend } = reconcile(local, moves, state.humanColor);
  const move = resend && findMove(state.board, state.turn, resend);
  if (move && !state.gameOver) commitMove(move);
}

// Taklif qiluvchi: ikkalasi rozi — yangi o'yin, ranglar almashadi.
function startNextOnlineGame() {
  const o = state.online;
  o.game += 1;
  o.hostColor = oppositeColor(o.hostColor);
  o.localRematch = false;
  o.remoteRematch = false;
  state.resignedBy = null;
  state.humanColor = o.hostColor;
  loadOnlinePosition([], false);
  setOrientation(state.humanColor);
  sendNet(netMsg.start(o.hostColor, o.game, [], null));
}

// "Yangi o'yin" tugmasi online'da: o'yin paytida — taslim bo'lish (ikki marta bosiladi), tugagach — qayta o'ynash.
function onNewGameButton() {
  if (!isOnlineGame()) {
    dropSave();   // o'yinchi bu partiyadan o'zi voz kechdi
    resetGame();
    return;
  }
  const o = state.online;
  if (!o.started) return;
  if (!state.gameOver) {
    const now = performance.now();
    if (now > o.confirmResignUntil) {
      o.confirmResignUntil = now + 3000;
    } else {
      o.confirmResignUntil = 0;
      state.resignedBy = state.humanColor;
      cancelGrab();
      state.chain = null;
      updateGameStateFlags();
      sfx.gameOver(true);
      sendNet(netMsg.resign());
    }
  } else if (!o.localRematch) {
    o.localRematch = true;
    sendNet(netMsg.rematch());
    if (o.role === "host" && o.remoteRematch) startNextOnlineGame();
  }
  refreshOnlineUi();
}

function newGameLabel() {
  if (!isOnlineGame()) return "Yangi o‘yin";
  const o = state.online;
  if (!state.gameOver) return performance.now() < o.confirmResignUntil ? "Rostdan taslim?" : "Taslim bo‘lish";
  if (o.localRematch) return "Javob kutilmoqda…";
  return o.remoteRematch ? "Qayta o‘ynash ✓" : "Qayta o‘ynash";
}

// O'z qo'limizni do'stga yuboramiz: faqat o'zgarganda va ~15 marta/s dan ko'p emas.
function maybeSendHand(ts) {
  if (!isOnlineGame() || !state.online.started || state.online.status !== "connected") return;
  const t = trackers.solo;
  const visible = t.handDetected && t.landmarks && t.normX != null;
  // Ketma-ket urish paytida do'stga donaning boshlang'ich katagi boradi: uning taxtasida dona hali o'sha yerda.
  const held = state.chain ? state.chain.from : (state.drag.active ? state.drag.from : null);
  const grab = held ? squareName(held) : null;
  const key = visible ? t.resultSeq + ":" + grab : "none";
  if (key === lastHandKey || ts - lastHandSentAt < HAND_SEND_MS) return;
  lastHandKey = key;
  lastHandSentAt = ts;
  if (!visible) {
    sendNet(netMsg.noHand());
    return;
  }
  const p = orientPoint(clamp(t.normX, 0, 1), clamp(t.normY, 0, 1), state.orientation);
  const r3 = (n) => Math.round(n * 1000) / 1000;
  sendNet(netMsg.hand(r3(p.x), r3(p.y), packHand(t.landmarks), grab));
}

function setFriendHand(m) {
  if (m.x === null) {
    state.friendHand = null;
    return;
  }
  const p = orientPoint(m.x, m.y, state.orientation);
  const seq = state.friendHand ? state.friendHand.seq + 1 : 1;
  state.friendHand = { x: p.x, y: p.y, pts: m.lm ? unpackHand(m.lm) : null, g: m.g, at: performance.now(), seq };
}

function friendHandVisible() {
  return Boolean(state.friendHand && performance.now() - state.friendHand.at < FRIEND_HAND_TTL_MS);
}

// Do'st hozir ushlab turgan dona: { square, piece } yoki null.
function friendCarry() {
  const fh = state.friendHand;
  if (!fh || !fh.g || !isOnlineGame() || !state.online.started || state.resignedBy) return null;
  if (state.turn === state.humanColor || !friendHandVisible()) return null;
  const square = parseSquare(fh.g);
  const piece = state.board[square.row][square.col];
  if (!piece || pieceColor(piece) === state.humanColor) return null;
  return { square, piece };
}

const LEAVE_TEXT = "Rejimni almashtirsangiz, taslim bo‘lasiz — rostdan bo‘lsa, yana bir marta bosing";
const OFFLINE_TEXT = "Internet uzildi — xona qayta ochilmoqda, havola o‘zgarmaydi…";
const FRIEND_AWAY_TEXT = "Do‘stingiz kutilmoqda — u ham shu partiyani davom ettirsin…";

function onlineStatusText() {
  const o = state.online;
  if (leaveAsked()) return LEAVE_TEXT;
  if (o.status === "failed") return o.error || NET_ERRORS.network;
  if (o.status === "lost") return "Aloqa uzildi";
  if (o.status === "reconnecting") return o.role === "host" ? "Do‘stingiz uzildi — kutilmoqda…" : "Aloqa uzildi — qayta ulanmoqda…";
  if (!o.started) {
    if (o.status === "offline") return OFFLINE_TEXT;
    if (o.role === "guest" && o.status === "waiting") return FRIEND_AWAY_TEXT;
    if (o.role === "host") return o.code ? "Do‘stingiz kutilmoqda… Kod: " + o.code : "Xona ochilmoqda…";
    return o.role === "guest" ? "Ulanmoqda…" : "Online: do‘stni taklif qiling yoki kod bilan qo‘shiling";
  }
  if (state.gameOver) {
    if (o.localRematch) return "Do‘stingiz javobi kutilmoqda…";
    return o.remoteRematch ? "Do‘stingiz qayta o‘ynashni taklif qilmoqda" : "O‘yin tugadi";
  }
  return isHumanTurn() ? "Sizning navbatingiz" : "Do‘stingiz yurmoqda…";
}

function lobbyStatusText() {
  const o = state.online;
  if (leaveAsked()) return LEAVE_TEXT + ".";
  if (o.notice) return o.notice;
  if (o.error) return o.error;
  if (o.status === "opening") return "Xona ochilmoqda…";
  if (o.status === "offline") return OFFLINE_TEXT;
  if (o.status === "waiting" && o.role === "guest") return FRIEND_AWAY_TEXT;
  if (o.status === "waiting") return "Havolani do‘stingizga yuboring. Do‘stingiz kutilmoqda…";
  if (o.status === "connecting") return "Ulanmoqda…";
  if (o.status === "connected") return "Ulandi! Kamerani yoqing va o‘yinga o‘ting.";
  if (o.status === "reconnecting") return "Aloqa uzildi — qayta ulanmoqda…";
  if (o.status === "lost") return "Aloqa uzildi.";
  return o.joinCode ? "Kamerani yoqing — o‘yinga avtomatik ulanasiz." : "";
}

function renderLobby() {
  const o = state.online;
  const L = lobbyEls;
  // Xona ochilmay qolgan bo'lsa, o'yinchi mezbon emas: taklif va kod maydoni qayta chiqadi.
  const hosting = o.role === "host" && o.status !== "failed";
  // Taklif bilan kelgan yoki ulangan mehmonga rang va "taklif qilish" kerak emas: rangni taklif qiluvchi tanlaydi.
  const guestSide = o.status !== "failed" && (o.role === "guest" || (Boolean(o.joinCode) && !hosting));
  L.inviteCard.hidden = !o.joinCode || hosting;
  setText(L.inviteCode, o.joinCode);
  L.inviteBtn.hidden = hosting || guestSide;
  L.colorRow.hidden = guestSide || Boolean(o.resumeGame);   // davom ettirilayotgan o'yinda rang belgilangan
  L.roomBox.hidden = !(hosting && o.code);
  setText(L.roomCode, o.code);
  if (L.roomLink.value !== o.link) L.roomLink.value = o.link;
  L.shareBtn.hidden = !(typeof navigator !== "undefined" && navigator.share);
  L.joinForm.hidden = hosting || (o.role === "guest" && o.status !== "failed" && o.status !== "lost");
  setText(L.status, lobbyStatusText());
}

// Taxta ustidagi oyna: aloqa uzilganda yoki online o'yin hali boshlanmaganda (bosh sahifaga qaytmasdan taklif qilish).
function renderNetNotice() {
  const o = state.online;
  const broken = o.status === "lost" || o.status === "failed";
  const show = isOnlineGame() && state.phase === "game" && !state.cameraLost && (broken || !o.started);
  netNoticeEl.classList.toggle("hidden", !show);
  if (!show) return;
  const fresh = !o.started && !o.resumeGame;
  const hosting = o.role === "host" && o.status !== "failed";
  const choosing = fresh && (!o.role || o.status === "failed");
  netRetryBtn.hidden = !broken || (fresh && o.role === "host");
  netInviteBtn.hidden = !choosing;
  netJoinForm.hidden = !choosing;
  netCopyBtn.hidden = netLink.hidden = !(hosting && !o.started && o.code);
  netCancelBtn.hidden = o.started || !o.role || o.status === "failed";
  if (netLink.value !== o.link) netLink.value = o.link;
  let text = lobbyStatusText();
  if (o.status === "lost") text = "Aloqa uzildi — do‘stingiz qaytmadi.";
  else if (o.status === "connected") text = "Ulandi — o‘yin boshlanmoqda…";
  else if (!o.role && !o.error) text = "Do‘stingizni taklif qiling yoki u yuborgan kodni kiriting.";
  else if (hosting && o.code && !o.notice) text = "Xona kodi: " + o.code + ". " + text;
  setText(netNoticeText, text);
}

function refreshOnlineUi() {
  updateSelectionUi();
  updateStatusLine();
}

function copyInviteLink() {
  const link = state.online.link;
  if (!link) return;
  const field = state.phase === "game" ? netLink : lobbyEls.roomLink;
  const selectLink = () => {
    field.focus();
    field.select();
  };
  const clip = typeof navigator !== "undefined" && navigator.clipboard;
  if (!clip || !clip.writeText) {
    selectLink();
    return;
  }
  clip.writeText(link).then(() => {
    state.online.notice = "Havola nusxalandi — do‘stingizga yuboring.";
    refreshOnlineUi();
  }, selectLink);
}

function shareInviteLink() {
  if (typeof navigator === "undefined" || !navigator.share || !state.online.link) return;
  navigator.share({ title: "CV Checkers", text: "Keling, qo‘l bilan shashka o‘ynaymiz!", url: state.online.link }).catch(() => {});
}

function initBoardDom() {
  const frag = document.createDocumentFragment();
  squareEls.length = 0;
  for (let i = 0; i < 64; i += 1) {
    const square = document.createElement("div");
    // Rang ko'rsatish joyiga bog'liq: aylantirilganda ham (7-r)+(7-c) juftligi o'zgarmaydi.
    square.className = "square " + (((Math.floor(i / 8) + (i % 8)) % 2 === 0) ? "light" : "dark");
    const pieceEl = document.createElement("span");
    pieceEl.className = "piece";
    square.appendChild(pieceEl);
    frag.appendChild(square);
    squareEls.push({ sq: square, pieceSpan: pieceEl, row: 0, col: 0 });
  }
  boardEl.innerHTML = "";
  boardEl.appendChild(frag);
  applyOrientation();
}

// Ko'rsatish katagi <-> ichki katak (o'z-o'ziga teskari).
function orient(square) {
  return state.orientation === "b"
    ? { row: 7 - square.row, col: 7 - square.col }
    : { row: square.row, col: square.col };
}

// Har bir DOM katakka ichki (row, col) beriladi va ramkadagi harf/raqamlar tartibi yangilanadi.
function applyOrientation() {
  squareEls.forEach((s, i) => {
    const inner = orient({ row: Math.floor(i / 8), col: i % 8 });
    s.row = inner.row;
    s.col = inner.col;
    s.sq.dataset.row = String(inner.row);
    s.sq.dataset.col = String(inner.col);
  });
  const flipped = state.orientation === "b";
  const files = flipped ? [...FILES].reverse() : [...FILES];
  const ranks = ["8", "7", "6", "5", "4", "3", "2", "1"];
  document.querySelectorAll(".frame-labels").forEach((box) => {
    const labels = box.classList.contains("files") ? files : (flipped ? ranks.slice().reverse() : ranks);
    box.innerHTML = labels.map((l) => "<span>" + l + "</span>").join("");
  });
}

function setOrientation(color) {
  const next = color === "b" ? "b" : "w";
  if (state.orientation === next) return;
  state.orientation = next;
  applyOrientation();
  state.lastHoverKey = undefined;
  state.boardVersion += 1;
  renderBoard();
}

const DRAW_TEXT = {
  repetition: "Durang!\nPozitsiya uch marta takrorlandi.",
  kings: "Durang!\n15 yurish davomida faqat damkalar yurdi, hech narsa urilmadi."
};

// Pozitsiyani butunlay almashtiradi (yangi o'yin, online holat, saqlangan partiya).
function setPosition(pos) {
  state.chain = null;
  state.pos = pos;
  state.lastMove = lastMoveOf(pos.moves);
  state.boardVersion += 1;
}

// Oxirgi yurish yozuvidan yoritiladigan kataklar: qayta ulanganda yoki davom ettirganda ham ko'rinsin.
function lastMoveOf(moves) {
  if (moves.length === 0) return null;
  const [from, ...path] = moves[moves.length - 1].split(/[-:]/).map(parseSquare);
  return { from, path };
}

function updateGameStateFlags() {
  const result = evaluatePosition(state.pos);
  state.legal = result.moves;
  const forced = result.moves.length > 0 && result.moves[0].captures.length > 0;
  state.mustSquares = forced ? [...new Set(result.moves.map((m) => moveKey(m.from.row, m.from.col)))] : [];
  state.result = result;

  if (state.resignedBy) {
    state.gameOver = true;
    state.gameOverText = (state.resignedBy === state.humanColor ? "Siz taslim bo‘ldingiz." : "Do‘stingiz taslim bo‘ldi.")
      + "\n" + colorName(oppositeColor(state.resignedBy)) + " g‘alaba qozondi.";
  } else if (result.status === "win") {
    const loser = oppositeColor(result.winner);
    state.gameOver = true;
    state.gameOverText = "O‘yin tugadi!\n" + colorName(result.winner) + " g‘alaba qozondi.\n"
      + (result.reason === "no-pieces" ? colorName(loser) + "ning donalari qolmadi." : colorName(loser) + " yura olmaydi.");
  } else if (result.status === "draw") {
    state.gameOver = true;
    state.gameOverText = DRAW_TEXT[result.reason];
  } else if (isOnlineGame() && state.moves.length >= MAX_PLIES) {
    state.gameOver = true;
    state.gameOverText = "Durang!\nOnline o‘yin uchun eng ko‘p yurishlar soniga yetildi.";
  } else {
    state.gameOver = false;
    state.gameOverText = "";
  }
  if (state.gameOver) state.mustSquares = [];

  updateGameOverUi();
  persistGame();
}

// ---------- Tugallanmagan partiyalar ----------
// Har yurishdan keyin brauzer xotirasiga yoziladi: internet uzilsa yoki sahifa qotib qolsa, o'yin yo'qolmaydi.
// O'yin tugashi bilan yozuv o'chadi; 1 hafta o'ynalmaganini saves.js o'zi o'chiradi.
let saves = createSaves();

function setSaves(next) {
  saves = next;
}

function dropSave() {
  if (state.saveId) saves.remove(state.saveId);
  state.saveId = null;
}

function persistGame() {
  if (state.gameOver) {
    dropSave();
    return;
  }
  const o = state.online;
  const online = isOnlineGame();
  if (state.moves.length === 0 || (online && !o.started)) return;
  if (online) state.saveId = onlineSaveId(o);
  else if (!state.saveId) state.saveId = makeSaveId();
  const entry = {
    id: state.saveId, kind: playKey(), moves: state.moves, humanColor: state.humanColor, level: state.level
  };
  if (online) entry.online = { role: o.role, code: o.code, token: o.token, game: o.game, hostColor: o.hostColor };
  saves.put(entry);
}

// Bosh sahifadagi ro'yxat. Matnlar textContent orqali yoziladi (xotiradagi ma'lumot HTML bo'lib qolmasin).
function renderSaves() {
  if (state.phase === "game") return;
  const list = saves.list();
  savedGamesEl.hidden = list.length === 0;
  savedListEl.innerHTML = "";
  list.forEach((entry) => {
    const make = (tag, className, text) => {
      const el = document.createElement(tag);
      el.className = className;
      el.textContent = text;
      return el;
    };
    const current = entry.id === state.saveId && !(isOnlineGame() && state.online.status === "failed");
    const row = make("li", "saved-row" + (current ? " current" : ""), "");
    const info = make("div", "saved-info", "");
    info.appendChild(make("strong", "", saveTitle(entry)));
    info.appendChild(make("span", "", saveDetails(entry)));
    const go = make("button", "opt saved-go", current ? "Tanlandi" : "Davom ettirish");
    go.type = "button";
    go.addEventListener("click", () => onResumeButton(entry.id));
    const del = make("button", "saved-del", "×");
    del.type = "button";
    del.title = "O‘chirish";
    del.setAttribute("aria-label", "Partiyani o‘chirish: " + saveTitle(entry));
    del.addEventListener("click", () => deleteSave(entry.id));
    row.appendChild(info);
    row.appendChild(go);
    row.appendChild(del);
    savedListEl.appendChild(row);
  });
}

function deleteSave(id) {
  const current = id === state.saveId;
  saves.remove(id);
  if (current && isOnlineGame()) {
    if (state.online.started) sendNet(netMsg.resign());   // do'st bekorga kutmasin
    cancelRoom();
  } else if (current) {
    resetGame();
  }
  renderSaves();
}

// Saqlangan partiyani taxtaga qaytaradi; online bo'lsa, o'sha xonaga ulanadi. Kamera bilan ishi yo'q.
function resumeGame(id) {
  const entry = saves.get(id);
  const pos = entry && replayMoves(entry.moves);
  if (!pos) {
    saves.remove(id);
    setText(savedErrorEl, "Bu partiyani tiklab bo‘lmadi — u o‘chirildi yoki muddati tugagan.");
    renderSaves();
    return false;
  }
  setText(savedErrorEl, "");
  closeNet();
  state.online = freshOnline();
  state.computerError = "";
  state.resignedBy = null;
  state.level = entry.level;
  state.humanColor = entry.humanColor;
  if (entry.kind === "two") {
    state.twoChoice = "two";
    state.opponent = state.soloOpponent;
  } else if (entry.kind === "online") {
    state.twoChoice = "online";
    state.opponent = "online";
  } else {
    state.opponent = state.soloOpponent = entry.kind;
  }
  state.saveId = entry.id;
  setMode(entry.kind === "two" ? 2 : 1);
  setPosition(pos);
  updateGameStateFlags();
  renderBoard();
  if (entry.kind === "online") {
    const s = entry.online;
    if (s.role === "host") reopenRoom(s.code, s.game, s.hostColor);
    else enterRoom(s.code, s.game, s.token || undefined);
  }
  renderSaves();
  maybeStartComputerTurn();
  return true;
}

function onResumeButton(id) {
  // Do'st bilan boshlanib bo'lgan boshqa o'yin ketayotgan bo'lsa, uni jimgina tashlab ketmaymiz.
  if (id !== state.saveId && !confirmLeaveOnline("resume")) return;
  if (id !== state.saveId) {
    if (isOnlineGame()) leaveOnline();
    if (!resumeGame(id)) return;
  } else if (isOnlineGame() && state.online.status === "failed") {
    retryOnline();
  }
  if (state.cameraLost) restartCamera();
  else if (!state.cameraOn) enableCamera();
}

function updateGameOverUi() {
  boardWrap.classList.toggle("game-over", state.gameOver);

  if (!gameOverBannerEl) return;
  if (state.gameOver) {
    gameOverBannerEl.textContent = state.gameOverText;
    gameOverBannerEl.classList.remove("hidden");
  } else {
    gameOverBannerEl.textContent = "";
    gameOverBannerEl.classList.add("hidden");
  }
}

const sameSq = (a, b) => Boolean(a && b) && a.row === b.row && a.col === b.col;

// Ketma-ket urish paytida dona hozir turgan katak.
function chainSquare() {
  const c = state.chain;
  return c ? (c.path.length ? c.path[c.path.length - 1] : c.from) : null;
}

// Shu katakdagi donani ushlasa, qaysi kataklarga qo'yish mumkin (keyingi sakrash yoki oddiy yurish).
// Har bir nishon: { row, col }. Bir xil katak bir marta.
function getTargets(row, col) {
  if (state.gameOver) return [];
  let candidates;
  let step;
  if (state.chain) {
    if (!sameSq(chainSquare(), { row, col })) return [];
    candidates = state.chain.candidates;
    step = state.chain.path.length;
  } else {
    candidates = state.legal.filter((m) => m.from.row === row && m.from.col === col);
    step = 0;
  }
  const seen = new Set();
  const out = [];
  candidates.forEach((m) => {
    const t = m.path[step];
    const key = moveKey(t.row, t.col);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ row: t.row, col: t.col });
  });
  return out;
}

// Ekranda ko'rinadigan taxta: ketma-ket urish paytida dona joriy katakda (damka bo'lgan bo'lsa — damka),
// urilganlar esa yurish tugaguncha joyida qoladi (turk zarbasi).
function displayBoard() {
  const c = state.chain;
  if (!c || c.path.length === 0) return state.board;
  const board = state.board.map((r) => r.slice());
  board[c.from.row][c.from.col] = null;
  const at = chainSquare();
  const color = pieceColor(c.piece);
  const crowned = isKing(c.piece) || c.path.some((p) => p.row === promotionRow(color));
  board[at.row][at.col] = crowned ? color + "K" : c.piece;
  return board;
}

// Hozircha taxtada xira ko'rinadigan (urilgan, lekin hali olinmagan) donalar.
function capturedSoFar() {
  const c = state.chain;
  if (c && c.path.length > 0) return c.candidates[0].captures.slice(0, c.path.length);
  return robotPassedCaptures();
}

function moveKey(row, col) {
  return row + "," + col;
}

function findTarget(row, col, targets) {
  return targets.find((m) => m.row === row && m.col === col) || null;
}

function boardSizePx() {
  return boardEl.getBoundingClientRect().width;
}

function cursorToSquare(x, y) {
  const size = boardSizePx();
  const cell = size / 8;
  const col = clamp(Math.floor(x / cell), 0, 7);
  const row = clamp(Math.floor(y / cell), 0, 7);
  return orient({ row, col });
}

// Ichki katakning taxtadagi markazi (piksel, ko'rsatish koordinatasida).
function squareCenterPx(row, col) {
  const cell = boardSizePx() / 8;
  const d = orient({ row, col });
  return { x: (d.col + 0.5) * cell, y: (d.row + 0.5) * cell };
}

function showNotice(text) {
  state.notice = text;
  state.noticeUntil = performance.now() + NOTICE_MS;
}

function noticeActive() {
  return Boolean(state.notice) && performance.now() < state.noticeUntil;
}

function startGrab() {
  if (state.gameOver || !state.tracking.handDetected || state.drag.active) return;
  if (state.tracking.smoothX == null || state.tracking.smoothY == null) return;

  const { row, col } = cursorToSquare(state.tracking.smoothX, state.tracking.smoothY);
  const piece = displayBoard()[row][col];
  if (!piece || pieceColor(piece) !== state.turn) return;

  const targets = getTargets(row, col);
  if (targets.length === 0) {
    // O'z donasi, lekin yurolmaydi: nima uchunligini aytamiz.
    if (state.chain) showNotice("Urishni davom ettiring — yorqin halqadagi dona bilan");
    else if (state.mustSquares.length > 0) showNotice("Urish majburiy — qizil halqadagi donalardan biri bilan uring");
    sfx.cancel();
    return;
  }
  state.notice = "";
  state.validTargets = targets;
  state.drag.active = true;
  state.drag.from = { row, col };
  state.drag.piece = piece;

  const center = squareCenterPx(row, col);
  state.drag.offsetX = center.x - state.tracking.smoothX;
  state.drag.offsetY = center.y - state.tracking.smoothY;
  sfx.grab();
}

function cancelGrab() {
  state.drag.active = false;
  state.drag.from = null;
  state.drag.piece = null;
  state.drag.offsetX = 0;
  state.drag.offsetY = 0;
  state.validTargets = [];
}

// To'liq yurish (bitta katak yoki butun ketma-ket urish) — o'yinchi, kompyuter yoki do'st qilgan.
function commitMove(move) {
  const mover = state.turn;
  const notation = moveNotation(move);
  state.chain = null;
  state.pos = playMove(state.pos, move);
  state.lastMove = { from: move.from, path: move.path };
  state.boardVersion += 1;
  updateGameStateFlags();
  playMoveSound(move);
  if (isOnlineGame() && mover === state.humanColor) sendNet(netMsg.move(notation, state.moves.length));
  maybeStartComputerTurn();
}

// Har xil holat uchun har xil ovoz: o'yin tugashi > damka > urish/oddiy yurish.
function playMoveSound(move) {
  if (move.captures.length > 0) sfx.capture();
  else sfx.move();
  if (move.promotes) sfx.promote();
  if (state.gameOver) sfx.gameOver(state.result && state.result.status === "win");
}

function resetGame() {
  cancelComputer();
  state.computerError = "";
  cancelGrab();
  setPosition(initialPosition());
  state.notice = "";
  state.resignedBy = null;
  state.saveId = null;   // yangi partiya; tashlab ketilgani xotirada qoladi
  state.humanColor = state.colorChoice === "random"
    ? (Math.random() < 0.5 ? "w" : "b")
    : state.colorChoice;
  setOrientation(seatColor());
  updateGameStateFlags();
  renderBoard();
  updateSelectionUi();
  updateStatusLine();
  renderSaves();
  maybeStartComputerTurn();
}

// Dona ushlanganda: kursor qonuniy katak markaziga yetarlicha yaqin bo'lsa — o'sha katak,
// aks holda kursor ostidagi katak.
function snapToTarget(x, y) {
  const plain = cursorToSquare(x, y);
  if (!state.drag.active || state.validTargets.length === 0) return plain;
  if (findTarget(plain.row, plain.col, state.validTargets)) return plain;
  const cell = boardSizePx() / 8;
  let best = null;
  let bestDist = Infinity;
  state.validTargets.forEach((m) => {
    const c = squareCenterPx(m.row, m.col);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  });
  return (best && bestDist <= SNAP_RADIUS_CELLS * cell) ? { row: best.row, col: best.col } : plain;
}

function dropGrab() {
  if (!state.drag.active || !state.drag.from) return;
  if (state.gameOver) {
    cancelGrab();
    return;
  }
  if (state.tracking.smoothX == null || state.tracking.smoothY == null) {
    cancelGrab();
    return;
  }

  const from = state.drag.from;
  const piece = state.drag.piece;
  // Barmoqlar ochila boshlagan joy (bo'lsa), aks holda hozirgi kursor joyi.
  const size = boardSizePx();
  const anchor = state.tracking.releaseNorm;
  const dropX = anchor ? clamp(anchor.x * size, 0, size - 1) : state.tracking.smoothX;
  const dropY = anchor ? clamp(anchor.y * size, 0, size - 1) : state.tracking.smoothY;
  state.tracking.releaseNorm = null;
  const cursorSq = snapToTarget(dropX, dropY);
  const target = findTarget(cursorSq.row, cursorSq.col, state.validTargets);

  cancelGrab();

  if (!target) {
    // Noto'g'ri katakka qo'yildi — dona joyiga qaytadi.
    sfx.cancel();
    return;
  }
  hopTo(from, piece, target);
}

// Bitta sakrash (yoki oddiy yurish). To'liq yurish bo'lsa — bajariladi, aks holda ketma-ket urish davom etadi.
function hopTo(from, piece, target) {
  const chain = state.chain || {
    from,
    path: [],
    piece,
    candidates: state.legal.filter((m) => m.from.row === from.row && m.from.col === from.col)
  };
  const step = chain.path.length;
  const candidates = chain.candidates.filter((m) => m.path[step].row === target.row && m.path[step].col === target.col);
  if (candidates.length === 0) return;
  const done = candidates.find((m) => m.path.length === step + 1);
  if (done) {
    commitMove(done);
    return;
  }
  state.chain = { ...chain, path: [...chain.path, { row: target.row, col: target.col }], candidates };
  state.boardVersion += 1;
  sfx.capture();
}

function colorName(color) {
  return color === "w" ? "Oq" : "Qora";
}

function updateStatusLine() {
  const cameraText = state.cameraLost ? "UZILDI" : (state.cameraOn ? "YOQILDI" : "O‘CHIQ");
  let text;
  if (state.mode === 2) {
    const part = (t) => colorName(t.color) + ": " + (t.handDetected ? (t.pinch ? "ushlab turibdi" : "qo‘l bor") : "qo‘l yo‘q");
    text = "Kamera: " + cameraText + " | " + part(trackers.w) + " | " + part(trackers.b);
  } else {
    const t = trackers.solo;
    text = "Kamera: " + cameraText + " | Qo‘l: " + (t.handDetected ? "aniqlandi" : "aniqlanmadi") + " | Chimchish: " + (t.pinch ? "BOR" : "YO‘Q");
  }
  if (isComputerGame() && !state.gameOver && !isHumanTurn()) {
    text = (state.thinking ? "Kompyuter o‘ylayapti…" : "Kompyuter yurmoqda…") + " | " + text;
  }
  if (isOnlineGame()) text = onlineStatusText() + " | " + text;
  if (state.computerError) text += " | " + state.computerError;
  if (state.trackingError) text += " | Xato: " + state.trackingError;
  else if (state.cameraOn && !state.modelReady) text += " | " + MODEL_LOADING_TEXT;
  // O'yinchi uchun eng muhim gap boshida turadi.
  if (!state.gameOver) {
    if (noticeActive()) text = state.notice + " | " + text;
    else if (state.chain && isHumanTurn()) text = "Ketma-ket urish: donani yana chimchib, keyingi katakka olib boring | " + text;
    else if (state.mustSquares.length > 0 && isHumanTurn()) text = "Urish majburiy | " + text;
  }
  setText(statusLine, text);
  setText(turnText, "Navbat: " + colorName(state.turn));
  turnBadge.dataset.turn = state.turn;
  setText(newGameBtn, newGameLabel());
  newGameBtn.disabled = isOnlineGame() && !state.online.started;
  renderNetNotice();
  camNoticeEl.classList.toggle("hidden", !(state.cameraLost && state.phase === "game"));

  if (state.mode === 2) {
    ["w", "b"].forEach((color) => {
      const t = trackers[color];
      const panel = camPanels[color];
      panel.classList.toggle("active", state.turn === color && !state.gameOver);
      const statusEl = panel.querySelector(".cam-status");
      const want = color === "w" ? "O‘ng qo‘lingizni ko‘rsating" : "Chap qo‘lingizni ko‘rsating";
      setText(statusEl, t.handDetected ? (t.pinch ? "Ushlab turibdi" : "Qo‘l aniqlandi") : want);
    });
  }
}

function updateDebugPanel() {
  if (debugPanel.classList.contains("hidden")) return;
  setText(debugText, debugLines().join("\n"));
}

function opponentDebugText() {
  if (isComputerGame()) return "kompyuter, " + state.level + "-daraja, siz — " + colorName(state.humanColor);
  if (isOnlineGame()) return "online (" + (state.online.role || "-") + ", " + state.online.status + "), siz — " + colorName(state.humanColor);
  return "o‘zim";
}

function debugLines() {
  const fmt = (v, d = 2) => (typeof v === "number" && Number.isFinite(v)) ? v.toFixed(d) : "-";
  const lines = [
    "Rejim: " + state.mode + " kishi",
    "Raqib: " + opponentDebugText(),
    "Ekran: " + fmt(state.perf.renderFps, 0) + " fps | Qo‘l modeli: " + fmt(state.perf.modelFps, 0) + " fps",
    "(qo‘l modeli 20 fps dan past bo‘lsa — kuzatuv sekinlashadi)"
  ];
  if (state.computerError) lines.splice(2, 0, "Dvijok: " + state.computerError);
  trackersInUse().forEach((t) => {
    lines.push(
      "",
      "[" + (t.color ? colorName(t.color) : "Qo‘l") + "]",
      "aniqlandi: " + String(t.handDetected),
      "xomX/xomY: " + fmt(t.rawX, 1) + " / " + fmt(t.rawY, 1),
      "silliqX/silliqY: " + fmt(t.smoothX, 1) + " / " + fmt(t.smoothY, 1),
      "chimchish nisbati: " + fmt(t.pinchDistance, 3) + " (yoqish < " + PINCH_ON_RATIO + ", o‘chirish > " + PINCH_OFF_RATIO + ")",
      "chimchish: " + String(t.pinch),
      "katak: " + (t.hovered ? squareName(t.hovered) : "-")
    );
  });
  if (state.mode === 2) lines.push("", "Oxirgi qo‘l belgilari: " + (state.lastHandLabels || "-"));
  lines.push(
    "",
    "Yurishlar: " + state.moves.length + " | oxirgisi: " + (state.moves[state.moves.length - 1] || "-"),
    "Urish majburiy: " + (state.mustSquares.length > 0 ? "HA" : "yo‘q") + " | qonuniy yurishlar: " + state.legal.length,
    "Ketma-ket urish: " + (state.chain ? [state.chain.from, ...state.chain.path].map(squareName).join(":") : "-"),
    "Faqat damka yurishlari: " + state.pos.quietKingPlies + " / 30"
  );
  return lines;
}

function updateCursorAndHover(nowTs) {
  const size = boardSizePx();
  const active = state.tracking;

  trackersInUse().forEach((t) => {
    // Dona ushlanganda qo'l bir lahza yo'qolsa ham dona tushib ketmasin.
    const lostAfter = (t === active && state.drag.active) ? HAND_LOST_DRAGGING_MS : HAND_LOST_MS;
    t.handDetected = (nowTs - t.lastSeenTs) < lostAfter;
    if (!t.handDetected) {
      t.pinch = false;
      t.releaseFrames = 0;
    }

    if (size > 0 && t.normX != null && t.normY != null) {
      // Filtrlangan qiymat [0..1] da saqlanadi, shuning uchun oyna o'lchami o'zgarsa ham to'g'ri ishlaydi.
      t.smoothX = clamp(t.normX * size, 0, size - 1);
      t.smoothY = clamp(t.normY * size, 0, size - 1);
      t.hovered = cursorToSquare(t.smoothX, t.smoothY);
      t.cursorEl.style.transform = "translate(" + t.smoothX + "px, " + t.smoothY + "px)" + (t.pinch ? " scale(0.85)" : "");
    }

    t.cursorEl.classList.toggle("pinch", t.pinch);
    t.cursorEl.classList.toggle("faded", !t.handDetected);
    t.cursorEl.classList.toggle("inactive", (state.mode === 2 && t !== active) || !isHumanTurn());
  });

  // Ushlanganda "magnit": yoritilgan katak dona aslida tushadigan katak bilan bir xil bo'ladi.
  state.hoveredSquare = (active.smoothX != null && active.handDetected && isHumanTurn())
    ? snapToTarget(active.smoothX, active.smoothY)
    : null;

  // Yoritish alohida qatlam bo'lib, transform bilan siljiydi: kataklar va donalar qayta chizilmaydi.
  const hoverKey = state.hoveredSquare ? moveKey(state.hoveredSquare.row, state.hoveredSquare.col) : null;
  if (hoverKey !== state.lastHoverKey) {
    state.lastHoverKey = hoverKey;
    if (state.hoveredSquare) {
      const d = orient(state.hoveredSquare);
      hoverMarkEl.style.transform = "translate(" + (d.col * 100) + "%, " + (d.row * 100) + "%)";
      hoverMarkEl.style.display = "block";
    } else {
      hoverMarkEl.style.display = "none";
    }
    // Ushlangan dona yangi qonuniy katak ustiga kelganda yengil "tik" ovozi.
    if (state.drag.active && state.hoveredSquare && findTarget(state.hoveredSquare.row, state.hoveredSquare.col, state.validTargets)) {
      sfx.tick();
    }
  }

  const carry = robotCarrying() ? state.robot : null;
  const friend = carry ? null : friendCarry();
  let dragX = null;
  let dragY = null;
  let dragPiece = null;
  if (state.drag.active && state.drag.piece && active.smoothX != null && active.smoothY != null) {
    dragX = active.smoothX + state.drag.offsetX;
    dragY = active.smoothY + state.drag.offsetY;
    dragPiece = state.drag.piece;
  } else if (carry) {
    dragX = carry.frame.x;
    dragY = carry.frame.y;
    dragPiece = carry.piece;
  } else if (friend) {
    dragX = state.friendHand.x * size;
    dragY = state.friendHand.y * size;
    dragPiece = friend.piece;
  }
  if (dragPiece) {
    const pieceSize = Math.round((size / 8) * 0.95) + "px";
    dragPieceEl.style.display = "block";
    if (dragPieceEl.style.width !== pieceSize) {
      dragPieceEl.style.width = pieceSize;
      dragPieceEl.style.height = pieceSize;
    }
    dragPieceEl.style.transform = "translate(" + dragX + "px, " + dragY + "px) translate(-50%, -50%)";
    setPiece(dragPieceEl, dragPiece);
  } else {
    dragPieceEl.style.display = "none";
    setPiece(dragPieceEl, null);
  }
}

// Taxta ustida kursor atrofida qo'l skeletining yarim shaffof "soyasi".
// Unumdorlik uchun: canvas 1x o'lchamda (Retina'da ham), va faqat qo'l holati o'zgarganda qayta chiziladi.
// Ekran sekundiga 60–120 marta yangilanadi, qo'l natijasi esa ~30 marta keladi.
let shadowSignature = "";

function drawHandShadows() {
  const size = boardSizePx();
  if (size <= 0) return;

  const visible = state.showShadow
    ? trackersInUse().filter((t) => t.handDetected && t.landmarks && t.smoothX != null)
    : [];
  // Kompyuter qo'li soya o'chirilgan bo'lsa ham chiziladi — u kompyuter yurishining yagona ko'rsatkichi.
  const robot = state.robot && state.robot.frame;
  // Do'st qo'li ham soya o'chirilgan bo'lsa ko'rinadi: u do'st nima qilayotganining yagona ko'rsatkichi.
  const friend = isOnlineGame() && friendHandVisible() && state.friendHand.pts ? state.friendHand : null;
  const parts = visible.map((t) => t.id + ":" + t.resultSeq + ":" + Math.round(t.smoothX) + "," + Math.round(t.smoothY));
  if (robot) parts.push("r:" + Math.round(robot.x) + "," + Math.round(robot.y) + "," + robot.pinch.toFixed(2));
  if (friend) parts.push("f:" + friend.seq);
  const signature = parts.length === 0 ? "" : Math.round(size) + "|" + state.tracking.id + "|" + parts.join("|");
  if (signature === shadowSignature) return;
  shadowSignature = signature;

  // Soya yumshoq bo'lgani uchun canvas yarim o'lchamda chiziladi (4 baravar kam piksel).
  const px = Math.round(size / 2);
  if (shadowCanvas.width !== px || shadowCanvas.height !== px) {
    shadowCanvas.width = px;
    shadowCanvas.height = px;
  }
  shadowCtx.setTransform(0.5, 0, 0, 0.5, 0, 0);
  shadowCtx.clearRect(0, 0, size, size);

  const cell = size / 8;
  const active = state.tracking;

  visible.forEach((t) => {
    const pts = cameraHandPoints(t.landmarks, t.smoothX, t.smoothY, cell);
    if (!pts) return;
    shadowCtx.globalAlpha = (state.mode === 2 && t !== active) ? 0.3 : 0.75;
    paintHand(shadowCtx, pts, cell, t.color === "b" ? HAND_STYLES.b : HAND_STYLES.w);
  });
  if (robot) {
    shadowCtx.globalAlpha = 0.85;
    paintHand(shadowCtx, poseToBoard(pinchPose(robot.pinch), robot.x, robot.y, cell, true), cell, HAND_STYLES.robot);
  }
  if (friend) {
    shadowCtx.globalAlpha = 0.8;
    paintHand(shadowCtx, poseToBoard(friend.pts, friend.x * size, friend.y * size, cell, true), cell, HAND_STYLES.friend);
  }
  shadowCtx.globalAlpha = 1;
}

function renderBoard() {
  const board = displayBoard();
  const validSet = new Set(state.validTargets.map((m) => moveKey(m.row, m.col)));
  const mustSet = new Set(state.chain || !isHumanTurn() ? [] : state.mustSquares);
  const capturedSet = new Set(capturedSoFar().map((c) => moveKey(c.row, c.col)));
  const lastSet = new Set();
  if (state.lastMove && !state.chain) {
    [state.lastMove.from, ...state.lastMove.path].forEach((p) => lastSet.add(moveKey(p.row, p.col)));
  }
  const chainAt = state.chain ? chainSquare() : null;
  const originSq = state.drag.active ? state.drag.from : null;
  const friend = friendCarry();

  squareEls.forEach(({ sq, pieceSpan, row, col }) => {
    const key = moveKey(row, col);
    const piece = board[row][col];

    const isOrigin = Boolean(originSq && originSq.row === row && originSq.col === col);
    const robotLifted = robotCarrying() && state.robot.move.from.row === row && state.robot.move.from.col === col;
    const friendLifted = Boolean(friend && friend.square.row === row && friend.square.col === col);
    const hiddenByDrag = (state.drag.active && isOrigin) || robotLifted || friendLifted;
    setPiece(pieceSpan, (piece && !hiddenByDrag) ? piece : null);

    sq.classList.toggle("grabbed-origin", isOrigin);
    sq.classList.toggle("valid-target", validSet.has(key));
    sq.classList.toggle("must-capture", mustSet.has(key) && !state.drag.active);
    sq.classList.toggle("captured", capturedSet.has(key));
    sq.classList.toggle("chain-at", Boolean(chainAt && sameSq(chainAt, { row, col })) && !isOrigin);
    sq.classList.toggle("last-move", lastSet.has(key));
  });
}

function drawSkeleton(ctx, pts, lineColor, dotColor, width = 2) {
  ctx.lineWidth = width;
  ctx.strokeStyle = lineColor;
  ctx.beginPath();
  HAND_LINKS.forEach(([a, b]) => {
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
  });
  ctx.stroke();
  ctx.fillStyle = dotColor;
  pts.forEach((p) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, width * 1.1, 0, Math.PI * 2);
    ctx.fill();
  });
}

function onHandResults(results) {
  const now = performance.now();
  state.modelReady = true;
  state.perf.results += 1;
  if (state.phase === "warmup") drawMirror(results);

  if (state.mode === 2) {
    const { assigned, labels } = assignHandsToPlayers(results);
    state.lastHandLabels = labels.map((h) => (h.label || "?") + "→" + (h.color ? colorName(h.color) : "?")).join(", ");
    ["w", "b"].forEach((color) => {
      const canvas = camPanels[color].querySelector(".cam-canvas");
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const lm = assigned[color];
      if (!lm) return;
      processHand(trackers[color], lm, now, boardSizePx());
      // Oynada kadrning ko'zgulangan yarmi ko'rinadi: qora — chap yarmi, oq — o'ng yarmi.
      const pts = lm.map((p) => {
        const mirroredX = 1 - p.x;
        const localX = color === "b" ? mirroredX * 2 : (mirroredX - 0.5) * 2;
        return { x: localX * canvas.width, y: p.y * canvas.height };
      });
      drawSkeleton(ctx, pts, color === "w" ? "#00ff85" : "#ffb000", "#ff2d55");
    });
    return;
  }

  // Bir kishilik rejim: kichik oynaga skelet chiziladi (canvas CSS orqali ko'zgulangan).
  handCtx.clearRect(0, 0, handCanvas.width, handCanvas.height);
  const landmarks = results.multiHandLandmarks && results.multiHandLandmarks[0];
  if (!landmarks) {
    trackers.solo.pinchDistance = Infinity;
    return;
  }
  processHand(trackers.solo, landmarks, now, boardSizePx());
  const pts = landmarks.map((p) => ({ x: p.x * handCanvas.width, y: p.y * handCanvas.height }));
  drawSkeleton(handCtx, pts, "#00ff85", "#ff2d55");
}

// Bosh sahifadagi oynaga qo'l skeleti (canvas CSS orqali ko'zgulangan, xuddi kichik kamera oynasidek).
function drawMirror(results) {
  mirrorCtx.clearRect(0, 0, mirrorCanvas.width, mirrorCanvas.height);
  (results.multiHandLandmarks || []).forEach((lm) => {
    const pts = lm.map((p) => ({ x: p.x * mirrorCanvas.width, y: p.y * mirrorCanvas.height }));
    drawSkeleton(mirrorCtx, pts, "#eed6ae", "#d99a3e", 3);
    const mx = (pts[4].x + pts[8].x) / 2;
    const my = (pts[4].y + pts[8].y) / 2;
    mirrorCtx.beginPath();
    mirrorCtx.arc(mx, my, 14, 0, Math.PI * 2);
    mirrorCtx.strokeStyle = "#d99a3e";
    mirrorCtx.lineWidth = 3;
    mirrorCtx.stroke();
  });
}

const MODEL_LOADING_TEXT = "Qo‘l modeli yuklanmoqda…";
const WARMUP_TEXT = [
  "Qo‘lingizni kameraga ko‘rsating",
  "Qo‘l topildi — endi chimching",
  "Ushlab turibsiz — qo‘yib yuboring",
  "Ajoyib! O‘yin boshlanmoqda…"
];

// Kamera yoqilgach: qo'l topildi -> chimchildi -> qo'yib yuborildi. Uchinchi qadamdan keyin o'yin ochiladi.
function updateWarmup(ts) {
  const w = state.warmup;
  const hand = trackersInUse().find((t) => t.handDetected);
  if (w.step === 0 && hand) {
    w.step = 1;
    sfx.tick();
  } else if (w.step === 1 && hand && hand.pinch) {
    w.step = 2;
    sfx.grab();
  } else if (w.step === 2 && hand && !hand.pinch) {
    w.step = 3;
    w.enterAt = ts + 700;
    sfx.move();
  } else if (w.step === 3 && ts >= w.enterAt) {
    enterGame();
    return;
  }
  renderWarmup();
}

function renderWarmup() {
  const step = state.warmup.step;
  mirrorEl.classList.toggle("found", step >= 1);
  stepEls.forEach((el, i) => {
    el.classList.toggle("done", i < step);
    el.classList.toggle("current", i === step);
  });
  let text = "Kamera o‘chiq";
  if (state.phase === "warmup") {
    text = WARMUP_TEXT[step];
    // Birinchi natijagacha model internetdan yuklanadi: qo'l ko'rsatish hali foyda bermaydi.
    if (state.trackingError) text = "Qo‘l modeli yuklanmadi";
    else if (!state.modelReady) text = MODEL_LOADING_TEXT;
    setText(startError, state.trackingError
      ? "Qo‘l modelini yuklab bo‘lmadi. Internetni tekshirib, sahifani yangilang."
      : "");
  }
  setText(mirrorState, text);
}

function startWarmup() {
  state.phase = "warmup";
  state.warmup = { step: 0, enterAt: 0 };
  mirrorVideo.srcObject = webcamEl.srcObject;
  const p = mirrorVideo.play && mirrorVideo.play();
  if (p && p.catch) p.catch(() => {});
  mirrorEl.classList.add("live");
  enableCameraBtn.disabled = false;
  setText(enableCameraBtn, "O‘yinga o‘tish");
  renderWarmup();
  // Havola orqali kelgan do'st kamerani yoqqach o'yinga ulanadi.
  if (isOnlineGame() && state.online.joinCode && !state.online.role) joinRoom(state.online.joinCode);
}

function enterGame() {
  state.phase = "game";
  if (mirrorVideo.pause) mirrorVideo.pause();
  mirrorVideo.srcObject = null;
  mirrorCtx.clearRect(0, 0, mirrorCanvas.width, mirrorCanvas.height);
  // Bosh sahifadagi chimchish o'yinda dona ushlab olmasin.
  trackersInUse().forEach((t) => {
    t.prevPinch = t.pinch;
    t.releaseNorm = null;
  });
  startScreen.classList.add("hidden");
  gameScreen.classList.remove("hidden");
  videoOverlay.classList.remove("hidden");
  lastUiKey = "";
  maybeStartComputerTurn();
}

function onRailButton() {
  if (state.cameraLost) restartCamera();
  else if (state.phase === "warmup") enterGame();
  else enableCamera();
}

function updateInteractionTransitions() {
  const t = state.tracking;
  const pinch = t.pinch;
  const prev = t.prevPinch;

  // O'yin tugagan, kompyuter navbati yoki qo'llanma ochiq: o'yinchi dona ushlay olmaydi.
  if (state.gameOver || !isHumanTurn() || state.helpOpen) {
    if (state.drag.active) cancelGrab();
  } else {
    if (pinch && !prev) {
      startGrab();
    }

    if (!pinch && prev && state.drag.active) {
      if (t.handDetected) {
        dropGrab();
      } else {
        cancelGrab();
        sfx.cancel();
      }
    }
  }

  trackersInUse().forEach((tr) => { tr.prevPinch = tr.pinch; });
}

let lastUiKey = "";
let lastDebugTs = 0;

function uiStateKey() {
  const parts = [state.mode, state.turn, state.boardVersion, state.drag.active, noticeActive(),
    state.gameOver, state.cameraOn, state.cameraLost, state.modelReady, state.trackingError, state.showShadow, state.orientation,
    state.opponent, state.level, state.thinking, state.computerError,
    state.robot ? state.robot.phase + state.robot.hop : ""];
  if (isOnlineGame()) {
    const o = state.online;
    const friend = friendCarry();
    parts.push(o.status, o.started, o.game, o.localRematch, o.remoteRematch, o.error, state.resignedBy,
      performance.now() < o.confirmResignUntil, leaveAsked(), friend ? friend.square.row + "," + friend.square.col : "");
  }
  trackersInUse().forEach((t) => parts.push(t.resultSeq, t.handDetected, t.pinch));
  return parts.join("|");
}

function animationLoop(ts) {
  if (!state.cameraOn) {
    animationRunning = false;
    return;
  }

  const perf = state.perf;
  perf.frames += 1;
  if (ts - perf.since >= 1000) {
    const secs = (ts - perf.since) / 1000;
    perf.renderFps = perf.frames / secs;
    perf.modelFps = perf.results / secs;
    perf.frames = 0;
    perf.results = 0;
    perf.since = ts;
  }

  state.tracking = activeTracker();
  updateRobot(ts);
  updateCursorAndHover(ts);

  if (state.phase !== "game") {
    if (state.phase === "warmup") updateWarmup(ts);
    trackersInUse().forEach((tr) => { tr.prevPinch = tr.pinch; });
    requestAnimationFrame(animationLoop);
    return;
  }

  updateInteractionTransitions();
  maybeSendHand(ts);

  // Ekran 60–120 Hz da yangilanadi, qo'l natijasi esa ~30 marta keladi. Taxta, soya va matnlar
  // faqat biror narsa o'zgarganda qayta chiziladi — qo'l modeliga ko'proq vaqt qoladi.
  const key = uiStateKey();
  if (key !== lastUiKey) {
    lastUiKey = key;
    drawHandShadows();
    renderBoard();
    updateStatusLine();
  } else if (state.robot || isOnlineGame()) {
    drawHandShadows();
  }
  if (ts - lastDebugTs > 250) {
    lastDebugTs = ts;
    updateDebugPanel();
  }

  requestAnimationFrame(animationLoop);
}

function setMode(mode) {
  state.mode = mode === 2 ? 2 : 1;
  document.body.dataset.mode = String(state.mode);
  cancelComputer();
  state.computerError = "";
  cancelGrab();
  Object.values(trackers).forEach(resetTracker);
  state.tracking = activeTracker();
  state.hoveredSquare = null;
  state.lastHoverKey = undefined;

  trackers.solo.cursorEl.classList.toggle("hidden", state.mode !== 1);
  trackers.w.cursorEl.classList.toggle("hidden", state.mode !== 2);
  trackers.b.cursorEl.classList.toggle("hidden", state.mode !== 2);
  handCtx.clearRect(0, 0, handCanvas.width, handCanvas.height);

  setOrientation(seatColor());
  updateSelectionUi();

  if (hands) hands.setOptions({ maxNumHands: state.mode });
  if (state.cameraOn) attachPanelVideos();
  camPanels.w.querySelector(".cam-canvas").getContext("2d").clearRect(0, 0, 320, 480);
  camPanels.b.querySelector(".cam-canvas").getContext("2d").clearRect(0, 0, 320, 480);
  updateStatusLine();
  maybeStartComputerTurn();
}

// Ikki kishilik oynalar asosiy kamera oqimini ko'rsatadi (kamera faqat bir marta ochiladi).
// Bir kishilik rejimda ular uziladi, aks holda yashirin videolar ham orqada ishlab, kompyuterni yuklaydi.
function attachPanelVideos() {
  const stream = state.mode === 2 ? webcamEl.srcObject : null;
  document.querySelectorAll(".cam-video").forEach((video) => {
    if (!stream) {
      if (video.srcObject) {
        video.pause();
        video.srcObject = null;
      }
      return;
    }
    if (video.srcObject !== stream) {
      video.srcObject = stream;
      const p = video.play();
      if (p && p.catch) p.catch(() => {});
    }
  });
}

async function enableCamera() {
  if (enableCameraBtn.disabled) return;   // allaqachon ochilmoqda
  startError.textContent = "";
  sfx.unlock();

  if (!window.Hands || !window.Camera) {
    startError.textContent = "MediaPipe yuklanmadi. Iltimos, internet aloqasini tekshirib, sahifani qayta yuklang.";
    return;
  }

  enableCameraBtn.disabled = true;
  setText(enableCameraBtn, "Kamera ochilmoqda…");
  setText(mirrorState, "Brauzer ruxsat so‘ramoqda");

  try {
    createHands();
    await startCamera();
    state.cameraOn = true;
    attachPanelVideos();
    startWarmup();

    if (!animationRunning) {
      animationRunning = true;
      requestAnimationFrame(animationLoop);
    }
  } catch (err) {
    console.error("Kamerani yoqishda xato:", err);
    enableCameraBtn.disabled = false;
    setText(enableCameraBtn, "Qayta urinish");
    setText(mirrorState, "Kamera o‘chiq");
    startError.textContent = cameraErrorMessage(err);
  }
}

function createHands() {
  if (hands) return;
  hands = new window.Hands({
    locateFile: (file) => "https://cdn.jsdelivr.net/npm/@mediapipe/hands@" + HANDS_VERSION + "/" + file
  });
  hands.setOptions({
    maxNumHands: state.mode,
    // 1 = to'liq model: qo'lni aniqroq topadi va barmoq nuqtalari kamroq titraydi.
    modelComplexity: 1,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.5
  });
  hands.onResults(onHandResults);
}

// Kamera oqimini ochadi (qayta yoqishda ham). Har safar yangi Camera: eskisining sikli to'xtamaydi,
// lekin kadrlari endi modelga yuborilmaydi.
async function startCamera() {
  const mine = new window.Camera(webcamEl, {
    onFrame: async () => {
      if (camera !== mine || state.cameraLost) return;
      try {
        await hands.send({ image: webcamEl });
        state.trackingError = "";
      } catch (err) {
        if (!state.trackingError) console.error("MediaPipe Hands xatosi:", err);
        state.trackingError = "qo‘l modelini ishga tushirib bo‘lmadi (internetni tekshiring)";
      }
    },
    width: 640,
    height: 480
  });
  camera = mine;
  await mine.start();
  state.cameraLost = false;
  watchCameraStream();
}

// Kamera sug'urilsa yoki ruxsat olib qo'yilsa, brauzer faqat "ended" hodisasini beradi.
function watchCameraStream() {
  const stream = webcamEl.srcObject;
  const track = stream && stream.getVideoTracks && stream.getVideoTracks()[0];
  if (!track) return;
  track.addEventListener("ended", () => {
    if (webcamEl.srcObject === stream) onCameraLost();
  });
  if (track.readyState === "ended") onCameraLost();
}

const CAMERA_LOST_TEXT = "Kamera uzildi. Uni qayta ulab, tugmani bosing — o‘yin qolgan joyidan davom etadi.";

function onCameraLost() {
  if (state.cameraLost) return;
  state.cameraLost = true;
  cancelGrab();
  Object.values(trackers).forEach(resetTracker);
  handCtx.clearRect(0, 0, handCanvas.width, handCanvas.height);
  setText(camNoticeText, CAMERA_LOST_TEXT);
  if (state.phase === "warmup") {
    state.phase = "start";
    state.warmup = { step: 0, enterAt: 0 };
    mirrorEl.classList.remove("live");
    setText(enableCameraBtn, "Kamerani qayta yoqish");
    setText(startError, CAMERA_LOST_TEXT);
    renderWarmup();
  }
  updateStatusLine();
}

async function restartCamera() {
  const inGame = state.phase === "game";
  camRetryBtn.disabled = enableCameraBtn.disabled = true;
  setText(startError, "");
  try {
    await startCamera();
    attachPanelVideos();
    if (!inGame) startWarmup();
  } catch (err) {
    console.error("Kamerani qayta yoqishda xato:", err);
    setText(inGame ? camNoticeText : startError, cameraErrorMessage(err));
  }
  camRetryBtn.disabled = enableCameraBtn.disabled = false;
  updateStatusLine();
}

function cameraErrorMessage(err) {
  const name = err && err.name;
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return "Kameraga ruxsat berilmadi. Brauzer sozlamalarida kameraga ruxsat bering va sahifani https yoki localhost orqali oching.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return "Kamera topilmadi. Kamera ulanganini tekshiring.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "Kamera band: uni boshqa dastur (Zoom, Teams va h.k.) ishlatayotgan bo‘lishi mumkin. O‘sha dasturni yopib, qayta urinib ko‘ring.";
  }
  if (!window.isSecureContext) {
    return "Kamera faqat https yoki localhost orqali ishlaydi. Sahifani http://localhost:8000 orqali oching.";
  }
  const detail = err && err.message ? " (" + err.message + ")" : "";
  return "Kameraga ulanish amalga oshmadi" + detail + ".";
}

function toggleSound() {
  sfx.setEnabled(!sfx.isEnabled());
  soundBtn.textContent = sfx.isEnabled() ? "🔊" : "🔇";
  soundBtn.classList.toggle("off", !sfx.isEnabled());
  if (sfx.isEnabled()) sfx.grab();
}

function toggleShadow() {
  state.showShadow = !state.showShadow;
  shadowBtn.classList.toggle("off", !state.showShadow);
  drawHandShadows();
}

// Qo'llanma oynasi (📖 yoki H). Rasmlar birinchi ochilganda bir marta chiziladi.
let helpFiguresReady = false;

function openHelp() {
  if (state.helpOpen) return;
  if (!helpFiguresReady) {
    renderHelpFigures(helpDialog);
    helpFiguresReady = true;
  }
  state.helpOpen = true;
  helpBtn.classList.add("on");
  if (typeof helpDialog.showModal === "function") helpDialog.showModal();
  else helpDialog.setAttribute("open", "");
}

// Esc bilan yopilganda faqat "close" hodisasi keladi (u kechikib keladi), shuning uchun ikkala yo'l ham shu yerga.
function onHelpClosed() {
  if (!state.helpOpen) return;
  state.helpOpen = false;
  helpBtn.classList.remove("on");
  helpBtn.focus();
}

function closeHelp() {
  if (!state.helpOpen) return;
  if (helpDialog.open && typeof helpDialog.close === "function") helpDialog.close();
  else helpDialog.removeAttribute("open");
  onHelpClosed();
}

function toggleHelp() {
  if (state.helpOpen) closeHelp();
  else openHelp();
}

function toggleDebug() {
  const show = debugPanel.classList.contains("hidden");
  debugPanel.classList.toggle("hidden", !show);
  debugBtn.classList.toggle("off", !show);
  if (show) updateDebugPanel();
}

function boot() {
  initBoardDom();
  // Server haqidagi eslatma faqat kompyuterda ishga tushirilganda kerak; internetdagi sahifada yashiriladi.
  const devNote = document.querySelector(".dev-note");
  const host = typeof location !== "undefined" ? location.hostname : "localhost";
  if (devNote && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)) devNote.hidden = true;
  loadSettings();
  setMode(1);
  resetGame();
  const joinCode = readJoinCode(typeof location !== "undefined" ? location.search : "");
  if (joinCode) applyJoinCode(joinCode);
  enableCameraBtn.addEventListener("click", onRailButton);
  newGameBtn.addEventListener("click", onNewGameButton);
  lobbyEls.inviteBtn.addEventListener("click", hostRoom);
  lobbyEls.cancelBtn.addEventListener("click", cancelRoom);
  lobbyEls.copyBtn.addEventListener("click", copyInviteLink);
  lobbyEls.shareBtn.addEventListener("click", shareInviteLink);
  lobbyEls.joinForm.addEventListener("submit", (e) => {
    e.preventDefault();
    joinRoom(lobbyEls.joinInput.value);
  });
  netRetryBtn.addEventListener("click", retryOnline);
  netLocalBtn.addEventListener("click", () => setPlay("two"));
  netInviteBtn.addEventListener("click", hostRoom);
  netCancelBtn.addEventListener("click", cancelRoom);
  netCopyBtn.addEventListener("click", copyInviteLink);
  netJoinForm.addEventListener("submit", (e) => {
    e.preventDefault();
    joinRoom(netJoinInput.value);
  });
  camRetryBtn.addEventListener("click", restartCamera);
  // Uzoq ochiq turgan bosh sahifa: ro'yxatdagi vaqtlar yangilanadi, muddati o'tgani o'chadi.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) renderSaves(); });
  soundBtn.addEventListener("click", toggleSound);
  debugBtn.addEventListener("click", toggleDebug);
  shadowBtn.addEventListener("click", toggleShadow);
  helpBtn.addEventListener("click", openHelp);
  helpCloseBtn.addEventListener("click", closeHelp);
  helpOkBtn.addEventListener("click", closeHelp);
  helpDialog.addEventListener("close", onHelpClosed);
  // Oyna tashqarisiga (qorong'i fonga) bosilsa yopiladi.
  helpDialog.addEventListener("click", (e) => { if (e.target === helpDialog) closeHelp(); });
  document.querySelectorAll("button[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => chooseCard(Number(btn.dataset.mode)));
  });
  document.querySelectorAll("button[data-play]").forEach((btn) => {
    btn.addEventListener("click", () => setPlay(btn.dataset.play));
  });
  document.querySelectorAll("button[data-opponent]").forEach((btn) => {
    btn.addEventListener("click", () => setOpponent(btn.dataset.opponent));
  });
  document.querySelectorAll("button.opt[data-color]").forEach((btn) => {
    btn.addEventListener("click", () => setColorChoice(btn.dataset.color));
  });
  document.querySelectorAll("button[data-level]").forEach((btn) => {
    btn.addEventListener("click", () => setLevel(Number(btn.dataset.level)));
  });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Matn maydonida (masalan, xona kodi) harf yozish tugmalarni bosmasin.
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const key = (e.key || "").toLowerCase();
    if (key === "h") toggleHelp();
    if (key === "d") toggleDebug();
    if (key === "m") toggleSound();
    if (key === "s") toggleShadow();
  });
}

boot();

// Faqat testlar uchun (tests/*.test.js): o'yin holatiga tashqaridan qarash, istalgan pozitsiyani o'rnatish
// va kadrlarni qo'lda yuborish.
function placePosition(pos) {
  cancelGrab();
  setPosition(pos);
  updateGameStateFlags();
}

export const __test = {
  setPosition: placePosition,
  setOrientation,
  state,
  openHelp, closeHelp, toggleHelp,
  trackers,
  setMode,
  setOpponent, setColorChoice, setLevel, setPlay, chooseCard,
  setNetFactory, hostRoom, joinRoom, cancelRoom, retryOnline, applyJoinCode, onNewGameButton, friendCarry,
  setComputerFactory, maybeStartComputerTurn, updateRobot,
  renderBoard,
  debugLines,
  resetGame,
  commitMove,
  getTargets,
  displayBoard,
  onHandResults,
  activeTracker,
  updateCursorAndHover,
  updateInteractionTransitions,
  drawHandShadows,
  startWarmup,
  setSaves, renderSaves, resumeGame, deleteSave, onCameraLost, renderNetNotice, renderLobby,
  animationLoop
};
