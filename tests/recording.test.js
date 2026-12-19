import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readRecording} from '../recording.js';
import {derive,zone,directionBin,analysis,rates} from '../measures.js';
import {plans,calculate} from '../indicators.js';
import {normalize,validate,point,summaryRows,eventRows,coordinateRows,playRows} from '../core.js';
import {editFinalPlay} from '../final-plays.js';
const fixture=name=>JSON.parse(readFileSync(new URL('../fixtures/'+name+'.json',import.meta.url)));
const {events}=readRecording(fixture('recording'));
const [none,miss,secure,punch,tip,unknown,out,partial]=events;
const p=(x,y,t=null)=>point(x,y,{length:105,width:68},t);

test('8 UI fixtures roundtrip and all 53 derived keys',()=>{
 assert.deepEqual(analysis(events),fixture('analysis').events);
 for(const e of events){
  assert.equal(Object.keys(derive(e)).length,53);
  assert.deepEqual(validate(e),[]);
  assert.deepEqual(normalize(e),e);
 }
 assert.equal(derive(miss).DO07,'MISSED');
 assert.equal(derive(punch).DB01,5);
 assert.equal(derive(tip).DB03,5);
 assert.equal(derive(tip).DB01,null);
 assert.equal(derive(unknown).DI11,3);
 assert.equal(derive(secure).DB08,null);
 assert.equal(out.attack_status,'CONTINUED');
 assert.deepEqual([derive(partial).DO01,derive(partial).DO02],['YES','UNKNOWN']);
});
test('all candidate contracts operate on empty and populated samples',()=>{
 assert.equal(Object.keys(plans).length,102);
 for(const id of Object.keys(plans)){
   assert.ok(calculate(id,[]));
   assert.deepEqual(calculate(id,events),calculate(id,events.concat(events)));
 }
 assert.equal(calculate('G-07',events).shots.count.SAVED,1);
 assert.equal(calculate('F-01',events).DB01.mean,5);
 assert.equal(calculate('C-05',events)['AR@DS06'].L1.denominator,7);
 assert.equal(calculate('E-05',events).CSR.value,0.5);
 assert.equal(calculate('G-06',events).GCR.denominator,7);
 assert.equal(summaryRows(events,'match_id')[0].OSR_value,1/8);
});
test('30 non-overlapping zones, dedicated supply boundaries and outside',()=>{
 const ids=new Set();
 for(let x of [1,3,7,12,20,30,45])for(let y of [1,14,22,25,31,34,39,44,50,60])ids.add(zone(p(x,y)));
 assert.equal(ids.size,31);
 assert.ok(!ids.has('PA03'));
 for(const [x,y,id] of [[16.5,13.84,'PA11'],[5.5,34,'GA07'],[2.75,30.34,'GA06'],[2,23,'PA02'],[2,45,'PA04'],[8,34,'PA08'],[20,34,'OUTSIDE_PA_CENTRAL'],[60,34,null]])assert.equal(zone(p(x,y)),id);
 assert.equal(zone(p(16.5,13.84),true),'L2');
 assert.equal(zone(p(52.5,54.16),true),'R4');
});
test('signed angles, zero, time without position and DB06',()=>{
 const m=(a,b)=>derive({...punch,coordinates:{...punch.coordinates,P4:a,P5:b}});
 for(const [x,y,v] of [[23,34,0],[8,32,90],[8,36,-90],[7,34,-180],[8,34,null]])assert.equal(m(p(8,34),p(x,y)).DB02,v);
 assert.equal(m(p(8,34),p(23,34)).DB06,15);
 assert.equal(m(p(8,34,0),p(8,34,1000)).DB09,0);
 assert.equal(m(p(8,34,0),p(9,34,0)).DB09,null);
 assert.equal(m(p(8,34,0),{video_timestamp_ms:500}).DB08,0.5);
 assert.deepEqual([7.5,-7.5,179].map(directionBin),[15,0,-180]);
 for(const [y,v] of [[30.34,-100],[34,0],[37.66,100]]){
  const d=derive({...none,coordinates:{P1:p(10,5),P2:p(0,y)}});
  assert.equal(d.DP08,v);assert.equal(d.DP10,true);
 }
});
test('separate denominators, unknown attempt and draft exclusion',()=>{
 const r=rates(analysis([none,out,punch,secure,miss,{...miss,event_id:'?',contact_status:'UNKNOWN'},unknown,{...tip,coding_status:'DRAFT'}]));
 assert.deepEqual([r.AR.value,r.SCR.value,r.CR.value],[4/6,2/5,2/3]);
 assert.equal(rates([]).AR.value,null);
 const d=derive({...partial,plays:[],attack_status:'ENDED'});
 assert.equal(d.DO02,'UNKNOWN');
 assert.equal(d.DO01,'UNKNOWN');
});
test('reject wrong schema, bad timestamps, stale references and derived fields',()=>{
 for(const change of [a=>a.schema_version='0.3',a=>a.events.push(a.events[0]),a=>a.events[0].video_id='gone',
  a=>a.events[0].DS01='Left',a=>a.events[0].coordinates.P1.video_timestamp_ms=-1,
  a=>a.events[0].plays.push({},{}),a=>a.events[0].context.goalkeeper_id='missing']){
   const a=fixture('recording');change(a);assert.throws(()=>readRecording(a));
 }
 assert.throws(()=>readRecording(fixture('analysis')));
});
test('boundaries, independent E03 and E05 eligibility and zero plays',()=>{
 assert.equal(calculate('D-01',[unknown]).P4.n,0);
 assert.equal(calculate('C-10',events,{edges:[0,2,3]})[1].denominator,7);
 assert.throws(()=>calculate('C-11',events,{edges:[1,1]}));
 const e=normalize({...none,supply_end_type:'UNKNOWN',plays:[]});
 e.attack_status='UNKNOWN';
 assert.equal(e.plays.length,0);
 assert.deepEqual(validate(e),[]);
 assert.equal(derive(e).DO02,'UNKNOWN');
});
test('Analytics view removed, Database exports retained',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/analyticsView|data-view="analytics"|sessionCoverage|confirmLegacyHeight/);
 assert.match(html,/id="analysisJson"/);
 assert.match(html,/id="csvExport"/);
 const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/renderAnalytics|analytic-workspaces|renderCharts|filterChips/);
});
test('editing a timestamp preserves the independent action, terminal changes stop it',()=>{
 const e=structuredClone(partial);
 editFinalPlay(e,0,'time_ms',73000);
 assert.equal(normalize(e).plays.length,2);
 editFinalPlay(e,0,'shot_stoppage','YES');
 assert.equal(normalize(e).plays.length,1);
});


