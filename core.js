import {derive,analysis,rates} from './measures.js?v=session-1';
import { FINAL_VERSION, FINAL_OUTCOME, FINAL_OPTIONS, FINAL_POINTS, isFinalEvent, finalSteps, normalizeFinalCoding } from './final-book.js?v=ja-1';
import { normalizeFinalPlays, validateFinalPlays, observedResults } from './final-plays.js?v=session-1';
export { FINAL_VERSION, FINAL_OUTCOME, isFinalEvent };
import {normalizePlays, validatePlays, primaryOutcome} from './plays.js?v=ja-1';
// GAIA v0.1 — source data and derived calculations are kept separate.
export const VERSION = '0.1';
export const CONFIDENCE = {CLEAR:'明確', ESTIMATED:'推定を含む', UNKNOWN:'判定不能'};
export const MISSING = {UNKNOWN:'判別不能',NOT_APPLICABLE:'該当なし',NOT_CODED:'未入力',VIDEO_UNAVAILABLE:'映像不足'};
export const POINTS = {P1:'供給位置',P2:'GK初期位置',P3:'非接触の試行位置（身体）',P4:'GK介入位置（ボール接触）',P5:'介入後の到達位置',P6:'供給の最初の到達位置'};
export const COLORS = {P1:'#0072B2',P2:'#9B6500',P3:'#00845A',P4:'#D13338',P5:'#7758B5',P6:'#AD387B'};
export const BOOK = {
 delivery_type:{label:'ボールの供給方法',options:{OPEN_PLAY_CROSS:'オープンプレーのクロス',CORNER_KICK:'コーナーキック',FREE_KICK:'フリーキック',THROW_IN:'スローイン',DIRECT_SHOT:'サイドからの直接シュート',OTHER_KICK:'その他のキック',UNKNOWN:'判別不能'}},
 delivery_height:{label:'供給軌道の最高点',options:{HIGH_BALL:'高い球：肩より上',MID_HEIGHT:'中間：膝より上〜肩以下',GROUND_BALL:'グラウンダー：膝以下',UNKNOWN:'判別不能'}},
 delivery_trajectory:{label:'ボールの軌道',options:{INSWING:'インスイング',OUTSWING:'アウトスイング',STRAIGHT:'ストレート',OTHER:'その他',UNKNOWN:'判別不能',NOT_APPLICABLE:'該当なし'}},
 prior_touch:{label:'GK介入前の他選手の接触',options:{NONE:'なし',TEAMMATE:'CHUOの接触あり',OPPONENT:'OPPONENTの接触あり',BOTH:'両チームの接触あり',UNKNOWN:'判別不能'}},
 gk_action:{label:'GKの介入動作',options:{CATCH:'キャッチ',PUNCH:'パンチング',DEFLECTION:'はじく・そらす',FOOT_CLEARANCE:'足によるクリア',OTHER:'その他',UNKNOWN:'判別不能'}},
 contact_status:{label:'ボールへの接触',options:{CONTACT:'接触した',NO_CONTACT:'試みたが触れなかった',UNKNOWN:'判別不能'}},
 catch_completion:{label:'キャッチの保持成立',options:{SECURED:'保持成立',DROPPED:'触れたが保持できなかった',UNKNOWN:'判別不能'}},
 destination_type:{label:'到達地点の事象',options:{NEXT_TOUCH:'次の選手の接触',GK_RETOUCH:'GKの再接触',TOUCHLINE:'タッチライン通過',GOAL_LINE:'ゴールライン通過',STOPPED:'完全に静止',UNKNOWN:'判別不能'}},
 pressure_status:{label:'競合・干渉',options:{UNCONTESTED:'明確な競合なし',OPPONENT_CONTEST:'OPPONENTとの競合',TEAMMATE_INTERFERENCE:'CHUOによる物理的干渉',BOTH:'両方',UNKNOWN:'判別不能'}},
 immediate_outcome:{label:'介入直後の結果',options:{GK_POSSESSION:'GKが保持',TEAM_POSSESSION:'GK以外のCHUOが保持',OPPONENT_POSSESSION:'OPPONENTが保持',LOOSE_BALL:'ルーズボール',OUT_OF_PLAY:'アウトオブプレー',GOAL:'直接ゴール',UNKNOWN:'判別不能'}},
 restart_type:{label:'再開方法',options:{CORNER_KICK:'コーナーキック',GOAL_KICK:'ゴールキック',THROW_IN:'スローイン',FREE_KICK:'フリーキック',KICK_OFF:'キックオフ',OTHER:'その他',UNKNOWN:'判別不能'}},
 restart_team:{label:'再開権',options:{OWN:'CHUO',OPPONENT:'OPPONENT',NOT_APPLICABLE:'該当なし',UNKNOWN:'判別不能'}},
 attack_status:{label:'その後の攻撃状況',options:{ENDED:'攻撃終了',CONTINUED:'攻撃継続',UNKNOWN:'判別不能'}},
 shot_conceded:{label:'観測期間中のシュート',options:{YES:'あり',NO:'なし',UNKNOWN:'判別不能'}},
 goal_conceded:{label:'観測期間中の失点',options:{YES:'あり',NO:'なし',UNKNOWN:'判別不能'}},
 observation_complete:{label:'結果の観測',options:{COMPLETE:'観測完了',VIDEO_UNAVAILABLE:'映像不足'}},
};
export const SUPPLY_VERSION='0.2';
export const NEXT_VERSION='0.3';
export const isNextEvent=e=>e.codebook_version===NEXT_VERSION;
export const isWindowEvent=e=>[VERSION,SUPPLY_VERSION].includes(e.codebook_version);
export const outcomeDefinition=e=>isFinalEvent(e)?FINAL_OUTCOME:isNextEvent(e)?'NEXT_PLAY_V1':'WINDOW_5S_V1';
BOOK.gk_participation={label:'GKの介入',options:{ATTEMPT:'接触した・明確に接触を試みた',NONE:'介入・介入試行なし',UNKNOWN:'介入の有無を判別できない'}};
BOOK.supply_scope={label:'中央へのボール供給',options:{CENTRAL_ENTRY:'中央の領域に入った',BLOCKED_BEFORE_ENTRY:'中央に入る前にブロックされた',OUTSIDE_CENTRAL:'中央の領域に入っていない',UNKNOWN:'中央への進入を判別できない'}};
BOOK.supply_end_type={label:'供給の最初の到達事象',options:{GK_TOUCH:'GKの接触',TEAMMATE_TOUCH:'CHUOフィールド選手の接触',OPPONENT_TOUCH:'OPPONENT選手の接触',TOUCHLINE:'タッチライン通過',GOAL_LINE:'ゴールライン通過',STOPPED:'完全に静止',UNKNOWN:'判別不能'}};
export const isSupplyEvent=e=>[SUPPLY_VERSION,NEXT_VERSION,FINAL_VERSION].includes(e.codebook_version);
export const inScope=e=>!isSupplyEvent(e)||e.supply_scope==='CENTRAL_ENTRY';
export const hasAttempt=e=>!isSupplyEvent(e)||e.gk_participation==='ATTEMPT';
export const observationStart=e=>hasAttempt(e)?times(e).intervention:(e.supply_end_time_ms??e.coordinates.P6?.video_timestamp_ms);
export const label = (key,val,event) => (event && isFinalEvent(event) && BOOK[key]
 ? optionsFor(event,key)[val] : BOOK[key]?.options[val]) ?? MISSING[val] ?? val ?? '未入力';
