(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const plain=(c)=>RB.profile(c).effects.length===0&&RB.profile(c).abilities.length===0&&!RB.profile(c).assault&&!RB.profile(c).shield&&!RB.profile(c).tank;
const van=(m)=>all.find(c=>c.type==='Unit'&&c.might===m&&plain(c));
const kz=all.find(c=>c.name==="Kha'Zix - Mutating Horror");
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,i);} };
const mk=()=>{ const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
 const g=new RB.Game(d[0],d[1],new RB.AGENTS.greedy(),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3; return g; };
{ const g=mk(); const k=g.spawn(0,kz,0), e=g.spawn(1,van(5),0); g.battlefields[0].controller=1; await g.combat(0,0); T('attack alone: +2, survives 5, 2xp',g.units.includes(k)&&g.players[0].xp===2,[g.players[0].xp,g.lines.slice(-5).map(l=>l.msg)]); }
{ const g=mk(); const k=g.spawn(0,kz,0), e=g.spawn(1,van(5),0); g.battlefields[0].controller=0; await g.combat(1,0); T('defend alone',g.units.includes(k)&&g.players[0].xp===2,[g.players[0].xp,g.lines.slice(-5).map(l=>l.msg)]); }
{ const g=mk(); const k=g.spawn(0,kz,0), e=g.spawn(1,van(2),0), f=g.spawn(1,van(2),0); g.battlefields[0].controller=1; await g.combat(0,0); T('two enemies: no xp',g.players[0].xp===0); }
{ let asked=0; const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])]; const a0=new RB.AGENTS.greedy(); a0.human=true; a0.ui={pickUnit:async(g,p,c)=>{asked++;return c[0];},assignDamage:async()=>null,showdown:async()=>null};
  const g=new RB.Game(d[0],d[1],a0,new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3;
  const k=g.spawn(0,kz,0), al=g.spawn(0,van(2),0), e=g.spawn(1,van(5),0); g.battlefields[0].controller=1; await g.combat(0,0); T('human with ally: no prompt, +2 on KZ',asked===0&&g.players[0].xp===2&&g.units.includes(k),[asked,g.players[0].xp]); }
console.log('ok',ok,'fails',fails);})();
