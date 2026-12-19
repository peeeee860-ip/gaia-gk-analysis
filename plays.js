// Next-play facts are separate from historical five-second assessments.
export const KINDS={TOUCH:'選手の接触・プレー',OUT:'アウトオブプレー',GOAL:'ゴール',UNKNOWN:'映像不足・判別不能'};
export const ACTORS={CHUO_GK:'CHUO GK',CHUO:'CHUO フィールド選手',OPPONENT:'OPPONENT',UNKNOWN:'判別不能'};
export const ACTIONS={SECURE:'コントロール・確保',CARRY:'コントロールして運ぶ',PASS:'パス',CLEARANCE:'クリア',SHOT:'シュート',DEFLECT:'はじく・そらす',OTHER:'その他の接触',UNKNOWN:'判別不能'};
export const SHOTS={GOAL:'ゴール',SAVED:'GKが防いだ',BLOCKED:'選手がブロック',OFF_TARGET:'枠外',WOODWORK:'ポスト・バー',UNKNOWN:'判別不能'};
export const GOAL_ORIGINS={OPPONENT_SHOT:'OPPONENTのシュート',OWN_GOAL:'CHUOのオウンゴール',OTHER:'その他',UNKNOWN:'判別不能'};
export const RESTARTS={CHUO:'CHUO',OPPONENT:'OPPONENT',UNKNOWN:'判別不能'};
export const isTerminal=p=>p&&(['OUT','GOAL','UNKNOWN'].includes(p.kind)||p.action==='SECURE'||p.shot_result==='GOAL');
export function anchor(e){
 const p=e.coordinates??{},contact=e.gk_participation==='ATTEMPT'&&e.contact_status==='CONTACT';
 if(contact&&e.gk_action==='CATCH'&&e.catch_completion==='SECURED')return {source:'GK_SECURED',kind:'TOUCH',actor:'CHUO_GK',action:'SECURE',time_ms:e.contact_time_ms??p.P4?.video_timestamp_ms};
 let type,time,source;
 if(contact){source='P5';type=e.destination_type;time=e.destination_time_ms??p.P5?.video_timestamp_ms;}
 else {source='P6';type=e.supply_end_type;time=e.supply_end_time_ms??p.P6?.video_timestamp_ms;
  const trial=e.intervention_time_ms??p.P3?.video_timestamp_ms;
  if(e.gk_participation==='ATTEMPT'&&Number.isFinite(trial)&&time<trial)return {source:'AFTER_ATTEMPT',time_ms:null};
 }
 const actors={GK_TOUCH:'CHUO_GK',GK_RETOUCH:'CHUO_GK',TEAMMATE_TOUCH:'CHUO',OPPONENT_TOUCH:'OPPONENT'};
 return {source,time_ms:time??null,kind:type==='GOAL'?'GOAL':['TOUCHLINE','GOAL_LINE'].includes(type)?'OUT':type==='UNKNOWN'?'UNKNOWN':type?'TOUCH':undefined,...(actors[type]?{actor:actors[type]}:{})};
}
function clean(p){
 const q={...p};
 if(q.kind!=='TOUCH'){delete q.actor;delete q.action;delete q.shot_result;}
 if(q.action!=='SHOT')delete q.shot_result;
 if(q.kind!=='GOAL'&&q.shot_result!=='GOAL'){delete q.goal_origin;delete q.scoring_team;}
 if(q.kind!=='OUT'){delete q.restart_team;delete q.restart_type;}
 return q;
}
export function normalizePlays(e){
 e.outcome_definition='NEXT_PLAY_V1';
 // Never assign a five-second result to a next-play record.
 for(const key of ['immediate_outcome','attack_status','shot_conceded','goal_conceded','observation_complete','observation_end_ms'])delete e[key];
 const a=anchor(e),signature=JSON.stringify([a.source,a.kind,a.actor,a.action]);
 let plays=Array.isArray(e.plays)?e.plays:[];
 if(e.play_anchor!==signature)plays=[];
 const root={...(plays[0]??{}),...Object.fromEntries(Object.entries(a).filter(([,v])=>v!==undefined&&v!==null))};
 if(a.source!=='AFTER_ATTEMPT')root.time_ms=a.time_ms;
 e.plays=[clean(root),...plays.slice(1).map(clean)];
 const terminal=e.plays.findIndex(isTerminal);if(terminal>=0)e.plays=e.plays.slice(0,terminal+1);
 e.play_anchor=signature;
 return e;
}
export function validatePlays(e){
 const errors=[],plays=e.plays;
 if(!Array.isArray(plays)||!plays.length)return ['次に起きたプレーを記録してください。'];
 const a=anchor(e);let last=e.gk_participation==='ATTEMPT'?(e.intervention_time_ms??e.coordinates.P3?.video_timestamp_ms??e.coordinates.P4?.video_timestamp_ms):(e.supply_end_time_ms??e.coordinates.P6?.video_timestamp_ms);
 for(let i=0;i<plays.length;i++){
  const p=plays[i],prefix=`プレー${i+1}：`;
  if(!(p.kind in KINDS))errors.push(prefix+'出来事を選択してください。');
  if(!Number.isFinite(p.time_ms)||p.time_ms<e.scene_start_ms||p.time_ms>e.scene_end_ms||(Number.isFinite(last)&&p.time_ms<last))errors.push(prefix+'時刻を出来事の順序・シーン内で指定してください。');
  last=p.time_ms;
  if(i===0&&a.source!=='AFTER_ATTEMPT'&&p.time_ms!==a.time_ms)errors.push(prefix+'位置記録と時刻が一致しません。');
  if(p.kind==='TOUCH'){
   if(!(p.actor in ACTORS)||!(p.action in ACTIONS))errors.push(prefix+'接触者とプレー内容を選択してください。');
   if(p.action==='SHOT'&&!(p.shot_result in SHOTS))errors.push(prefix+'シュート結果を選択してください。');
  }
  if(p.kind==='GOAL'||p.shot_result==='GOAL'){
   if(!['CHUO','OPPONENT','UNKNOWN'].includes(p.scoring_team))errors.push(prefix+'得点側を選択してください。');
   if(p.scoring_team==='OPPONENT'&&!(p.goal_origin in GOAL_ORIGINS))errors.push(prefix+'失点の区分を選択してください。');
  }
  if(p.kind==='OUT'&&(!(p.restart_team in RESTARTS)||!['CORNER_KICK','GOAL_KICK','THROW_IN','FREE_KICK','OTHER','UNKNOWN'].includes(p.restart_type)))errors.push(prefix+'再開方法と再開側を選択してください。');
  if(i&&isTerminal(plays[i-1]))errors.push(prefix+'終了した出来事の後にプレーがあります。');
 }
 return errors;
}
export function primaryOutcome(e){
 if(!['0.3','0.4','1.0'].includes(e.codebook_version))return {key:e.goal_conceded==='YES'?'GOAL':e.immediate_outcome??'UNKNOWN',definition:'WINDOW_5S_V1'};
 const p=e.plays?.[0];let key='UNKNOWN';
 if(p){if((p.kind==='GOAL'||p.shot_result==='GOAL')&&p.scoring_team==='OPPONENT')key='GOAL';else if(p.kind==='GOAL'||p.shot_result==='GOAL')key='OTHER_GOAL';else if(['OUT','STOPPAGE'].includes(p.kind))key='OUT_OF_PLAY';else if(p.kind==='TOUCH'){if(['SECURE','CARRY'].includes(p.action)&&p.actor?.startsWith('CHUO'))key='CHUO_CONTROL';else if(p.actor==='OPPONENT')key=p.action==='SHOT'?'OPPONENT_SHOT':'OPPONENT_PLAY';else if(p.actor?.startsWith('CHUO'))key='CHUO_PLAY';}}
 return {key,definition:e.codebook_version==='1.0'?'OBSERVED_TWO_V1':e.codebook_version==='0.4'?'NEXT_TWO_PLAYS_V1':'NEXT_PLAY_V1'};
}
export const OUTCOMES={GOAL:'失点',OTHER_GOAL:'その他・得点側不明のゴール',CHUO_CONTROL:'CHUO確保・コントロール',CHUO_PLAY:'CHUOのプレー',OPPONENT_SHOT:'OPPONENTシュート',OPPONENT_PLAY:'OPPONENTのプレー',OUT_OF_PLAY:'アウト',UNKNOWN:'判別不能',GK_POSSESSION:'GK確保（旧）',TEAM_POSSESSION:'CHUO保持（旧）',OPPONENT_POSSESSION:'OPPONENT保持（旧）',LOOSE_BALL:'ルーズ（旧）'};
export const OUTCOME_COLORS={GOAL:'#c22b39',OTHER_GOAL:'#993f86',CHUO_CONTROL:'#08784d',CHUO_PLAY:'#167ba5',OPPONENT_SHOT:'#c36500',OPPONENT_PLAY:'#a87300',OUT_OF_PLAY:'#6659a5',UNKNOWN:'#777',GK_POSSESSION:'#08784d',TEAM_POSSESSION:'#08784d',OPPONENT_POSSESSION:'#a87300',LOOSE_BALL:'#777'};
