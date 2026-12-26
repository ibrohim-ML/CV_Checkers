<p align="center">
  <strong>⛀ CV Checkers ⛂</strong><br>
  <em>Touchless. Intuitive. Checkers.</em>
</p>

<p align="center">
  Play checkers with nothing but your hand — <br>
  no mouse, no keyboard, no touchscreen. Just you and the camera.
</p>

<p align="center">
  <a href="https://ibrohim-ml.github.io/CV_Checkers/"><strong>▶ O'ynash / Play now</strong></a>
  &nbsp;·&nbsp;
  <a href="#cv-checkers-1">O'zbekcha</a>
</p>

---

# CV Checkers

> **Camera-controlled checkers (Russian draughts), played by pinching pieces in mid-air**

CV Checkers is a browser checkers game. A webcam watches your hand with **MediaPipe Hands**: the point between your thumb and index fingertips is the cursor, a pinch picks a piece up, opening your fingers puts it down. Everything runs inside the browser — the video never leaves your device.

**Play it now:** **https://ibrohim-ml.github.io/CV_Checkers/** (Chrome, allow the camera). No build step — pure HTML, CSS and JavaScript (MediaPipe loads from a CDN).

It is the sister project of [CV Chess](https://github.com/ibrohim-ML/CV_Chess) and shares its hand tracking, look and online play.

---

## 🆕 What's new

The first version was one HTML file with basic moves. Since then:

**Rules (Russian draughts, as played in Uzbekistan)**
- Men capture backwards as well as forwards (before: forwards only)
- Flying kings; after a capture the king may land on any empty square behind — but if a further capture is possible from some of them, only those squares
- "Turkish strike": captured pieces are removed when the move ends, so a piece cannot be jumped twice and captured pieces block the way
- A man that reaches the last row during a capture becomes a king at once and keeps capturing as a king
- Draws: threefold repetition, or 15 moves of kings only with no captures
- "Yangi o‘yin" (new game) button and a clear game-over banner

**Hand control** (same as CV Chess)
- Cursor at the thumb–index midpoint, so it stays still while you pinch
- Pinch measured relative to your palm — works near or far from the camera
- One Euro filter, magnetic drop, piece lands where your fingers *started* to open
- A brief tracking loss no longer drops a held piece
- Multi-jumps hop by hop: drop on each landing square, pinch again, continue; the next squares are highlighted
- Pieces that must capture are ringed in red; grabbing another piece tells you why it won't move

**Modes, look and sound**
- 1 player (one hand plays both sides), 2 players on one camera, **play the computer** (5 levels, your colour), **play a friend online** with an invite link
- Built-in checkers engine in a Web Worker — alpha-beta with iterative deepening, a Zobrist transposition table and forced-capture extensions (level 5 looks up to ~24 plies ahead in 1.8 s); the computer moves with its own animated hand, hop by hop. *Why not Scan?* Fabien Letouzey's Scan is a superb engine, but it only plays 10×10 draughts variants (international, frisian, killer, breakthrough, losing) — not 8×8 Russian draughts
- Walnut-framed start screen that teaches the gesture and a 3-step warm-up
- Wooden SVG discs with a gold crown for kings, last-move highlight, faded captured pieces during a multi-jump
- Synthesized wooden sounds, hand shadow on the board, guide (📖 / `H`), debug panel with FPS (`D`)
- Unfinished games survive a lost connection, a frozen tab or a closed browser: reopen the page and press **"Davom ettirish"** (continue). They are stored only in this browser (`localStorage`), kept for 1 week after the last move and deleted as soon as the game ends. An online game reopens the same room, so the friend only has to come back

**Engineering**
- ES modules (`engine`, `tracking`, `ai`, `net`, `pieces`, `sound`, `saves`, `handShadow`, `help`, `main`) with 155 automated tests
- Pinned MediaPipe versions with SRI checks; rendering only on change so tracking keeps its frame rate
- Clear camera error messages; `serve.py` for local development without stale caches

---

## 🎮 How to play

1. Open **https://ibrohim-ml.github.io/CV_Checkers/** in Chrome (or run it locally, see below).
2. Choose **1** or **2** players. In 1-player mode you can pick **Kompyuter** (computer), your colour and level. In 2-player mode pick **Bir kamerada** (one camera) or **Online**.
3. Click **"Kamerani yoqish"** and allow camera access.
4. Warm-up: show your hand → pinch → release. The game opens by itself.

| Action | Gesture |
|--------|---------|
| Move the cursor | Move your hand — the cursor is between thumb and index fingertips |
| Grab a piece | Pinch thumb and index together |
| Move it | Keep pinching and move to a highlighted square |
| Drop it | Open your fingers |
| Multi-jump | Drop on the first landing square, pinch the piece again, continue |

| Key | Action |
|-----|--------|
| `H` | Guide |
| `D` | Debug panel |
| `M` | Sound on / off |
| `S` | Hand shadow on / off |

---

## 🚀 Run locally

```bash
git clone https://github.com/ibrohim-ML/CV_Checkers.git
cd CV_Checkers
python3 serve.py
```

Open **http://localhost:8000**. The camera only works on `localhost` or HTTPS, and ES modules don't load from `file://`. If port 8000 is busy: `python3 serve.py 8080`.

Tests (Node.js 20+): `node --test tests/`

---

## 📁 Project structure

```
CV_Checkers/
├── index.html          # Page markup (start screen, game, guide)
├── css/style.css       # All styles
├── js/
│   ├── engine.js       # Checkers rules (pure, no browser APIs)
│   ├── ai/search.js    # Computer opponent: alpha-beta search (pure)
│   ├── ai/worker.js    # Runs the search in a Web Worker
│   ├── ai/computer.js  # Talks to the worker
│   ├── net/protocol.js # Online messages, invite codes, replaying moves (pure)
│   ├── net/online.js   # PeerJS connection: rooms, handshake, ping, reconnect
│   ├── saves.js        # Unfinished games in localStorage: 1-week limit, validation
│   ├── handShadow.js   # Hand shadow and the computer's hand
│   ├── tracking.js     # Hand tracking: filter, pinch, hand assignment
│   ├── pieces.js       # Wooden SVG discs
│   ├── sound.js        # Synthesized wooden sounds (Web Audio)
│   ├── help.js         # Hand drawings for the guide
│   └── main.js         # UI, rendering, camera, warm-up — wires everything together
├── tests/              # node:test suites
├── vendor/peerjs/      # PeerJS 1.5.5 (MIT), unmodified
├── serve.py            # Local dev server without browser caching
└── LICENSE
```

Moves are written in the usual draughts notation: `c3-d4` for a quiet move, `c3:e5:g7` for a capture.

---

<h1 align="center">⛀ CV Checkers ⛂</h1>
<p align="center"><em>Sensorlarsiz. Intuitiv. Shashka.</em></p>

## CV Checkers

> **Donalarni havoda chimchib o'ynaladigan, kamera bilan boshqariladigan shashka (rus shashkasi)**

**Hoziroq o'ynang:** **https://ibrohim-ml.github.io/CV_Checkers/** (Chrome, kameraga ruxsat bering). Build talab qilinmaydi — sof HTML, CSS va JavaScript (MediaPipe CDN orqali yuklanadi).

CV Checkers — brauzerda ishlaydigan shashka. Veb-kamera **MediaPipe Hands** yordamida qo'lingizni kuzatadi: bosh va ko'rsatkich barmoq uchlari o'rtasi — kursor, chimchish — donani ushlash, barmoqlarni ochish — qo'yish. Video qurilmangizdan chiqmaydi.

## 🆕 Nimalar yangilandi

**Qoidalar (O'zbekistonda o'ynaladigan rus shashkasi)**
- Oddiy dona orqaga ham uradi (avval faqat oldinga urardi)
- Uchuvchi damka; urgandan keyin orqadagi istalgan bo'sh katakka tushadi, lekin urishni davom ettirish mumkin bo'lgan kataklar bo'lsa — faqat o'shalarga
- "Turk zarbasi": urilgan donalar yurish tugagach olinadi — bitta donani ikki marta urib bo'lmaydi
- Urish paytida oxirgi qatorga yetgan dona darhol damka bo'lib, urishni damka sifatida davom ettiradi
- Durang: pozitsiya uch marta takrorlansa yoki 15 yurish faqat damkalar bilan, urishsiz o'tsa
- "Yangi o‘yin" tugmasi

**Qo'l bilan boshqarish** — CV Chess'dagidek: barmoqlar o'rtasidagi kursor, kaftga nisbatan chimchish, One Euro filtri, magnit, qo'l bir lahza yo'qolsa dona tushmaydi. Ketma-ket urish sakrashma-sakrash: har bir katakka qo'yasiz, yana chimchib davom ettirasiz. Urishi majburiy donalar qizil halqa bilan belgilanadi.

**Rejimlar:** 1 kishi, bir kamerada 2 kishi, **kompyuterga qarshi** (5 daraja; o'z shashka dvijogi Web Worker'da — alfa-beta qidiruv, transpozitsiya jadvali, 5-darajada ~24 yarim yurish oldinga; kompyuter o'z "qo'li" bilan yuradi. Scan dvijogi faqat 10x10 shashkani biladi, rus 8x8 shashkasini emas), **do'st bilan online** (taklif havolasi, PeerJS/WebRTC).

**Ko'rinish va ovoz:** yong'och ramka, yog'och donalar, damkada oltin toj, oxirgi yurish yoritiladi, yog'och ovozlar, qo'llanma (📖 / `H`), nosozlik paneli (`D`).

**Tugallanmagan partiyalar:** internet uzilsa, sahifa qotsa yoki yopilsa, partiya yo'qolmaydi — qayta ochib **"Davom ettirish"**ni bosasiz. Faqat shu brauzerda (`localStorage`) turadi, oxirgi yurishdan keyin 1 hafta saqlanadi, o'yin tugashi bilan o'chadi. Online'da o'sha xona qayta ochiladi.

**Texnik tomoni:** ES modullar, 155 ta avtomatik test, SRI bilan qat'iy MediaPipe versiyalari, faqat o'zgarganda chizish.

## 🚀 Ishga tushirish

```bash
git clone https://github.com/ibrohim-ML/CV_Checkers.git
cd CV_Checkers
python3 serve.py
```

Brauzerda **http://localhost:8000** ni oching. Testlar: `node --test tests/`