test('DO05 distinguishes observed endpoints, missing Play 2 and unresolved required fields',()=>{
 const [first]=partial.plays;
 const pass={kind:'TOUCH',actor:'OPPONENT',action:'PASS',attack_status:'CONTINUED',time_ms:75000};
 const withPlays=(plays,attack_status='CONTINUED')=>normalize({...partial,plays,attack_status});
 const complete=withPlays([first,pass]);
 const missing=withPlays([first]);
 const shotUnknown=withPlays([{...first,shot_result:'UNKNOWN'},pass]);
 const actionUnknown=withPlays([first,{...pass,action:'UNKNOWN'}]);
 const terminal=withPlays([{...first,attack_status:'ENDED'}],'ENDED');
 for(const [event,status] of [[secure,'COMPLETE'],[out,'COMPLETE'],[terminal,'COMPLETE'],
  [complete,'COMPLETE'],[missing,'INCOMPLETE'],[partial,'INCOMPLETE'],
  [shotUnknown,'UNKNOWN'],[actionUnknown,'UNKNOWN']]){
  assert.deepEqual(validate(event),[]);
  assert.equal(derive(event).DO05,status);
 }
 const d=derive(shotUnknown);
 assert.deepEqual([d.DO01,d.DO02,d.DO05],['YES','UNKNOWN','UNKNOWN']);
 const r=rates(analysis([shotUnknown]));
 assert.equal(r.OSR.denominator,1);
 assert.equal(r.OSR.value,1);
 assert.equal(r.GCR.denominator,0);
 const uncertainRestart={...out,plays:[{...out.plays[0],restart_team:'UNKNOWN'}]};
 assert.deepEqual([derive(uncertainRestart).DO01,derive(uncertainRestart).DO02,derive(uncertainRestart).DO05],['NO','NO','UNKNOWN']);
});

test('final attack status can progress to ended but cannot resume after an observed end',()=>{
 const [first]=partial.plays;
 const pass={kind:'TOUCH',actor:'OPPONENT',action:'PASS',attack_status:'CONTINUED',time_ms:75000};
 const twoContinued=normalize({...partial,plays:[first,pass],attack_status:'CONTINUED'});
 const secondEnded=normalize({...twoContinued,plays:[first,{...pass,attack_status:'ENDED'}],attack_status:'ENDED'});
 const endedAfterSecond={...twoContinued,attack_status:'ENDED'};
 const endedAfterRestart={...out,attack_status:'ENDED'};
 for(const e of [secure,twoContinued,secondEnded,endedAfterSecond,endedAfterRestart]){
  assert.deepEqual(validate(e),[]);
  assert.equal(normalize(e).attack_status,e.attack_status);
 }
 for(const e of [secure,secondEnded]){
  const contradiction={...e,attack_status:'CONTINUED'};
  assert.match(validate(contradiction).join(' '),/攻撃終了後/);
  assert.equal(normalize(contradiction).attack_status,'CONTINUED');
 }
 const backup=fixture('recording');
 const stored={...secondEnded,attack_status:'CONTINUED'};
 backup.events[7]=stored;
 assert.deepEqual(readRecording(backup).events[7],stored);
});

test('all analysis export families exclude drafts while backup retains them',()=>{
 const backup=fixture('recording');
 const index=backup.events.length-1;
 backup.events[index].coding_status='DRAFT';
 const imported=readRecording(backup);
 assert.equal(imported.events.length,8);
 assert.equal(imported.events[index].coding_status,'DRAFT');
 const draft=imported.events[index];
 const present=imported.events[0];
 const set=[present,{...draft,context:{...draft.context,match_id:'draft-only',goalkeeper_id:'draft-only',category:'draft-only'}}];
 for(const output of [analysis,eventRows,coordinateRows,playRows]){
  assert.ok(output([present]).length);
  assert.deepEqual(output(set),output([present]));
  assert.deepEqual(output([draft]),[]);
 }
 for(const key of ['match_id','goalkeeper_id','category']){
  assert.deepEqual(summaryRows(set,key),summaryRows([present],key));
  assert.deepEqual(summaryRows([draft],key),[]);
 }
});
