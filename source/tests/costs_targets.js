(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const C=(n)=>all.find(c=>c.name===n||c.name.startsWith(n));
const van=(m)=>all.find(c=>c.type==='Unit'&&c.might===m&&RB.profile(c).effects.length===0&&RB.profile(c).abilities.length===0&&!RB.profile(c).accelerate);
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,i);} };
const mk=(ln)=>{ const rng=RB.makeRng(7); const L=ln?all.find(c=>c.type==='Legend'&&c.name.startsWith(ln)):null; const d=[RB.randomDeck(pool,rng,legs.find(l=>L&&l.name===L.name)||legs[0]),RB.randomDeck(pool,rng,legs[3])]; if(L) d[0].legend=L;
 const g=new RB.Game(d[0],d[1],new RB.AGENTS.greedy(),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); const p=g.players[0];
 for(const q of g.players) for(let i=0;i<12;i++) q.runes.push({card:q.runeDeck.shift(),exhausted:false}); g.active=0; g.turn=3; return {g,p}; };
const fs=C('Falling Star');
{ const {g,p}=mk(); const a=g.spawn(1,van(6),-1); p.hand.push(fs); await g.playCard(p,fs,a); await g.cleanup(); T('FS 6 on one',!g.units.includes(a)); }
{ const {g,p}=mk(); const a=g.spawn(1,van(3),-1), b=g.spawn(1,van(3),-1); p.hand.push(fs); await g.playCard(p,fs,a); await g.cleanup(); T('FS split',!g.units.includes(a)&&!g.units.includes(b)); }
{ const {g,p}=mk('Ekko - Boy'); const u=all.find(c=>c.type==='Unit'&&RB.profile(c).accelerate&&c.power===0&&c.energy>=3); const base=g.cost(u,true,p); p.ekkoT=g.turn; const ek=g.cost(u,true,p); T('Ekko accel',ek[0]===Math.max(0,base[0]-2)&&ek[1]===base[1]-1,[base,ek,u.name]); }
console.log('ok',ok,'fails',fails);})();
