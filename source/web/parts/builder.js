// ------------------------------------------------------------------ deck builder
// Deck JSON: {name, legend, champion, main: {cardName: count}, runes: {"Fury Rune": n}, battlefields: [3 names]}
let B = null, bPage = 1;
const PAGE = 36;
const sigFits = (c, tag) => c.champTag === tag || c.tags.includes(tag);
const savedDecks = () => { try { return JSON.parse(store.get("rb-decks") || "[]"); } catch { return []; } };
const allCards = () => RB.uniqueCards(pool);
const byName = (n) => pool[n];

function bNewDeck(legend) {
  const legs = RB.legendsWithChampions(pool);
  legend = legend || legs[0];
  const b = { name: "New deck", legend: legend.name, champion: null, main: {}, runes: {}, battlefields: [], saved: null };
  bSetLegend(b, legend.name);
  const bfs = RB.makeRng(Date.now() % 1e6).shuffle(allCards().filter((c) => c.type === "Battlefield" && !c.banned));
  b.battlefields = bfs.slice(0, 3).map((c) => c.name);
  return b;
}
function bSetLegend(b, name) {
  const leg = byName(name);
  b.legend = name;
  const tag = leg.champTag, ident = new Set(leg.domains);
  const champs = bChampions(leg);
  if (!champs.some((c) => c.name === b.champion)) b.champion = champs[0]?.name || null;
  for (const k of Object.keys(b.main)) { const c = byName(k); if (!c || !c.domains.every((d) => ident.has(d)) || (c.signature && !sigFits(c, tag))) delete b.main[k]; }
  const doms = leg.domains.length ? leg.domains : ["Fury"];
  b.runes = {};
  doms.forEach((d, i) => (b.runes[d + " Rune"] = Math.floor(12 / doms.length) + (i < 12 % doms.length ? 1 : 0)));
}
function bChampions(leg) {
  return allCards().filter((c) => c.isChampion && c.champTag === leg.champTag && c.domains.every((d) => leg.domains.includes(d)) && !c.banned);
}
function bToJson(b) {
  return { name: b.name, legend: b.legend, champion: b.champion, main: { ...b.main }, runes: { ...b.runes }, battlefields: [...b.battlefields], ...(b.main["Neeko - Blending In"] && b.neeko ? { neeko: [...b.neeko] } : {}) };
}
function bFromJson(d) {
  return { name: d.name || "Deck", legend: d.legend, champion: d.champion, main: { ...(d.main || {}) }, runes: { ...(d.runes || {}) }, battlefields: [...(d.battlefields || [])], neeko: Array.isArray(d.neeko) ? [...d.neeko] : null, saved: d.name || null };
}
function bCount(b, c) {
  // copies of this card by base name, the chosen champion included
  let n = 0;
  for (const [k, v] of Object.entries(b.main)) { const x = byName(k); if (x && x.baseName === c.baseName) n += v; }
  if (b.champion && byName(b.champion)?.baseName === c.baseName) n++;
  return n;
}
function bTotal(b) { return Object.values(b.main).reduce((a, v) => a + v, 0) + (b.champion ? 1 : 0); }
function bSigs(b) { return Object.entries(b.main).reduce((a, [k, v]) => a + (byName(k)?.signature ? v : 0), 0); }
function bCanAdd(b, c) {
  if (bCount(b, c) >= 3 && c.baseName !== "Spiderling") return "Limit 3 copies"; // Spiderling: "Your deck can have any number of cards named Spiderling"
  if (c.signature && bSigs(b) >= 3) return "Limit 3 signature cards";
  return null;
}
function bAdd(c, k = 1) {
  if (k > 0) { const why = bCanAdd(B, c); if (why) { bToast(why); return; } B.main[c.name] = (B.main[c.name] || 0) + 1; }
  else if (B.main[c.name]) { B.main[c.name]--; if (!B.main[c.name]) delete B.main[c.name]; }
  bRender(false);
}
function bValidate(b) {
  try { return RB.deckFromJson(bToJson(b), pool).errors; } catch (e) { return [e.message]; }
}

