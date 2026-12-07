(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const tm=all.find(c=>c.name==='Traveling Merchant');
for (const human of [false,true]) { const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])]; const a0=new RB.AGENTS.greedy(); if(human){a0.human=true;a0.ui={pickDiscard:async(g,p,n)=>p.hand.slice(0,n),pickCards:async(g,p,c,o)=>c.slice(0,o.max||1),pickUnit:async(g,p,c)=>c[0],showdown:async()=>null,assignDamage:async()=>null};}
const g=new RB.Game(d[0],d[1],a0,new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3; const p=g.players[0];
const u=g.spawn(0,tm,-1,false); const h0=p.hand.length, t0=p.trash.length, l0=p.library.length;
await g.move(p,[u],0); console.log(human?'human':'bot', 'hand',h0,'->',p.hand.length,'trash',t0,'->',p.trash.length,'lib',l0,'->',p.library.length, g.lines.slice(-4).map(l=>l.msg)); }})();
