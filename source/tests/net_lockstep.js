// Online play: two "browsers" run the same game in lockstep; each person's answers and actions cross a (delayed) link.
// Both copies must end identical (same log, same winner) whatever the people choose.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js'); const {makeNetCore}=require('/mnt/project-files/riftbound-sim/web/parts/netcore.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const legs=RB.legendsWithChampions(pool); const GAMES=+(process.env.GAMES||6);
let fails=0, ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,JSON.stringify(i).slice(0,600));} };
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
// A scripted person: random but legal choices from its own rng.
function person(seed, getG, net, seat){ const rng=RB.makeRng(seed); const pick=(a)=>a.length?a[Math.floor(rng.random()*a.length)]:null; const coin=(p=0.5)=>rng.random()<p;
  return {
    mulligan:async(g,p)=>p.hand.filter(()=>coin(0.2)).slice(0,2),
    main:async(g,p)=>{ for(let i=0;i<6;i++){ const cs=g.playable(p,'main'); if(!cs.length||coin(0.15)) break; const c=pick(cs);
        const loc=c.type==='Unit'?pick(g.deployLocs(p,c)):RB.BASE; const args=[c,null,false,loc,{}]; net.sendAct('playCard',args); await g.playCard(p,...args); }
      const us=g.unitsOf(p.idx).filter(u=>!u.exhausted&&u.loc===RB.BASE); if(us.length&&coin(0.7)){ const d=pick(g.battlefields.map(b=>b.idx)); const args=[us.filter(()=>coin(0.7)),d]; if(args[0].length){ net.sendAct('moveLive',args); await g.moveLive(p,...args);} } },
    mayPay:async()=>coin(), moveDest:async(g,p,u,en)=>pick([RB.BASE,...g.battlefields.map(b=>b.idx)].filter(x=>x!==u.loc)), pickLoc:async(g,p,c,locs)=>pick(locs), predict:async(g,p,cards)=>coin(),
    pickOpt:async(g,p,t,labels)=>Math.floor(rng.random()*labels.length), tell:async()=>{}, yesNo:async()=>coin(), pickCards:async(g,p,cards,o={})=>{ const n=Math.min(cards.length, Math.max(o.min||0, Math.floor(rng.random()*((o.max??1)+1)))); return cards.slice(0,n); },
    pickMode:async(g,p,card)=>0, pickUnit:async(g,p,c,e,s,opt)=>opt&&coin(0.2)?null:pick(c), assignDamage:async(g,p,total,targets)=>[...targets],
    announce:async()=>{ await sleep(1); }, respond:async(g,p,item)=>{ const cs=g.playable(p,'reaction'); return cs.length&&coin(0.3)?[pick(cs),null,{}]:null; }, burnWho:async()=>coin(), showdown:async(g,p)=>{ const cs=g.playable(p,'showdown'); return cs.length&&coin(0.3)?[pick(cs),null,{}]:null; } };
}
for(let gi=0;gi<GAMES;gi++){
  const rng=RB.makeRng(500+gi); const dj=[RB.deckToJson(RB.randomDeck(pool,rng,legs[gi%legs.length])),RB.deckToJson(RB.randomDeck(pool,rng,legs[(gi*5+2)%legs.length]))];
  const side=[{},{}];
  for(const s of [0,1]){ const o=side[1-s]; side[s].net=makeNetCore(()=>side[s].g, (()=>{ let last=Promise.resolve(); return (m)=>{ const j=JSON.stringify(m); last=last.then(()=>sleep(Math.floor(Math.random()*3))).then(()=>side[1-s].net.recv(JSON.parse(j))); }; })()); }
  for(const s of [0,1]){ const net=side[s].net; const me=person(900+gi*2+s,()=>side[s].g,net,s); const shape=person(0,null,net,0);
    const ag=[0,1].map(i=>new RB.HumanAgent(i===s?net.localUi(me):net.remoteUi(shape)));
    side[s].g=new RB.LiveGame(RB.deckFromJson(dj[0],pool),RB.deckFromJson(dj[1],pool),ag[0],ag[1],{seed:77+gi,first:gi%2,names:['A','B'],delay:0}); }
  const runs=side.map(x=>x.g.start());
  const res=await Promise.race([Promise.all(runs), sleep(60000).then(()=>'timeout')]);
  const [a,b]=side.map(x=>x.g); const la=a.lines.map(l=>l.msg), lb=b.lines.map(l=>l.msg);
  let k=0; while(k<la.length&&la[k]===lb[k]) k++;
  T(`game ${gi} finished`, res!=='timeout' && a.phase==='over' && b.phase==='over', [a.endReason,b.endReason, a.turn]);
  T(`game ${gi} identical logs`, k===la.length&&la.length===lb.length, {at:k, a:la.slice(k,k+3), b:lb.slice(k,k+3)});
  T(`game ${gi} same winner`, a.winner===b.winner, [a.winner,b.winner]);
  if(a.error||b.error) console.log('err', a.error&&a.error.stack.split('\n').slice(0,3).join(' | '), b.error&&b.error.stack.split('\n').slice(0,3).join(' | '));
  console.log(`game ${gi}: turns ${a.turn}, ${la.length} log lines, ${a.endReason}`);
}
console.log('net_lockstep',ok,'ok',fails,'fail'); process.exit(0);})();
