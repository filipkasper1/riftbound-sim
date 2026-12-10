// Signature cards: the player chooses which rune colour (or floating Power in the pool) pays each Power; bots keep the colour their hand needs.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,JSON.stringify(i));} };
const ui={ pickLoc:async(g,p,card,locs)=>locs[0], yesNo:async()=>false, mayPay:async()=>false, pickCards:async(g,p,cards,o)=>cards.slice(0,Math.max(1,o.min||0)), pickUnit:async(g,p,c)=>c[0], pickOpt:async()=>0, showdown:async()=>null, respond:async()=>null, assignDamage:async()=>null };
const R=(d)=>({card:{name:d+' Rune',type:'Rune',domains:[d]},exhausted:false});
const sig=all.find(c=>c.name==='Acceleration Gate'); // Mind/Body signature, 3 Energy + 1 Power
const mk=(human=true)=>{ const rng=RB.makeRng(3); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
  const g=new RB.Game(d[0],d[1],human?new RB.HumanAgent(ui):new RB.AGENTS.greedy(),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3; g.phase='main';
  const p=g.players[0]; p.runes=[R('Mind'),R('Mind'),R('Body'),R('Body')]; p.pool=[]; p.hand=[sig]; return [g,p]; };
const cnt=(p,d)=>p.runes.filter(r=>r.card.domains[0]===d).length;
{ const [g,p]=mk(); await g.playCard(p,sig,null,false,RB.BASE,{pwPick:['Body']}); T('Body rune recycled',cnt(p,'Body')===1&&cnt(p,'Mind')===2,p.runes.map(r=>r.card.name)); }
{ const [g,p]=mk(); await g.playCard(p,sig,null,false,RB.BASE,{pwPick:['Mind']}); T('Mind rune recycled',cnt(p,'Mind')===1&&cnt(p,'Body')===2,p.runes.map(r=>r.card.name)); }
{ const [g,p]=mk(); p.pool=[{dom:'Body'}]; await g.playCard(p,sig,null,false,RB.BASE,{pwPick:['float']}); T('float used, no rune recycled',p.runes.length===4&&!p.pool.some(t=>!t.e),p.pool); }
{ const [g,p]=mk(); p.pool=[{dom:'Body'}]; await g.playCard(p,sig,null,false,RB.BASE,{pwPick:['Mind']}); T('rune chosen over float',p.runes.length===3&&cnt(p,'Mind')===1&&p.pool.some(t=>t.dom==='Body'),[p.runes.length,p.pool]); }
{ const [g,p]=mk(); await g.playCard(p,sig,null,false,RB.BASE,{pwPick:['Fury']}); T('invalid pick falls back to auto',p.runes.length===3&&g.units.length>=0); }
// bot: hand wants Mind power -> recycles Body
{ const [g,p]=mk(false); const mindCard=all.find(c=>c.domains.length===1&&c.domains[0]==='Mind'&&c.power>=2); p.hand.push(mindCard,mindCard);
  p.runes=[R('Mind'),R('Body'),R('Mind'),R('Body')]; g.pay(p,sig); T('bot keeps Mind',cnt(p,'Mind')===2&&cnt(p,'Body')===1,p.runes.map(r=>r.card.name)); }
console.log('pw_pick',ok,'ok',fails,'fail');})();
