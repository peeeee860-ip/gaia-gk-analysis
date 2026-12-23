import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as S from '../sessions.js';
import * as C from '../core.js';
import {analysis} from '../measures.js';
import {readRecording,recordingExportEvents} from '../recording.js';
import {planWorkspaceMerge,validateMergeReferences} from '../workspace-merge.js';

const fixture=()=>JSON.parse(readFileSync(new URL('../fixtures/recording.json',import.meta.url)));
const source=readRecording(fixture());
const author={analyst_id:'author-1',analyst_name:'中央 花子',created_at:'2026-12-23T00:00:00.000Z'};
const match=(fields={})=>{
 const input={...source.sessions[0],match_date:'2026-12-19',category:'A',
  competition_id:'KANTO_LEAGUE',round_code:'LEAGUE_15',season_id:'2026',opponent:'日本大学',
  venue_side:'HOME',annotator_id:author.analyst_id,...fields};
 return {...input,...S.matchMetadata(input),status:'ACTIVE'};
};
const empty=()=>({...C.clone(source),sessions:[],events:[],revisions:[],videos:[],analysts:[author],
 session_drafts:{},active_session_id:null,draft:null,context:{}});
const revision=()=>({revision_id:C.uid(),annotator_id:author.analyst_id,changed_at:'2026-12-23T01:00:00.000Z'});

test('S01–S06/S10: 2026 master enumerates official rounds and rejects incompatible inputs',()=>{
 const cases=[
  ['KANTO_LEAGUE','LEAGUE_15','第15節','LEAGUE','関東大学サッカーリーグ戦'],
  ['AMINO_VITAL','R3','3回戦','KNOCKOUT','アミノバイタルカップ'],
  ['AMINO_VITAL','R4','4回戦','KNOCKOUT'],
  ['AMINO_VITAL','RANK_9_10_D1','9位～10位決定戦 1日目','KNOCKOUT'],
  ['AMINO_VITAL','RANK_9_10_D2','9位～10位決定戦 2日目','KNOCKOUT'],
  ['AMINO_VITAL','RANK_9','9位決定戦','KNOCKOUT'],
  ['PRIME_MINISTER','R1','1回戦','KNOCKOUT','総理大臣杯'],
  ['INTERCOLLEGE','PRE_PLAYOFF','予選ラウンド','KNOCKOUT','インカレ'],
  ...[1,2,3].map(n=>['INTERCOLLEGE','FINAL_GS_'+n,'決勝ラウンド GS第'+n+'節','GROUP']),
  ['INTERCOLLEGE','FINAL_QF','決勝ラウンド 準々決勝','KNOCKOUT'],
  ['TOKYO_STUDENT','BLOCK_B_R1','Bブロック1回戦','KNOCKOUT','東京都サッカートーナメント学生系の部'],
 ];
 for(const [competition_id,round_code,label,stage,name] of cases){
  const session=match({competition_id,round_code});
  assert.deepEqual(S.validateSessionInput(session,empty()),[]);
  assert.equal(session.round_label,label);
  assert.equal(session.match_name,'日本大学 '+label);
  assert.equal(session.match_stage,stage);
  if(name)assert.equal(session.competition,name);
  assert.equal(session.competition_kind,competition_id==='KANTO_LEAGUE'?'LEAGUE':'CUP');
 }
 for(const category of ['B1','B2']){
  assert.deepEqual(Object.keys(S.competitionsFor('2026',category)),['I_LEAGUE']);
  const session=match({category,competition_id:'I_LEAGUE',round_code:'LEAGUE_28',opponent:'  日本大学 U-22B  '});
  assert.equal(session.match_name,'日本大学 U-22B 第28節');
  assert.deepEqual(S.validateSessionInput(session,empty()),[]);
 }
 for(const invalid of [{category:'B2'},{competition_id:'EMPERORS_CUP'},{competition_id:'AMINO_VITAL'},
  {round_code:'LEAGUE_23'},{season_id:'2027'},{match_date:'2026-02-29'},{venue_side:''},{annotator_id:'missing'},
  {category:'B1',competition_id:'I_LEAGUE',round_code:'LEAGUE_0'}])
  assert.ok(S.validateSessionInput(match(invalid),empty()).length,JSON.stringify(invalid));
});

