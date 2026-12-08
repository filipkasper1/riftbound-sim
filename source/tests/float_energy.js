// Rule 164.2: recycling a still-ready rune for Power first exhausts it for [1] floating Energy.
(async()=>{const RB=require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool=RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'),{});
const all=RB.uniqueCards(pool), legs=RB.legendsWithChampions(pool);
let fails=0,ok=0; const T=(n,c,i='')=>{ if(c) ok++; else {fails++; console.log('FAIL',n,i);} };
const rng=RB.makeRng(3); const d=[RB.randomDeck(pool,rng,legs[0]),RB.randomDeck(pool,rng,legs[3])];
const g=new RB.Game(d[0],d[1],new RB.AGENTS.greedy(),new RB.AGENTS.greedy(),{seed:1,log:true}); g.setupDraw(); const p=g.players[0]; g.active=0; g.turn=3;
const dom=p.runeDeck[0].domains[0];
p.runes=[]; for(let i=0;i<3;i++) p.runes.push({card:p.runeDeck.find(r=>r.domains[0]===dom),exhausted:false});
const card={name:'Test',type:'Spell',energy:0,power:1,domains:[dom],text:''};
T('pay',g.pay(p,card)); T('2 runes left',p.runes.length===2,p.runes.length); T('1 floating energy',p.pool.filter(t=>t.e).length===1,JSON.stringify(p.pool));
// already exhausted rune: no extra energy
p.pool=[]; p.runes.forEach(r=>r.exhausted=true); T('pay2',g.pay(p,card)); T('no float when exhausted',p.pool.length===0);
// energy + power from the same single rune: energy 1, power 1 with one ready rune
p.pool=[]; p.runes=[{card:p.runeDeck.find(r=>r.domains[0]===dom),exhausted:false}];
T('pay3',g.pay(p,{...card,energy:1})); T('no float when used for energy',p.pool.length===0&&p.runes.length===0);
console.log('ok',ok,'fails',fails);})();
