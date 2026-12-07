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
  const b = { name: "Nowa talia", legend: legend.name, champion: null, main: {}, runes: {}, battlefields: [], saved: null };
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
  return { name: d.name || "Talia", legend: d.legend, champion: d.champion, main: { ...(d.main || {}) }, runes: { ...(d.runes || {}) }, battlefields: [...(d.battlefields || [])], neeko: Array.isArray(d.neeko) ? [...d.neeko] : null, saved: d.name || null };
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
  if (bCount(b, c) >= 3 && c.baseName !== "Spiderling") return "Limit 3 kopii"; // Spiderling: "Your deck can have any number of cards named Spiderling"
  if (c.signature && bSigs(b) >= 3) return "Limit 3 kart sygnaturowych";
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
    $("bSaved").innerHTML = `<option value="">— wybierz zapisaną talię —</option>` + saved.map((d) => `<option ${d.name === B.saved ? "selected" : ""}>${esc(d.name)}</option>`).join("");
    $("bName").value = B.name;
    $("bLegend").innerHTML = RB.legendsWithChampions(pool).map((l) => `<option ${l.name === B.legend ? "selected" : ""}>${esc(l.name)}</option>`).join("");
    $("bChamp").innerHTML = bChampions(leg).map((c) => `<option ${c.name === B.champion ? "selected" : ""}>${esc(c.name)}</option>`).join("");
    const bfs = allCards().filter((c) => c.type === "Battlefield" && !c.banned).sort((a, b) => a.name.localeCompare(b.name));
    $("bBfRow").innerHTML = [0, 1, 2].map((i) => `<label style="flex:1 1 160px">Pole bitwy ${i + 1}<select data-bf="${i}">${bfs.map((c) => `<option ${c.name === B.battlefields[i] ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>`).join("");
    bPage = 1;
  }
  // Neeko - Blending In: 3 more legends chosen at deck building
  { const row = $("bNeekoRow"), has = !!B.main["Neeko - Blending In"]; row.hidden = !has;
    if (has) { const legs = RB.legendsWithChampions(pool).filter((l) => l.name !== B.legend).map((l) => l.name);
      B.neeko = (B.neeko || []).filter((n) => legs.includes(n)); for (const n of legs) if (B.neeko.length < 3 && !B.neeko.includes(n)) B.neeko.push(n);
      row.innerHTML = [0, 1, 2].map((i) => `<label style="flex:1 1 160px">Neeko: legenda ${i + 1}<select data-neeko="${i}">${legs.map((n) => `<option ${n === B.neeko[i] ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`).join(""); } }
  // runes
  const rk = Object.keys(B.runes);
  $("bRuneRow").innerHTML = rk.length === 2
    ? `<label style="flex:1 1 260px">Runy: ${rk.map((k) => `<span class="rchip" style="--g:${dcol(k.split(" ")[0])}">${DOMPL[k.split(" ")[0]] || k} <b>${B.runes[k]}</b></span>`).join(" ")}
        <input type="range" min="0" max="12" value="${B.runes[rk[0]]}" id="bRuneSplit" aria-label="Podział run"></label>`
    : `<span class="note">Runy: ${rk.map((k) => `${k} × ${B.runes[k]}`).join(", ")}</span>`;
  // stats
  const tot = bTotal(B), errs = bValidate(B), cnt = { Unit: 0, Spell: 0, Gear: 0 }, curve = Array(8).fill(0);
  for (const [k, v] of Object.entries(B.main)) { const c = byName(k); if (!c) continue; cnt[c.type] = (cnt[c.type] || 0) + v; curve[Math.min(7, c.energy)] += v; }
  if (B.champion) { cnt.Unit++; curve[Math.min(7, byName(B.champion).energy)]++; }
  const mx = Math.max(1, ...curve);
  $("bStat").innerHTML = `<div class="bsum"><div class="bnum ${tot >= 40 ? "ok" : ""}"><b>${tot}</b><small>/ 40+ kart</small></div>
      <div class="bmix"><span>Jednostki <b>${cnt.Unit}</b></span><span>Czary <b>${cnt.Spell}</b></span><span>Ekwipunek <b>${cnt.Gear}</b></span><span>Sygnatury <b>${bSigs(B)}/3</b></span></div>
      <div class="curve" aria-label="Krzywa kosztu">${curve.map((v, i) => `<span title="${v} kart za ${i}${i === 7 ? "+" : ""} Energii"><i style="height:${(v / mx) * 100}%"></i><small>${i}${i === 7 ? "+" : ""}</small></span>`).join("")}</div></div>
    <div class="legal ${errs.length ? "bad" : "ok"}">${errs.length ? "Nielegalna: " + esc(errs.slice(0, 3).join("; ")) + (errs.length > 3 ? ` (i ${errs.length - 3} więcej)` : "") : "Talia legalna"}</div>`;
  // grid
  const list = bPool(), shown = list.slice(0, PAGE * bPage);
  $("bGrid").innerHTML = shown.map((c) => {
    const n = B.main[c.name] || 0, full = bCanAdd(B, c);
    return `<div class="ci ${n ? "in" : ""}">${cardFrame(c, `data-bcard="${esc(c.name)}"`)}
      <div class="cnt"><button data-bdec="${esc(c.name)}" ${n ? "" : "disabled"} aria-label="Usuń kopię">−</button><b>${n}</b><button data-binc="${esc(c.name)}" ${full ? `disabled title="${full}"` : ""} aria-label="Dodaj kopię">+</button></div></div>`;
  }).join("") || '<p class="empty">Brak kart dla tych filtrów.</p>';
  $("bMore").hidden = list.length <= shown.length;
  $("bMore").textContent = `Pokaż więcej (${list.length - shown.length})`;
}

