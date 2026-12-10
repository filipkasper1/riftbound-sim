// Against a person, the bot names its target as its spell / ability / trigger goes on the chain (shown before the person answers), and that target is the one used.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool), C=(n)=>({...all.find(c=>c.name===n)});
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,JSON.stringify(i));} };
const seen=[]; const ui={ pickLoc:async(g,p,card,locs)=>locs[0], yesNo:async()=>false, mayPay:async()=>false, pickCards:async(g,p,cards,o)=>cards.slice(0,Math.max(o.min||0,0)), pickUnit:async(g,p,c,e,s,opt)=>opt?null:c[0], pickOpt:async()=>0, showdown:async()=>null,
  respond:async(g,p,item)=>{ seen.push(item); return null; }, announce:async(g,p,item)=>{ seen.push(item); }, assignDamage:async()=>null };
const R=(d)=>({card:{name:d+' Rune',type:'Rune',domains:[d]},exhausted:false});
const U=(m)=>all.find(c=>c.type==='Unit'&&c.might===m&&!c.isToken&&!RB.profile(c).effects.length);
const mk=()=>{ const rng=RB.makeRng(5); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
  const g=new RB.Game(d[0],d[1],new RB.HumanAgent(ui),new RB.AGENTS.hard(),{seed:1,log:true}); g.setupDraw(); g.active=1; g.turn=3; g.phase='main'; seen.length=0;
  const a=g.spawn(0,U(4),0,false), b=g.spawn(1,U(3),1,false); return [g,g.players[1],a,b]; };
{ const [g,bot,a,b]=mk(); const c=C('Dragon Form'); bot.runes=Array.from({length:8},()=>R(c.domains[0])); bot.hand=[c]; await g.playCard(bot,c,null,false,RB.BASE,{});
  const it=seen.find(x=>x.card===c); T('scripted spell names a target',it&&it.target&&it.target.uid!=null); T('Dragon Form used it',it&&it.target&&it.target.might===5,it&&it.target&&it.target.might); }
{ const [g,bot,a,b]=mk(); const c=C('Solari Shieldbearer'); bot.runes=Array.from({length:8},()=>R(c.domains[0])); bot.hand=[c]; await g.playCard(bot,c,null,false,1,{});
  const it=seen.find(x=>x.kind==='trigger'); T('trigger names a target',it&&it.target&&it.target.uid!=null); T('that unit is stunned',it&&it.target&&it.target.stunned); }
{ const [g,bot,a,b]=mk(); const c=C('Heart of Dark Ice'); bot.gear.push(c); const ab=g.abilitiesOf(bot).find(x=>x.card===c); await g.activate(bot,ab.key);
  const it=seen.find(x=>x.kind==='ability'); T('ability names a target',it&&it.target&&it.target.uid!=null); T('that unit got +3',it&&it.target&&it.target.might===it.target.card.might+3,it&&it.target&&[it.target.might,it.target.card.might]); T('lock consumed',!g._lockT); }
console.log('bot_aim',ok,'ok',fails,'fail');})();