test('S07–S09/S23: stable analyst and GK IDs, original authors preserved on reassignment, old venue retained',()=>{
 const data=readRecording(fixture());
 data.sessions[0].venue='旧グラウンド';
 data.analysts.push(author);
 const person=S.registerAnalyst(data.analysts,' 中央 花子 ');
 assert.equal(person,author);
 const second=S.registerAnalyst(data.analysts,'別の担当者');
 const history=C.clone(data.revisions);
 const original=data.events.map(e=>e.context.annotator_id);
 const updated={...data.sessions[0],...match({match_date:data.sessions[0].match_date}),venue:'旧グラウンド',venue_side:'NEUTRAL'};
 S.applySessionUpdate(data,updated);
 S.applySessionUpdate(data,{...updated,annotator_id:second.analyst_id});
 assert.equal(data.sessions[0].venue,'旧グラウンド');
 assert.equal(data.events[0].context.venue_side,'NEUTRAL');
 assert.deepEqual(data.events.map(e=>e.context.annotator_id),original);
 assert.deepEqual(data.revisions.slice(0,history.length),history);
 const next=S.makeSessionDraft(data.sessions[0],data.players);
 assert.equal(next.context.annotator_id,second.analyst_id);
 assert.equal(next.context.goalkeeper_id,data.players[0].player_id);
 assert.doesNotThrow(()=>readRecording(data));
});

test('S12–S18/S22/S25: session deletion round trip preserves different work states, original IDs and prior scene deletions',()=>{
 const data=readRecording(fixture());
 const id=data.active_session_id;
 const removed=data.events[0];
 const savedDraft={...C.clone(data.events[1]),coding_status:'DRAFT'};
 data.events[1]=savedDraft;
 S.removeEvent(data,removed.event_id,revision());
 const latest=C.clone(data.draft);
 data.draft={...latest,event_id:C.uid(),coding_status:'DRAFT',notes:'入力途中'};
 const working=C.clone(data.draft),protectedEvents=C.clone(data.events),videos=C.clone(data.videos);
 const other=match({session_id:'other',match_id:'other-match',opponent:'別の大学'});
 data.sessions.push(other);
 const activeOther=C.clone(S.makeSessionDraft(other,data.players));
 data.session_drafts.other={event:activeOther,step_key:'scene'};
 S.changeSessionStatus(data,id,'DELETE',revision());
 assert.equal(data.active_session_id,null);
 assert.equal(data.draft,null);
 assert.equal(data.context.session_id,undefined);
 assert.deepEqual(S.activeSessions(data).map(s=>s.session_id),['other']);
 assert.equal(S.activeEvents(data).length,0);
 assert.deepEqual(data.events,protectedEvents);
 assert.deepEqual(data.videos,videos);
 assert.deepEqual(data.session_drafts[id].event,working);
 assert.deepEqual(data.session_drafts.other.event,activeOther);
 assert.equal(S.restoreEvent(data,removed.event_id,revision()),null);
 assert.equal(S.removeEvent(data,savedDraft.event_id,revision()),false);
 assert.throws(()=>S.changeSessionStatus(data,id,'DELETE',revision()),/状態/);
 assert.equal(data.revisions.filter(r=>r.entity_type==='SESSION'&&r.action==='DELETE').length,1);
 const reloaded=readRecording(JSON.parse(JSON.stringify(data)));
 S.changeSessionStatus(reloaded,id,'RESTORE',revision());
 assert.equal(reloaded.active_session_id,null);
 assert.deepEqual(S.activeEvents(reloaded),protectedEvents);
 assert.equal(reloaded.events.some(e=>e.event_id===removed.event_id),false);
 assert.deepEqual(reloaded.session_drafts[id].event,working);
 assert.doesNotThrow(()=>validateMergeReferences(reloaded));
 S.changeSessionStatus(reloaded,'other','DELETE',revision());
 assert.equal(S.activeSessions(reloaded).length,1);
 S.changeSessionStatus(reloaded,'other','RESTORE',revision());
 assert.equal(S.activeSessions(reloaded).length,2);
});

test('S19–S22: natural key distinguishes rounds, blocks duplicate active sessions and state conflicts in both directions',()=>{
 const old=empty(),original=match();
 old.sessions.push(original);
 const replacement=match({session_id:'new',match_id:'fresh'});
 assert.ok(S.validateSessionInput(replacement,old).length);
 assert.deepEqual(S.validateSessionInput({...replacement,...match({round_code:'LEAGUE_16'}),session_id:'new',match_id:'fresh'},old),[]);
 const deleted=C.clone(old);
 S.changeSessionStatus(deleted,original.session_id,'DELETE',revision());
 assert.deepEqual(S.validateSessionInput(replacement,deleted),[]);
 const fresh=empty();
 fresh.sessions.push(replacement);
 assert.equal(S.makeSessionDraft(replacement,fresh.players).video_id,null);
 assert.equal(planWorkspaceMerge(old,fresh,{distinctSessions:['new']}).ready,false);
 for(const [left,right] of [[old,deleted],[deleted,old]])assert.match(planWorkspaceMerge(left,right).conflicts.join(' '),/有効・削除状態/);
 const merged=planWorkspaceMerge(fresh,deleted);
 assert.equal(merged.ready,true,merged.conflicts.join(' '));
 assert.throws(()=>S.changeSessionStatus(merged.proposed,original.session_id,'RESTORE',revision()),/有効/);
 assert.equal(S.activeSessions(merged.proposed)[0].session_id,'new');
 const history=readRecording(merged.proposed);
 assert.equal(history.sessions.length,2);
 assert.equal(history.revisions.at(-1).action,'DELETE');
});