function bToast(t) { const el = $("bStat").querySelector(".legal"); if (el) { el.textContent = t; el.className = "legal bad"; } }

const bCode = (d) => btoa(unescape(encodeURIComponent(JSON.stringify(d)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const bDecode = (s) => JSON.parse(decodeURIComponent(escape(atob(s.trim().replace(/-/g, "+").replace(/_/g, "/")))));

function bListSheet() {
  const rows = Object.entries(B.main).map(([k, v]) => [byName(k), v]).filter((x) => x[0]).sort((a, b) => a[0].energy - b[0].energy || a[0].name.localeCompare(b[0].name));
  const grp = (t) => rows.filter(([c]) => c.type === t).map(([c, v]) => `<li><span class="lc">${c.energy}</span>${esc(c.name)}<b>× ${v}</b><button data-bdec="${esc(c.name)}" aria-label="Usuń kopię">−</button></li>`).join("");
  openSheet(`<h3>${esc(B.name)}</h3><p class="note">Bohater: ${esc(B.champion || "brak")} · ${bTotal(B)} kart</p>
    ${["Unit", "Spell", "Gear"].map((t) => grp(t) ? `<div class="note">${TYPEPL[t]}</div><ul class="dlist">${grp(t)}</ul>` : "").join("")}
    <div class="btns"><button class="primary" data-act="close">Zamknij</button></div>`);
}
function bCodeSheet() {
  const code = bCode(bToJson(B)), link = location.href.split("#")[0] + "#deck=" + code;
  openSheet(`<h3>Kod talii</h3><p class="note">Skopiuj kod albo link i wyślij komuś. Wklej cudzy kod poniżej, żeby wczytać talię.</p>
    <textarea id="bCodeTxt" spellcheck="false" style="min-height:90px">${esc(code)}</textarea>
    <div class="btns"><button data-bcopy="code">Kopiuj kod</button><button data-bcopy="link">Kopiuj link</button><button class="primary" data-bload="1">Wczytaj wklejony kod</button></div>
    <div class="btns"><button data-act="close">Zamknij</button></div>`);
  $("sheet")._link = link;
}
function bSave() {
  B.name = ($("bName").value || "Talia").trim();
  const all = savedDecks().filter((d) => d.name !== B.name && d.name !== B.saved);
  all.push(bToJson(B)); store.set("rb-decks", JSON.stringify(all));
  B.saved = B.name; buildDeckList(); bRender(true);
  bToast(`Zapisano talię „${B.name}”.`);
}

$("bName").addEventListener("input", () => (B.name = $("bName").value));
$("bLegend").addEventListener("change", () => { bSetLegend(B, $("bLegend").value); bRender(true); });
$("bChamp").addEventListener("change", () => { B.champion = $("bChamp").value; bRender(false); });
$("bSaved").addEventListener("change", () => { const d = savedDecks().find((x) => x.name === $("bSaved").value); if (d) { B = bFromJson(d); bRender(true); } });
$("bNew").addEventListener("click", () => { B = bNewDeck(byName(B.legend)); bRender(true); });
$("bDelete").addEventListener("click", () => {
  if (!B.saved) return bToast("Ta talia nie jest zapisana.");
  store.set("rb-decks", JSON.stringify(savedDecks().filter((d) => d.name !== B.saved)));
  const n = B.saved; B.saved = null; buildDeckList(); bRender(true); bToast(`Usunięto talię „${n}”. Możesz ją jeszcze zapisać ponownie.`);
});
["bSearch", "bType", "bCost", "bSup"].forEach((id) => $(id).addEventListener(id === "bSearch" ? "input" : "change", () => { bPage = 1; bRender(false); }));
$("bMore").addEventListener("click", () => { bPage++; bRender(false); });
$("bRuneRow").addEventListener("input", (e) => {
  if (e.target.id !== "bRuneSplit") return;
  const rk = Object.keys(B.runes); B.runes[rk[0]] = +e.target.value; B.runes[rk[1]] = 12 - e.target.value; bRender(false);
});
$("bBfRow").addEventListener("change", (e) => { const i = e.target.dataset.bf; if (i !== undefined) { B.battlefields[+i] = e.target.value; bRender(false); } });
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
      ${tx.unsup.length ? `<div class="warn">Silnik pomija: ${esc(tx.unsup.join("; "))}</div>` : '<div class="note">Silnik rozumie cały tekst tej karty.</div>'}
      <div class="btns"><button data-bdec="${esc(c.name)}">− Usuń kopię</button><button class="primary" data-binc="${esc(c.name)}">+ Dodaj kopię</button><button data-act="close">Zamknij</button></div>`);
  } else if (d.bcopy) {
    const text = d.bcopy === "link" ? $("sheet")._link : $("bCodeTxt").value;
    navigator.clipboard?.writeText(text).then(() => (t.textContent = "Skopiowano"), () => { $("bCodeTxt").value = text; $("bCodeTxt").select(); });
  } else if (d.bload) {
    try { B = bFromJson(bDecode($("bCodeTxt").value)); B.saved = null; closeSheet(); bRender(true); bToast("Wczytano talię z kodu. Zapisz ją, żeby została."); }
    catch { t.textContent = "To nie jest poprawny kod"; }
  }
});
function bImportHash() {
  const m = location.hash.match(/^#deck=([\w-]+)/);
  if (!m) return false;
  try { B = bFromJson(bDecode(m[1])); B.saved = null; history.replaceState(null, "", location.pathname + location.search); return true; } catch { return false; }
}

$("bNeekoRow").addEventListener("change", (e) => { const i = e.target.dataset.neeko; if (i === undefined) return; const v = e.target.value; const j = (B.neeko || []).indexOf(v); if (j >= 0 && j !== +i) B.neeko[j] = B.neeko[+i]; B.neeko[+i] = v; bRender(false); });
