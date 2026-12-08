// Player choices instead of auto-picks: where effect-played units/tokens go (rule 185.2.a), Shadow Clone token, Atakhan, kill_gear.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const C=(n)=>all.find(c=>c.name===n);
const plain=(c)=>RB.profile(c).effects.length===0&&RB.profile(c).abilities.length===0&&!RB.profile(c).assault&&!RB.profile(c).shield&&!RB.profile(c).tank&&!RB.SCRIPTS?.[c.name];
const van=(m)=>all.find(c=>c.type==='Unit'&&c.might===m&&plain(c));
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,JSON.stringify(i));} };
const asked=[];
const ui={ pickLoc:async(g,p,card,locs)=>{asked.push([card.name,locs]); return locs.find(l=>l!==RB.BASE);}, yesNo:async()=>true, mayPay:async()=>true,
  pickCards:async(g,p,cards,o)=>cards.slice(0,Math.max(1,o.min||0)), pickUnit:async(g,p,c,e,s,opt)=>{ ui.lastCands=c; return c.find(u=>u.owner===p.idx)||c[0]; }, pickOpt:async()=>0, showdown:async()=>null, respond:async()=>null, assignDamage:async(g,p,t)=>null };
const mk=()=>{ const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
 const g=new RB.Game(d[0],d[1],new RB.HumanAgent(ui),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3;
 for(const q of g.players) for(let i=0;i<8;i++) q.runes.push({card:q.runeDeck.shift()||q.deck.runes[0],exhausted:false});
 g.battlefields[0].controller=0; return g; };
// Flame Chompers from discard: asks where to play it
{ const g=mk(), p=g.players[0], fc=C('Flame Chompers'); p.runes.push(...Array.from({length:3},()=>({card:{name:'Fury Rune',type:'Rune',domains:['Fury']},exhausted:false})));
  p.hand.push(fc); p.hand.splice(p.hand.indexOf(fc),1); p.trash.push(fc); await g.discarded(p,fc); await g.cleanup?.();
  const u=g.units.find(x=>x.card===fc); T('chompers asked',asked.some(a=>a[0]==='Flame Chompers'),asked); T('chompers at bf0',u&&u.loc===0,u&&u.loc); }
// Death Mark token: asks, Shadow Clone has its ability text
{ asked.length=0; const g=mk(), p=g.players[0], dm=C('Death Mark'); await g.playFree(p,dm);
  const sc=g.units.find(x=>x.card.name==='Shadow Clone'); T('clone asked',asked.some(a=>a[0]==='Shadow Clone'),asked); T('clone at bf0',sc&&sc.loc===0); T('clone text',sc&&/Assault 4/.test(sc.card.text||''));
  // attack: banish a unit from trash -> Assault 4
  p.trash.push(van(2)); g.battlefields[1].controller=1; sc.loc=1; const e=g.spawn(1,van(3),1); g.players[1].hand=[];
  await g.combat(0,1); T('clone banished a unit',p.banished.some(c=>c.type==='Unit'),p.banished.map(c=>c.name)); T('clone won (0+4 vs 3)',!g.units.includes(e),g.lines.slice(-6).map(l=>l.msg)); }
// "to your base" stays base, no question
{ asked.length=0; const g=mk(), p=g.players[0]; await g.playFree(p,C('Production Surge')); T('base text: no ask',!asked.length,asked); T('mech in base',g.units.some(u=>u.card.name==='Mech'&&u.loc===RB.BASE)); }
// Bots: token location chosen by the agent, never crashes
{ const g=mk(), p=g.players[1]; await g.playFree(p,C('Recruit the Vanguard')); T('bot recruits',g.unitsOf(1).filter(u=>u.card.name==='Recruit').length===4); }
// Atakhan: optional, the player picks which unit
{ const g=mk(), p=g.players[0], at=C('Atakhan'); const a=g.spawn(0,van(2),-1), b=g.spawn(0,van(5),-1); p.hand.push(at);
  await g.playCard(p,at,null,{}); T('atakhan killed exactly one',[a,b].filter(u=>!g.units.includes(u)).length<=1); T('atakhan played',g.units.some(u=>u.card===at)); }
// Detonate: "Kill a gear. Its controller draws 2." - own gear can be chosen, its controller draws
{ const g=mk(), p=g.players[0], det=C('Detonate'), gear=all.find(c=>c.type==='Gear'&&!RB.profile(c).deploy); p.gear=[gear]; g.players[1].gear=[];
  const h0=p.hand.length; p.hand.push(det); await g.playCard(p,det,null,{}); T('own gear killed',!p.gear.includes(gear)&&p.trash.includes(gear)); T('I drew 2',p.hand.length===h0+2,[h0,p.hand.length]); }
// Cards that name no side ("Deal 3 to a unit") may choose your own units too
{ const g=mk(), p=g.players[0], a=g.spawn(0,van(3),0), b=g.spawn(1,van(3),0); const fs=C('Hextech Ray'); p.hand.push(fs); await g.playCard(p,fs,null,{});
  T('own unit offered',ui.lastCands&&ui.lastCands.includes(a)&&ui.lastCands.includes(b)); T('own unit hit',a.damage>=3||!g.units.includes(a));
  const TK=(c)=>RB.LiveGame.prototype.targetKind.call(g,c); T('UI kind any',TK(fs)==='any'); T('Rune Prison any',TK(C('Rune Prison'))==='any');
  const en=all.filter(c=>c.type==='Spell'&&/enemy unit/.test(c.text)&&!/a unit\b/.test(c.text)); T('enemy cards stay enemy',en.every(c=>TK(c)!=='any'),en.filter(c=>TK(c)==='any').map(c=>c.name)); }
console.log('ok',ok,'fails',fails);})();
