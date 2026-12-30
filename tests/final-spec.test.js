import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../core.js';
import * as S from '../sessions.js';
import { observedResults, editFinalPlay } from '../final-plays.js';
import {derive} from '../measures.js';
import {automaticAttackStatus} from '../final-plays.js';
const punchAngle=e=>derive(e).DB05;
import { codingConnections } from '../pitch.js';
import { planWorkspaceMerge, projectPlayers, readWorkspaceBackup } from '../workspace-merge.js';

const pitch={length:105,width:68};
const point=(x,y,t)=>C.point(x,y,pitch,t);
const player={player_id:'p',player_name:'Fixture GK'};
const session={session_id:'s',match_id:'m',category:'A',match_name:'Fixture A',match_date:'2026-12-15',
  opponent:'Fixture opponent',pitch,roster_ids:['p']};
const video={video_id:'v',session_id:'s'};

function scope(overrides={}){
 const event=S.makeSessionDraft(session,[player],video,'p');
 return C.normalize(Object.assign(event,{
  scene_start_ms:0,scene_end_ms:8000,supply_scope:'CENTRAL_ENTRY',delivery_type:'OPEN_PLAY_CROSS',
  delivery_height:'HIGH_BALL',delivery_trajectory:'INSWING',trajectory_modified:'NO',
  supply_end_type:'TEAMMATE_TOUCH',gk_participation:'NONE',
  coordinates:{P1:point(18,5,1000),P2:point(2,34,1000),P6:point(9,30,3000)},
 },overrides));
}
// Simulate the analyst selecting the expected final status in these fixtures.
const complete=event=>C.normalize({...event,coding_status:'COMPLETE',attack_status:event.attack_status??automaticAttackStatus(event.plays.at(-1))??event.plays.at(-1)?.attack_status??'UNKNOWN'});
function plays(event, first={}, second) {
 event=C.normalize(event);
 Object.assign(event.plays[0],first);
 if(second)event.plays.push(second);
 return complete(event);
}
function punch(overrides={}){
 return scope({supply_end_type:'GK_TOUCH',gk_participation:'ATTEMPT',gk_action:'PUNCH',
  contact_status:'CONTACT',pressure_status:'UNCONTESTED',destination_type:'NEXT_TOUCH',
  coordinates:{P1:point(18,5,1000),P2:point(2,34,1000),P6:point(9,30,3000),P5:point(12,40,4500)},...overrides});
}
const assertValid=event=>assert.deepEqual(C.validate(event),[]);
const secure={action:'SECURE'};
const more={kind:'TOUCH',actor:'OPPONENT',action:'PASS',attack_status:'CONTINUED',time_ms:5500};

