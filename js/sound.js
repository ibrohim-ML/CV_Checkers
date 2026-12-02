// ---------- Ovozli javob (Web Audio, fayl kerak emas) ----------
// Asosiy ovoz — yog'och taxtaga yog'och dona qo'yilgandagi qisqa "tiq": o'tkir chertish,
// yog'och tanasining bo'g'iq zarbi va bir necha qisqa so'nuvchi rezonans.
const sfx = (() => {
  let ctx = null;
  let master = null;
  let noise = null;
  let enabled = true;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      // Bir vaqtda bir nechta zarba kelsa ham ovoz "yorilib" ketmasin.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(comp).connect(ctx.destination);
      // Bir marta yaratiladigan oq shovqin (har zarbada qayta ishlatiladi).
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function envelope(c, t, peak, decay) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    return g;
  }

  function noiseBurst(c, t, filterType, freq, q, peak, decay) {
    const src = c.createBufferSource();
    src.buffer = noise;
    const f = c.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(envelope(c, t, peak, decay)).connect(master);
    src.start(t, Math.random() * 0.1);
    src.stop(t + decay + 0.02);
  }

  function mode(c, t, freq, peak, decay) {
    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.96, t + decay);
    osc.connect(envelope(c, t, peak, decay)).connect(master);
    osc.start(t);
    osc.stop(t + decay + 0.02);
  }

  // Dona taxtaga tekkandagi "tiq". gain — kuchi, pitch — balandligi (kichik dona = yuqoriroq).
  function woodHit({ gain = 0.8, pitch = 1, delay = 0 } = {}) {
    const c = enabled ? ensure() : null;
    if (!c) return;
    const t = c.currentTime + delay;
    noiseBurst(c, t, "highpass", 3200 * pitch, 0.7, 0.55 * gain, 0.012);  // o'tkir chertish
    noiseBurst(c, t, "bandpass", 950 * pitch, 2.8, 1.1 * gain, 0.07);     // yog'och tanasi
    mode(c, t, 420 * pitch, 0.55 * gain, 0.085);                          // asosiy rezonans
    mode(c, t, 1130 * pitch, 0.22 * gain, 0.045);
    mode(c, t, 2350 * pitch, 0.08 * gain, 0.025);
  }

  // Yumshoq yog'och "ksilofon" ohangi — damka va o‘yin tugashi uchun.
  function woodNote(freq, { gain = 0.12, delay = 0 } = {}) {
    const c = enabled ? ensure() : null;
    if (!c) return;
    const t = c.currentTime + delay;
    mode(c, t, freq, gain, 0.45);
    mode(c, t, freq * 3.9, gain * 0.18, 0.08);
    noiseBurst(c, t, "bandpass", freq * 2, 3, gain * 0.5, 0.02);
  }

  return {
    unlock: ensure,
    isEnabled: () => enabled,
    setEnabled(v) { enabled = v; },
    grab() { woodHit({ gain: 0.2, pitch: 1.6 }); },
    tick() { woodHit({ gain: 0.07, pitch: 2.2 }); },
    move() { woodHit({ gain: 0.9, pitch: 1 }); },
    capture() {
      woodHit({ gain: 1, pitch: 0.85 });
      woodHit({ gain: 0.5, pitch: 1.2, delay: 0.045 });
    },
    castle() {
      woodHit({ gain: 0.85, pitch: 1 });
      woodHit({ gain: 0.75, pitch: 0.92, delay: 0.13 });
    },
    check() {
      woodNote(659, { delay: 0.1 });
      woodNote(523, { delay: 0.22 });
    },
    cancel() { woodHit({ gain: 0.3, pitch: 0.72 }); },
    promoteAsk() { woodNote(784, { gain: 0.09 }); },
    promote() { [523, 659, 784, 1047].forEach((f, i) => woodNote(f, { gain: 0.1, delay: 0.08 + i * 0.07 })); },
    gameOver(decisive) {
      const notes = decisive ? [523, 659, 784, 1047] : [523, 494, 440];
      notes.forEach((f, i) => woodNote(f, { gain: 0.14, delay: 0.15 + i * 0.16 }));
    }
  };
})();

export { sfx };
