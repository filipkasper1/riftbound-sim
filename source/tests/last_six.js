(async()=>{const RB=require('../web/engine.js');
const V=require('./verify_cards.js');
const C=(n)=>V.cards.find(c=>c.name===n); const ok=(b,m)=>console.log(b?'ok  ':'FAIL',m);
// Stealthy Pursuer
{ const g=V.setup(1).g, p=g.players[0]; const a=g.spawn(0,C('Clanging Sentry'),RB.BASE,false), s=g.spawn(0,C('Stealthy Pursuer'),RB.BASE,false);
  const bf=g.battlefields.findIndex(b=>!g.unitsAt(b.idx).length); await g.move(p,[a],bf); ok(s.loc===bf,'Stealthy Pursuer follows'); }
// Jagged Cutlass
{ const g=V.setup(2).g, p=g.players[0], o=g.players[1]; g.units.length=0; const u=g.spawn(1,C('Clanging Sentry'),0,false); const c=C('Jagged Cutlass'); o.gear.push(c); g.attach(o,c,u,'test');
  const v=g.spawn(1,C('Clanging Sentry'),1,false); await g.fx(p,'recall',0); ok(u.loc===0 && v.loc===RB.BASE,'Jagged Cutlass blocks enemy recall'); }
// Hexplate
{ const g=V.setup(3).g, p=g.players[0]; const u=g.spawn(0,C('Clanging Sentry'),RB.BASE,false); const before=JSON.stringify(u.card.tags); const c=C('Experimental Hexplate'); p.gear.push(c); g.attach(p,c,u,'t'); ok(RB.profile(c).eqTags&&RB.profile(c).eqTags[0]==='Mech','Hexplate eqTags '+before); }
// Shady
{ const g=V.setup(4).g, p=g.players[0]; g.units.length=0; const u=g.spawn(0,C('Clanging Sentry'),RB.BASE,false), t=g.spawn(0,C('Stealthy Pursuer'),RB.BASE,false); const c=C('Shady Spectacles'); p.gear.push(c); g.attach(p,c,u,'t'); await g.cleanup();
  ok(u.card.name==='Stealthy Pursuer','Shady copy -> '+u.card.name); g.removeGear(c); ok(u.card.name==='Clanging Sentry','Shady removed -> '+u.card.name); }
// Zero Drive
{ const g=V.setup(5).g, p=g.players[0]; g.units.length=0; const u=g.spawn(0,C('Clanging Sentry'),RB.BASE,false); const c=C('The Zero Drive'); p.gear.push(c); g.attach(p,c,u,'t'); u.damage=99; await g.cleanup(); await g.killDead();
  ok(p.banished.some(x=>x.name==='Clanging Sentry'),'Zero Drive banishes'); const ab=g.abilitiesOf(p).find(a=>a.card===c); ok(ab && g.canActivate(p,ab),'Zero Drive ability usable');
  if(ab){ await g.activate(p,ab.key); ok(g.units.some(x=>x.card.name==='Clanging Sentry'),'Zero Drive replays'); } }
// Nocturne
{ const g=V.setup(6).g, p=g.players[0]; const n=C('Nocturne - Horrifying'); p.library.push(n); await g.fx(p,'predict',2); await g.cleanup(); ok(g.units.some(x=>x.card===n),'Nocturne played from top'); }
})().catch(e=>console.log(e.stack));
