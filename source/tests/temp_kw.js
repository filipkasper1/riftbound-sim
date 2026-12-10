// [Temporary] is only the card's own keyword: "give me [Temporary]" (Momentary Companion), "units with [Temporary]" don't make the card Temporary.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool), C=(n)=>all.find(c=>c.name===n);
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,JSON.stringify(i));} };
for (const n of ['Momentary Companion','Petal Pixie','LeBlanc - Deceiver','Lillia - Fae Fawn','Sprite Mother','Trevor Snoozebottom','Black Flame Altar']) T(n+' not temporary',!RB.profile(C(n)).temporary);
for (const n of ['Keeper of Masks','Petricite Monument','Sprite Fountain','Spinning Axe']) T(n+' temporary',RB.profile(C(n)).temporary);
const ui={ pickLoc:async(g,p,card,locs)=>locs[0], yesNo:async()=>false, mayPay:async()=>false, pickCards:async(g,p,cards,o)=>cards.slice(0,Math.max(1,o.min||0)), pickUnit:async(g,p,c)=>c[0], pickOpt:async()=>0, showdown:async()=>null, respond:async()=>null, assignDamage:async()=>null };
const R=(d)=>({card:{name:d+' Rune',type:'Rune',domains:[d]},exhausted:false});
const mk=()=>{ const rng=RB.makeRng(5); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
  const g=new RB.Game(d[0],d[1],new RB.HumanAgent(ui),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3; g.phase='main'; const p=g.players[0]; p.runes=Array.from({length:10},()=>R('Chaos')); return [g,p]; };
{ const [g,p]=mk(); const mc={...C('Momentary Companion')}; p.hand=[mc]; await g.playCard(p,mc,null,false,RB.BASE,{}); const u=g.units.find(x=>x.card===mc);
  T('own turn: no Temporary',u&&!u.temporary&&!u.prof.temporary); await g.startTurn(g.players[1]); await g.startTurn(g.players[0]); T('survives own next Beginning Phase',g.units.includes(u)); }
{ const [g,p]=mk(); const sm={...C('Sprite Mother')}; p.runes=Array.from({length:10},()=>R(sm.domains[0])); p.hand=[sm]; await g.playCard(p,sm,null,false,RB.BASE,{}); await g.cleanup();
  const mom=g.units.find(x=>x.card===sm), spr=g.units.find(x=>x.card.name==='Sprite'); T('Sprite Mother not temporary',mom&&!mom.prof.temporary&&!mom.temporary); T('Sprite token temporary',spr&&(spr.prof.temporary||spr.temporary),spr&&spr.card.text); }
console.log('temp_kw',ok,'ok',fails,'fail');})();
