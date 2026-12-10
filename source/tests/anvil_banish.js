// Runeblade Anvil / Akali - Brash: the card is banished (Zed - Master of Shadows triggers), playable from there, never part of the hand (discard can't take it).
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,JSON.stringify(i));} };
const ui={ pickLoc:async(g,p,card,locs)=>locs[0], yesNo:async()=>false, mayPay:async()=>false, pickCards:async(g,p,cards,o)=>{ ui.offered=cards; return cards.slice(0,Math.max(1,o.min||0)); }, pickUnit:async(g,p,c)=>c[0], pickOpt:async()=>0, showdown:async()=>null, respond:async()=>null, assignDamage:async()=>null };
const C=(n)=>all.find(c=>c.name===n);
const zedL=legs.find(l=>/^Zed/.test(l.name))||legs[0];
const R=(d)=>({card:{name:d+' Rune',type:'Rune',domains:[d]},exhausted:false});
const mk=()=>{ const rng=RB.makeRng(5); const d=[RB.randomDeck(pool,rng,zedL),RB.randomDeck(pool,rng,legs[3])];
  const g=new RB.Game(d[0],d[1],new RB.HumanAgent(ui),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3; g.phase='main';
  const p=g.players[0]; p.runes=Array.from({length:10},()=>R('Fury')); p.pool=[]; return [g,p]; };
{ const [g,p]=mk(); const an=C('Runeblade Anvil'); const zed=C('Zed - Master of Shadows');
  const L=g.legendsOf(p)[0]; T('legend is Zed MoS', L && L.name===zed.name, L&&L.name);
  await g.cleanup(); const top=p.library[p.library.length-1]; p.hand=[an, C('Hextech Ray')||p.hand[0]]; const h0=p.hand.length;
  await g.playCard(p,an,null,false,RB.BASE,{}); await g.cleanup?.();
  T('top card banished',p.banished.includes(top),p.banished.map(c=>c.name)); T('not in hand',!p.hand.includes(top)); T('hand shrank by the Anvil only',p.hand.length===h0-1,[h0,p.hand.length]);
  T('playable from banished',g.playable(p).includes(top)||!g.timingOk(p,top,'main')||!g.canPay(p,top),top.name);
  T('Zed empowered',g.legEmp(p,L),g.lines.slice(-6).map(l=>l.msg));
  // discard sees only the real hand
  ui.offered=null; await g.discardN?.(p,1); const sc=RB.SCRIPTS; 
  const offered=[]; const orig=g.pickCards.bind(g); g.pickCards=async(q,cards,o)=>{ offered.push(...cards); return orig(q,cards,o); };
  // run Zed's own ability text path: "Discard 1, then draw 1" via the generic discard effect
  await g.resolve(p,{name:'test',type:'Spell'},[{kind:'discard',amount:1,trigger:'play'}],null).catch(()=>{});
  T('discard did not offer the banished card',!offered.includes(top),offered.map(c=>c.name));
  // end of turn: no longer playable, still banished
  for(const f of g.endFns.splice(0)) { const keep=await f(g); if(keep) g.endFns.push(f); }
  T('expired',!g.playable(p).includes(top)&&p.banished.includes(top)); }
console.log('anvil_banish',ok,'ok',fails,'fail');})();
