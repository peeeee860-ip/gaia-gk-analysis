import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as C from '../core.js';
import * as P from '../plays.js';
import {playForm} from '../play-ui.js';
import {derive} from '../measures.js';
import {observedResults} from '../final-plays.js';
import {readRecording} from '../recording.js';

const current={codebook_version:'1.0'};
const legacy={codebook_version:'0.3'};
const fixture=JSON.parse(readFileSync(new URL('../fixtures/recording.json',import.meta.url),'utf8'));

test('Japanese labels preserve final category codes and ordering',()=>{
 const codes={
  delivery_type:'OPEN_PLAY_CROSS CORNER_KICK FREE_KICK THROW_IN UNKNOWN',
  delivery_height:'HIGH_BALL MID_HEIGHT GROUND_BALL UNKNOWN',
  trajectory_modified:'YES NO UNKNOWN',
  gk_participation:'ATTEMPT NONE UNKNOWN',
  contact_status:'CONTACT NO_CONTACT UNKNOWN',
  gk_action:'CATCH PUNCH DEFLECTION FOOT_CLEARANCE OTHER UNKNOWN',
  catch_completion:'SECURED DROPPED UNKNOWN',
  pressure_status:'UNCONTESTED OPPONENT_CONTEST TEAMMATE_INTERFERENCE BOTH UNKNOWN',
  supply_end_type:'GK_TOUCH TEAMMATE_TOUCH OPPONENT_TOUCH TOUCHLINE GOAL_LINE UNKNOWN GOAL STOPPAGE',
  destination_type:'NEXT_TOUCH GK_RETOUCH TOUCHLINE GOAL_LINE UNKNOWN GOAL STOPPAGE',
  attack_status:'ENDED CONTINUED UNKNOWN',
 };
 for(const [key,values] of Object.entries(codes)){
  const options=C.optionsFor(current,key);
  assert.deepEqual(Object.keys(options),values.split(' '),key);
  assert.equal(new Set(Object.values(options)).size,Object.keys(options).length,key);
  for(const [code,text] of Object.entries(options))assert.equal(C.label(key,code,current),text);
 }
 assert.equal(C.label('delivery_type','THROW_IN',current),'ロングスロー');
 assert.equal(C.label('delivery_type','THROW_IN',legacy),'スローイン');
 assert.equal(C.label('trajectory_modified','YES',legacy),'接触あり');
 assert.equal(C.label('delivery_height','GROUND_BALL',current),'膝より下');
 assert.equal(C.label('delivery_height','GROUND_BALL',legacy),'グラウンダー：膝以下');
 assert.match(C.label('supply_end_type','GOAL_LINE',current),/枠外/);
 assert.match(C.label('destination_type','GOAL_LINE',current),/枠外/);
 assert.equal(C.label('contact_status','NOT_APPLICABLE',current),'該当なし');
 assert.equal(C.label('contact_status',undefined,current),'未入力');
 assert.equal(C.pointsFor(current).P6,'供給終了位置');
 assert.equal(C.pointsFor(legacy).P6,'供給の最初の到達位置');
});

test('Play 1/2 shows concise labels while retaining value, lock and optional time',()=>{
 assert.deepEqual(Object.keys(P.ACTIONS),['SECURE','CARRY','PASS','CLEARANCE','SHOT','DEFLECT','OTHER','UNKNOWN']);
 assert.equal(P.ACTIONS.CLEARANCE,'クリア');
 assert.equal(P.ACTIONS.PASS,'パス');
 assert.equal(P.ACTIONS.SHOT,'シュート');
 const event={...fixture.events[0],codebook_version:'1.0',plays:[
  {kind:'TOUCH',actor:'CHUO',action:'CLEARANCE',action_stoppage:'NO',attack_status:'CONTINUED',time_ms:3000},
  {kind:'TOUCH',actor:'OPPONENT',action:'SHOT',shot_result:'SAVED',shot_stoppage:'NO',attack_status:'CONTINUED',time_ms:null},
 ],attack_status:'CONTINUED'};
 const html=playForm(event);
 assert.match(html,/何をしたか？<select data-play="0" data-play-key="action"/);
 assert.match(html,/value="CLEARANCE" selected>クリア<\/option>/);
 assert.match(html,/value="SHOT" selected>シュート<\/option>/);
 assert.match(html,/value="SAVED" selected>GKがセーブ<\/option>/);
 assert.match(html,/value="CONTINUED" selected>攻撃継続<\/option>/);
 assert.match(html,/映像時刻（秒・自動）<input[^>]+data-play="0"[^>]+disabled/);
 assert.match(html,/映像時刻（秒・任意）<input[^>]+data-play="1"[^>]+value=""\s*>/);
 assert.match(html,/観測終了時の相手の攻撃状況<select id="finalAttack">/);
 assert.doesNotMatch(html,/独立したアクション|危険なところからボールを遠ざける/);
});

test('backup fixture roundtrip retains codes, play records and numeric outcomes',()=>{
 const loaded=readRecording(fixture);
 const again=readRecording(JSON.parse(JSON.stringify(loaded)));
 assert.deepEqual(again.events,loaded.events);
 assert.deepEqual(C.playRows(again.events),C.playRows(loaded.events));
 assert.deepEqual(again.events.map(derive),loaded.events.map(derive));
 assert.deepEqual(observedResults(again.events),observedResults(loaded.events));
});

test('Play selection events still save enum values rather than Japanese display strings',async()=>{
 const {bindPlays}=await import('../play-ui.js');
 const event=C.normalize(structuredClone(fixture.events.find(e=>e.plays.length===2)));
 const listeners={};
 // Exercise the real event binding with the same dataset/value interface as the rendered selects.
 const selectMock={dataset:{play:'0',playKey:'action'},value:'PASS',addEventListener(name,fn){listeners.action=fn}};
 const attackMock={addEventListener(name,fn){listeners.attack=fn}};
 const root={
  querySelector(selector){return selector==='#finalAttack'?attackMock:null},
  querySelectorAll(selector){return selector==='[data-play]'?[selectMock]:[]},
 };
 bindPlays({root,event,mutate:fn=>fn(event),now:()=>0,checkVideo:()=>true});
 listeners.action();
 assert.equal(event.plays[0].action,'PASS');
 listeners.attack({target:{value:'CONTINUED'}});
 assert.equal(event.attack_status,'CONTINUED');
});
