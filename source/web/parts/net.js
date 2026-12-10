// ------------------------------------------------------------------ online play: host / join (PeerJS, peer-to-peer)
// The host's browser opens a PeerJS id "rbsim-<code>"; the other person joins with the code or the link (#join=<code>).
// Then both browsers run the same game in lockstep (netcore.js). Only the moves cross the link.
let NETG = null; // { core, conn, peer, seat, names } while an online game is set up or running
const PEER_URLS = ["peerjs.min.js", "https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js", "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"];
let peerLib = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (peerLib) return peerLib;
  peerLib = new Promise((res, rej) => {
    const tryAt = (i) => {
      if (i >= PEER_URLS.length) { peerLib = null; rej(new Error("Could not load the connection library (PeerJS).")); return; }
      const s = document.createElement("script"); s.src = PEER_URLS[i]; s.async = true;
      s.onload = () => (window.Peer ? res(window.Peer) : tryAt(i + 1)); s.onerror = () => { s.remove(); tryAt(i + 1); };
      document.head.appendChild(s);
    };
    tryAt(0);
  });
  return peerLib;
}
const netName = () => { const v = (($("netName") && $("netName").value) || store.get("rb-netname") || "").trim().slice(0, 20); return v || "Player"; };
const newCode = () => Array.from({ length: 6 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("");
function netClose(msg) {
  const n = NETG; if (!n) return; NETG = null;
  try { n.conn && n.conn.close(); } catch (e) {} try { n.peer && n.peer.destroy(); } catch (e) {}
  if (n.core) n.core.closed = true;
  ME = 0; BOTI = 1; FOE = "Bot"; FOEL = "bot";
  if (msg) note(msg);
}
function netSheet(code = "") {
  const nm = store.get("rb-netname") || "";
  openSheet(`<h3>Play online</h3>
    <p class="note">Play against another person on another device. One of you hosts and sends the code or link; the other joins. You play the deck chosen on this screen (${esc(playDecks ? shortName(playDecks[0].legend) : "choose one first")}).</p>
    <label for="netName">Your name<input id="netName" type="text" maxlength="20" value="${esc(nm)}" placeholder="Player"></label>
    <div class="btns"><button class="primary" id="netHost" ${playDecks ? "" : "disabled"}>Host a game</button></div>
    <label for="netCode">Join with a code<input id="netCode" type="text" maxlength="12" value="${esc(code)}" placeholder="e.g. k7m2qa" autocapitalize="off" spellcheck="false"></label>
    <div class="btns"><button id="netJoin" ${playDecks ? "" : "disabled"}>Join</button><button data-act="close">Close</button></div>
    <p class="note" id="netMsg"></p>`);
  $("netHost").onclick = netHost;
  $("netJoin").onclick = () => netJoin($("netCode").value.trim().toLowerCase());
  if (code && playDecks) $("netJoin").focus();
}
const netMsg = (t) => { const e = $("netMsg"); if (e) e.innerHTML = t; };
function netWire(conn, onFirst) {
  conn.on("data", (d) => {
    let m; try { m = typeof d === "string" ? JSON.parse(d) : d; } catch (e) { return; }
    if (!NETG) return;
    if (m.k === "ans" || m.k === "act") { if (NETG.core) NETG.core.recv(m); return; }
    if (m.k === "concede") { if (G && G.phase !== "over") { G.winner = ME; G.endReason = `${FOE} conceded`; G.phase = "over"; G.lines.push({ turn: G.turn, p: BOTI, msg: `${FOE} concedes the game`, kind: "score" }); ui.mode = "over"; render(); } return; }
    onFirst && onFirst(m);
  });
  conn.on("close", () => { if (NETG && NETG.conn === conn) { const live = G && G.phase !== "over" && NETG.core; netClose(live ? `${FOE} left the game (connection closed).` : "The connection closed."); if (live) { G.endReason = "Connection lost"; G.phase = "over"; ui.mode = "over"; render(); } } });
  conn.on("error", (e) => netMsg(`Connection error: ${esc(e.message || e)}`));
}
async function netHost() {
  store.set("rb-netname", netName());
  netClose(); let Peer; try { Peer = await loadPeer(); } catch (e) { netMsg(esc(e.message)); return; }
  const code = newCode(), peer = new Peer("rbsim-" + code);
  NETG = { peer, seat: 0, names: [netName(), "Guest"] };
  netMsg("Opening a room…");
  peer.on("open", () => {
    const link = location.href.split("#")[0] + "#join=" + code;
    netMsg(`Room code: <b style="font-size:1.4rem;letter-spacing:.12em">${code}</b><br>Link: <input readonly value="${esc(link)}" onclick="this.select()" style="width:100%"><br><button id="netCopy">Copy link</button> Waiting for the other player…`);
    $("netCopy") && ($("netCopy").onclick = () => navigator.clipboard?.writeText(link).then(() => ($("netCopy").textContent = "Copied")));
  });
  peer.on("error", (e) => netMsg(`Could not host: ${esc(e.type || e.message || e)}`));
  peer.on("connection", (conn) => {
    if (NETG.conn) { conn.on("open", () => { conn.send(JSON.stringify({ k: "full" })); setTimeout(() => conn.close(), 300); }); return; }
    NETG.conn = conn;
    netWire(conn, (m) => {
      if (m.k !== "hello" || NETG.core) return;
      const f = $("firstSel").value, first = f === "r" ? null : +f;
      const start = { k: "start", decks: [RB.deckToJson(playDecks[0]), m.deck], seed: Math.floor(Math.random() * 1e9), first, names: [NETG.names[0], String(m.name || "Guest").slice(0, 20)] };
      conn.send(JSON.stringify(start));
      netStart(0, start);
    });
  });
}
async function netJoin(code) {
  if (!code) { netMsg("Type the host's code."); return; }
  store.set("rb-netname", netName());
  netClose(); let Peer; try { Peer = await loadPeer(); } catch (e) { netMsg(esc(e.message)); return; }
  const peer = new Peer(); NETG = { peer, seat: 1 };
  netMsg("Connecting…");
  peer.on("error", (e) => netMsg(e.type === "peer-unavailable" ? "No game with this code. Check it with the host." : `Could not connect: ${esc(e.type || e.message || e)}`));
  peer.on("open", () => {
    const conn = peer.connect("rbsim-" + code, { reliable: true }); NETG.conn = conn;
    netWire(conn, (m) => { if (m.k === "full") netMsg("This game already has two players."); else if (m.k === "start" && !NETG.core) netStart(1, m); });
    conn.on("open", () => { netMsg("Connected. Waiting for the host to start…"); conn.send(JSON.stringify({ k: "hello", deck: RB.deckToJson(playDecks[0]), name: netName() })); });
  });
}
function netStart(seat, st) {
  const n = NETG; if (!n) return;
  let decks; try { decks = st.decks.map((j) => RB.deckFromJson(j, pool)); } catch (e) { netMsg("The other player's deck could not be loaded: " + esc(e.message)); return; }
  MATCH = null;
  ME = seat; BOTI = 1 - seat; FOE = st.names[BOTI] || "Opponent"; FOEL = FOE; n.names = st.names;
  n.core = makeNetCore(() => G, (m) => { try { n.conn.send(JSON.stringify(m)); } catch (e) {} });
  const ag = [0, 1].map((i) => new RB.HumanAgent(i === seat ? n.core.localUi(humanUi) : n.core.remoteUi(humanUi)));
  closeSheet();
  const g = new RB.LiveGame(decks[0], decks[1], ag[0], ag[1], { seed: st.seed, first: st.first, names: st.names, delay: 0, onUpdate: () => G === g && render() });
  G = g; resetFx();
  Object.assign(ui, { mode: "busy", sel: new Set(), pending: null, busy: false });
  go("game");
  g.start().then(() => { if (G === g) { ui.mode = "over"; render(); } });
  render();
}
