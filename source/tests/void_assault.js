// Multi-part move spells: every part resolves (Void Assault: friendly move, then enemy move), for humans and bots.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const C=(n)=>all.find(c=>c.name===n);
const plain=(c)=>RB.profile(c).effects.length===0&&RB.profile(c).abilities.length===0&&!RB.profile(c).assault&&!RB.profile(c).shield&&!RB.profile(c).tank&&!RB.SCRIPTS?.[c.name];
const van=(m)=>all.find(c=>c.type==='Unit'&&c.might===m&&plain(c));
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,JSON.stringify(i));} };
const asked=[];
const ui={ pickLoc:async(g,p,card,locs)=>locs[0], yesNo:async()=>true, mayPay:async()=>true, moveDest:async(g,p,u,en)=>{asked.push([u.card.name,en]); return en? (u.loc===RB.BASE?1:RB.BASE) : 0;},
  pickCards:async(g,p,cards,o)=>cards.slice(0,Math.max(1,o.min||0)), pickUnit:async(g,p,c,e,s,opt)=>{ asked.push(['pick',e&&e.kind,c.length]); return c[0]; }, pickOpt:async()=>0, showdown:async()=>null, respond:async()=>null, assignDamage:async(g,p,t)=>null, tell(){}, announce:async()=>{} };
const mk=(human)=>{ const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
 const g=new RB.Game(d[0],d[1],human?new RB.HumanAgent(ui):new RB.AGENTS.greedy(),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3;
 for(const q of g.players){ q.hand=[]; for(let i=0;i<8;i++) q.runes.push({card:q.runeDeck.shift()||q.deck.runes[0],exhausted:false}); }
 g.units.length=0; return g; };
for (const human of [true,false]) for (const enemyLoc of [RB.BASE,1]) {
  asked.length=0; const g=mk(human), p=g.players[0];
  const f=g.spawn(0,van(3),RB.BASE,false), e=g.spawn(1,van(2),enemyLoc,false);
  if(enemyLoc===1) g.battlefields[1].controller=1;
  const va=C('Void Assault'); p.hand.push(va);
  p.runes.push(...Array.from({length:4},()=>({card:{name:'Body Rune',type:'Rune',domains:['Body']},exhausted:false})),...Array.from({length:2},()=>({card:{name:'Chaos Rune',type:'Rune',domains:['Chaos']},exhausted:false})));
  await g.playCard(p,va,f,false,RB.BASE,human?{dest:0}:{});
  const tag=(human?'human':'bot')+' enemy@'+enemyLoc;
  T(tag+' friendly moved',f.loc!==RB.BASE||!g.units.includes(f),f.loc);
  if (human || enemyLoc!==RB.BASE) T(tag+' enemy moved',e.loc!==enemyLoc||!g.units.includes(e),[e.loc,asked,g.lines.slice(-8).map(l=>l.msg)]);
}
// Timing: both moves happen before any combat. Friendly to bf1 (enemy there), then that enemy goes home -> no combat, just a conquer.
for (const human of [true,false]) {
  const g=mk(human), p=g.players[0]; g.battlefields[1].controller=1;
  const f=g.spawn(0,van(3),RB.BASE,false), e=g.spawn(1,van(5),1,false);
  ui.moveDest=async(g,p,u,en)=>en?RB.BASE:1;
  const va=C('Void Assault'); p.hand.push(va);
  p.runes.push(...Array.from({length:4},()=>({card:{name:'Body Rune',type:'Rune',domains:['Body']},exhausted:false})),...Array.from({length:2},()=>({card:{name:'Chaos Rune',type:'Rune',domains:['Chaos']},exhausted:false})));
  const c0=g.stats.combats;
  if (human) await g.playCard(p,va,f,false,RB.BASE,{dest:1}); else { g.players[0].agent.moveDest=()=>1; g.players[0].agent.moveUnit=()=>f; g.players[0].agent.enemyDest=()=>RB.BASE; await g.playCard(p,va,f,false,RB.BASE,{}); }
  const tag=(human?'human':'bot')+' timing';
  T(tag+' no combat',g.stats.combats===c0,g.lines.slice(-8).map(l=>l.msg));
  T(tag+' friendly alive at bf1',g.units.includes(f)&&f.loc===1,f.loc); T(tag+' enemy in base',e.loc===RB.BASE,e.loc);
  T(tag+' conquered',g.battlefields[1].controller===0);
  const L=g.lines.map(l=>l.msg), iT=L.findIndex(m=>/Void Assault/.test(m)&&/casts/.test(m));
  T(tag+' conquer after both moves',L.findIndex((m,i)=>i>iT&&/conquers/.test(m))>L.findIndex((m,i)=>i>iT&&/returns to base/.test(m)),L.slice(iT));
}
// Mandatory text (no "may"): the bot must carry out both moves even when it has no preferred destination.
{ const g=mk(false), p=g.players[0]; const f=g.spawn(0,van(3),RB.BASE,false), e=g.spawn(1,van(2),RB.BASE,false);
  p.agent.moveDest=()=>null; p.agent.enemyDest=()=>null;
  const va=C('Void Assault'); p.hand.push(va);
  p.runes.push(...Array.from({length:4},()=>({card:{name:'Body Rune',type:'Rune',domains:['Body']},exhausted:false})),...Array.from({length:2},()=>({card:{name:'Chaos Rune',type:'Rune',domains:['Chaos']},exhausted:false})));
  await g.playCard(p,va,f,false,RB.BASE,{});
  T('mandatory: friendly moved anyway',f.loc!==RB.BASE||!g.units.includes(f),f.loc); T('mandatory: enemy moved anyway',e.loc!==RB.BASE||!g.units.includes(e),e.loc); }
// "you may" keeps the effect optional
T('parser: Akali - Deadly Weapon is optional (may)', RB.profile(C('Akali - Deadly Weapon')).effects.some(x=>x.may));
T('parser: Void Assault is mandatory', !RB.profile(C('Void Assault')).effects.some(x=>x.may));
console.log('void_assault',ok,'ok',fails,'fail');})();
