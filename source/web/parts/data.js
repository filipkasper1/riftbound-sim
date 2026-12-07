// ------------------------------------------------------------------ data tab
function showMsg(text) { $("dataMsg").textContent = text; $("dataMsg").hidden = false; }
$("poolFile").addEventListener("change", async (ev) => {
  const f = ev.target.files[0]; if (!f) return;
  try {
    const raw = JSON.parse(await f.text());
    loadPoolFrom(raw, f.name);
    const saved = store.set("rb-pool", JSON.stringify(raw)) && store.set("rb-pool-name", f.name);
    showMsg(`Wczytano pulę ${f.name}.${saved ? " Zapamiętana w tej przeglądarce." : " Plik jest za duży, by go zapamiętać."}`);
  } catch (e) { showMsg("Nie udało się wczytać pliku: " + e.message); }
});
$("resetPool").addEventListener("click", () => { store.del("rb-pool"); store.del("rb-pool-name"); loadPoolFrom(DEFAULT_POOL, "riftbound.gg"); showMsg("Przywrócono karty z riftbound.gg."); });
$("deckFile").addEventListener("change", async (ev) => { const f = ev.target.files[0]; if (f) $("deckJson").value = await f.text(); });
$("addDeck").addEventListener("click", () => {
  try {
    const d = JSON.parse($("deckJson").value);
    const deck = RB.deckFromJson(d, pool);
    const saved = JSON.parse(store.get("rb-decks") || "[]").filter((x) => x.name !== d.name);
    saved.push(d); store.set("rb-decks", JSON.stringify(saved));
    buildDeckList();
    $("myDeck").value = "u:" + d.name; store.set("rb-sel-myDeck", "u:" + d.name); rerollPlay();
    showMsg(deck.errors.length ? `Dodano talię „${d.name}”, ale jest nielegalna: ${deck.errors.join("; ")}` : `Dodano talię „${d.name}”. Jest legalna i ustawiona jako twoja talia.`);
  } catch (e) { showMsg("Nie udało się dodać talii: " + e.message); }
});
$("copyDeck").addEventListener("click", async () => {
  if (!playDecks) return;
  const text = JSON.stringify(RB.deckToJson(playDecks[0]), null, 1);
  $("deckJson").value = text;
  const u = RB.unsupportedText(playDecks);
  $("unsupported").innerHTML = Object.entries(u).map(([k, v]) => `<li><b>${esc(k)}</b>: ${esc(v.join(" | "))}</li>`).join("") || "<li>Wszystko obsłużone.</li>";
  try { await navigator.clipboard.writeText(text); showMsg("Skopiowano twoją talię do schowka. Możesz ją zmienić i dodać jako własną."); }
  catch { $("deckJson").select(); showMsg("Talia jest w polu tekstowym powyżej."); }
});
["deckA", "deckB", "seed"].forEach((id) => $(id).addEventListener("change", () => { showInfo(); simDone = false; }));
["myDeck", "botDeck"].forEach((id) => $(id).addEventListener("change", () => { store.set("rb-sel-" + id, $(id).value); rerollPlay(); }));
$("reroll").addEventListener("click", rerollPlay);
$("imgOn").checked = IMG.on;
$("imgOn").addEventListener("change", () => { IMG.on = $("imgOn").checked; store.set("rb-img", IMG.on ? "1" : "0"); });
$("dragOn").checked = SET.drag;
$("dragOn").addEventListener("change", () => { SET.drag = $("dragOn").checked; store.set("rb-drag", SET.drag ? "1" : "0"); });
$("sfxOn").checked = SFX.S.on; $("sfxVol").value = SFX.S.vol;
$("sfxOn").addEventListener("change", () => SFX.setOn($("sfxOn").checked));
$("sfxVol").addEventListener("input", () => SFX.setVol(+$("sfxVol").value));
$("sfxTest").addEventListener("click", () => { let i = 0; for (const n of ["card", "spell", "clash", "hit", "death", "score"]) SFX.play(n, 150 + i++ * 450); });
$("pace").value = store.get("rb-pace") || "900";
$("pace").addEventListener("change", () => store.set("rb-pace", $("pace").value));
function renderDiff() { document.querySelectorAll("[data-diff]").forEach((b) => b.setAttribute("aria-checked", b.dataset.diff === SET.diff)); }
document.querySelectorAll("[data-diff]").forEach((b) => b.addEventListener("click", () => { SET.diff = b.dataset.diff; store.set("rb-diff", SET.diff); renderDiff(); }));
renderDiff();
$("startGame").addEventListener("click", startGame);
$("run").addEventListener("click", runSim);
$("replay").addEventListener("click", replay);

(function init() {
  let raw = null;
  try { raw = JSON.parse(store.get("rb-pool") || "null"); } catch {}
  if (raw) loadPoolFrom(raw, store.get("rb-pool-name") || "zapisana pula"); else loadPoolFrom(DEFAULT_POOL, "riftbound.gg");
  document.body.dataset.layout = SET.layout;
  go(bImportHash() ? "builder" : "menu");
})();
</script>
