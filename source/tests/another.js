(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const C=(n)=>{const c=all.find(c=>c.name===n||c.name.startsWith(n)); if(!c) throw new Error('no card '+n); return c;};
const van=(m)=>all.find(c=>c.type==='Unit'&&!c.text.trim()&&c.might===m)||all.find(c=>c.type==='Unit'&&c.might===m&&RB.profile(c).effects.length===0&&RB.profile(c).abilities.length===0);
let fails=0,ok=0; const T=(name,cond,info='')=>{ if(cond) ok++; else {fails++; console.log('FAIL',name,info);} };
const mk=()=>{ const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
 const g=new RB.Game(d[0],d[1],new RB.AGENTS.greedy(),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); const p=g.players[0];
 for(const q of g.players) for(let i=0;i<12;i++) q.runes.push({card:q.runeDeck.shift(),exhausted:false}); g.active=0; g.turn=3; return {g,p}; };
const play=async(g,p,name,opts={})=>{ const c=C(name); p.hand.push(c); await g.playCard(p,c,opts); return g.units.find(u=>u.card===c); };
// alone: buff/ready/grant "another" must not hit the source
{ const {g,p}=mk(); const me=await play(g,p,'Pit Rookie'); T('Pit Rookie alone not buffed',me&&!me.buffed,me&&me.buffed); }
{ const {g,p}=mk(); const o=g.spawn(0,van(2),-1); const me=await play(g,p,'Pit Rookie'); T('Pit Rookie buffs other',o.buffed&&!me.buffed); }
{ const {g,p}=mk(); const o=g.spawn(0,van(2),-1,true); const me=await play(g,p,'First Mate'); T('First Mate readies other',!o.exhausted); }
{ const {g,p}=mk(); const me=await play(g,p,'Elnuk Herd'); T('Elnuk alone',me&&me.might===me.card.might,me&&me.might); }
// target passed = source is ignored
{ const {g,p}=mk(); const o=g.spawn(0,van(2),-1); const c=C('Pit Rookie'); const me=g.spawn(0,c,-1); await g.resolve(p,RB.profile(c).effects,'play',me,me); T('target=self rejected',!me.buffed&&o.buffed); }
console.log('ok',ok,'fails',fails);})();