export const pointsFor = event => isFinalEvent(event) ? FINAL_POINTS : POINTS;
export const uid = () => globalThis.crypto.randomUUID();
export const clone = a => structuredClone(a);
export const isPoint = p => p && !p.missing_reason && Number.isFinite(p.x_m) && Number.isFinite(p.y_m);
export function missing(reason) { return {x_m:null,y_m:null,x_normalized:null,y_normalized:null,video_timestamp_ms:null,annotation_method:'Manual',confidence:'UNKNOWN',missing_reason:reason}; }
export function point(x,y,pitch,time,reverse=false,confidence='ESTIMATED') {
 const xn=reverse?pitch.length-x:x, yn=reverse?pitch.width-y:y;
 return {x_m:xn,y_m:yn,x_normalized:xn/pitch.length,y_normalized:yn/pitch.width,original_x_m:x,original_y_m:y,transform:reverse?'ROTATE_180':'IDENTITY',video_timestamp_ms:time,annotation_method:'Manual',confidence,missing_reason:null};
}
export function newEvent(context,video) {
 return {event_id:uid(),scene_id:uid(),video_id:video?.video_id??null,context:clone(context),period:video?.period??'1',reverse:false,scene_start_ms:null,scene_end_ms:null,observation_end_ms:null,coordinates:{},confidence:{},coding_status:'DRAFT',codebook_version:VERSION,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
}
export function normalize(input) {
 const e=clone(input); e.coordinates ||= {}; e.confidence ||= {};
 if(isFinalEvent(e)) return normalizeFinalPlays(normalizeFinalCoding(e));
 if(isSupplyEvent(e)) {
  if(['NONE','UNKNOWN'].includes(e.gk_participation)||e.supply_scope&&e.supply_scope!=='CENTRAL_ENTRY') {
   const reason=e.gk_participation==='UNKNOWN'?'UNKNOWN':'NOT_APPLICABLE';
   for(const key of ['prior_touch','gk_action','contact_status','catch_completion','pressure_status'])e[key]='NOT_APPLICABLE';
   for(const id of ['P3','P4','P5'])e.coordinates[id]=missing(reason);
   e.intervention_time_ms=null;e.contact_time_ms=null;e.destination_time_ms=null;
  }else if(e.gk_participation==='ATTEMPT') {
   for(const key of ['prior_touch','gk_action','contact_status','pressure_status'])if(e[key]==='NOT_APPLICABLE')delete e[key];
   for(const id of ['P3','P4','P5'])if(e.coordinates[id]?.missing_reason==='NOT_APPLICABLE')delete e.coordinates[id];
  }
 }
 if(isSupplyEvent(e)&&e.gk_participation==='ATTEMPT'&&e.supply_end_type==='GK_TOUCH'&&isPoint(e.coordinates.P6)) {
  e.prior_touch='NONE';e.contact_status='CONTACT';e.contact_time_ms=e.coordinates.P6.video_timestamp_ms;e.intervention_time_ms=e.contact_time_ms;e.coordinates.P4=clone(e.coordinates.P6);
  if(isPoint(e.coordinates.P3))e.coordinates.P3.video_timestamp_ms=e.contact_time_ms;
 }
 if(e.delivery_type==='THROW_IN') e.delivery_trajectory='NOT_APPLICABLE';
 if(e.gk_action!=='CATCH') e.catch_completion='NOT_APPLICABLE';
 else if(e.contact_status==='NO_CONTACT') e.catch_completion='MISSED';
 else if(e.contact_status==='UNKNOWN') e.catch_completion='UNKNOWN';
 else if(['MISSED','NOT_APPLICABLE'].includes(e.catch_completion)) delete e.catch_completion;
 if(e.contact_status!=='CONTACT') {e.contact_time_ms=null;e.destination_time_ms=null;}
 if(e.gk_action==='CATCH'&&e.catch_completion==='SECURED') e.destination_time_ms=null;
 if(e.contact_status==='NO_CONTACT') {e.coordinates.P4=missing('NOT_APPLICABLE'); e.coordinates.P5=missing('NOT_APPLICABLE');}
 if(e.contact_status==='UNKNOWN') {e.coordinates.P4=missing('UNKNOWN'); e.coordinates.P5=missing('UNKNOWN');}
 if(e.contact_status==='CONTACT') {
  if(['NOT_APPLICABLE'].includes(e.coordinates.P4?.missing_reason)) delete e.coordinates.P4;
  if(e.gk_action==='CATCH' && e.catch_completion==='SECURED') e.coordinates.P5=missing('NOT_APPLICABLE');
  else if(e.coordinates.P5?.missing_reason==='NOT_APPLICABLE') delete e.coordinates.P5;
 }
 const noDestination=e.contact_status!=='CONTACT'||(e.gk_action==='CATCH'&&e.catch_completion==='SECURED');
 if(noDestination) e.destination_type='NOT_APPLICABLE';
 else if(e.destination_type==='NOT_APPLICABLE') delete e.destination_type;
 if(e.immediate_outcome!=='OUT_OF_PLAY') {e.restart_type='NOT_APPLICABLE';e.restart_team='NOT_APPLICABLE';}
 else {if(e.restart_type==='NOT_APPLICABLE') delete e.restart_type;if(e.restart_team==='NOT_APPLICABLE') delete e.restart_team;}
 for(const id of ['P4','P5']) if(e.coordinates[id]?.missing_reason) e.coordinates[id].video_timestamp_ms=null;
 return isNextEvent(e)?normalizePlays(e):e;
}
export function steps(e) {
 if(isFinalEvent(e)) return finalSteps(e,category,coord);
 if(isSupplyEvent(e)) {
  const a=[{key:'scene',label:'シーン・担当GK',type:'scene'},category('delivery_type'),category('supply_scope')];
  if(e.supply_scope&&e.supply_scope!=='CENTRAL_ENTRY')return [...a,coord('P1'),coord('P6'),category('supply_end_type'),{key:'review',label:'対象区分を確認して保存',type:'review'}];
  a.push({...category('delivery_height'),label:'最初の到達直前のボールの高さ'});
  if(e.delivery_type!=='THROW_IN')a.push(category('delivery_trajectory'));
  a.push(coord('P1'),coord('P2'),coord('P6'),category('supply_end_type'),category('gk_participation'));
  if(e.gk_participation==='ATTEMPT') {
   if(e.supply_end_type==='GK_TOUCH'&&isPoint(e.coordinates.P6))a.push(category('gk_action'));else a.push(...['prior_touch','gk_action','contact_status'].map(category));
   if(e.gk_action==='CATCH'&&e.contact_status==='CONTACT')a.push(category('catch_completion'));
   if(e.contact_status!=='CONTACT')a.push(coord('P3'));
   if(e.contact_status==='CONTACT'){if(!(e.supply_end_type==='GK_TOUCH'&&isPoint(e.coordinates.P6)))a.push(coord('P4'));if(!(e.gk_action==='CATCH'&&e.catch_completion==='SECURED'))a.push(coord('P5'),category('destination_type'));}
   a.push(category('pressure_status'));
  }
  if(isNextEvent(e)){a.push({key:'plays',label:'次に起きたプレー',type:'plays'},{key:'review',label:'確認して保存',type:'review'});return a;}
  a.push({...category('immediate_outcome'),label:e.gk_participation==='ATTEMPT'?'介入直後の結果':'最初の到達直後の結果'});
  if(e.immediate_outcome==='OUT_OF_PLAY')a.push(category('restart_type'),category('restart_team'));
  a.push(...['attack_status','shot_conceded','goal_conceded','observation_complete'].map(category),{key:'observation',label:'観測終了時刻',type:'observation'},{key:'review',label:'確認して保存',type:'review'});return a;
 }
 const a=[{key:'scene',label:'シーンと試合情報',type:'scene'},...['delivery_type','delivery_height','delivery_trajectory'].filter(k=>!(k==='delivery_trajectory'&&e.delivery_type==='THROW_IN')).map(category),coord('P1'),coord('P2'),...['prior_touch','gk_action','contact_status'].map(category)];
 if(e.gk_action==='CATCH'&&e.contact_status==='CONTACT') a.push(category('catch_completion'));
 if(e.contact_status!=='CONTACT')a.push(coord('P3'));
 if(e.contact_status==='CONTACT') {a.push(coord('P4')); if(!(e.gk_action==='CATCH'&&e.catch_completion==='SECURED')) a.push(coord('P5'),category('destination_type'));}
 a.push(category('pressure_status'),category('immediate_outcome'));
 if(e.immediate_outcome==='OUT_OF_PLAY') a.push(category('restart_type'),category('restart_team'));
 a.push(...['attack_status','shot_conceded','goal_conceded','observation_complete'].map(category),{key:'observation',label:'観測終了時刻',type:'observation'},{key:'review',label:'確認して保存',type:'review'});
 return a;
}
const category=k=>({key:k,label:BOOK[k].label,type:'category'});
const coord=k=>({key:k,label:POINTS[k],type:'coordinate'});
export const interventionPoint=e=>e.contact_status==='CONTACT'?e.coordinates.P4:e.coordinates.P3;
export function times(e) {return {delivery:e.delivery_time_ms??e.coordinates.P1?.video_timestamp_ms,intervention:e.intervention_time_ms??(e.contact_status==='CONTACT'?(e.contact_time_ms??e.coordinates.P4?.video_timestamp_ms):e.coordinates.P3?.video_timestamp_ms),contact:e.contact_status==='CONTACT'?(e.contact_time_ms??e.coordinates.P4?.video_timestamp_ms):null,destination:e.destination_time_ms??e.coordinates.P5?.video_timestamp_ms,supply_end:e.supply_end_time_ms??e.coordinates.P6?.video_timestamp_ms};}
export function side(e) {const p=e.coordinates.P1;if(!isPoint(p))return 'UNKNOWN';if(isFinalEvent(e))return p.y_m<=13.84?'LEFT':p.y_m>=54.16?'RIGHT':'OUTSIDE';const b=(e.context.pitch.width-40.32)/2;const epsilon=isFinalEvent(e)?1e-7:0; return p.y_m<b-epsilon?'LEFT':p.y_m>e.context.pitch.width-b+epsilon?'RIGHT':'OUTSIDE';}
export function validate(e,events=[],{allowStoredGKUnknown=false,allowStoredAttackConflict=false}={}) {
 const errors=[]; const add=s=>errors.push(s); const c=e.context;const final=isFinalEvent(e);
 if(e.delivery_curve_bend!=null&&(!Number.isFinite(e.delivery_curve_bend)||Math.abs(e.delivery_curve_bend)>.5))add('軌道の曲がり具合を確認してください。');
 if(!c?.match_id?.trim()||!c?.goalkeeper_id?.trim()) add('試合ID・GK IDは必須です。');
 if(!c?.player_name?.trim()||!c?.match_name?.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(c?.match_date??'')) add('試合名・選手名・試合日を入力してください。');
 if(!(c?.pitch?.length>=33&&c.pitch.length<=150&&c.pitch.width>=40.32&&c.pitch.width<=120)) add('ピッチ寸法を確認してください（縦33〜150m、横40.32〜120m）。');
 if(!e.video_id) add('MP4を読み込み、映像を紐付けてください。');
 if(!Number.isFinite(e.scene_start_ms)||!Number.isFinite(e.scene_end_ms)||e.scene_start_ms<0||e.scene_end_ms<=e.scene_start_ms) add('シーン終了は開始より後に指定してください。');
 for(const s of steps(e)) {
  if(s.type==='category'&&!Object.hasOwn(optionsFor(e,s.key),e[s.key])) add(s.label.endsWith('？')?`「${s.label}」に回答してください。`:`${s.label}を入力してください。`);
  if(s.type==='coordinate' && (!e.coordinates[s.key]||e.coordinates[s.key].missing_reason==='NOT_CODED')) add(`${s.label}を入力するか、欠損理由を選んでください。`);
 }
 for(const [id,p] of Object.entries(e.coordinates)) {
  if(!Object.hasOwn(POINTS,id)) {add('不明な座標種別です。');continue;}
  if(final && p.video_timestamp_ms!=null && (!Number.isSafeInteger(p.video_timestamp_ms)||p.video_timestamp_ms<e.scene_start_ms||p.video_timestamp_ms>e.scene_end_ms))add(id+'の時刻が不正です。');
  if(final && p.x_m>52.5)add(id+'は自陣半面の範囲外です。');
  if(p.missing_reason) {if(!Object.hasOwn(MISSING,p.missing_reason))add(`${id}の欠損理由が不正です。`); if(p.x_m!==null||p.y_m!==null)add(`${id}：欠損座標に数値が含まれています。`);continue;}
  if(!isPoint(p)||p.x_m<0||p.x_m>c.pitch.length||p.y_m<0||p.y_m>c.pitch.width) add(`${id}の座標が範囲外です。`);
  if(Math.abs(p.x_normalized-p.x_m/c.pitch.length)>1e-7||Math.abs(p.y_normalized-p.y_m/c.pitch.width)>1e-7||!Number.isFinite(p.x_normalized)||!Number.isFinite(p.y_normalized))add(`${id}の正規化座標が不正です。`);
  if((!final||p.video_timestamp_ms!=null)&&(!Number.isFinite(p.video_timestamp_ms)||p.video_timestamp_ms<e.scene_start_ms||p.video_timestamp_ms>e.scene_end_ms)) add(`${id}の映像時刻をシーン内に指定してください。`);
 }
 const t=times(e); if(!final&&(!Number.isFinite(t.delivery)||(hasAttempt(e)&&inScope(e)&&!Number.isFinite(t.intervention))))add('供給時刻・介入時刻を指定してください（座標欠損でも時刻は必要です）。');
 for(const [id,k]of [['P1','delivery'],['P3','intervention'],['P4','contact'],['P5','destination'],['P6','supply_end']])if((final?e.coordinates[id]:isPoint(e.coordinates[id]))&&(e.coordinates[id].video_timestamp_ms??null)!==(t[k]??null))add(`${id}の時刻とイベント時刻が一致しません。`);
 const stamps=[e.scene_start_ms,t.delivery,t.intervention,t.contact,t.destination,e.scene_end_ms].filter(Number.isFinite);
 if(stamps.some((v,i)=>i&&v<stamps[i-1])) add('供給・介入・接触・到達の時刻の前後関係を確認してください。');
 if(Number.isFinite(t.delivery)&&isPoint(e.coordinates.P2)&&t.delivery!==e.coordinates.P2.video_timestamp_ms)add('P1とP2は同じ供給時刻にしてください。');
 if(Number.isFinite(t.intervention)&&Number.isFinite(t.contact)&&t.intervention!==t.contact)add('P3とP4は同じ介入時刻にしてください。');
 if((!final||inScope(e))&&isPoint(e.coordinates.P1)&&e.coordinates.P1.x_m>c.pitch.length/2)add('供給位置は自陣ハーフコート内に指定してください。相手陣からのロングボールは対象外です。');
 if((!final||inScope(e))&&side(e)==='OUTSIDE')add('供給位置はサイドレーン内に指定してください。');
 if(e.delivery_type==='THROW_IN'&&isPoint(e.coordinates.P1)&&Math.min(e.coordinates.P1.y_m,Math.abs(c.pitch.width-e.coordinates.P1.y_m))>0.01)add('スローインの供給位置はタッチライン上に指定してください。');
 if(isWindowEvent(e)&&e.gk_action==='CATCH'&&e.catch_completion==='SECURED'&&e.immediate_outcome!=='GK_POSSESSION') add('保持成立キャッチの直後結果は「GKが保持」です。');
 if(e.immediate_outcome==='GK_POSSESSION'&&e.contact_status==='NO_CONTACT')add('接触なしとGK保持は両立しません。');
 if(isWindowEvent(e)&&e.immediate_outcome==='GOAL'&&e.goal_conceded!=='YES')add('ゴールの場合は失点を「あり」にしてください。');

 const observationBase=observationStart(e);
 if(isNextEvent(e)&&inScope(e))errors.push(...validatePlays(e));
 if(inScope(e)&&isWindowEvent(e)) {
  if(!Number.isFinite(e.observation_end_ms)||!Number.isFinite(observationBase)||e.observation_end_ms<observationBase||e.observation_end_ms>e.scene_end_ms||e.observation_end_ms>observationBase+5000)add('観測終了は介入（非介入時は最初の到達）から5秒以内かつシーン内に指定してください。');
  if(e.observation_complete==='COMPLETE'&&e.attack_status==='CONTINUED'&&Number.isFinite(observationBase)&&e.observation_end_ms<observationBase+5000)add('攻撃継続の観測完了には介入・到達後5秒の映像が必要です。');
 }
 if(isSupplyEvent(e)&&!final) {
  if(!Number.isFinite(t.supply_end)||t.supply_end<t.delivery||t.supply_end>e.scene_end_ms)add('最初の到達時刻は供給以後・シーン内に指定してください。');
  if(Number.isFinite(t.contact)&&Number.isFinite(t.supply_end)&&t.supply_end>t.contact)add('最初の到達はGK接触より後にはできません。');
  if(e.supply_end_type==='GK_TOUCH'&&inScope(e)&&e.gk_participation!=='ATTEMPT')add('最初の到達がGKの接触なら、GK介入ありを選択してください。');
  if(e.supply_end_type==='GK_TOUCH'&&hasAttempt(e)&&e.contact_status!=='CONTACT')add('最初の到達がGKの接触なら接触結果を「接触した」にしてください。');
  if(e.supply_end_type==='GK_TOUCH'&&hasAttempt(e)&&Number.isFinite(t.contact)&&t.contact!==t.supply_end)add('最初のGK接触とP4は同じ時刻にしてください。');
  if(e.gk_participation==='NONE'&&e.immediate_outcome==='GK_POSSESSION')add('GK非介入とGKによる保持は両立しません。');
 }
 if(final) {
  if(!Number.isSafeInteger(e.scene_start_ms)||!Number.isSafeInteger(e.scene_end_ms))add('シーン時刻は整数msで記録してください。');
  if(c.pitch.length!==105||c.pitch.width!==68)add('ピッチは105×68mです。');
  const {P1,P2,P4,P6}=e.coordinates;
  if((P1?.video_timestamp_ms??null)!==(P2?.video_timestamp_ms??null))add('供給時刻が一致しません。');
  if(e.supply_end_type==='GK_TOUCH' && (e.contact_status!=='CONTACT'||!P4||!P6||['x_m','y_m','video_timestamp_ms','missing_reason'].some(k=>P4[k]!==P6[k]))) add('GK接触の位置・時刻を確認してください。');
  for(const stamp of Object.values(t))if(stamp!=null&&(!Number.isFinite(stamp)||stamp<e.scene_start_ms||stamp>e.scene_end_ms))add('イベント時刻をシーン内に指定してください。');
  if(inScope(e)) {
   if(Number.isFinite(t.supply_end)&&Number.isFinite(t.delivery)&&t.supply_end<t.delivery)add('最初の有効な到達は供給以降です。');
   if(Number.isFinite(t.intervention)&&Number.isFinite(t.supply_end)&&t.intervention>t.supply_end)add('元の供給への介入試行は最初の有効な到達までです。');
   if(e.contact_status==='CONTACT'&&!['GK_TOUCH','UNKNOWN'].includes(e.supply_end_type))add('他選手の独立したプレーや中断の後の接触は、元の供給への直接介入には含めません。');
   if(e.supply_end_type==='GK_TOUCH'){
    if(e.gk_participation==='NONE')add('GKの接触が確認できる場合は、試行ありまたは試行不明を選択してください。');
    if(e.gk_participation==='ATTEMPT'&&e.contact_status!=='CONTACT'
      &&!(allowStoredGKUnknown&&e.contact_status==='UNKNOWN'))add('最初の到達がGKの接触で試行ありの場合は、接触成立を選択してください。');
   }
   errors.push(...validateFinalPlays(e,{allowStoredAttackConflict}));
  }
 }
 if(['GK_POSSESSION','TEAM_POSSESSION','OUT_OF_PLAY','GOAL'].includes(e.immediate_outcome)&&e.attack_status==='CONTINUED')add('保持・ゴール・アウトで攻撃フェーズは終了します。');
 if(e.coding_status==='COMPLETE'&&JSON.stringify(normalize(e))!==JSON.stringify(e))add('条件分岐と保存値が整合していません。');
 if(events.some(x=>x.event_id!==e.event_id&&x.video_id===e.video_id&&(isSupplyEvent(e)||x.context.goalkeeper_id===c.goalkeeper_id)&&Number.isFinite(t.delivery)&&Math.abs((times(x).delivery??-1e9)-t.delivery)<500))add('同じ映像・GK・供給時刻（±0.5秒）のイベントが存在します。');
 return [...new Set(errors)];
}
export const distance=(a,b)=>isPoint(a)&&isPoint(b)?Math.hypot(b.x_m-a.x_m,b.y_m-a.y_m):null;
export function derived(e) {
 if(isFinalEvent(e)){
  const d=derive(e);
  return {starting_depth:d.DP01,contact_depth:d.DI11,contact_gap:d.DI02,failed_gap:d.DI01,
    punch_distance:d.DB01,deflection_distance:d.DB03,punch_direction:d.DB02,
    delivery_to_intervention:d.DI07??d.DI08,delivery_to_contact:d.DI08,contact_to_destination:d.DB08};
 }
 const p=e.coordinates,t=times(e); const dt=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>a?(b-a)/1000:null;
 const disp=distance(p.P2,interventionPoint(e)), di=dt(t.delivery,t.intervention);
 return {starting_depth:isPoint(p.P2)?p.P2.x_m:null,contact_depth:e.contact_status==='CONTACT'&&isPoint(p.P4)?p.P4.x_m:null,gk_displacement:disp,contact_gap:e.contact_status==='CONTACT'?distance(p.P2,p.P4):null,failed_gap:e.contact_status==='NO_CONTACT'?distance(p.P2,p.P3):null,punch_distance:e.gk_action==='PUNCH'&&e.contact_status==='CONTACT'?distance(p.P4,p.P5):null,deflection_distance:e.gk_action==='DEFLECTION'&&e.contact_status==='CONTACT'?distance(p.P4,p.P5):null,punch_direction:e.gk_action==='PUNCH'&&isPoint(p.P4)&&isPoint(p.P5)&&distance(p.P4,p.P5)>0?Math.atan2(p.P5.y_m-p.P4.y_m,p.P5.x_m-p.P4.x_m)*180/Math.PI:null,delivery_to_intervention:di,delivery_to_contact:dt(t.delivery,t.contact),contact_to_destination:dt(t.contact,t.destination),displacement_speed:di!==null&&disp!==null?disp/di:null};
}
export function quantile(values,q) {if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),n=(s.length-1)*q;return s[Math.floor(n)]+(s[Math.ceil(n)]-s[Math.floor(n)])*(n%1);}
export function describe(values,total=values.length) {const a=values.filter(Number.isFinite),n=a.length,mean=n?a.reduce((s,v)=>s+v,0)/n:null;return {n,missing:total-n,total:n?a.reduce((s,v)=>s+v,0):null,mean,median:quantile(a,.5),sd:n>1?Math.sqrt(a.reduce((s,v)=>s+(v-mean)**2,0)/(n-1)):null,min:n?Math.min(...a):null,max:n?Math.max(...a):null,q1:quantile(a,.25),q3:quantile(a,.75),p90:quantile(a,.9),iqr:n?quantile(a,.75)-quantile(a,.25):null};}
export function metrics(events) {
 const deliveries=events.filter(e=>e.coding_status==='COMPLETE'&&inScope(e));
 const a=deliveries.filter(hasAttempt), count=fn=>a.filter(fn).length;
 const rate=(scope,known,yes)=>{const s=a.filter(scope),valid=s.filter(known),num=valid.filter(yes).length;return {numerator:num,denominator:valid.length,missing:s.length-valid.length,value:valid.length?num/valid.length:null};};
 const contact=e=>e.contact_status==='CONTACT',knownContact=e=>['CONTACT','NO_CONTACT'].includes(e.contact_status),all=()=>true;
 const rates={contact:rate(all,knownContact,contact),secured_share:rate(contact,all,e=>e.catch_completion==='SECURED'),catch_completion:rate(e=>e.gk_action==='CATCH',e=>['SECURED','DROPPED','MISSED'].includes(e.catch_completion),e=>e.catch_completion==='SECURED'),punch_share:rate(contact,all,e=>e.gk_action==='PUNCH'),punch_contact:rate(e=>e.gk_action==='PUNCH',knownContact,contact),team_possession:rate(isWindowEvent,e=>['GK_POSSESSION','TEAM_POSSESSION','OPPONENT_POSSESSION','LOOSE_BALL','OUT_OF_PLAY','GOAL'].includes(e.immediate_outcome),e=>['GK_POSSESSION','TEAM_POSSESSION'].includes(e.immediate_outcome)),shot:rate(isWindowEvent,e=>['YES','NO'].includes(e.shot_conceded),e=>e.shot_conceded==='YES'),goal:rate(isWindowEvent,e=>['YES','NO'].includes(e.goal_conceded),e=>e.goal_conceded==='YES')};
 const d=a.map(derived),spatial={};
 for(const k of ['starting_depth','contact_depth','gk_displacement','contact_gap','failed_gap','punch_distance','deflection_distance','delivery_to_intervention','delivery_to_contact','contact_to_destination','displacement_speed']) {
  const eligible=k==='contact_gap'?a.map((e,i)=>contact(e)?i:null).filter(i=>i!==null):k==='failed_gap'?a.map((e,i)=>e.contact_status==='NO_CONTACT'?i:null).filter(i=>i!==null):k==='punch_distance'?a.map((e,i)=>e.gk_action==='PUNCH'&&contact(e)?i:null).filter(i=>i!==null):k==='deflection_distance'?a.map((e,i)=>e.gk_action==='DEFLECTION'&&contact(e)?i:null).filter(i=>i!==null):k==='contact_to_destination'?a.map((e,i)=>contact(e)&&!(e.gk_action==='CATCH'&&e.catch_completion==='SECURED')?i:null).filter(i=>i!==null):k==='contact_depth'||k==='delivery_to_contact'?a.map((e,i)=>contact(e)?i:null).filter(i=>i!==null):a.map((_,i)=>i);
  spatial[k]=describe(eligible.map(i=>d[i][k]),eligible.length);
 }
 const exhaustive=deliveries.filter(isSupplyEvent);
 const contactEligible=exhaustive.filter(e=>e.gk_participation==='NONE'||(e.gk_participation==='ATTEMPT'&&knownContact(e)));
 const supplyContacts=contactEligible.filter(e=>e.gk_participation==='ATTEMPT'&&contact(e)).length;
 rates.supply_contact={numerator:supplyContacts,denominator:contactEligible.length,missing:exhaustive.length-contactEligible.length,
  value:contactEligible.length?supplyContacts/contactEligible.length:null};
 const known=exhaustive.filter(e=>['ATTEMPT','NONE'].includes(e.gk_participation)),numerator=known.filter(e=>e.gk_participation==='ATTEMPT').length;
 return {deliveries:deliveries.length,full_supply_count:exhaustive.length,non_interventions:exhaustive.filter(e=>e.gk_participation==='NONE').length,intervention_rate:{numerator,denominator:known.length,missing:exhaustive.length-known.length,legacy_excluded:deliveries.length-exhaustive.length,value:known.length?numerator/known.length:null},attempts:a.length,contacts:count(contact),no_contacts:count(e=>e.contact_status==='NO_CONTACT'),catches_secured:count(e=>e.gk_action==='CATCH'&&e.catch_completion==='SECURED'),punches:count(e=>e.gk_action==='PUNCH'&&contact(e)),deflections:count(e=>e.gk_action==='DEFLECTION'&&contact(e)),rates,spatial};
}
export const OUTCOME_FILTER_OPTIONS = [
 [FINAL_OUTCOME,'最大2プレー'], ['NEXT_PLAY_V1','旧：次のプレー'], ['WINDOW_5S_V1','旧：5秒間の結果'],
];
export function outcomeFilterOptions(codebookVersion) {
 if(!codebookVersion)return OUTCOME_FILTER_OPTIONS;
 return OUTCOME_FILTER_OPTIONS.filter(([value])=>value===outcomeDefinition({codebook_version:codebookVersion}));
}
export function compatibleFilters(filters, previousVersion=filters.codebook_version) {
 const result={...filters};
 const version=filters.codebook_version;
 if(!version)return result;
 const definition=outcomeDefinition({codebook_version:version});
 if(result.outcome_definition!==definition)delete result.outcome_definition;
 if(previousVersion!==version){
  delete result.delivery_height;
  if(outcomeDefinition({codebook_version:previousVersion})!==definition){
   delete result.outcome;
   delete result.attack_status;
  }
 }
 if(version!==FINAL_VERSION&&result.trajectory_modified!=='NOT_CODED')delete result.trajectory_modified;
 if(version===NEXT_VERSION&&result.attack_status!=='NOT_CODED')delete result.attack_status;
 if(version===VERSION){
  if(result.collection==='ALL_SUPPLIES')delete result.collection;
  if(result.gk_participation&&result.gk_participation!=='ATTEMPT')delete result.gk_participation;
 }else if(result.collection==='GK_ATTEMPTS_ONLY')delete result.collection;
 const legacyOnly=['GK_POSSESSION','TEAM_POSSESSION','OPPONENT_POSSESSION','LOOSE_BALL'];
 const playOnly=['OTHER_GOAL','CHUO_CONTROL','CHUO_PLAY','OPPONENT_SHOT','OPPONENT_PLAY'];
 const incompatible=definition==='WINDOW_5S_V1'?playOnly:legacyOnly;
 if(incompatible.includes(result.outcome))delete result.outcome;
 return result;
}
export function filterEvents(events,f={}) {
 return events.filter(e=>(!f.codebook_version||f.codebook_version===e.codebook_version)&&
  (!f.trajectory_modified||(e.trajectory_modified??'NOT_CODED')===f.trajectory_modified)&&
  (!f.contact_status||(e.contact_status??'NOT_CODED')===f.contact_status)&&
  (!f.attack_status||(e.attack_status??'NOT_CODED')===f.attack_status)&&
  (!f.delivery_height||e.delivery_height===f.delivery_height)&&(!f.player||e.context.goalkeeper_id===f.player)&&(!f.players?.length||f.players.includes(e.context.goalkeeper_id))&&(!f.category||e.context.category===f.category)&&(!f.gk_participation||(hasAttempt(e)?'ATTEMPT':e.gk_participation)===f.gk_participation)&&(!f.collection||(isSupplyEvent(e)?'ALL_SUPPLIES':'GK_ATTEMPTS_ONLY')===f.collection)&&(!f.match||e.context.match_id===f.match)&&(!f.period||e.period===f.period)&&(!f.matches?.length||f.matches.includes(e.context.match_id))&&(!f.competition_kind||e.context.competition_kind===f.competition_kind)&&(!f.competition_id||e.context.competition_id===f.competition_id)&&(!f.match_stage||e.context.match_stage===f.match_stage)&&(!f.outcome_definition||outcomeDefinition(e)===f.outcome_definition)&&(!f.coverage||(e.context.recording_coverage??'UNKNOWN')===f.coverage)&&(!f.outcome||primaryOutcome(e).key===f.outcome)&&(!f.action||e.gk_action===f.action)&&(!f.side||side(e)===f.side)&&(!f.delivery||e.delivery_type===f.delivery)&&(!f.trajectory||e.delivery_trajectory===f.trajectory)&&(!f.pressure||e.pressure_status===f.pressure)&&(!f.from||e.context.match_date>=f.from)&&(!f.to||e.context.match_date<=f.to)&&(!f.airOnly||e.delivery_height!=='GROUND_BALL')&&(!f.excludeShots||e.delivery_type!=='DIRECT_SHOT')&&(!f.search||[e.context.player_name,e.context.match_name,e.notes,e.event_id].join(' ').toLowerCase().includes(f.search.toLowerCase())));
}
export function csv(rows) {if(!rows.length)return '\uFEFF';const keys=[...new Set(rows.flatMap(Object.keys))];const cell=v=>{let s=v==null?'':typeof v==='object'?JSON.stringify(v):String(v);if(/^[=+@\t\r]/.test(s)||(/^\-/.test(s)&&!Number.isFinite(Number(s))))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};return '\uFEFF'+[keys.map(cell).join(','),...rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n');}
export const ANALYSIS_VERSION='1.1';
export function exportSessionMetadata({venue_side,round_code,round_label,annotator_id,analyst_name}){
 return {venue_side,round_code,round_label,analyst_id:annotator_id,analyst_name};
}
export const completedEvents = events => events.filter(event=>event.coding_status==='COMPLETE');
export function eventRows(events) {return completedEvents(events).map(e=>{const {coordinates,context,confidence,...r}=e;return {...r,session_id:context.session_id,...exportSessionMetadata(context),category:context.category??'',match_id:context.match_id,goalkeeper_id:context.goalkeeper_id,player_name:context.player_name,match_name:context.match_name,match_date:context.match_date,pitch_length_m:context.pitch.length,pitch_width_m:context.pitch.width,height_definition:e.height_definition??heightDefinition(e),arrival_definition:arrivalDefinition(e),outcome_definition:outcomeDefinition(e),competition_kind:context.competition_kind,competition_id:context.competition_id,match_stage:context.match_stage,recording_coverage:context.recording_coverage,collection_scope:isSupplyEvent(e)?'ALL_SUPPLIES':'GK_ATTEMPTS_ONLY',included:inScope(e),delivery_side:side(e),confidence:JSON.stringify(confidence),...exportedDerived(e)};});}
export function coordinateRows(events) {return completedEvents(events).flatMap(e=>Object.entries(e.coordinates).map(([id,p])=>({event_id:e.event_id,video_id:e.video_id,session_id:e.context.session_id,...exportSessionMetadata(e.context),category:e.context.category??'',match_id:e.context.match_id,goalkeeper_id:e.context.goalkeeper_id,original_goalkeeper_id:e.original_goalkeeper_id,codebook_version:e.codebook_version,arrival_definition:arrivalDefinition(e),coordinate_type:id,...p})));}
export function summaryRows(events,key) {
 events=completedEvents(events);
 if(events.every(isFinalEvent))return [...new Set(events.map(e=>e.context[key]))].map(id=>{
  const rows=analysis(events.filter(e=>e.context[key]===id));
  const out={[key]:id,deliveries:rows.length};
  if(rows.length){
   for(const field of ['venue_side','round_code','round_label']){
    const values=[...new Set(rows.map(({recorded})=>recorded.context[field]??null))];
    out[field]=values.length===1?values[0]:values;
   }
   const authors=new Map(rows.map(({recorded})=>[recorded.context.annotator_id??null,recorded.context.analyst_name??null]));
   out.analyst_id=authors.size===1?[...authors.keys()][0]:[...authors.keys()];
   out.analyst_name=authors.size===1?[...authors.values()][0]:[...authors.values()];
  }
  for(const [name,r] of Object.entries(rates(rows)))for(const [field,value] of Object.entries(r))out[name+'_'+field]=value;
  return out;
 });
 return [...new Set(events.map(event=>event.codebook_version))].flatMap(version=>
  summaryRowsForVersion(events.filter(event=>event.codebook_version===version),key)
   .map(row=>({codebook_version:version,...row})));
}
function summaryRowsForVersion(events,key) {return [...new Set(events.map(e=>e.context[key]))].map(id=>{const a=events.filter(e=>e.context[key]===id),m=metrics(a),out={[key]:id,name:key==='category'?(id||'未設定'):a[0].context[key==='match_id'?'match_name':'player_name'],deliveries:m.deliveries,non_interventions:m.non_interventions,attempts:m.attempts,contacts:m.contacts,intervention_numerator:m.intervention_rate.numerator,intervention_denominator:m.intervention_rate.denominator,intervention_missing:m.intervention_rate.missing,intervention_rate:m.intervention_rate.value,next_play_records:a.filter(e=>e.coding_status==='COMPLETE'&&inScope(e)&&isNextEvent(e)).length,next_play_goals:a.filter(e=>e.coding_status==='COMPLETE'&&inScope(e)&&isNextEvent(e)&&primaryOutcome(e).key==='GOAL').length};if(a.some(isFinalEvent)){const result=observedResults(a.filter(e=>isFinalEvent(e)&&e.coding_status==='COMPLETE'&&inScope(e)));Object.assign(out,{observed_opponent_shots:result.shot.yes,observed_shot_unknown:result.shot.unknown,observed_goals:result.goal.yes,observed_goal_unknown:result.goal.unknown,attack_status_counts:result.attack,restart_counts:result.restarts});}for(const [k,v]of Object.entries(m.rates))for(const [j,n]of Object.entries(v))out[k+'_'+j]=n;for(const [k,v]of Object.entries(m.spatial).filter(([k])=>!['gk_displacement','displacement_speed'].includes(k)))for(const [j,n]of Object.entries(v))out[k+'_'+j]=n;return out;});}
// Import is a replacement of the complete workspace, validated before touching storage.
export function validateBackup(data) {
 if(!data||!['0.1','0.2','0.3','1.0','1.1'].includes(data.schema_version)||!Array.isArray(data.events)||!Array.isArray(data.videos)||!Array.isArray(data.revisions))throw Error('GAIAのバックアップJSONを指定してください。');
 if(data.events.length>100000)throw Error('イベント数の上限を超えています。');
 const ids=new Set(),videoIds=new Set(data.videos.map(v=>v.video_id));
 if(videoIds.size!==data.videos.length)throw Error('映像IDが重複しています。');
 for(const e of data.events) {
  if(!e?.event_id||ids.has(e.event_id)||!e.context?.pitch||!e.coordinates||!['DRAFT','COMPLETE'].includes(e.coding_status)||![VERSION,SUPPLY_VERSION,NEXT_VERSION,FINAL_VERSION].includes(e.codebook_version))throw Error('イベント形式またはIDが不正です。');ids.add(e.event_id);
  if(e.video_id&&!videoIds.has(e.video_id))throw Error('参照する映像メタデータがありません。');
  if(e.coding_status==='COMPLETE') {const issues=validate(e,data.events,{allowStoredGKUnknown:true,allowStoredAttackConflict:true});if(issues.length)throw Error(`イベント ${e.event_id}：${issues[0]}`);}
 }
 if(data.draft&&(!data.draft.context?.pitch||!data.draft.coordinates||![VERSION,SUPPLY_VERSION,NEXT_VERSION,FINAL_VERSION].includes(data.draft.codebook_version)))throw Error('下書きの形式が不正です。');
 return clone(data);
}

export function optionsFor(e,key){
 const options={...(isFinalEvent(e)&&FINAL_OPTIONS[key] ? FINAL_OPTIONS[key] : BOOK[key].options)};
 if(isFinalEvent(e)){
  if(key==='delivery_type'){delete options.DIRECT_SHOT;delete options.OTHER_KICK;options.THROW_IN='ロングスロー';}
  if(key==='supply_scope')Object.assign(options,{OUTSIDE_SIDE_LANE:'供給位置が対象のサイドレーン外',NEW_PLAY_BEFORE_ENTRY:'別の独立したプレーで内側へ進入した'});
  if(['supply_end_type','destination_type'].includes(key))options.STOPPAGE='その他のプレー中断';
 }
 if((isNextEvent(e)||isFinalEvent(e))&&['supply_end_type','destination_type'].includes(key))delete options.STOPPED;
 return options;
}
BOOK.supply_scope={label:'サイドレーンから内側への供給',options:{CENTRAL_ENTRY:'内側の帯に届いた（進入した）',BLOCKED_BEFORE_ENTRY:'内側へ届く前にブロックされた',OUTSIDE_CENTRAL:'ブロック以外で内側に届かなかった',UNKNOWN:'判別不能'}};
BOOK.trajectory_modified={label:'供給中に偶発的な接触があったか？',options:{YES:'接触あり',NO:'接触なし',UNKNOWN:'判別不能'}};
BOOK.supply_end_type.options.GOAL='ゴール';
BOOK.destination_type.options.GOAL='ゴール';

export const heightDefinition = event => isFinalEvent(event) ? 'APEX_V1' : 'LEGACY_HEIGHT_UNCONFIRMED';
export const arrivalDefinition = event => isFinalEvent(event) ? 'FIRST_VALID_ARRIVAL_V1' : isSupplyEvent(event) ? 'LEGACY_SUPPLY_ARRIVAL' : 'NOT_APPLICABLE';
function exportedDerived(event) {
 if(isFinalEvent(event))return derive(event);
 const result=derived(event);
 if(isFinalEvent(event)){delete result.gk_displacement;delete result.displacement_speed;}
 return result;
}
export function playRows(events) {
 return completedEvents(events).flatMap(event=>(event.plays??[]).map((play,index)=>({
  event_id:event.event_id,...exportSessionMetadata(event.context),play_index:index+1,codebook_version:event.codebook_version,
  outcome_definition:outcomeDefinition(event),...play,
 })));
}
export function heightConfirmation(events, confirmedBy, confirmedAt) {
 const event_ids=[...new Set(events.filter(e=>!isFinalEvent(e)&&e.delivery_height).map(e=>e.event_id))];
 if(!event_ids.length||!confirmedBy.trim())throw Error('旧記録と確認者を指定してください。');
 return { event_ids, confirmed_by:confirmedBy.trim(), confirmed_at:confirmedAt, definition:'APEX_V1' };
}
export function withHeightDefinitions(events, confirmations=[]) {
 const verified=new Set(confirmations.filter(c=>c.definition==='APEX_V1').flatMap(c=>c.event_ids));
 return events.map(event=>verified.has(event.event_id)&&!isFinalEvent(event)?{...event,height_definition:'APEX_V1'}:event);
}