test('T01/T02: eligible deliveries and long throw classification',()=>{
 for(const type of ['OPEN_PLAY_CROSS','CORNER_KICK','FREE_KICK','THROW_IN']){
  const e=scope({delivery_type:type});
  if(type==='THROW_IN')e.coordinates.P1=point(18,0,1000);
  assertValid(plays(e,secure));
  if(type==='THROW_IN')assert.equal(e.delivery_trajectory,'NOT_APPLICABLE');
 }
 assert.ok(!('DIRECT_SHOT' in C.optionsFor(scope(),'delivery_type')));
});
test('T03/T04/T06: boundary, outside lane, block and new action',()=>{
 const e=scope();
 for(const y of [13.85,54.15,33]){
  e.coordinates.P1=point(18,y,1000);
  assert.equal(C.side(e),'OUTSIDE');
  assert.ok(C.validate(plays(e,secure)).some(error=>error.includes('サイドレーン')));
 }
 for(const y of [13.84,54.16]){
  e.coordinates.P1=point(18,y,1000);
  assertValid(plays(e,secure));
  assert.ok(!C.steps(e).some(s=>s.key==='supply_scope'));
 }
});
test('T05: incidental deflection before clear catch preserves the trajectory flag and shared point',()=>{
 const e=complete(punch({gk_action:'CATCH',catch_completion:'SECURED',trajectory_modified:'YES'}));
 assertValid(e);assert.equal(e.trajectory_modified,'YES');assert.equal(e.attack_status,'ENDED');
 assert.deepEqual(e.coordinates.P4,e.coordinates.P6);assert.equal(e.plays.length,1);
 assert.equal(e.plays[0].actor,'CHUO_GK');
 assert.deepEqual(codingConnections(e).filter(x=>x.kind==='delivery').map(x=>x.to),['P6']);
});
test('T07/T34: opponent shot ends original supply; saved/blocked belongs to the shooter action',()=>{
 for(const shot_result of ['SAVED','BLOCKED']){
  const e=plays(scope({supply_end_type:'OPPONENT_TOUCH'}),{action:'SHOT',shot_result,shot_stoppage:'NO',attack_status:'CONTINUED'},
   {...more,action:'SHOT',shot_result:'SAVED',shot_stoppage:'NO'});
  assertValid(e);assert.equal(C.metrics([e]).attempts,0);
  const falseIntervention=complete({...e,gk_participation:'ATTEMPT',gk_action:'DEFLECTION',contact_status:'CONTACT',
   pressure_status:'UNCONTESTED',coordinates:{...e.coordinates,P4:point(3,34,3500)}});
  assert.ok(C.validate(falseIntervention).some(x=>x.includes('直接介入')));
 }
});
test('T08/T09/T10: separate technique, contact, catch completion and first post-contact play',()=>{
 const first={actor:'CHUO',action:'CLEARANCE',attack_status:'CONTINUED'};
 const e=plays(punch(),first,more);assertValid(e);assert.equal(e.plays[0].source,'P5');
 assert.equal(e.plays[0].time_ms,4500);
 const deflected=plays(punch({gk_action:'DEFLECTION'}),first,more);assertValid(deflected);
 assert.equal(C.metrics([deflected]).spatial.punch_distance.n,0);
 const dropped=plays(punch({gk_action:'CATCH',catch_completion:'DROPPED'}),first,more);
 assertValid(dropped);assert.equal(dropped.contact_status,'CONTACT');assert.ok(dropped.coordinates.P5);
});
test('T11/T19/T49: failed attempt body point and unknown attempt with incidental GK touch',()=>{
 const e=scope({gk_participation:'ATTEMPT',contact_status:'NO_CONTACT',gk_action:'CATCH',pressure_status:'UNCONTESTED'});
 e.coordinates.P3=point(5,31,2800);
 const missed=plays(e,secure);assertValid(missed);
 assert.equal(derive(missed).DO07,'MISSED');assert.ok(!missed.coordinates.P4&&!missed.coordinates.P5);
 const late=complete({...missed,coordinates:{...missed.coordinates,P3:point(5,31,3200)}});
 assert.ok(C.validate(late).some(error=>error.includes('介入試行は')));
 const unknown=plays(punch({gk_participation:'UNKNOWN'}),{actor:'OPPONENT',action:'DEFLECT',attack_status:'UNKNOWN'},{kind:'UNKNOWN'});
 assertValid(unknown);assert.equal(C.metrics([unknown]).intervention_rate.denominator,0);assert.ok(!unknown.coordinates.P3&&unknown.coordinates.P4);
});
test('T12/T13/T45: volley goal, clearance and secure produce different results',()=>{
 const e=plays(scope({supply_end_type:'OPPONENT_TOUCH'}),{action:'SHOT',shot_result:'GOAL',scoring_team:'OPPONENT',goal_origin:'OPPONENT_SHOT'});
 assertValid(e);assert.equal(e.attack_status,'ENDED');assert.equal(e.plays[0].restart_type,'KICK_OFF');
 const clearance=plays(scope(),{action:'CLEARANCE',attack_status:'CONTINUED'},more);assertValid(clearance);
 const possession=plays(scope(),secure);assertValid(possession);assert.equal(possession.plays.length,1);
 assert.ok(!possession.plays[0].restart_type);
});
test('T14/T15/T46/T47: actual interruption retains its boundary, method and side',()=>{
 const touchline=plays(scope({supply_end_type:'TOUCHLINE'}),{restart_team:'CHUO'});
 assertValid(touchline);assert.equal(touchline.plays[0].restart_type,'THROW_IN');
 const corner=plays(punch({destination_type:'GOAL_LINE'}),{restart_type:'CORNER_KICK',restart_team:'OPPONENT'});
 assertValid(corner);assert.equal(corner.plays.length,1);assert.equal(corner.attack_status,'CONTINUED');
 for(const [shot_result,restart_type,restart_team,status] of [
  ['OFF_TARGET','GOAL_KICK','CHUO','ENDED'],['BLOCKED','CORNER_KICK','OPPONENT','CONTINUED'],
 ]){
  const shot=plays(scope({supply_end_type:'OPPONENT_TOUCH'}),{action:'SHOT',shot_result,shot_stoppage:'YES',out_boundary:'GOAL_LINE',restart_type,restart_team});
  assertValid(shot);assert.equal(shot.plays[0].shot_result,shot_result);assert.equal(shot.plays[0].restart_type,restart_type);
  assert.equal(shot.attack_status,status);
 }
});
test('T16/T17/T18/T48/T50: independent Play 2, maximum, unknown and terminal outcomes',()=>{
 const e=scope({supply_end_type:'OPPONENT_TOUCH'});
 const missing=plays(e,secure);
 assertValid(missing);assert.equal(derive(missing).DO02,'UNKNOWN');
 const ends=[
  [{kind:'UNKNOWN'},'UNKNOWN'],
  [{kind:'TOUCH',actor:'OPPONENT',action:'DEFLECT',attack_status:'UNKNOWN',time_ms:5000},'UNKNOWN'],
  [{kind:'GOAL',scoring_team:'OPPONENT',goal_origin:'OWN_GOAL',time_ms:5000},'ENDED'],
  [{kind:'OUT',out_boundary:'TOUCHLINE',restart_team:'OPPONENT',time_ms:5000},'CONTINUED'],
 ];
 for(const [second,status] of ends){const x=plays(e,secure,second);assertValid(x);assert.equal(x.attack_status,status);}
 const unknown=plays(e,secure,{kind:'UNKNOWN'});
 assert.equal(observedResults([unknown]).goal.unknown,1);
 unknown.plays.push(more);assert.ok(C.validate(unknown).some(x=>x.includes('最大2')));
});
test('T20/T21: timestamp sync, checks and invalidated downstream result',()=>{
 const e=plays(punch(),{actor:'CHUO',action:'CLEARANCE',attack_status:'CONTINUED'},more);
 e.coordinates.P6.video_timestamp_ms=3200;
 const changed=C.normalize(e);assert.equal(changed.coordinates.P4.video_timestamp_ms,3200);
 changed.gk_participation='NONE';changed.supply_end_type='TEAMMATE_TOUCH';
 const reset=C.normalize(changed);assert.ok(!reset.coordinates.P4&&!reset.coordinates.P5);
 assert.equal(reset.plays.length,1);assert.equal(reset.plays[0].action,undefined);
});
test('T23/T24/T32/T35: versioned round trip, highest-point definition, old values unchanged',()=>{
 const newer=plays(scope(),secure);
 const old={...newer,codebook_version:'0.3',delivery_height:'GROUND_BALL',period:'2'};
 assert.equal(C.heightDefinition(old),'LEGACY_HEIGHT_UNCONFIRMED');
 assert.equal(C.heightDefinition(newer),'APEX_V1');
 assert.deepEqual(C.optionsFor(newer,'delivery_height'),{HIGH_BALL:'肩より上',MID_HEIGHT:'膝以上・肩以下',GROUND_BALL:'膝より下',UNKNOWN:'判別不能'});
 assert.equal(newer.period,null);assert.equal(old.period,'2');
 assert.equal(C.outcomeDefinition(newer),C.FINAL_OUTCOME);
 assert.equal(C.outcomeDefinition(old),'NEXT_PLAY_V1');
 assert.equal(C.summaryRows([old,newer],'category').length,2);
 assert.deepEqual(readWorkspaceBackup(JSON.parse(JSON.stringify(workspace({events:[newer]})))).events[0],newer);
});
test('T25/T26/T27/T28: correct denominators, zero and missing distances, angle eligibility, grid and CSV',()=>{
 const states=[['ATTEMPT','CONTACT'],['ATTEMPT','CONTACT'],['ATTEMPT','NO_CONTACT'],['ATTEMPT','UNKNOWN'],
  ...Array(5).fill(['NONE','NOT_APPLICABLE']),['UNKNOWN','NOT_APPLICABLE']];
 const m=C.metrics(states.map(([gk_participation,contact_status])=>({...complete(scope()),gk_participation,contact_status})));
 assert.deepEqual([m.intervention_rate.numerator,m.intervention_rate.denominator],[4,9]);
 assert.deepEqual([m.rates.contact.numerator,m.rates.contact.denominator],[2,3]);
 assert.deepEqual([m.rates.supply_contact.numerator,m.rates.supply_contact.denominator,m.rates.supply_contact.missing],[2,8,2]);
 assert.equal(C.metrics([]).rates.supply_contact.value,null);
 assert.equal(C.distance(point(1,2,0),point(1,2,0)),0);
 assert.equal(C.distance(point(1,2,0),C.missing('UNKNOWN')),null);
 const e=punch();assert.ok(Number.isFinite(punchAngle(e)));
 for(const flag of ['YES','UNKNOWN'])assert.equal(punchAngle({...e,trajectory_modified:flag}),null);
 const valid=plays(scope(),secure);
 const selected=C.filterEvents([valid],{codebook_version:C.FINAL_VERSION,trajectory_modified:'NO'});
 assert.equal(selected.filter(x=>derive(x).DS06).length,1);
 assert.equal(C.playRows(selected)[0].outcome_definition,C.FINAL_OUTCOME);
});
test('T44: height confirmation creates provenance without rewriting legacy event',()=>{
 const old={...scope(),codebook_version:'0.3',delivery_height:'HIGH_BALL'};
 const evidence=C.heightConfirmation([old],'Fixture analyst','2026-12-15');
 assert.equal(C.withHeightDefinitions([old],[evidence])[0].height_definition,'APEX_V1');
 assert.equal(C.heightDefinition(old),'LEGACY_HEIGHT_UNCONFIRMED');
 assert.equal(old.delivery_height,'HIGH_BALL');
});
function workspace({ suffix='',events=[],...extra }={}) {
 const p={player_id:'p'+suffix,player_name:'Fixture GK'};
 const s={...session,session_id:'s'+suffix,match_id:'m'+suffix,category:suffix?'B1':'A',roster_ids:[p.player_id]};
 const v={...video,video_id:'v'+suffix,session_id:s.session_id};
 return {schema_version:S.WORKSPACE_VERSION,players:[p],sessions:[s],videos:[v],events,revisions:[],session_drafts:{},draft:null,active_session_id:null,...extra};
}
function importFixture(){
 const data=workspace({suffix:'2'});
 const e=plays(scope(),secure);
 e.context=S.sessionContext(data.sessions[0],data.players[0]);e.video_id='v2';
 data.events.push(e);
 return data;
}
test('T36/T37/T39/T43: add only new records, explicit identity mapping, repeat and restore',()=>{
 const current=workspace({active_session_id:'s'}), incoming=importFixture();
 const event=plays(scope(),secure);current.events.push(event);
 current.draft=C.clone(event);current.session_drafts.s={event:C.clone(event),step_key:'review'};
 const plan=planWorkspaceMerge(current,incoming,{playerMatches:{p2:'p'}});
 assert.equal(plan.ready,true,plan.conflicts.join(';'));assert.equal(plan.counts.events.added,1);
 const next=plan.proposed;assert.deepEqual(next.draft,current.draft);assert.equal(next.active_session_id,'s');
 assert.equal(next.events[1].context.goalkeeper_id,'p2');
 assert.equal(projectPlayers(next,next.events)[1].context.goalkeeper_id,'p');
 assert.deepEqual(readWorkspaceBackup(JSON.parse(JSON.stringify(next))),next);
 assert.equal(planWorkspaceMerge(next,incoming).counts.events.added,0);
});
test('T38/T40/T41/T42: conflict, explicit distinct match, same-name separation, invalid reference, deletion',()=>{
 const current=workspace(), incoming=importFixture();
 assert.equal(planWorkspaceMerge(current,incoming).proposed.events[0].context.goalkeeper_id,'p2');
 const duplicate=C.clone(incoming);duplicate.sessions[0].category='A';
 assert.equal(planWorkspaceMerge(current,duplicate).duplicateCandidates.length,1);
 const corrupt=C.clone(incoming);corrupt.events[0].video_id='bad';
 assert.throws(()=>planWorkspaceMerge(current,corrupt),/映像/);
 const different=C.clone(current);different.sessions[0].match_name='Changed';
 assert.equal(planWorkspaceMerge(current,different).ready,false);
 const merged=planWorkspaceMerge(current,incoming).proposed;
 S.removeEvent(merged,incoming.events[0].event_id,{revision_id:'deleted',changed_at:'2026-12-15'});
 const again=planWorkspaceMerge(merged,incoming);
 assert.equal(again.ready,true);assert.equal(again.proposed.events.length,0);assert.equal(again.notices.length,1);
 assert.equal(current.events.length,0);
});