test('S22/S23: analyst homonyms remain separate, incompatible IDs and invalid workspace revisions are rejected',()=>{
 const data=fixture(),before=C.clone(data);
 data.sessions[0].venue='ホーム表記とは異なる物理会場';
 data.sessions[0].competition_kind='CUP';
 data.sessions[0].competition_id='EMPERORS_CUP';
 const migrated=readRecording(data);
 assert.deepEqual(migrated.events,before.events);
 assert.deepEqual(migrated.revisions,before.revisions);
 assert.equal(migrated.sessions[0].venue,data.sessions[0].venue);
 assert.equal(migrated.sessions[0].competition_id,'EMPERORS_CUP');
 assert.equal(migrated.sessions[0].annotator_id,data.sessions[0].annotator_id);
 assert.equal(migrated.sessions[0].round_code,undefined);
 assert.deepEqual(migrated.analysts,[]);
 const current=empty(),legacy=empty();
 legacy.analysts=[{...author,analyst_id:'homonym'}];
 const merged=planWorkspaceMerge(current,legacy);
 assert.equal(merged.ready,true);
 assert.equal(merged.notices.length,1);
 assert.equal(merged.proposed.analysts.length,2);
 assert.throws(()=>S.registerAnalyst(merged.proposed.analysts,author.analyst_name),/複数/);
 legacy.analysts=[{...author,analyst_name:'別名'}];
 assert.equal(planWorkspaceMerge(current,legacy).ready,false);
 for(const change of [
  w=>delete w.analysts,w=>delete w.sessions[0].status,w=>w.sessions[0].venue_side='INVALID',
  w=>{w.sessions[0].status='DELETED';w.sessions[0].deleted_at=revision().changed_at;w.sessions[0].deleted_by=author.analyst_id;},
  w=>w.events[0].codebook_version='0.3',w=>w.events[0].context.round_code='LEAGUE_01',
 ]){const broken=C.clone(migrated);change(broken);assert.throws(()=>readRecording(broken));}
});

test('S24: every analysis export uses the same active, complete central-entry population and preserves metrics',()=>{
 const data=readRecording(fixture());
 const current=data.sessions[0];
 const [event,archived,draft,excluded]=data.events;
 archived.context={...archived.context,session_id:'archived',match_id:'archived-match'};
 data.sessions.push({...current,session_id:'archived',match_id:'archived-match',opponent:'Archived'});
 const video={...data.videos[0],video_id:'video-archived',session_id:'archived',match_id:'archived-match'};
 data.videos.push(video);archived.video_id=video.video_id;
 data.events=[event,archived,{...draft,coding_status:'DRAFT'},{...excluded,supply_scope:'BLOCKED_BEFORE_ENTRY'}];
 data.analysts.push(author);
 Object.assign(event.context,{venue_side:'AWAY',round_code:'LEAGUE_15',round_label:'第15節',annotator_id:author.analyst_id});
 S.changeSessionStatus(data,'archived','DELETE',revision());
 const dataset=recordingExportEvents(data);
 assert.equal(dataset.length,1);
 assert.equal(dataset[0].event_id,event.event_id);
 const [analyzed]=analysis(dataset);
 assert.equal(analyzed.recorded.context.analyst_name,author.analyst_name);
 assert.deepEqual(analyzed.derived,analysis([event])[0].derived);
 for(const rows of [C.eventRows(dataset),C.coordinateRows(dataset),C.playRows(dataset),
  ...['match_id','category','goalkeeper_id'].map(key=>C.summaryRows(dataset,key))]){
  assert.ok(rows.length);
  for(const row of rows){
   assert.equal(row.analyst_id,author.analyst_id);
   assert.equal(row.analyst_name,author.analyst_name);
   assert.equal(row.venue_side,'AWAY');
   assert.equal(row.round_code,'LEAGUE_15');
  }
 }
});
