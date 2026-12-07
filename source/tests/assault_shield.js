(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const plain=(c)=>RB.profile(c).effects.length===0&&RB.profile(c).abilities.length===0;
const van=(m)=>all.find(c=>c.type==='Unit'&&c.might===m&&plain(c)&&!RB.profile(c).assault&&!RB.profile(c).shield&&!RB.profile(c).tank);
const asl=all.find(c=>c.type==='Unit'&&c.might===4&&RB.profile(c).assault===1&&plain(c));
const shl=all.find(c=>c.type==='Unit'&&RB.profile(c).shield>=1&&plain(c));
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,i);} };
const mk=()=>{ const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
 const g=new RB.Game(d[0],d[1],new RB.AGENTS.greedy(),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3; return g; };
console.log(asl&&asl.name, shl&&shl.name, shl&&shl.might, RB.profile(shl).shield);
{ const g=mk(); const a=g.spawn(0,asl,0), d=g.spawn(1,van(4),0); g.battlefields[0].controller=1; await g.combat(0,0); T('assault 4+1 survives 4',g.units.includes(a)&&!g.units.includes(d)); }
{ const g=mk(); const S=RB.profile(shl).shield; const d=g.spawn(1,shl,0), a=g.spawn(0,van(shl.might+S-1),0); g.battlefields[0].controller=1; await g.combat(0,0); T('shield defender',g.units.includes(d),[shl.might,S]); }
{ const g=mk(); const a=g.spawn(0,asl,-1); T('no bonus outside combat',a.might===4&&a.combat(true)===5); }
console.log('ok',ok,'fails',fails);})();