test('T30/T33: draft inherits old pitch and coverage without fabricating a period or match coverage',()=>{
 const old={...session,pitch:{length:100,width:64}};
 const e=S.makeSessionDraft(old,[player],video,'p');
 assert.deepEqual(e.context.pitch,old.pitch);
 assert.equal(e.context.recording_coverage,'UNKNOWN');
 assert.equal(e.period,null);
 assert.equal(e.codebook_version,C.FINAL_VERSION);
});

test('T31/T51: Pages uses an explicit runtime manifest and keeps the public identity',async()=>{
 const {readFile,access}=await import('node:fs/promises');
 const root=new URL('../',import.meta.url);
 const workflow=await readFile(new URL('.github/workflows/pages.yml',root),'utf8');
 const match=workflow.match(/cp (.+) _site\//);
 assert.ok(match,'Pages manifest is explicit');
 const files=match[1].split(/\s+/);
 const manifestVersions={...Object.fromEntries(['core.js','final-book.js','play-ui.js','plays.js','sessions.js','recording.js','workspace-merge.js','indicators.js'].map(file=>[file,'?v=ja-1'])),'app.js':'?v=sidebar-1','styles.css':'?v=sidebar-1'};
 assert.ok(files.includes('index.html'));
 assert.ok(files.every(file=>/^(?:\.nojekyll|[\w-]+\.(?:html|css|js))$/.test(file)));
 for(const file of files) {
  await access(new URL(file,root));
  const content=await readFile(new URL(file,root),'utf8');
  for(const ref of content.matchAll(/(?:from\s+|(?:src|href)=)['"]\.\/([\w-]+\.(?:js|css))(\?v=[\w-]+)?['"]/g)) {
   assert.ok(files.includes(ref[1]),file+' references '+ref[1]+' outside the Pages manifest');
   assert.equal(ref[2],manifestVersions[ref[1]]??'?v=session-1');
  }
 }
 const pkg=JSON.parse(await readFile(new URL('package.json',root),'utf8'));
 const html=await readFile(new URL('index.html',root),'utf8');
 assert.equal(pkg.version,'1.0.0');
 assert.match(html,/<title>GAIA \| GK Intervention Studio<\/title>/);
 assert.match(html,/Codebook v1\.0/);
 assert.ok(!html.includes('playlistName'));
});

test('T14/T23: direct goal and stop use their own event type and no fictional time',()=>{
 const direct=scope({supply_end_type:'GOAL'});
 direct.coordinates.P6=C.missing('VIDEO_UNAVAILABLE');
 const goal=plays(direct,{scoring_team:'OPPONENT',goal_origin:'OWN_GOAL'});
 assertValid(goal);
 assert.equal(goal.plays[0].kind,'GOAL');
 assert.equal(goal.plays[0].time_ms,null);
 assert.equal(observedResults([goal]).goal.yes,1);
 const stopped=plays(scope({supply_end_type:'STOPPAGE'}),{restart_type:'FREE_KICK',restart_team:'UNKNOWN'});
 assertValid(stopped);
 assert.equal(stopped.attack_status,'UNKNOWN');
 assert.equal(stopped.plays.length,1);
});

test('T38/T40: distinct-match confirmation is reversible and an unconfirmed homonym keeps a separate ID',()=>{
 const current=workspace(), incoming=importFixture();
 incoming.sessions[0].category='A';
 incoming.events[0].context.category='A';
 const first=planWorkspaceMerge(current,incoming);
 assert.equal(first.ready,false);
 assert.equal(first.duplicateCandidates.length,1);
 const accepted=planWorkspaceMerge(current,incoming,{distinctSessions:['s2']});
 assert.equal(accepted.ready,true,accepted.conflicts.join(';'));
 assert.equal(projectPlayers(accepted.proposed,accepted.proposed.events)[0].context.goalkeeper_id,'p2');
 assert.equal(current.sessions.length,1);
 assert.equal(current.events.length,0);
});

test('T38: duplicate candidates within one incoming backup remain visible and confirmations can be removed',()=>{
 const current=workspace(),incoming=importFixture();
 const original=incoming.sessions[0];
 incoming.sessions.push({...original,session_id:'s3',match_id:'m3'});
 const pending=planWorkspaceMerge(current,incoming);
 assert.equal(pending.ready,false);
 assert.equal(pending.duplicateCandidates[0].incoming.session_id,'s3');
 const confirmed=planWorkspaceMerge(current,incoming,{distinctSessions:['s3']});
 assert.equal(confirmed.ready,true,confirmed.conflicts.join(';'));
 assert.equal(confirmed.duplicateCandidates[0].confirmed,true);
 assert.equal(confirmed.counts.sessions.added,2);
 assert.equal(planWorkspaceMerge(current,incoming).ready,false);
 assert.equal(current.sessions.length,1);
});

test('T36/T42: competing draft copies and contradictory deletion histories stop the import',()=>{
 const current=workspace(),incoming=importFixture();
 const live=incoming.events[0];
 incoming.revisions.push({revision_id:'conflicting-delete',event_id:live.event_id,
  action:'DELETE',before:C.clone(live),after:null});
 assert.throws(()=>planWorkspaceMerge(current,incoming),/削除履歴と現在のイベント/);
 incoming.revisions=[];
 incoming.draft={...C.clone(live),notes:'top-level draft'};
 incoming.session_drafts.s2={event:{...C.clone(live),notes:'session draft'},step_key:'review'};
 const result=planWorkspaceMerge(current,incoming);
 assert.equal(result.ready,false);
 assert.match(result.conflicts[0],/下書き.*一致しません/);
 assert.equal(current.draft,null);
 assert.equal(current.events.length,0);
});

test('T14/T17/T50: aggregate direct goals by observed cause rather than inferring no shot',()=>{
 const fixture=scope({supply_end_type:'GOAL'});
 const fromShot=plays(fixture,{scoring_team:'OPPONENT',goal_origin:'OPPONENT_SHOT'});
 const unknown=plays(fixture,{scoring_team:'OPPONENT',goal_origin:'UNKNOWN'});
 const ownGoal=plays(fixture,{scoring_team:'OPPONENT',goal_origin:'OWN_GOAL'});
 for(const event of [fromShot,unknown,ownGoal])assertValid(event);
 const result=observedResults([fromShot,unknown,ownGoal]);
 assert.deepEqual(result.shot,{yes:1,no:1,unknown:1});
 assert.deepEqual(result.goal,{yes:3,no:0,unknown:0});
 assert.deepEqual(result.attack,{ENDED:3,CONTINUED:0,UNKNOWN:0});
});

test('T21/T46/T47: editing an off-target shot into an in-play block clears stale restart and requires a fresh decision',()=>{
 const event=plays(scope({supply_end_type:'OPPONENT_TOUCH'}),{
  action:'SHOT',shot_result:'OFF_TARGET',shot_stoppage:'YES',out_boundary:'GOAL_LINE',restart_type:'GOAL_KICK',restart_team:'CHUO',
 });
 assertValid(event);
 editFinalPlay(event,0,'shot_result','BLOCKED');
 const revised=C.normalize(event);
 for(const key of ['out_boundary','restart_type','restart_team','shot_stoppage'])assert.ok(!(key in revised.plays[0]),key);
 assert.ok(C.validate(revised).some(error=>error.includes('シュート後の中断')));
 editFinalPlay(revised,0,'shot_stoppage','NO');
 editFinalPlay(revised,0,'attack_status','CONTINUED');
 const corrected=plays(revised,{},more);
 assertValid(corrected);
 assert.equal(corrected.plays.length,2);
 assert.deepEqual(observedResults([corrected]).restarts,{});
});

test('T22/T42/T43: migrating a legacy backup containing only a deleted scene preserves its history and allows restoration',()=>{
 const legacyEvent={
  event_id:'legacy-deleted',codebook_version:'0.1',coding_status:'DRAFT',video_id:'legacy-video',
  context:{match_id:'legacy-match',match_name:'Synthetic legacy',match_date:'2026-12-15',
   player_name:'Fixture GK',goalkeeper_id:'legacy-keeper',pitch:{length:105,width:68},team_name:'A'},
  coordinates:{P1:C.point(12,2,{length:105,width:68},1500)},
 };
 const old={schema_version:'0.1',events:[],videos:[{video_id:'legacy-video'}],
  revisions:[{revision_id:'legacy-delete-revision',event_id:legacyEvent.event_id,action:'DELETE',before:legacyEvent,after:null}],draft:null};
 const current=readWorkspaceBackup(old);
 assert.deepEqual(current.revisions,old.revisions);
 assert.equal(current.sessions[0].match_id,'legacy-match');
 assert.equal(current.videos[0].session_id,current.sessions[0].session_id);
 const restored=S.restoreEvent(current,legacyEvent.event_id,{revision_id:'legacy-restored',changed_at:'2026-12-15T00:00:00Z'});
 assert.equal(restored.context.session_id,current.sessions[0].session_id);
 assert.equal(restored.codebook_version,'0.1');
 assert.deepEqual(restored.coordinates,legacyEvent.coordinates);
 assert.deepEqual(current.revisions[0],old.revisions[0]);
 const serialized=JSON.parse(JSON.stringify(current));
 assert.deepEqual(readWorkspaceBackup(serialized),serialized);
});

test('Review 01: Play 2 CHUO clearance to an opponent corner is one action in JSON, CSV and restart counts',()=>{
 const e=plays(punch(),{actor:'OPPONENT',action:'PASS',action_stoppage:'NO',attack_status:'CONTINUED'},{
  kind:'TOUCH',actor:'CHUO',action:'CLEARANCE',time_ms:5500,action_stoppage:'YES',
  out_boundary:'GOAL_LINE',restart_type:'CORNER_KICK',restart_team:'OPPONENT',
 });
 assertValid(e);
 assert.equal(e.plays.length,2);
 assert.equal(e.attack_status,'CONTINUED');
 assert.equal(C.playRows([e])[1].restart_type,'CORNER_KICK');
 assert.equal(C.playRows([e])[1].action_stoppage,'YES');
 assert.deepEqual(observedResults([e]).restarts,{'CORNER_KICK / OPPONENT':1});
 assert.deepEqual(readWorkspaceBackup(JSON.parse(JSON.stringify(workspace({events:[e]})))).events[0],e);
});

test('Review 01: an opponent pass that crosses the touchline terminates Play 1 without a duplicate OUT',()=>{
 const e=plays(scope({supply_end_type:'OPPONENT_TOUCH'}),{
  action:'PASS',action_stoppage:'YES',out_boundary:'TOUCHLINE',restart_team:'CHUO',
 },{kind:'OUT',out_boundary:'TOUCHLINE',restart_team:'CHUO',time_ms:5000});
 assertValid(e);
 assert.equal(e.plays.length,1);
 assert.equal(e.plays[0].kind,'TOUCH');
 assert.equal(e.plays[0].restart_type,'THROW_IN');
 assert.equal(e.attack_status,'ENDED');
});

test('Review 02: OFF_TARGET may remain in play or cross the touchline, and never infers a boundary',()=>{
 const source=scope({supply_end_type:'OPPONENT_TOUCH'});
 const shot={action:'SHOT',shot_result:'OFF_TARGET'};
 const unknown=plays(source,{...shot,attack_status:'UNKNOWN'},more);
 assert.ok(!('out_boundary' in unknown.plays[0]));
 assert.ok(!('shot_stoppage' in unknown.plays[0]));
 assert.ok(C.validate(unknown).some(x=>x.includes('シュート後の中断')));
 const continued=plays(source,{...shot,shot_stoppage:'NO',attack_status:'CONTINUED'},more);
 assertValid(continued);
 assert.equal(continued.plays.length,2);
 assert.deepEqual(observedResults([continued]).restarts,{});
 const ended=plays(source,{...shot,shot_stoppage:'YES',out_boundary:'TOUCHLINE',restart_team:'OPPONENT'});
 assertValid(ended);
 assert.equal(ended.plays[0].restart_type,'THROW_IN');
 assert.equal(ended.plays[0].out_boundary,'TOUCHLINE');
 assert.equal(ended.plays.length,1);
 const old=plays(source,{...shot,shot_stoppage:'YES',out_boundary:'GOAL_LINE',restart_type:'GOAL_KICK',restart_team:'CHUO'});
 assert.deepEqual(readWorkspaceBackup(JSON.parse(JSON.stringify(workspace({events:[old]})))).events[0],old);
});

test('Review 03: confirmed GK touch requires contact for attempts, while stored unknowns remain readable',()=>{
 const valid=complete(punch({gk_action:'CATCH',catch_completion:'SECURED'}));
 assertValid(valid);
 assert.deepEqual(valid.coordinates.P4,valid.coordinates.P6);
 assert.equal(C.times(valid).contact,C.times(valid).supply_end);
 const e=punch({contact_status:'UNKNOWN'});
 const invalid=plays(e,{actor:'OPPONENT',action:'DEFLECT',attack_status:'UNKNOWN'},{kind:'UNKNOWN'});
 assert.equal(invalid.contact_status,'CONTACT');
 assert.deepEqual(readWorkspaceBackup(JSON.parse(JSON.stringify(workspace({events:[invalid]})))).events[0],invalid);
 assert.ok(C.validate({...invalid,contact_status:'NO_CONTACT'}).some(x=>x.includes('接触成立')));
 const incidental=plays(punch({gk_participation:'UNKNOWN'}),{actor:'OPPONENT',action:'DEFLECT',attack_status:'UNKNOWN'},{kind:'UNKNOWN'});
 assertValid(incidental);
 assert.deepEqual(incidental.coordinates.P4,incidental.coordinates.P6);
});

test('Review 04: version changes clear only incompatible result, collection and definition-specific filters',()=>{
 const previous={codebook_version:C.FINAL_VERSION,outcome_definition:C.FINAL_OUTCOME,collection:'ALL_SUPPLIES',
  outcome:'CHUO_CONTROL',attack_status:'ENDED',trajectory_modified:'NO',delivery_height:'HIGH_BALL',category:'A'};
 const older=C.compatibleFilters({...previous,codebook_version:'0.1'},previous.codebook_version);
 assert.deepEqual(older,{codebook_version:'0.1',category:'A'});
 assert.deepEqual(C.outcomeFilterOptions('0.1').map(([key])=>key),['WINDOW_5S_V1']);
 const results=C.compatibleFilters({...older,codebook_version:'0.2',outcome_definition:'WINDOW_5S_V1',outcome:'TEAM_POSSESSION'},'0.1');
 assert.equal(results.outcome_definition,'WINDOW_5S_V1');
 assert.equal(results.outcome,'TEAM_POSSESSION');
 const preset=C.compatibleFilters({codebook_version:'0.3',outcome_definition:C.FINAL_OUTCOME,collection:'GK_ATTEMPTS_ONLY'});
 assert.deepEqual(preset,{codebook_version:'0.3'});
 const newer=plays(scope(),secure);
 const legacy={...newer,codebook_version:'0.3'};
 assert.deepEqual(C.filterEvents([newer,legacy],{...preset,category:'A'}),[legacy]);
});
