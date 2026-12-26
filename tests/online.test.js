import { test } from "node:test";
import assert from "node:assert/strict";
import { createOnline } from "../js/net/online.js";
import { msg, encode, PROTOCOL_VERSION } from "../js/net/protocol.js";
import { createFakeNetwork, until } from "./helpers/fake-peer.js";

const FAST = {
  pingMs: 10, deadMs: 60, retryMs: 10, giveUpMs: 200, openMs: 300,
  dialMs: 30, probeMs: 30, idleRetryMs: 30, resumeMs: 150
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Bitta o'yinchi: ulanish va unga kelgan hamma hodisalar.
function player(net, opts = {}) {
  const events = [];
  const online = createOnline({ createPeer: net.createPeer, onEvent: (e) => events.push(e), timing: FAST, ...opts });
  const of = (type) => events.filter((e) => e.type === type);
  return {
    online, events,
    statuses: () => of("status").map((e) => e.status),
    messages: () => of("message").map((e) => e.msg),
    readies: () => of("ready"),
    errors: () => of("error").map((e) => e.code),
    room: () => (of("room")[0] || {}).code
  };
}

async function pair(net, hostOpts = {}, guestOpts = {}) {
  const host = player(net, { makeCode: () => "K7Q2XM", ...hostOpts });
  host.online.host();
  await until(() => host.room());
  const guest = player(net, guestOpts);
  guest.online.join(host.room());
  await until(() => host.readies().length === 1 && guest.readies().length === 1);
  return { host, guest };
}

test("xona ochiladi, mehmon qo'shiladi, ikkalasi salomlashadi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  assert.equal(host.room(), "K7Q2XM");
  assert.ok(net.peer("cvshashka-K7Q2XM"));
  assert.deepEqual(host.statuses(), ["opening", "waiting", "connected"]);
  assert.deepEqual(guest.statuses(), ["connecting", "connected"]);
  assert.deepEqual(host.readies()[0], { type: "ready", reconnect: false });
  assert.equal(host.online.role, "host");
  assert.equal(guest.online.role, "guest");
  host.online.close();
  guest.online.close();
});

test("o'yin xabarlari ikki tomonga boradi, ping/pong o'yinga chiqmaydi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  assert.equal(host.online.send(msg.start("w", 1, [], null)), true);
  assert.equal(guest.online.send(msg.move("c3-d4", 1)), true);
  await until(() => guest.messages().length === 1 && host.messages().length === 1);
  await new Promise((r) => setTimeout(r, 40));    // bir necha ping o'tadi
  assert.deepEqual(guest.messages(), [msg.start("w", 1, [], null)]);
  assert.deepEqual(host.messages(), [msg.move("c3-d4", 1)]);
  assert.ok(net.sent.some((raw) => JSON.parse(raw).t === "ping"));
  host.online.close();
  guest.online.close();
});

test("buzuq va noma'lum xabarlar tashlanadi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  const hostSide = net.peer("cvshashka-K7Q2XM").connections.find((c) => c.open);
  hostSide.send("{bad json");
  hostSide.send(JSON.stringify({ v: PROTOCOL_VERSION, t: "chat", text: "salom" }));
  hostSide.send(encode(msg.resign()));
  await until(() => guest.messages().length === 1);
  assert.deepEqual(guest.messages(), [msg.resign()]);
  host.online.close();
  guest.online.close();
});

test("uchinchi odam: 'bu o'yin allaqachon boshlangan'", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  const third = player(net);
  third.online.join("K7Q2XM");
  await until(() => third.errors().length === 1);
  assert.deepEqual(third.errors(), ["full"]);
  assert.equal(third.online.status, "failed");
  assert.equal(host.online.status, "connected");
  assert.equal(host.readies().length, 1);
  host.online.close();
  guest.online.close();
});

test("noto'g'ri kod: 'topilmadi'", async () => {
  const net = createFakeNetwork();
  const guest = player(net);
  guest.online.join("ZZZZZZ");
  await until(() => guest.errors().length === 1);
  assert.deepEqual(guest.errors(), ["not-found"]);
  assert.equal(guest.online.status, "failed");
});

test("kod band bo'lsa yangi kod bilan qayta uriniladi", async () => {
  const net = createFakeNetwork();
  net.createPeer("cvshashka-AAAAAA");
  const codes = ["AAAAAA", "BBBBBB"];
  const host = player(net, { makeCode: () => codes.shift() });
  host.online.host();
  await until(() => host.room());
  assert.equal(host.room(), "BBBBBB");
  assert.equal(host.online.code, "BBBBBB");
  host.online.close();
});