function bPool() {
  const leg = byName(B.legend), tag = leg.champTag, ident = new Set(leg.domains);
  const q = $("bSearch").value.trim().toLowerCase(), ty = $("bType").value, cost = $("bCost").value, sup = $("bSup").checked;
  return allCards().filter((c) => ["Unit", "Spell", "Gear"].includes(c.type) && !c.isToken && !c.banned && c.domains.every((d) => ident.has(d))
      && (!c.signature || sigFits(c, tag)) && (!ty || c.type === ty)
      && (cost === "" || (cost === "7" ? c.energy >= 7 : c.energy === +cost))
      && (!sup || !RB.profile(c).unsupported.length)
      && (!q || (c.name + " " + c.text + " " + c.tags.join(" ")).toLowerCase().includes(q)))
    .sort((a, b) => a.energy - b.energy || a.name.localeCompare(b.name));
}

function builderOpen() {
  if (!B) {
    const sel = decks.find((d) => d.id === $("myDeck").value);
    B = sel && sel.json ? bFromJson(sel.json) : bNewDeck(sel && sel.legend);
  }
  bRender(true);
}

function bRender(full) {
  const leg = byName(B.legend);
  if (full) {
    const saved = savedDecks();
    $("bSaved").innerHTML = `<option value="">— choose a saved deck —</option>` + saved.map((d) => `<option ${d.name === B.saved ? "selected" : ""}>${esc(d.name)}</option>`).join("");
    $("bName").value = B.name;
    $("bLegend").innerHTML = RB.legendsWithChampions(pool).map((l) => `<option ${l.name === B.legend ? "selected" : ""}>${esc(l.name)}</option>`).join("");
    $("bChamp").innerHTML = bChampions(leg).map((c) => `<option ${c.name === B.champion ? "selected" : ""}>${esc(c.name)}</option>`).join("");
    const bfs = allCards().filter((c) => c.type === "Battlefield" && !c.banned).sort((a, b) => a.name.localeCompare(b.name));
    bBfSlots();
    bPage = 1;
  }
  // Neeko - Blending In: 3 more legends chosen at deck building
  { const row = $("bNeekoRow"), has = !!B.main["Neeko - Blending In"]; row.hidden = !has;
    if (has) { const legs = RB.legendsWithChampions(pool).filter((l) => l.name !== B.legend).map((l) => l.name);
      B.neeko = (B.neeko || []).filter((n) => legs.includes(n)); for (const n of legs) if (B.neeko.length < 3 && !B.neeko.includes(n)) B.neeko.push(n);
      row.innerHTML = [0, 1, 2].map((i) => `<label style="flex:1 1 160px">Neeko: legend ${i + 1}<select data-neeko="${i}">${legs.map((n) => `<option ${n === B.neeko[i] ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`).join(""); } }
  // runes
  const rk = Object.keys(B.runes);
  $("bRuneRow").innerHTML = rk.length === 2
    ? `<label style="flex:1 1 260px">Runes: ${rk.map((k) => `<span class="rchip" style="--g:${dcol(k.split(" ")[0])}">${DOMPL[k.split(" ")[0]] || k} <b>${B.runes[k]}</b></span>`).join(" ")}
        <input type="range" min="0" max="12" value="${B.runes[rk[0]]}" id="bRuneSplit" aria-label="Rune split"></label>`
    : `<span class="note">Runes: ${rk.map((k) => `${k} × ${B.runes[k]}`).join(", ")}</span>`;
  // stats
  const tot = bTotal(B), errs = bValidate(B), cnt = { Unit: 0, Spell: 0, Gear: 0 }, curve = Array(8).fill(0);
  for (const [k, v] of Object.entries(B.main)) { const c = byName(k); if (!c) continue; cnt[c.type] = (cnt[c.type] || 0) + v; curve[Math.min(7, c.energy)] += v; }
  if (B.champion) { cnt.Unit++; curve[Math.min(7, byName(B.champion).energy)]++; }
  const mx = Math.max(1, ...curve);
  $("bStat").innerHTML = `<div class="bsum"><div class="bnum ${tot >= 40 ? "ok" : ""}"><b>${tot}</b><small>/ 40+ cards</small></div>
      <div class="bmix"><span>Units <b>${cnt.Unit}</b></span><span>Spells <b>${cnt.Spell}</b></span><span>Gear <b>${cnt.Gear}</b></span><span>Signatures <b>${bSigs(B)}/3</b></span></div>
      <div class="curve" aria-label="Cost curve">${curve.map((v, i) => `<span title="${v} cards costing ${i}${i === 7 ? "+" : ""} Energy"><i style="height:${(v / mx) * 100}%"></i><small>${i}${i === 7 ? "+" : ""}</small></span>`).join("")}</div></div>
    <div class="legal ${errs.length ? "bad" : "ok"}">${errs.length ? "Illegal: " + esc(errs.slice(0, 3).join("; ")) + (errs.length > 3 ? ` (and ${errs.length - 3} more)` : "") : "Deck is legal"}</div>`;
  bDeckList(tot);
  // grid
  const list = bPool(), shown = list.slice(0, PAGE * bPage);
  $("bGrid").innerHTML = shown.map((c) => {
    const n = B.main[c.name] || 0, full = bCanAdd(B, c);
    return `<div class="ci ${n ? "in" : ""}">${cardFrame(c, `data-bcard="${esc(c.name)}"`)}
      <div class="cnt"><button data-bdec="${esc(c.name)}" ${n ? "" : "disabled"} aria-label="Remove copy">−</button><b>${n}</b><button data-binc="${esc(c.name)}" ${full ? `disabled title="${full}"` : ""} aria-label="Add copy">+</button></div></div>`;
  }).join("") || '<p class="empty">No cards match these filters.</p>';
  $("bMore").hidden = list.length <= shown.length;
  $("bMore").textContent = `Show more (${list.length - shown.length})`;
}

// Deck list on the right (Hearthstone-style). Click a row or drag it out of the panel to remove one copy.
function bDeckRow(c, v, champ = false) {
  const u = imgUrl(c), d = c.domains[0];
  const pw = c.power ? `<span class="dp">${Array.from({ length: c.power }, (_, i) => { const dd = c.domains[i % Math.max(1, c.domains.length)] || "Rune"; return `<i class="ri ri-${DOMCOL[dd] ? dd.toLowerCase() : "rune"}"></i>`; }).join("")}</span>` : "";
  return `<div class="drow${champ ? " champ" : ""}" ${champ ? "" : `data-bdrow="${esc(c.name)}" role="button" tabindex="0" aria-label="${esc(c.name)}, ${v} in deck. Remove one copy"`} title="${esc(c.name)}${champ ? " (champion)" : ""}" style="--g:${dcol(d)};${u ? `--img:url('${u}')` : ""}">
    <span class="dc">${c.energy}</span>${pw}<span class="dn">${esc(shortName(c))}</span><b class="dx ${champ ? "star" : ""}">${champ ? "★" : v}</b></div>`;
}
function bDeckList(tot) {
  const rows = Object.entries(B.main).map(([k, v]) => [byName(k), v]).filter((x) => x[0]).sort((a, b) => a[0].energy - b[0].energy || a[0].name.localeCompare(b[0].name));
  const ch = B.champion && byName(B.champion);
  $("bDeck").innerHTML = `<div class="dhead"><b>${esc(B.name || "Deck")}</b><span class="${tot >= 40 ? "ok" : ""}">${tot} / 40</span></div>
    ${ch ? `<div class="dgrp">Champion</div><div class="dl">${bDeckRow(ch, 1, true)}</div>` : ""}
    <div class="dgrp">Main deck</div><div class="dl">${rows.map(([c, v]) => bDeckRow(c, v)).join("") || '<p class="dhint">Add cards from the pool: click + or drag a card here.</p>'}</div>
    ${rows.length ? '<p class="dhint">Click a card or drag it out of this list to remove one copy.</p>' : ""}`;
}
{ // drag rows out of the deck list (and cards from the pool into it)
  let D = null;
  const inDeck = (x, y) => { const r = $("bDeck").getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
  const start = (e, el, name, from) => { if (e.button > 0) return; D = { el, name, from, x: e.clientX, y: e.clientY, id: e.pointerId, on: false }; };
  $("bDeck").addEventListener("pointerdown", (e) => { const r = e.target.closest("[data-bdrow]"); if (r) start(e, r, r.dataset.bdrow, "deck"); });
  $("bGrid").addEventListener("pointerdown", (e) => { const c = e.target.closest("[data-bcard]"); if (c && e.pointerType === "mouse") start(e, c, c.dataset.bcard, "pool"); });
  window.addEventListener("pointermove", (e) => {
    if (!D || e.pointerId !== D.id) return;
    const dx = e.clientX - D.x, dy = e.clientY - D.y;
    if (!D.on) {
      if (!(e.pointerType === "mouse" ? Math.hypot(dx, dy) > 6 : Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2)) return;
      D.on = true;
      const c = byName(D.name); if (!c) { D = null; return; }
      const g = document.createElement("div"); g.innerHTML = bDeckRow(c, B.main[c.name] || 0); D.g = g.firstElementChild; D.g.classList.add("dghost"); D.g.removeAttribute("data-bdrow"); document.body.appendChild(D.g);
      if (D.from === "deck") D.el.classList.add("dragging");
      document.body.style.cursor = "grabbing";
    }
    e.preventDefault();
    D.g.style.transform = `translate(${e.clientX - 120}px, ${e.clientY - 17}px)`;
    const inside = inDeck(e.clientX, e.clientY);
    D.g.classList.toggle("out", D.from === "deck" && !inside);
  }, { passive: false });
  const end = (e, cancel) => {
    if (!D || e.pointerId !== D.id) return;
    const d = D; D = null; document.body.style.cursor = "";
    if (!d.on) return;
    d.g.remove(); d.el.classList.remove("dragging");
    const eat = (x) => { x.stopPropagation(); x.preventDefault(); }; // the drag is not also a click
    window.addEventListener("click", eat, { capture: true }); setTimeout(() => window.removeEventListener("click", eat, { capture: true }), 0);
    if (cancel) return;
    const inside = inDeck(e.clientX, e.clientY), c = byName(d.name);
    if (d.from === "deck" && !inside) bAdd(c, -1);
    else if (d.from === "pool" && inside) bAdd(c, 1);
  };
  window.addEventListener("pointerup", (e) => end(e, false));
  window.addEventListener("pointercancel", (e) => end(e, true));
  $("bDeck").addEventListener("click", (e) => { const r = e.target.closest("[data-bdrow]"); if (r) bAdd(byName(r.dataset.bdrow), -1); });
  $("bDeck").addEventListener("keydown", (e) => { const r = e.target.closest("[data-bdrow]"); if (r && (e.key === "Enter" || e.key === " " || e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); bAdd(byName(r.dataset.bdrow), -1); } });
}
function bToast(t) { const el = $("bStat").querySelector(".legal"); if (el) { el.textContent = t; el.className = "legal bad"; } }

const bCode = (d) => btoa(unescape(encodeURIComponent(JSON.stringify(d)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const bDecode = (s) => JSON.parse(decodeURIComponent(escape(atob(s.trim().replace(/-/g, "+").replace(/_/g, "/")))));

function bListSheet() {
  const rows = Object.entries(B.main).map(([k, v]) => [byName(k), v]).filter((x) => x[0]).sort((a, b) => a[0].energy - b[0].energy || a[0].name.localeCompare(b[0].name));
  const grp = (t) => rows.filter(([c]) => c.type === t).map(([c, v]) => `<li><span class="lc">${c.energy}</span>${esc(c.name)}<b>× ${v}</b><button data-bdec="${esc(c.name)}" aria-label="Remove copy">−</button></li>`).join("");
  openSheet(`<h3>${esc(B.name)}</h3><p class="note">Champion: ${esc(B.champion || "none")} · ${bTotal(B)} cards</p>
    ${["Unit", "Spell", "Gear"].map((t) => grp(t) ? `<div class="note">${TYPEPL[t]}</div><ul class="dlist">${grp(t)}</ul>` : "").join("")}
    <div class="btns"><button class="primary" data-act="close">Close</button></div>`);
}
function bCodeSheet() {
  const code = bCode(bToJson(B)), link = location.href.split("#")[0] + "#deck=" + code;
  openSheet(`<h3>Deck code</h3><p class="note">Copy the code or link and send it to someone. Paste someone else's code below to load their deck.</p>
    <textarea id="bCodeTxt" spellcheck="false" style="min-height:90px">${esc(code)}</textarea>
    <div class="btns"><button data-bcopy="code">Copy code</button><button data-bcopy="link">Copy link</button><button class="primary" data-bload="1">Load pasted code</button></div>
    <div class="btns"><button data-act="close">Close</button></div>`);
  $("sheet")._link = link;
}
function bSave() {
  B.name = ($("bName").value || "Deck").trim();
  const all = savedDecks().filter((d) => d.name !== B.name && d.name !== B.saved);
  all.push(bToJson(B)); store.set("rb-decks", JSON.stringify(all));
  B.saved = B.name; buildDeckList(); bRender(true);
  bToast(`Saved deck “${B.name}”.`);
}

$("bName").addEventListener("input", () => { B.name = $("bName").value; bDeckList(bTotal(B)); });
$("bLegend").addEventListener("change", () => { bSetLegend(B, $("bLegend").value); bRender(true); });
$("bChamp").addEventListener("change", () => { B.champion = $("bChamp").value; bRender(false); });
$("bSaved").addEventListener("change", () => { const d = savedDecks().find((x) => x.name === $("bSaved").value); if (d) { B = bFromJson(d); bRender(true); } });
$("bNew").addEventListener("click", () => { B = bNewDeck(byName(B.legend)); bRender(true); });
$("bDelete").addEventListener("click", () => {
  if (!B.saved) return bToast("This deck is not saved.");
  store.set("rb-decks", JSON.stringify(savedDecks().filter((d) => d.name !== B.saved)));
  const n = B.saved; B.saved = null; buildDeckList(); bRender(true); bToast(`Deleted deck “${n}”. You can still save it again.`);
});
["bSearch", "bType", "bCost", "bSup"].forEach((id) => $(id).addEventListener(id === "bSearch" ? "input" : "change", () => { bPage = 1; bRender(false); }));
$("bMore").addEventListener("click", () => { bPage++; bRender(false); });
$("bRuneRow").addEventListener("input", (e) => {
  if (e.target.id !== "bRuneSplit") return;
  const rk = Object.keys(B.runes); B.runes[rk[0]] = +e.target.value; B.runes[rk[1]] = 12 - e.target.value; bRender(false);
});
// Battlefields: each slot shows the chosen card; the picker lists every battlefield and previews the one under the pointer.
function bBfSlots() {
  $("bBfRow").innerHTML = [0, 1, 2].map((i) => { const c = byName(B.battlefields[i]);
    return `<div class="bfslot"><span class="bfslbl">Battlefield ${i + 1}</span><button type="button" class="bfslotbtn" data-bfslot="${i}" aria-label="Battlefield ${i + 1}: ${esc(B.battlefields[i] || "none")}. Change">
      ${c ? bfCardHtml(c, 'tabindex="-1"') : '<span class="emptyz">choose</span>'}<span class="bfsn">${esc(B.battlefields[i] || "Choose a battlefield")}<small>Change ▾</small></span></button></div>`; }).join("");
}
let bfPtr = "mouse";
function bBfPicker(slot) {
  const bfs = allCards().filter((c) => c.type === "Battlefield" && !c.banned).sort((a, b) => a.name.localeCompare(b.name));
  let shown = B.battlefields[slot] || bfs[0].name, q = "";
  const others = B.battlefields.filter((_, j) => j !== slot);
  const prev = () => { const c = byName(shown); $("bfPrev").innerHTML = c ? `${bfCardHtml(c, 'tabindex="-1"')}<b>${esc(c.name)}</b><p class="note">${prettyText(c).html}</p>
      <button class="primary" id="bfChoose" ${others.includes(c.name) ? "disabled" : ""}>${others.includes(c.name) ? "Already in this deck" : "Choose " + esc(c.name)}</button>` : "";
    $("bfChoose")?.addEventListener("click", () => pick(c.name));
    $("sheet").querySelectorAll("[data-bfo]").forEach((b) => b.classList.toggle("on", b.dataset.bfo === shown)); };
  const list = () => { const f = bfs.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.text || "").toLowerCase().includes(q));
    $("bfList").innerHTML = f.map((c) => `<button type="button" data-bfo="${esc(c.name)}" class="${others.includes(c.name) ? "used" : ""}">${esc(c.name)}${others.includes(c.name) ? " <small>in deck</small>" : c.name === B.battlefields[slot] ? " <small>current</small>" : ""}</button>`).join("") || '<p class="note">No battlefield matches.</p>'; prev(); };
  const pick = (name) => { if (others.includes(name)) return; B.battlefields[slot] = name; closeSheet(); bBfSlots(); bRender(false); };
  openSheet(`<h3>Battlefield ${slot + 1}</h3><div class="bfpk"><div class="bfpkl"><input type="search" id="bfQ" placeholder="Search name or text" aria-label="Search battlefields"><div class="bfpklist" id="bfList"></div></div><div class="bfprev" id="bfPrev"></div></div>
    <div class="btns"><button data-act="close">Close</button></div>`);
  $("sheet").classList.add("wide");
  list();
  const L = $("bfList");
  L.addEventListener("pointerover", (e) => { const b = e.target.closest("[data-bfo]"); if (b && e.pointerType === "mouse" && b.dataset.bfo !== shown) { shown = b.dataset.bfo; prev(); } });
  L.addEventListener("focusin", (e) => { const b = e.target.closest("[data-bfo]"); if (b && b.matches(":focus-visible") && b.dataset.bfo !== shown) { shown = b.dataset.bfo; prev(); } });
  L.addEventListener("pointerdown", (e) => { bfPtr = e.pointerType; });
  L.addEventListener("click", (e) => { const b = e.target.closest("[data-bfo]"); if (!b) return;
    if ((bfPtr === "touch" || matchMedia("(hover: none)").matches) && shown !== b.dataset.bfo) { shown = b.dataset.bfo; prev(); return; } // touch: first tap shows the card, the next one (or Choose) picks it
    shown = b.dataset.bfo; prev(); pick(b.dataset.bfo); });
  $("bfQ").addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); list(); });
  if (matchMedia("(pointer: fine)").matches) $("bfQ").focus();
}
$("bBfRow").addEventListener("click", (e) => { const b = e.target.closest("[data-bfslot]"); if (b) bBfPicker(+b.dataset.bfslot); });
$("bList").addEventListener("click", bListSheet);
$("bCode").addEventListener("click", bCodeSheet);
$("bSave").addEventListener("click", bSave);
$("bFill").addEventListener("click", () => {
  const rng = RB.makeRng(Math.floor(Math.random() * 1e9));
  const extra = RB.randomDeck(pool, rng, byName(B.legend)).main;
  for (const c of extra) { if (bTotal(B) >= 40) break; if (!bCanAdd(B, c)) B.main[c.name] = (B.main[c.name] || 0) + 1; }
  bRender(false);
});
$("bPlay").addEventListener("click", () => {
  bSave();
  const id = "u:" + B.name; $("myDeck").value = id; store.set("rb-sel-myDeck", id);
  go("setup");
});
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-binc], [data-bdec], [data-bcard], [data-bcopy], [data-bload]");
  if (!t || !B) return;
  const d = t.dataset;
  if (d.binc) bAdd(byName(d.binc), 1);
  else if (d.bdec) { bAdd(byName(d.bdec), -1); if (t.closest(".dlist")) bListSheet(); }
  else if (d.bcard) {
    const c = byName(d.bcard), tx = prettyText(c);
    openSheet(`<div class="bigcard">${cardFrame(c, 'tabindex="-1"', "big")}</div>
      ${tx.unsup.length ? `<div class="warn">Engine skips: ${esc(tx.unsup.join("; "))}</div>` : '<div class="note">The engine understands this card’s full text.</div>'}
      <div class="btns"><button data-bdec="${esc(c.name)}">− Remove copy</button><button class="primary" data-binc="${esc(c.name)}">+ Add copy</button><button data-act="close">Close</button></div>`);
  } else if (d.bcopy) {
    const text = d.bcopy === "link" ? $("sheet")._link : $("bCodeTxt").value;
    navigator.clipboard?.writeText(text).then(() => (t.textContent = "Copied"), () => { $("bCodeTxt").value = text; $("bCodeTxt").select(); });
  } else if (d.bload) {
    try { B = bFromJson(bDecode($("bCodeTxt").value)); B.saved = null; closeSheet(); bRender(true); bToast("Loaded the deck from the code. Save it to keep it."); }
    catch { t.textContent = "This is not a valid code"; }
  }
});
function bImportHash() {
  const m = location.hash.match(/^#deck=([\w-]+)/);
  if (!m) return false;
  try { B = bFromJson(bDecode(m[1])); B.saved = null; history.replaceState(null, "", location.pathname + location.search); return true; } catch { return false; }
}

$("bNeekoRow").addEventListener("change", (e) => { const i = e.target.dataset.neeko; if (i === undefined) return; const v = e.target.value; const j = (B.neeko || []).indexOf(v); if (j >= 0 && j !== +i) B.neeko[j] = B.neeko[+i]; B.neeko[+i] = v; bRender(false); });
