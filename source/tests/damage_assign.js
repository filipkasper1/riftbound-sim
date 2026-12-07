(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
const plain=(c)=>RB.profile(c).effects.length===0&&RB.profile(c).abilities.length===0&&!RB.profile(c).assault&&!RB.profile(c).shield&&!RB.profile(c).tank&&!RB.profile(c).backline;
const van=(m)=>all.find(c=>c.type==='Unit'&&c.might===m&&plain(c));
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,i);} };
const mk=(ui)=>{ const rng=RB.makeRng(7); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])]; const a0=new RB.AGENTS.greedy(); if(ui){a0.human=true;a0.ui=ui;}
 const g=new RB.Game(d[0],d[1],a0,new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); g.active=0; g.turn=3; return g; };
let asked=0;
{ const g=mk({assignDamage:async(g,p,total,ts)=>{asked++; return [ts[1]];}, showdown:async()=>null}); const a=g.spawn(0,van(5),0); const x=g.spawn(1,van(3),0), y=g.spawn(1,van(3),0); g.battlefields[0].controller=1; await g.combat(0,0); T('human chose 2nd',asked===1&&g.units.includes(x)&&!g.units.includes(y),[asked,g.units.includes(x),g.units.includes(y)]); }
{ const U=(m,o={})=>({damage:0,might:m,tank:false,backline:false,...o,get lethal(){return Math.max(1,this.might-this.damage)}});
  const x=U(3),y=U(2); RB.Game.assign(4,[x,y]); T('bot: smallest lethal first',y.damage===2&&x.damage===2);
  const t=U(5,{tank:true}),z=U(1); RB.Game.assign(3,[z,t]); T('bot: tank first',t.damage===3&&z.damage===0);
  const bl=U(1,{backline:true}),w=U(4); RB.Game.assign(5,[bl,w]); T('bot: backline last',w.damage===4&&bl.damage===1);
  const a=U(2),b=U(2); RB.Game.assign(3,[a,b],null,false,[b]); T('chosen order',b.damage===2&&a.damage===1); }
console.log('ok',ok,'fails',fails);})();