test("versiya mos emas: mehmon xato oladi, xona ochiq qoladi", async () => {
  const net = createFakeNetwork();
  const host = player(net, { makeCode: () => "K7Q2XM" });
  host.online.host();
  await until(() => host.room());
  const raw = net.createPeer();
  await until(() => raw.id);
  const c = raw.connect("cvshashka-K7Q2XM");
  const got = [];
  c.on("data", (d) => got.push(JSON.parse(d)));
  c.on("open", () => c.send(JSON.stringify({ v: PROTOCOL_VERSION + 1, t: "hello", app: "cvshashka", token: "abcdefgh12345678" })));
  await until(() => host.errors().length === 1 && got.length === 1);
  assert.deepEqual(host.errors(), ["version"]);
  assert.equal(got[0].t, "hello", "eski mehmon ham versiyani ko'rib xato chiqaradi");
  assert.equal(host.online.status, "waiting");
  host.online.close();
});

test("uzilish: ikkalasi 'qayta ulanmoqda', mehmon o'zi qayta ulanadi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  net.dropAll();
  await until(() => host.readies().length === 2 && guest.readies().length === 2);
  assert.ok(host.statuses().includes("reconnecting"));
  assert.ok(guest.statuses().includes("reconnecting"));
  assert.deepEqual(host.readies()[1], { type: "ready", reconnect: true });
  assert.equal(host.online.status, "connected");
  guest.online.send(msg.resign());
  await until(() => host.messages().length === 1);
  host.online.close();
  guest.online.close();
});

test("jimlik: ping javobsiz qolsa ulanish o'lik deb topiladi va tiklanadi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  net.muted = true;
  await until(() => guest.statuses().includes("reconnecting") && host.statuses().includes("reconnecting"));
  net.muted = false;
  await until(() => host.online.status === "connected" && guest.online.status === "connected");
  assert.equal(guest.readies().at(-1).reconnect, true);
  host.online.close();
  guest.online.close();
});

test("taklif qiluvchi qaytmasa: 'aloqa uzildi', keyin qayta urinish", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  host.online.close();
  await until(() => guest.online.status === "lost", 1000);
  assert.equal(guest.errors().length, 0);
  guest.online.retry();
  assert.equal(guest.online.status, "reconnecting");
  guest.online.close();
  assert.equal(guest.online.status, "closed");
});

test("yopilgandan keyin hech narsa yuborilmaydi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  guest.online.close();
  assert.equal(guest.online.send(msg.resign()), false);
  await until(() => host.online.status === "reconnecting");
  host.online.close();
});

test("kutayotgan xona: broker bir lahza uzilsa xona o'chmaydi, o'sha kod bilan qayta ochiladi", async () => {
  const net = createFakeNetwork();
  const host = player(net, { makeCode: () => "K7Q2XM" });
  host.online.host();
  await until(() => host.online.status === "waiting");
  net.offline = true;
  net.peer("cvshashka-K7Q2XM").loseBroker();
  assert.equal(host.online.status, "offline");
  await wait(40);                               // internet yo'q: bir necha urinish bekor ketadi
  assert.equal(host.online.status, "offline");
  net.offline = false;
  await until(() => host.online.status === "waiting");
  assert.deepEqual(host.errors(), []);
  assert.equal(host.events.filter((e) => e.type === "room").length, 1, "havola o'zgarmagan");
  const guest = player(net);
  guest.online.join("K7Q2XM");
  await until(() => host.readies().length === 1 && guest.readies().length === 1);
  host.online.close();
  guest.online.close();
});

test("xona hali ochilmagan bo'lsa, tarmoq xatosi darhol aytiladi", async () => {
  const net = createFakeNetwork();
  const host = player(net, { makeCode: () => "K7Q2XM" });
  host.online.host();
  net.peer("cvshashka-K7Q2XM").emit("error", { type: "network" });
  assert.deepEqual(host.errors(), ["network"]);
  assert.equal(host.online.status, "failed");
});

test("do'st tabni yopib havolani yangi tabda ochsa, o'yinga qaytadi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  guest.online.close();                         // eski tab yopildi, belgisi ham ketdi
  await until(() => host.online.status === "reconnecting");
  const again = player(net);
  again.online.join("K7Q2XM");
  await until(() => again.readies().length === 1);
  assert.equal(host.online.status, "connected");
  assert.deepEqual(again.errors(), []);
  host.online.close();
  again.online.close();
});

