// PeerJS o'rniga soxta tarmoq: bir jarayon ichidagi "peer"lar bir-biriga ulanadi, xabarlar navbat bilan
// (setImmediate) yetkaziladi. Uzilish (dropAll) va jimlik (mute) ni sinash mumkin.

class Emitter {
  constructor() { this.handlers = {}; }
  on(event, cb) { (this.handlers[event] ||= []).push(cb); return this; }
  emit(event, ...args) { (this.handlers[event] || []).slice().forEach((cb) => cb(...args)); }
}

const later = (fn) => setImmediate(fn);

class FakeConnection extends Emitter {
  constructor(net, peerId) {
    super();
    this.net = net;
    this.peer = peerId;
    this.open = false;
    this.other = null;
  }
  send(data) {
    if (!this.open) return;
    if (this.net.muted) return;
    const other = this.other;
    this.net.sent.push(data);
    later(() => { if (other.open) other.emit("data", data); });
  }
  close() {
    if (!this.open && !this.other.open) return;
    const pair = [this, this.other];
    pair.forEach((c) => { c.open = false; });
    later(() => pair.forEach((c) => c.emit("close")));
  }
}

class FakePeer extends Emitter {
  constructor(net, id) {
    super();
    this.net = net;
    this.destroyed = false;
    this.disconnected = false;
    this.connections = [];
    if (id && net.peers.has(id)) {
      this.id = null;
      later(() => this.emit("error", { type: "unavailable-id" }));
      return;
    }
    this.id = id || "peer-" + (net.nextId += 1);
    net.peers.set(this.id, this);
    later(() => { if (!this.destroyed) this.emit("open", this.id); });
  }
  connect(targetId) {
    const local = new FakeConnection(this.net, targetId);
    const remote = new FakeConnection(this.net, this.id);
    local.other = remote;
    remote.other = local;
    this.connections.push(local);
    later(() => {
      const target = this.net.peers.get(targetId);
      if (!target || target.destroyed || this.net.unreachable) {
        if (!target || target.destroyed) this.emit("error", { type: "peer-unavailable" });
        return;
      }
      target.connections.push(remote);
      target.emit("connection", remote);
      local.open = true;
      remote.open = true;
      local.emit("open");
      remote.emit("open");
    });
    return local;
  }
  reconnect() { this.disconnected = false; }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.net.peers.get(this.id) === this) this.net.peers.delete(this.id);
    this.connections.forEach((c) => c.close());
    later(() => this.emit("close"));
  }
}

export function createFakeNetwork() {
  const net = {
    peers: new Map(),
    nextId: 0,
    muted: false,
    unreachable: false,
    sent: [],
    createPeer: (id) => new FakePeer(net, id),
    // Hamma ochiq ulanishlar uziladi (Wi-Fi bir lahza o'chgandek).
    dropAll() {
      net.peers.forEach((p) => p.connections.forEach((c) => c.close()));
    },
    peer(id) { return net.peers.get(id); }
  };
  return net;
}

export async function until(pred, ms = 2000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("kutish muddati tugadi");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
