// Reproducible, offline policy screen; it uses the real daily simulation, not accelerated economic guesses.
// Usage: SEEDS=30 YEARS=15 ./node_modules/.bin/vite-node tools/balance/compare.ts > policies.ndjson
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { pickStartGroup } from '../../src/game/start';
import { startVisibility } from '../../src/game/visibility';
import { newEconomy, totalPop } from '../../src/game/economy';
import { discoverFinds } from '../../src/game/finds';
import { spawnTribes } from '../../src/game/tribes';
import { hireScout, newScouts, setScoutAuto } from '../../src/game/scouts';
import { orderMuster } from '../../src/game/recruitment';
import { startBuilding, type BuildingId } from '../../src/game/buildings';
import { sendSettlers, canSendSettlers, settleTargetError } from '../../src/game/settlers';
import { projectedSettlement } from '../../src/game/governance';
import { stepDay, type DayState } from '../../src/ui/sessionStep';
import { ownersArray } from '../../src/game/owners';
import { performChoice, performTribute } from '../../src/ui/tribeSession';
import { tributeOutlook } from '../../src/game/relations';
import { victoryProgress } from '../../src/game/outcome';
import { monthBreakdown } from '../../src/game/breakdown';

type Policy = 'hearth' | 'frontier' | 'tribute';
const years = Number(process.env.YEARS ?? 15), seeds = Number(process.env.SEEDS ?? 30);
const seedStart = Number(process.env.FIRST ?? 1);
const builds: BuildingId[] = ['farm','granary','shrine','housing','quarry'];
function colonize(s: DayState, world: World, tick: number) {
  const owners = ownersArray({eco:s.eco, tribes:s.tribes ?? [], vis:s.vis});
  const homes=s.eco.provinces.filter(p=>canSendSettlers(s.eco,s.settlers,p.id)===null).sort((a,b)=>b.pop-a.pop||a.id-b.id);
  if (!homes.length) return;
  const taken = new Set(s.settlers.map(g=>g.target));
  const neighbors=[...new Set(s.eco.provinces.flatMap(p=>world.provinces[p.id]!.neighbors))]
    .filter(id=>!taken.has(id)&&settleTargetError(s.eco,world,s.vis,id,owners)===null);
  const cap = (id:number) => {const p=world.provinces[id]!;return (world.biomes.find(b=>b.id===p.biome)?.economy?.capacity??0)+(p.coastal||p.lakeside?25:0)};
  neighbors.sort((a,b)=>cap(b)-cap(a)||a-b);
  for(const id of neighbors)for(const home of homes){
    if(projectedSettlement(s.eco,world,[...taken,id],home.id).overload>0)continue;
    const r=sendSettlers(s.eco,world,s.vis,s.settlers,home.id,id,tick,owners);
    if(typeof r!=='string'){s.eco=r.eco; s.settlers=r.groups;return;}
  }
}
function build(s:DayState,w:World){
 for(const p of s.eco.provinces){const slot=p.slots.indexOf(null);if(slot<0)continue;
  for(const id of builds){
   if(p.slots.some(v=>v?.building===id))continue;
   const r=startBuilding(s.eco,w,p.id,slot,id);if(typeof r!=='string'){s.eco=r;break;}
  }
 }
}
// Optional follow-up policy. As in the matrix, money and manpower are never injected.
function signalStrength(s: DayState, tick: number) {
  if (!s.scouts.list.length && s.eco.food >= 15_000 && s.eco.provinces[0]) {
    const scout = hireScout(s.eco, s.scouts, s.eco.provinces[0].id, tick);
    if (typeof scout !== 'string') {
      s.eco = scout.eco;
      s.scouts = setScoutAuto(scout.scouts, scout.scouts.list[0]!.id, true);
    }
  }
  if (s.eco.monthsRun <= 18 || s.eco.food < 25_000 || s.eco.wood < 8_500) return;
  for (const province of [...s.eco.provinces].sort((a, b) => b.pop - a.pop)) {
    const order = orderMuster(s.eco, { armies: s.armies ?? [], tribes: s.tribes ?? [] }, 1, province.id, 30);
    if (typeof order !== 'string') { s.eco = order; return; }
  }
}
function run(w:World, seed:string, policy:Policy) {
 const ids=pickStartGroup(w);const vis=startVisibility(w,ids);
 let s:DayState={eco:discoverFinds(newEconomy(w,ids),w,vis,0),vis,scouts:newScouts(),settlers:[],tribes:spawnTribes(w,ids),armies:[],battles:[]};
 let famine=0, deaths=0, choices=0, deals=0, foodAtCap=0, tick=0,lastGrowthMonth=0;
 for(;tick<=years*365;tick++){
  const prev=s.eco;
  if(tick>0)s=stepDay(s,w,tick);
  if(s.eco.provinces.length!==prev.provinces.length)lastGrowthMonth=s.eco.monthsRun;
  if(tick===0||s.eco.monthsRun!==prev.monthsRun){
   if(s.eco.famineStreak>0){famine++;deaths-=monthBreakdown(prev,w,tick-1).population.lines.find(l=>l.key==='starve')?.amount??0;}
   if(s.eco.food>0&&prev.food===s.eco.food)foodAtCap++; // Plateau proxy, not asserted to be full storage.
   if(s.eco.pending)for(const i of [0,1,2,3]){
    const r=performChoice(s.eco,s.tribes??[],w,tick,i,s.stats,s.armies);if(r){s={...s,...r};choices++;break;}
   }
   if(s.outcome||tick===years*365)break;
   if(policy==='frontier'){
    // Optional single-factor probes; defaults reproduce the published paired matrix.
    if(process.env.BUILD_FIRST==='1')build(s,w);
    if(s.eco.food>=Number(process.env.RESERVE??0))colonize(s,w,tick);
    if(process.env.BUILD_FIRST!=='1')build(s,w);
   }
   else{build(s,w);if(policy==='tribute'&&s.eco.food>=12000){colonize(s,w,tick);}}
   if(policy==='tribute'){
    if(process.env.MUSTER==='1')signalStrength(s,tick);
    for(const t of s.tribes??[])if(t.met&&tributeOutlook({eco:s.eco,tribes:s.tribes??[],armies:s.armies},t.id)==='accept'){
      const r=performTribute(s.eco,s.tribes??[],w,tick,t.id,s.stats,s.armies);if(r){s={...s,...r};deals++;}
    }
   }
  }
 }
 const prog=victoryProgress({eco:s.eco,tribes:s.tribes,world:w});
 return {seed,policy,months:s.eco.monthsRun,pop:totalPop(s.eco),provinces:s.eco.provinces.length,
  famineMonths:famine,famineDeaths:deaths,choices,deals,unchangedFoodMonths:foodAtCap,lastGrowthMonth,
  strongestAI:Math.max(0,...(s.tribes??[]).map(t=>totalPop(t.eco))),subdued:prog.rivalsSubdued,rivals:prog.rivalsOnLandmass,outcome:s.outcome??null};
}
for(let n=seedStart;n<seedStart+seeds;n++){
 const seed=String(n),p=defaultParams(seed);p.options.size='small';const w=generateWorld(p);
 for(const policy of ['hearth','frontier','tribute'] as const) {
  if(!process.env.POLICY || process.env.POLICY===policy) console.log(JSON.stringify(run(w,seed,policy)));
 }
}
