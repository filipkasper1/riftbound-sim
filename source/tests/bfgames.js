// Bot games with every battlefield in play: errors + how often each battlefield's effect shows up in the log.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const bfs=all.filter(c=>c.type==='Battlefield'&&(!process.argv[2]||process.argv[2].split(',').includes(c.name)));
let err=0; const seen={};
for(const bf of bfs){ seen[bf.name]=0;
 for(let s=0;s<6;s++){ const rng=RB.makeRng(s*31+7); const A=RB.randomDeck(pool,rng,legs[(s*5)%legs.length]), B=RB.randomDeck(pool,rng,legs[(s*7+3)%legs.length]);
  A.battlefields=[bf,bf,bf]; B.battlefields=[bf,bf,bf];
  const g=new RB.Game(A,B,new (s%2?RB.AGENTS.random:RB.AGENTS.greedy)(),new RB.AGENTS.greedy(),{seed:s+1,log:true});
  try{ await g.run(); }catch(e){ err++; if(err<6) console.log('ERR',bf.name,e.stack.split('\n').slice(0,4).join(' | ')); }
  seen[bf.name]+=g.lines.filter(l=>l.msg.includes('ability of '+bf.name)||l.msg.includes('('+bf.name+')')||l.msg.includes(bf.name+' deals')||l.msg.includes(bf.name+' with')).length;
 }}
console.log('errors',err);
console.log('no log line (passive or not triggered):',Object.entries(seen).filter(([k,v])=>!v).map(([k])=>k).join(', '));
})();
