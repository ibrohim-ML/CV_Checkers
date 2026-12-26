// Tugallanmagan o'yinlarni saqlash qoidalari: muddat, yaroqsiz yozuvlar, o'chirish.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSaves, cleanEntry, makeSaveId, onlineSaveId, saveTitle, saveDetails, timeAgo, SAVES_KEY, SAVE_TTL_MS, MAX_SAVES
} from "../js/saves.js";

const DAY = 24 * 60 * 60 * 1000;

function memory(initial) {
  const store = new Map(initial ? [[SAVES_KEY, initial]] : []);
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    raw: () => store.get(SAVES_KEY) ?? null
  };
}

function setup(initial) {
  const mem = memory(initial);
  const clock = { now: 1_800_000_000_000 };
  const saves = createSaves({ storage: () => mem, now: () => clock.now });
  return { mem, clock, saves };
}

const game = (over = {}) => ({ id: "g1", kind: "computer", moves: ["c3-d4"], humanColor: "w", level: 3, ...over });
const online = { role: "guest", code: "K7Q2XM", token: "abcdefgh12345678", game: 2, hostColor: "w" };

test("saqlash, o'qish, o'chirish", () => {
  const { saves, mem } = setup();
  assert.deepEqual(saves.list(), []);
  saves.put(game());
  saves.put(game({ id: "g2", kind: "online", online }));
  assert.equal(saves.get("g1").moves.length, 1);
  assert.deepEqual(saves.get("g2").online, online);
  saves.remove("g1");
  assert.deepEqual(saves.list().map((e) => e.id), ["g2"]);
  saves.remove("g2");
  assert.equal(mem.raw(), null, "hech narsa qolmasa, xotirada iz ham qolmaydi");
});

test("1 hafta o'ynalmagan partiya o'zi o'chadi", () => {
  const { saves, clock, mem } = setup();
  saves.put(game());
  clock.now += SAVE_TTL_MS - 1;
  assert.equal(saves.list().length, 1);
  clock.now += 1;
  assert.equal(saves.list().length, 0);
  assert.equal(mem.raw(), null, "xotiradan ham o'chdi");
});

test("muddat oxirgi yurishdan: ochib ko'rish uzaytirmaydi, yangi yurish uzaytiradi", () => {
  const { saves, clock } = setup();
  const start = clock.now;
  saves.put(game());
  clock.now += 2 * DAY;
  saves.put(game({ level: 5 }));
  assert.equal(saves.get("g1").savedAt, start);
  assert.equal(saves.get("g1").level, 5);
  saves.put(game({ moves: ["c3-d4", "f6-g5"] }));
  assert.equal(saves.get("g1").savedAt, clock.now);
  clock.now += 6 * DAY;
  assert.equal(saves.list().length, 1);
});

test("yangisi birinchi, ko'pi bilan " + MAX_SAVES + " ta", () => {
  const { saves, clock } = setup();
  for (let i = 0; i < MAX_SAVES + 5; i += 1) {
    clock.now += 1000;
    saves.put(game({ id: "g" + i }));
  }
  const ids = saves.list().map((e) => e.id);
  assert.equal(ids.length, MAX_SAVES);
  assert.equal(ids[0], "g" + (MAX_SAVES + 4));
});

test("buzilgan yozuvlar tashlanadi, yaroqlilari qoladi", () => {
  const good = { ...game(), savedAt: 1_800_000_000_000 };
  const bad = [
    null, 5, { ...good, id: "<b>" }, { ...good, kind: "x" }, { ...good, moves: [] }, { ...good, moves: ["c3-d9"] },
    { ...good, humanColor: "z" }, { ...good, level: 9 }, { ...good, savedAt: "bugun" },
    { ...good, id: "o", kind: "online" }, { ...good, id: "o", kind: "online", online: { ...online, code: "12" } }
  ];
  bad.forEach((e) => assert.equal(cleanEntry(e), null, JSON.stringify(e)));
  const { saves } = setup(JSON.stringify([...bad, good]));
  assert.deepEqual(saves.list(), [good]);
  assert.deepEqual(setup("{buzuq").saves.list(), []);
  assert.deepEqual(setup("{}").saves.list(), []);
});

test("kelajakdagi sana partiyani abadiy saqlab qolmaydi", () => {
  const { saves, clock } = setup(JSON.stringify([{ ...game(), savedAt: 1_800_000_000_000 + 400 * DAY }]));
  assert.equal(saves.list()[0].savedAt, clock.now);
  clock.now += SAVE_TTL_MS;
  assert.equal(saves.list().length, 0);
});

test("localStorage taqiqlangan bo'lsa ham xato tashlamaydi", () => {
  const saves = createSaves({ storage: () => { throw new Error("SecurityError"); } });
  assert.deepEqual(saves.list(), []);
  saves.put(game());
  saves.remove("g1");
  assert.equal(saves.get("g1"), null);
});

test("belgilar: oddiy o'yin — tasodifiy, online — xona, tomon va o'yin raqamidan", () => {
  assert.match(makeSaveId(), /^game-[a-z0-9]+-[a-z0-9]+$/);
  assert.notEqual(makeSaveId(), makeSaveId());
  assert.equal(onlineSaveId(online), "online-K7Q2XM-guest-2");
});

test("ro'yxat matnlari", () => {
  assert.equal(timeAgo(5000), "hozirgina");
  assert.equal(timeAgo(5 * 60000), "5 daqiqa oldin");
  assert.equal(timeAgo(3 * 3600000), "3 soat oldin");
  assert.equal(timeAgo(2 * DAY + 5), "2 kun oldin");
  assert.equal(saveTitle(game()), "Kompyuter · 3-daraja");
  const at = 1_800_000_000_000;
  assert.equal(saveDetails({ ...game(), savedAt: at }, at + 2 * DAY), "1-yurish · navbat raqibda · 2 kun oldin");
  assert.equal(saveDetails({ ...game({ moves: ["c3-d4", "f6-g5"] }), savedAt: at }, at), "2-yurish · navbat sizda · hozirgina");
  assert.equal(saveDetails({ ...game({ kind: "two" }), savedAt: at }, at), "1-yurish · navbat qorada · hozirgina");
});

test("CV Chess bilan xotira bo'lishiladi (bitta manzil): kalit alohida", () => {
  assert.equal(SAVES_KEY, "cvshashka.games.v1");
});
