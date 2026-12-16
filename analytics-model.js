import * as C from './core.js?v=20261216-all-records';
import {punchAngle} from './analytics.js?v=20261216-all-records';
import {isInterrupted,needsSecondPlay,observedResults} from './final-plays.js?v=20261216-all-records';
import {wilson95,student95} from './statistics.js?v=20261216-all-records';

const attempt = C.hasAttempt;
const contact = e => attempt(e) && e.contact_status === 'CONTACT';
const action = key => e => contact(e) && e.gk_action === key;
const groups = ['event','player','category','match'];
const count = (name,definition,read) => ({name,definition,kind:'count',unit:'n',precision:0,read,groups:groups.slice(1),charts:['scatter','dot','bar','line']});
const rate = (name,definition,read,applies=()=>true) => ({name,definition,kind:'rate',unit:'%',precision:1,read,applies,ci:'Wilson',groups:groups.slice(1),charts:['scatter','dot','bar','line']});
const continuous = (name,definition,unit,key,eligible,read=e=>C.derived(e)[key]) =>
  ({name,definition,unit,kind:'continuous',precision:1,read,eligible,ci:'Student t',groups,charts:['scatter','dot','bar','box','histogram','line']});
const factsRate = key => (_,events) => {
  const v = observedResults(events.filter(C.isFinalEvent))[key];
  const numerator = key==='attack' ? v.ENDED : v.yes;
  const denominator = numerator + (key==='attack' ? v.CONTINUED : v.no);
  return {value:denominator?numerator/denominator:null,numerator,denominator,missing:v.UNKNOWN??v.unknown};
};
const supplyRecords = version => version !== '0.1';
const finalRecords = version => version === C.FINAL_VERSION;

export const METRICS = {
  deliveries: count('Recorded Deliveries','完了・採用した抽出候補の件数。Hudl候補が全供給を網羅していることは保証されません。',m=>m.deliveries),
  attempts: count('Intervention Attempts','介入試行ありと記録した件数。',m=>m.attempts),
  intervention: rate('Intervention Attempt Rate','介入試行あり ÷ 試行有無が判定済みの採用供給。旧介入のみ方式は対象外。',m=>m.intervention_rate,supplyRecords),
  contact: rate('Contact Rate','接触成立 ÷ 接触成否が判定済みの試行。',m=>m.rates.contact),
  supplyContact: rate('Supply Contact Rate','接触成立試行 ÷ 試行なし及び接触成否が判定済みの試行。',m=>m.rates.supply_contact,supplyRecords),
  catch: rate('Catch Secured Rate','保持成立 ÷ 保持結果が判定済みのキャッチ試行。',m=>m.rates.catch_completion),
  starting_depth: continuous('Initial GK Depth','試行時のP2から自陣ゴールラインまでの深さ。','m','starting_depth',attempt),
  contact_gap: continuous('Initial-to-Contact Distance','接触成立時のP2→P4の平面直線距離。','m','contact_gap',contact),
  failed_gap: continuous('Initial-to-Failed-Attempt Distance','接触不成立時のP2→P3の平面直線距離。','m','failed_gap',e=>attempt(e)&&e.contact_status==='NO_CONTACT'),
  contact_depth: continuous('Contact Depth','接触が成立したP4の深さ。','m','contact_depth',contact),
  punch_distance: continuous('Punch Distance','パンチング接触点P4→到達点P5の平面直線距離。','m','punch_distance',action('PUNCH')),
  deflection_distance: continuous('Deflection Distance','はじく・そらす動作のP4→P5の平面直線距離。','m','deflection_distance',action('DEFLECTION')),
  punchAngle: continuous('Punch Direction Change','軌道変化なし等の対象条件を満たすP1→P4とP4→P5の角度。','°','punchAngle',action('PUNCH'),punchAngle),
  delivery_to_intervention: continuous('Delivery to Attempt','供給から介入試行までの正の時刻差。','s','delivery_to_intervention',attempt),
  delivery_to_contact: continuous('Delivery to Contact','供給から接触成立までの正の時刻差。','s','delivery_to_contact',contact),
  contact_to_destination: continuous('Contact to Destination','確保成立を除く、接触から到達までの正の時刻差。','s','contact_to_destination',e=>contact(e)&&!(e.gk_action==='CATCH'&&e.catch_completion==='SECURED')),
  shot: rate('Observed Opponent Shot Rate','最大2プレー内の相手シュートあり ÷ シュート有無判定済み。',factsRate('shot'),finalRecords),
  goal: rate('Observed Goal Conceded Rate','最大2プレー内の失点あり ÷ 失点有無判定済み。',factsRate('goal'),finalRecords),
  attack: rate('Attack Ended Rate','終了 ÷ (終了 + 継続)。失点も終了に含み、相手再開は継続。',factsRate('attack'),finalRecords),
};

