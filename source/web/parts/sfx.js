
// ------------------------------------------------------------------ sound effects
// Every sound is synthesised live with the Web Audio API (oscillators + filtered noise): no audio files, no music, nothing to license.
const SFX = (() => {
  let ctx = null, master = null, noiseBuf = null;
  const last = new Map();
  const S = { on: store.get("rb-sfx") !== "0", vol: +(store.get("rb-vol") || 0.6) };
  const init = () => {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    master = ctx.createGain(); master.gain.value = S.vol; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  };
  ["pointerdown", "keydown"].forEach((ev) => window.addEventListener(ev, init, { capture: true, passive: true })); // browsers only start audio after a gesture
  const env = (g, t, a, d, v) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  // A tone: freq (Hz), dur (s); o: type, vol, at (delay), slide (end freq), a (attack)
  const tone = (f, dur, o = {}) => {
    const t = ctx.currentTime + (o.at || 0), osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || "sine"; osc.frequency.setValueAtTime(f, t); if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
    if (o.det) osc.detune.value = o.det;
    env(g, t, o.a || 0.005, dur, o.vol || 0.2); osc.connect(g); g.connect(master); osc.start(t); osc.stop(t + (o.a || 0.005) + dur + 0.05);
  };
  // Filtered noise: o: ft (filter type), f (cutoff), f2 (end cutoff), q, vol, at, a
  const noise = (dur, o = {}) => {
    const t = ctx.currentTime + (o.at || 0), src = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true; fl.type = o.ft || "bandpass"; fl.frequency.setValueAtTime(o.f || 1000, t); if (o.f2) fl.frequency.exponentialRampToValueAtTime(o.f2, t + dur); fl.Q.value = o.q || 1;
    env(g, t, o.a || 0.005, dur, o.vol || 0.2); src.connect(fl); fl.connect(g); g.connect(master); src.start(t, Math.random() * 0.5); src.stop(t + (o.a || 0.005) + dur + 0.05);
  };
  const bell = (f, at = 0, vol = 0.12, dur = 0.9) => { tone(f, dur, { at, vol }); tone(f * 2.76, dur * 0.4, { at, vol: vol * 0.25 }); tone(f * 5.4, dur * 0.2, { at, vol: vol * 0.1 }); };
  const SOUNDS = {
    click: () => { tone(1100, 0.035, { vol: 0.07, type: "triangle" }); noise(0.02, { ft: "highpass", f: 4000, vol: 0.03 }); },
    select: () => tone(1500, 0.05, { vol: 0.06, slide: 1900 }),
    card: () => { noise(0.18, { f: 1800, f2: 400, q: 0.8, vol: 0.12, a: 0.02 }); tone(150, 0.16, { type: "triangle", vol: 0.22, slide: 70, at: 0.12 }); },
    botcard: () => { noise(0.18, { f: 1400, f2: 350, q: 0.8, vol: 0.09, a: 0.02 }); tone(120, 0.16, { type: "triangle", vol: 0.18, slide: 60, at: 0.12 }); },
    spell: () => { [660, 990, 1320, 1760].forEach((f, i) => tone(f, 0.35, { at: i * 0.05, vol: 0.06, det: (i % 2 ? 8 : -8) })); noise(0.4, { ft: "highpass", f: 5000, vol: 0.04, a: 0.05 }); },
    gear: () => { tone(1250, 0.3, { type: "square", vol: 0.03 }); tone(1870, 0.25, { vol: 0.06 }); tone(2890, 0.15, { vol: 0.04 }); noise(0.05, { ft: "highpass", f: 3000, vol: 0.06 }); },
    draw: () => noise(0.09, { f: 2500, f2: 5000, q: 1.5, vol: 0.08, a: 0.01 }),
    move: () => noise(0.28, { ft: "lowpass", f: 500, f2: 1800, vol: 0.12, a: 0.06 }),
    hit: () => { noise(0.12, { ft: "lowpass", f: 900, vol: 0.25 }); tone(95, 0.15, { vol: 0.25, slide: 45 }); },
    death: () => { tone(220, 0.55, { type: "sawtooth", vol: 0.05, slide: 55 }); noise(0.45, { ft: "lowpass", f: 400, f2: 80, vol: 0.18, a: 0.01 }); tone(70, 0.4, { vol: 0.2, slide: 40, at: 0.05 }); },
    clash: () => { noise(0.08, { ft: "highpass", f: 2500, vol: 0.12 }); tone(1800, 0.4, { type: "triangle", vol: 0.06 }); tone(2430, 0.35, { vol: 0.05, at: 0.01 }); tone(3100, 0.25, { vol: 0.03, at: 0.02 }); tone(110, 0.2, { vol: 0.15, slide: 60 }); },
    score: () => [784, 988, 1175, 1568].forEach((f, i) => bell(f, i * 0.09, 0.09, 0.7)),
    scoreBot: () => [523, 466, 392].forEach((f, i) => bell(f, i * 0.12, 0.08, 0.6)),
    turnMe: () => { bell(523, 0, 0.12, 1.2); bell(784, 0.08, 0.08, 1.0); },
    turnBot: () => { bell(330, 0, 0.1, 1.0); bell(311, 0.1, 0.06, 0.8); },
    rune: () => { tone(1400, 0.08, { vol: 0.05 }); tone(2100, 0.06, { vol: 0.03, at: 0.02 }); },
    buff: () => { tone(400, 0.3, { vol: 0.07, slide: 1200, a: 0.02 }); tone(800, 0.25, { vol: 0.04, slide: 2000, at: 0.05 }); },
    stun: () => { tone(1200, 0.4, { type: "square", vol: 0.025, slide: 300 }); tone(900, 0.3, { vol: 0.05, slide: 1300, at: 0.05 }); },
    point: () => bell(1320, 0, 0.06, 0.3),
    win: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.5, { type: "triangle", at: i * 0.13, vol: 0.12 })); [1047, 1319, 1568].forEach((f) => bell(f, 0.55, 0.07, 1.6)); },
    lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, 0.55, { type: "triangle", at: i * 0.22, vol: 0.1, slide: f * 0.97 })),
    error: () => { tone(200, 0.08, { type: "square", vol: 0.04 }); tone(160, 0.1, { type: "square", vol: 0.04, at: 0.1 }); },
  };
  const play = (name, delay = 0) => {
    if (!S.on || !SOUNDS[name] || !init() || ctx.state !== "running") return;
    const t = performance.now(); if (t - (last.get(name) || 0) < 70) return; last.set(name, t);
    if (delay) setTimeout(() => { try { SOUNDS[name](); } catch (e) {} }, delay); else try { SOUNDS[name](); } catch (e) {}
  };
  // A burst of game events: play the distinct sounds a little apart, the most important first.
  const ORDER = ["win", "lose", "turnMe", "turnBot", "score", "scoreBot", "clash", "death", "hit", "spell", "gear", "card", "botcard", "stun", "buff", "move", "draw", "rune", "point"];
  const burst = (names) => { [...new Set(names)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).slice(0, 4).forEach((n, i) => play(n, i * 90)); };
  const setOn = (v) => { S.on = v; store.set("rb-sfx", v ? "1" : "0"); if (v) play("click"); };
  const setVol = (v) => { S.vol = v; store.set("rb-vol", String(v)); if (master) master.gain.value = v; };
  return { play, burst, setOn, setVol, S, names: Object.keys(SOUNDS) };
})();
// Quiet click on every button press (game events have their own sounds).
document.addEventListener("click", (e) => { if (e.target.closest("button, [role=button], .mtile, select, input[type=checkbox]")) SFX.play("click"); }, true);
