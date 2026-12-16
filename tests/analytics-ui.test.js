import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../core.js';
import * as S from '../sessions.js';
import {wilson95,tCritical95,student95,correlation,tukey,sharedBins} from '../statistics.js';
import {METRICS,metricResult,groupEvents,outcomePath,outcomeFlow} from '../analytics-model.js';
import {buildChart,displayValue,makeSankey} from '../analytic-figures.js';
import {figureCsv,allRecordOverview,analysisDefinitionFilters} from '../analytic-workspaces.js';

const near=(actual,expected,tolerance=1e-6)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} differs from ${expected}`);

test('U20 Wilson 95% endpoints and empty denominator',()=>{
 assert.deepEqual(wilson95(0,0),null);
 for(const [k,limits] of [[0,[0,.2775328]],[5,[.2365931,.7634069]],[10,[.7224672,1]]]){
  wilson95(k,10).forEach((value,i)=>near(value,limits[i]));
 }
});

test('U20 Student t critical values and symmetric intervals from sample SD',()=>{
 for(const [df,critical] of [[1,12.7062047364],[2,4.3026527297],[4,2.7764451052],[30,2.0422724563],[9999,1.9602012636]])near(tCritical95(df),critical);
 const [low,high]=student95(C.describe([1,2,3,4,5]));
 near(low,1.036757);near(high,4.963243);
 assert.equal(student95(C.describe([3])),null);
 assert.deepEqual(student95(C.describe([2,2,2])),[2,2]);
 assert.ok(student95(C.describe([0,1]))[0]<0);
});

test('U19/U20 Pearson and tied Spearman use pairwise complete observations',()=>{
 near(correlation([[1,2],[2,4],[3,6],[4,null]]).value,1);
 near(correlation([[1,6],[2,4],[3,2]]).value,-1);
 const tied=correlation([[1,1],[2,3],[2,2],[3,4],[null,5],[Infinity,4]],{method:'spearman'});
 near(tied.value,.9486833);
 assert.deepEqual([tied.n,tied.missing,tied.total,tied.exploratory],[4,2,6,true]);
 assert.equal(correlation([[1,1],[2,2],[3,3]],{sameMetric:true}).value,null);
 assert.equal(correlation([[1,3],[1,2],[1,4]]).value,null);
 assert.equal(correlation([[0.1,3],[0.1,2],[0.1,4]]).value,null);
 assert.equal(correlation([[1,3],[2,2]]).value,null);
});

test('U13 Tukey whiskers end at observed points and histogram bins share edges',()=>{
 const result=tukey([0,1,2,3,4,20,null],C.describe);
 assert.deepEqual([result.low,result.high,result.outliers],[0,4,[20]]);
 assert.equal(tukey([],C.describe).low,null);
 assert.deepEqual(sharedBins([0,5,10,null],2),[{lo:0,hi:5,last:false},{lo:5,hi:10,last:true}]);
});

const pitch={length:105,width:68};
const point=(x,y)=>C.point(x,y,pitch,1000);
const keeper={player_id:'gk',player_name:'Fixture GK'};
const session={session_id:'s',match_id:'m',category:'A',match_name:'Fixture',match_date:'2026-12-16',pitch,roster_ids:['gk']};
function record(id,extra={}){
 const draft=S.makeSessionDraft(session,[keeper],null,'gk');
 return {...draft,event_id:id,coding_status:'COMPLETE',supply_scope:'CENTRAL_ENTRY',gk_participation:'ATTEMPT',
  contact_status:'CONTACT',gk_action:'PUNCH',trajectory_modified:'NO',
  coordinates:{P1:point(7,1),P2:point(2,30),P4:point(5,30),P5:point(10,34)},
  observation_complete:'COMPLETE',attack_status:'ENDED',plays:[{kind:'TOUCH',actor:'CHUO',action:'SECURE'}],...extra};
}

test('U10/U11 metric registry agrees with existing counts, rates and disjoint positions',()=>{
 const events=[record('contact'),record('failed',{contact_status:'NO_CONTACT',coordinates:{P2:point(2,30),P3:point(4,30)}}),record('none',{gk_participation:'NONE',contact_status:null}),record('unknown',{gk_participation:'UNKNOWN',contact_status:null})];
 const core=C.metrics(events);
 assert.equal(metricResult('deliveries',events).value,core.deliveries);
 assert.equal(metricResult('attempts',events).value,core.attempts);
 assert.equal(metricResult('intervention',events).value,core.intervention_rate.value);
 assert.equal(metricResult('supplyContact',events).value,core.rates.supply_contact.value);
 assert.equal(metricResult('contact',events).value,.5);
 assert.equal(metricResult('contact_gap',events).value,3);
 assert.equal(metricResult('failed_gap',events).value,2);
 assert.equal(metricResult('failed_gap',events).n,1);
 assert.equal(metricResult('punchAngle',[record('turn',{trajectory_modified:'YES'})]).value,null);
 assert.equal(displayValue('contact',null),'—');
 assert.equal(displayValue('contact',0),'0.0%');
 assert.equal(displayValue('contact',1),'100.0%');
 assert.equal(METRICS.intervention.applies('0.1'),false);
 assert.equal(METRICS.shot.applies('0.3'),false);
});

test('U15/U16 Sankey partitions actual restarts, unknown action and unavailable footage',()=>{
 const restart=record('restart',{attack_status:'CONTINUED',plays:[{kind:'TOUCH',actor:'OPPONENT',action:'SHOT',shot_result:'OFF_TARGET',shot_stoppage:'NO',attack_status:'CONTINUED'},{kind:'TOUCH',actor:'CHUO',action:'CLEARANCE',action_stoppage:'YES',restart_type:'CORNER_KICK',restart_team:'OPPONENT'}]});
 const secured=record('secured'), unknown=record('unknown',{attack_status:'UNKNOWN',plays:[{kind:'TOUCH',actor:'OPPONENT',action:'PASS'},{kind:'TOUCH',actor:'CHUO',action:'UNKNOWN'}]});
 const unavailable=record('unavailable',{observation_complete:'VIDEO_UNAVAILABLE',attack_status:'UNKNOWN',plays:[{kind:'TOUCH',actor:'OPPONENT',action:'PASS'},{kind:'UNKNOWN'}]});
 assert.deepEqual(outcomePath(restart),['Contact','Shot','Out / restart','Continued']);
 assert.equal(outcomePath(secured)[2],'Not required');
 assert.equal(outcomePath(unknown)[2],'Unknown');
 assert.equal(outcomePath(unavailable)[2],'Unavailable');
 const events=[restart,secured,unknown,unavailable], flow=outcomeFlow([...events,record('legacy',{codebook_version:'0.3'})]);
 for(const stage of [...flow.stages,...flow.edges])assert.equal([...stage.values()].reduce((n,node)=>n+node.ids.length,0),events.length);
 assert.deepEqual(flow.paths.flatMap(p=>p.ids),events.map(e=>e.event_id));
 assert.ok(makeSankey(flow).svg.includes('Attack status'));
 assert.equal(metricResult('shot',events).numerator,1);
 assert.equal(metricResult('attack',events).denominator,2);
});

test('U17/U19 aggregation retains canonical group ID and does not duplicate rates',()=>{
 const events=Array.from({length:7},(_,index)=>{
  const id=index<3?'one':index<6?'two':'three';
  return record('e'+index,{context:{...record('ctx').context,goalkeeper_id:id,player_name:id},
   ...(index%3===0?{gk_participation:'NONE',contact_status:null}:{}),
   ...(index===2?{coordinates:{}}:{})});
 });
 assert.deepEqual(groupEvents(events,'player').map(group=>group.events.length),[3,3,1]);
 const scatter=buildChart(events,{chart:'scatter',unit:'player',x:'intervention',y:'contact_gap',summary:'mean',color:'category',min:1,ci:true,method:'pearson'});
 assert.equal(scatter.rows.length,3);
 assert.equal(scatter.metadata.pair_n,2);
 assert.deepEqual(scatter.marks.map(ids=>ids.length),[3,3]);
 assert.equal(scatter.rows[0].x_n,3);
 assert.equal(scatter.rows[0].n,1);
 assert.equal(scatter.rows[0].missing,1);
 const eventScatter=buildChart(events,{chart:'scatter',unit:'event',x:'contact_depth',y:'contact_gap',summary:'mean',color:'none',min:1,ci:false,method:'pearson'});
 assert.equal(eventScatter.metadata.pair_n,3);
 assert.ok(eventScatter.marks.every(ids=>ids.length===1));
});

test('U24 figure CSV uses raw precision and guards spreadsheet formulas',()=>{
 const csv=figureCsv([{group:'=untrusted()',value:1/3,ci_low:.102175,ci_high:.6}],{analysis_unit:'category',codebook_version:'0.4'});
 assert.match(csv,/"analysis_unit","codebook_version","group","value","ci_low","ci_high"/);
 assert.match(csv,/"'=untrusted\(\)","0\.3333333333333333","0\.102175","0\.6"/);
});


test('U18 time chart retains separate color series and pools same-day records within a series',()=>{
 const a=record('a'), b=record('b',{contact_status:'NO_CONTACT'}), c=record('c',{context:{...a.context,category:'B1'}});
 const d=record('d',{context:{...a.context,category:'B1',match_date:'2026-12-18'}});
 const chart=buildChart([a,b,c,d],{chart:'line',unit:'match',y:'contact',summary:'mean',color:'category',min:1,ci:true});
 assert.equal(chart.metadata.analysis_unit,'date');
 assert.deepEqual(chart.rows.map(row=>[row.group,row.color,row.n,row.value]),[
  ['2026-12-16','A',2,0.5],['2026-12-16','B1',1,1],['2026-12-18','B1',1,1],
 ]);
 assert.equal((chart.svg.match(/<polyline /g)??[]).length,2);
});


test('all-definition overview combines counts and keeps outcome-dependent filters scoped',()=>{
 const all=analysisDefinitionFilters({codebook_version:'',category:'B2',from:'2026-04-01',delivery_height:'HIGH_BALL',attack_status:'ENDED',trajectory_modified:'YES',outcome:'GOAL',outcome_definition:'NEXT_TWO_PLAYS_V1'},C.FINAL_VERSION);
 assert.deepEqual(all,{codebook_version:'',category:'B2',from:'2026-04-01'});
 const entered=analysisDefinitionFilters({...all,codebook_version:'0.2'},'');
 assert.equal(entered.codebook_version,'0.2');
 assert.equal(entered.category,'B2');
 const old=record('window',{codebook_version:'0.2'});
 const newer=record('play',{codebook_version:'0.3',context:{...old.context,match_id:'another',match_name:'Round 2'}});
 const html=allRecordOverview([old,newer],[{...session,match_id:'empty',match_name:'Round 10'}],[['0.3','Play'],['0.2','Window']]);
 assert.match(html,/<span>全記録<\/span><strong>2<\/strong>/);
 assert.match(html,/<span>試合セッション<\/span><strong>3<\/strong>/);
 assert.match(html,/data-overview-definition="0\.3">Play/);
 assert.match(html,/data-overview-definition="0\.2">Window/);
 assert.match(html,/<td>Round 10<\/td>.*<td>0<\/td><td>0<\/td><td>0<\/td>/);
 assert.match(html,/data-overview-match="another">Round 2/);
});