export function metricResult(key, events, summary='mean', coreMetrics=null) {
  const metric = METRICS[key];
  if (metric.kind === 'continuous') {
    const eligible = events.filter(metric.eligible);
    const stats = C.describe(eligible.map(metric.read),eligible.length);
    return {...stats,value:stats[summary],denominator:stats.n,numerator:null,ci:summary==='mean'?student95(stats):null};
  }
  const value = metric.read(coreMetrics??C.metrics(events),events);
  if (metric.kind === 'count') return {value,n:events.length,denominator:null,numerator:value,missing:0,ci:null};
  return {...value,n:value.denominator,ci:wilson95(value.numerator,value.denominator)};
}

export const groupLabels = {event:'Event',player:'GK',category:'Category',match:'Match',date:'Date',delivery:'Delivery Type',side:'Side',height:'Height',swing:'Swing',pressure:'Pressure',none:'None'};
export function groupOf(event, key) {
  const c = event.context;
  switch (key) {
    case 'player': return [c.goalkeeper_id,c.player_name];
    case 'category': return [c.category,c.category];
    case 'match': return [c.match_id,c.match_name];
    case 'date': return [c.match_date,c.match_date];
    case 'delivery': return [event.delivery_type,C.label('delivery_type',event.delivery_type)];
    case 'side': return [C.side(event),C.side(event)];
    case 'height': return [event.delivery_height,C.optionsFor(event,'delivery_height')[event.delivery_height]];
    case 'swing': return [event.delivery_trajectory,C.label('delivery_trajectory',event.delivery_trajectory)];
    case 'pressure': return [event.pressure_status,C.label('pressure_status',event.pressure_status)];
    case 'event': return [event.event_id,c.player_name];
    default: return ['all','All'];
  }
}
export function groupEvents(events,key) {
  const grouped = new Map();
  for (const event of events) {
    const [raw,label] = groupOf(event,key), id = raw || 'UNKNOWN';
    if (!grouped.has(id)) grouped.set(id,{id,label:label||'Unknown',events:[]});
    grouped.get(id).events.push(event);
  }
  return [...grouped.values()];
}

function playStage(play) {
  if (!play || play.kind==='UNKNOWN') return 'Unknown';
  if (play.kind==='GOAL' || play.shot_result==='GOAL') return 'Goal';
  if (isInterrupted(play)) return play.kind==='STOPPAGE'?'Stoppage':'Out / restart';
  if (play.action==='SECURE') return 'Secured';
  return ({PASS:'Pass',CLEARANCE:'Clearance',CARRY:'Carry',SHOT:'Shot',DEFLECT:'Deflection',OTHER:'Other'})[play.action]??'Unknown';
}

export function outcomePath(event) {
  const first=event.plays?.[0], second=event.plays?.[1];
  const unavailable=event.observation_complete!=='COMPLETE';
  const participation=event.gk_participation==='NONE'?'No attempt':!attempt(event)?'Unknown attempt':({CONTACT:'Contact',NO_CONTACT:'No contact'})[event.contact_status]??'Unknown contact';
  const firstStage=unavailable&&(!first||first.kind==='UNKNOWN')?'Unavailable':playStage(first);
  const secondStage=second?(unavailable&&second.kind==='UNKNOWN'?'Unavailable':playStage(second))
    :unavailable?'Unavailable':first&&!needsSecondPlay(first)?'Not required':'Unknown';
  return [participation,firstStage,secondStage,({ENDED:'Ended',CONTINUED:'Continued'})[event.attack_status]??'Unknown'];
}

export function outcomeFlow(events) {
  const stages=Array.from({length:4},()=>new Map()), edges=Array.from({length:3},()=>new Map()), paths=new Map();
  for (const event of events.filter(C.isFinalEvent)) {
    const path=outcomePath(event), key=JSON.stringify(path);
    if(!paths.has(key)) paths.set(key,{path,ids:[]});
    paths.get(key).ids.push(event.event_id);
    for (const [i,name] of path.entries()) {
      if(!stages[i].has(name)) stages[i].set(name,{name,ids:[]});
      stages[i].get(name).ids.push(event.event_id);
      if(!i) continue;
      const from=path[i-1], edgeKey=JSON.stringify([from,name]);
      if(!edges[i-1].has(edgeKey)) edges[i-1].set(edgeKey,{from,to:name,ids:[]});
      edges[i-1].get(edgeKey).ids.push(event.event_id);
    }
  }
  return {stages,edges,paths:[...paths.values()]};
}