test("eski tab jim o'lgan bo'lsa (yopilish xabari kelmagan), yangi tab baribir kiradi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net, { timing: { ...FAST, deadMs: 5000 } });
  const guestPeer = [...net.peers.values()].find((p) => p.id !== "cvshashka-K7Q2XM");
  guestPeer.connections.forEach((c) => { c.send = () => {}; });   // javob bera olmaydi
  const again = player(net);
  again.online.join("K7Q2XM");
  await until(() => again.readies().length === 1);
  assert.deepEqual(again.errors(), []);
  assert.equal(host.online.status, "connected");
  host.online.close();
  guest.online.close();
  again.online.close();
});

test("nusxalangan tab: eskisi 'boshqa oynada ochildi' deydi va ulanishni tortib olmaydi", async () => {
  const net = createFakeNetwork();
  const token = "abcdefgh12345678";
  const { host, guest } = await pair(net, {}, { token });
  const copy = player(net, { token });
  copy.online.join("K7Q2XM");
  await until(() => copy.readies().length === 1 && guest.online.status === "failed");
  assert.deepEqual(guest.errors(), ["replaced"]);
  const before = host.readies().length;
  await wait(400);                              // eski ulanish yopilganidan keyin ham tinch
  assert.equal(host.readies().length, before);
  assert.equal(host.online.status, "connected");
  assert.equal(copy.online.status, "connected");
  host.online.close();
  copy.online.close();
});

test("sekin tarmoq: ochilayotgan ulanish keyingi urinish bilan uzib qo'yilmaydi", async () => {
  const net = createFakeNetwork();
  const slow = { ...FAST, dialMs: 5000, giveUpMs: 1000 };
  const { host, guest } = await pair(net, {}, { timing: slow });
  net.connectDelay = 60;                        // urinishlar oralig'idan (10 ms) ancha uzoq
  net.dropAll();
  await until(() => guest.readies().length === 2 && host.readies().length === 2);
  assert.equal(guest.online.status, "connected");
  host.online.close();
  guest.online.close();
});

test("'aloqa uzildi'dan keyin ham mehmon jim qayta teradi: do'st xonani qayta ochsa, o'zi ulanadi", async () => {
  const net = createFakeNetwork();
  const { host, guest } = await pair(net);
  host.online.close();
  await until(() => guest.online.status === "lost", 1000);
  const back = player(net);
  back.online.host("K7Q2XM");                   // saqlangan o'yin o'sha kod bilan davom etadi
  await until(() => guest.online.status === "connected" && back.readies().length === 1);
  assert.equal(back.room(), "K7Q2XM");
  back.online.close();
  guest.online.close();
});

test("davom ettirish: kod hali band bo'lsa kutiladi, bo'shagach o'sha kod bilan ochiladi", async () => {
  const net = createFakeNetwork();
  const stale = net.createPeer("cvshashka-K7Q2XM");
  const host = player(net);
  host.online.host("K7Q2XM");
  await wait(40);
  assert.equal(host.online.status, "opening");
  stale.destroy();
  await until(() => host.room());
  assert.equal(host.room(), "K7Q2XM");
  host.online.close();
});

test("davom ettirish: kod bo'shamasa — xato", async () => {
  const net = createFakeNetwork();
  net.createPeer("cvshashka-K7Q2XM");
  const host = player(net);
  host.online.host("K7Q2XM");
  await until(() => host.errors().length === 1);
  assert.deepEqual(host.errors(), ["id-taken"]);
});

test("saqlangan o'yin, mehmon birinchi qaytdi: xona yo'q bo'lsa ham kutadi, ochilgach ulanadi", async () => {
  const net = createFakeNetwork();
  const guest = player(net);
  guest.online.join("K7Q2XM", { wait: true });
  await until(() => guest.online.status === "waiting");
  await wait(350);                              // openMs dan uzoq
  assert.deepEqual(guest.errors(), []);
  const host = player(net);
  host.online.host("K7Q2XM");
  await until(() => guest.online.status === "connected" && host.online.status === "connected");
  host.online.close();
  guest.online.close();
});

test("server umuman javob bermasa: xona ochish ham muddat bilan tugaydi", async () => {
  const net = createFakeNetwork();
  const silent = (id) => { const p = net.createPeer(id); p.emit = () => {}; return p; };
  const host = player({ createPeer: silent });
  host.online.host();
  await until(() => host.errors().length === 1);
  assert.deepEqual(host.errors(), ["network"]);
  assert.equal(host.online.status, "failed");
});
