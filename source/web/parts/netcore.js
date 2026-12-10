// ------------------------------------------------------------------ online play: lockstep core (no DOM)
// Both browsers run the same LiveGame (same decks, seed and first player). Every decision of a person goes to the
// other browser: answers to the engine's questions ("ans", numbered per seat) and the actions taken in the main phase
// ("act", replayed in order). The engine is deterministic, so both games stay identical.
function makeNetCore(getG, send) {
  const N = { seqOut: 0, seqIn: 0, ans: new Map(), waiters: new Map(), acts: [], actWake: null, closed: false, onClose: null };
  const isCard = (v) => v && typeof v === "object" && typeof v.name === "string" && "type" in v && Array.isArray(v.domains) && v.uid == null;
  // Where a card is: [zone, ...] that the other browser can follow in its own copy of the game.
  function cardPath(g, c) {
    for (const p of g.players) for (const k of Object.keys(p)) {
      const v = p[k];
      if (v === c) return ["pk", p.idx, k];
      if (Array.isArray(v)) { const i = v.indexOf(c); if (i >= 0) return ["pa", p.idx, k, i]; }
      if (v && typeof v === "object" && !Array.isArray(v) && k === "deck") for (const k2 of Object.keys(v)) { const w = v[k2]; if (w === c) return ["pd", p.idx, k2]; if (Array.isArray(w)) { const i = w.indexOf(c); if (i >= 0) return ["pda", p.idx, k2, i]; } }
    }
    for (const u of g.units) { if (u.card === c) return ["uc", u.uid]; const i = (u.equipment || []).indexOf(c); if (i >= 0) return ["ue", u.uid, i]; }
    for (const b of g.battlefields) { if (b.card === c) return ["bc", b.idx]; const i = (b.gear || []).findIndex((d) => d.card === c); if (i >= 0) return ["bg", b.idx, i]; if (b.hidden && b.hidden.card === c) return ["bh", b.idx]; }
    const ci = g.chain.findIndex((it) => it.card === c); if (ci >= 0) return ["cc", ci];
    return null;
  }
  function cardAt(g, a) {
    const P = (i) => g.players[i], U = (id) => g.units.find((u) => u.uid === id), B = (i) => g.battlefields[i];
    switch (a[0]) {
      case "pk": return P(a[1])[a[2]];
      case "pa": return P(a[1])[a[2]][a[3]];
      case "pd": return P(a[1]).deck[a[2]];
      case "pda": return P(a[1]).deck[a[2]][a[3]];
      case "uc": return U(a[1]).card;
      case "ue": return U(a[1]).equipment[a[2]];
      case "bc": return B(a[1]).card;
      case "bg": return B(a[1]).gear[a[2]].card;
      case "bh": return B(a[1]).hidden.card;
      case "cc": return g.chain[a[1]].card;
    }
    return null;
  }
  function enc(v, d = 0) {
    const g = getG();
    if (v === undefined) return { $: "U" };
    if (v === null || typeof v !== "object") return v;
    if (d > 8) return null;
    if (Array.isArray(v)) return v.map((x) => enc(x, d + 1));
    if (v instanceof Map) return { $: "M", e: [...v].map(([k, x]) => [enc(k, d + 1), enc(x, d + 1)]) };
    if (v instanceof Set) return { $: "S", e: [...v].map((x) => enc(x, d + 1)) };
    if (v.uid != null && v.card) return { $: "u", i: v.uid };
    if (g.players.includes(v)) return { $: "p", i: v.idx };
    if (g.battlefields.includes(v)) return { $: "b", i: v.idx };
    const ci = g.chain.indexOf(v); if (ci >= 0) return { $: "ch", i: ci };
    if (isCard(v)) { const a = cardPath(g, v); if (a) return { $: "c", a }; console.warn("online: card not found", v.name); return { $: "cn", n: v.name }; }
    const o = {}; for (const k of Object.keys(v)) if (typeof v[k] !== "function") o[k] = enc(v[k], d + 1);
    return { $: "o", v: o };
  }
  function dec(v) {
    const g = getG();
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(dec);
    switch (v.$) {
      case "U": return undefined;
      case "M": return new Map(v.e.map(([k, x]) => [dec(k), dec(x)]));
      case "S": return new Set(v.e.map(dec));
      case "u": return g.units.find((u) => u.uid === v.i) || null;
      case "p": return g.players[v.i];
      case "b": return g.battlefields[v.i];
      case "ch": return g.chain[v.i];
      case "c": { try { return cardAt(g, v.a); } catch (e) { return null; } }
      case "cn": return null;
      case "o": { const o = {}; for (const k of Object.keys(v.v)) o[k] = dec(v.v[k]); return o; }
    }
    return v;
  }
  function recv(m) {
    if (m.k === "ans") { const w = N.waiters.get(m.s); if (w) { N.waiters.delete(m.s); w(m); } else N.ans.set(m.s, m); }
    else if (m.k === "act") { N.acts.push(m); }
    if (N.actWake) { const f = N.actWake; N.actWake = null; f(); }
  }
  const waitAns = (s) => new Promise((res) => { if (N.ans.has(s)) { const m = N.ans.get(s); N.ans.delete(s); res(m); } else N.waiters.set(s, res); });
  // The local person's UI: answers are sent as they are given.
  function localUi(real) {
    return new Proxy(real, { get(t, m) {
      const f = t[m]; if (typeof f !== "function") return f;
      return (...args) => { const s = N.seqOut++; const r = f.apply(t, args);
        Promise.resolve(r).then((v) => { if (!N.closed) send({ k: "ans", s, m, v: enc(v) }); }, () => {});
        return r; };
    } });
  }
  // The other person's seat: each question waits for their answer; their main phase replays their actions.
  function remoteUi(real) {
    return new Proxy({}, { get(_, m) {
      if (typeof real[m] !== "function") return undefined;
      if (m === "main") return async (g, p) => {
        const s = N.seqIn++;
        for (;;) {
          if (N.acts.length) { const a = N.acts.shift(); await g[a.m](p, ...dec(a.a)); g.onUpdate(); continue; }
          if (N.ans.has(s)) { N.ans.delete(s); return; }
          await new Promise((r) => (N.actWake = r));
        }
      };
      return async () => { const s = N.seqIn++; const msg = await waitAns(s); if (msg.m !== m) console.warn(`online: expected ${m}, got ${msg.m}`); return dec(msg.v); };
    } });
  }
  // A main-phase action of the local person: sent before it runs, so card positions match on both sides.
  function sendAct(m, a) { send({ k: "act", m, a: enc(a) }); }
  return Object.assign(N, { enc, dec, recv, localUi, remoteUi, sendAct });
}
if (typeof module !== "undefined") module.exports = { makeNetCore };
