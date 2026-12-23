import {clone,uid,newEvent,validateBackup,FINAL_VERSION,FINAL_OUTCOME} from './core.js?v=session-1';

const rounds = (codes, stage) => Object.fromEntries(
  Object.entries(codes).map(([code, label]) => [code, {label, stage}]),
);

const leagueRounds = Object.fromEntries(Array.from({length:22}, (_, i) => [
  'LEAGUE_'+String(i+1).padStart(2,'0'), '第'+(i+1)+'節',
]));

const masters = {
  '2026': {
    KANTO_LEAGUE:{name:'関東大学サッカーリーグ戦',kind:'LEAGUE',rounds:rounds(leagueRounds,'LEAGUE')},
    AMINO_VITAL:{name:'アミノバイタルカップ',kind:'CUP',rounds:rounds({
      R3:'3回戦',R4:'4回戦',RANK_9_10_D1:'9位～10位決定戦 1日目',
      RANK_9_10_D2:'9位～10位決定戦 2日目',RANK_9:'9位決定戦',
    },'KNOCKOUT')},
    PRIME_MINISTER:{name:'総理大臣杯',kind:'CUP',rounds:rounds({R1:'1回戦'},'KNOCKOUT')},
    INTERCOLLEGE:{name:'インカレ',kind:'CUP',rounds:{
      ...rounds({PRE_PLAYOFF:'予選ラウンド',FINAL_QF:'決勝ラウンド 準々決勝'},'KNOCKOUT'),
      ...rounds({FINAL_GS_1:'決勝ラウンド GS第1節',FINAL_GS_2:'決勝ラウンド GS第2節',FINAL_GS_3:'決勝ラウンド GS第3節'},'GROUP'),
    }},
    TOKYO_STUDENT:{name:'東京都サッカートーナメント学生系の部',kind:'CUP',rounds:rounds({BLOCK_B_R1:'Bブロック1回戦'},'KNOCKOUT')},
    I_LEAGUE:{name:'インディペンデンスリーグ',kind:'LEAGUE',numbered:true},
  },
};

const registeredCompetitions=Object.assign({},...Object.values(masters));
export function competitionsFor(season, category) {
  if (!Object.hasOwn(masters,season)) return {};
  return Object.fromEntries(Object.entries(masters[season]).filter(([id]) =>
    category==='A' ? id!=='I_LEAGUE' : ['B1','B2'].includes(category)&&id==='I_LEAGUE'));
}

function roundFor(competition, code) {
  if (competition?.numbered) {
    const match=/^LEAGUE_([1-9]\d*)$/.exec(code??'');
    return match && Number.isSafeInteger(Number(match[1])) ? {label:'第'+match[1]+'節',stage:'LEAGUE'} : null;
  }
  return competition?.rounds&&Object.hasOwn(competition.rounds,code) ? competition.rounds[code] : null;
}

export const WORKSPACE_VERSION='1.1';
export const VENUE_SIDES=['HOME','AWAY','NEUTRAL'];
export const isActive=session=>!!session&&session.status!=='DELETED';
export const activeSessions=workspace=>workspace.sessions.filter(isActive);
export function activeEvents(workspace){
 const ids=new Set(activeSessions(workspace).map(s=>s.session_id));
 return workspace.events.filter(e=>ids.has(e.context.session_id));
}

export const cleanOpponent=value=>String(value??'').trim().replace(/\s+/g,' ');
export function matchMetadata(input){
 const opponent=cleanOpponent(input.opponent);
 const available=competitionsFor(input.season_id,input.category);
 const competition=Object.hasOwn(available,input.competition_id)?available[input.competition_id]:null;
 const round=roundFor(competition,input.round_code);
 if(!opponent||!round)return null;
 return {opponent,competition:competition.name,competition_kind:competition.kind,
  match_stage:round.stage,round_label:round.label,match_name:opponent+' '+round.label};
}

export function sameMatch(a,b){
 const clean=value=>cleanOpponent(value).toLowerCase();
 if(a.category!==b.category||a.match_date!==b.match_date||clean(a.opponent)!==clean(b.opponent))return false;
 for(const key of ['season_id','competition_id','round_code'])if(a[key]&&b[key]&&a[key]!==b[key])return false;
 if(a.round_code&&b.round_code)return true;
 // Historical sessions can lack a round ID. Compare their stored names when possible.
 return clean(a.match_name)===clean(b.match_name);
}
export const matchingActiveSession=(data,session)=>activeSessions(data)
 .find(other=>other.session_id!==session.session_id&&sameMatch(other,session));

export function registerAnalyst(analysts,name){
 name=name.trim();
 if(!name)throw Error('アナリストの本名を入力してください。');
 const matches=analysts.filter(a=>a.analyst_name===name);
 if(matches.length>1)throw Error('同名のアナリストが複数います。登録済み一覧から選択してください。');
 if(matches.length)return matches[0];
 const analyst={analyst_id:uid(),analyst_name:name,created_at:new Date().toISOString()};
 analysts.push(analyst);
 return analyst;
}
export const analystName=(data,id)=>data.analysts?.find(a=>a.analyst_id===id)?.analyst_name;
export function validateSessionInput(session,data,{legacyRound=false,legacyVenue=false,legacyAnalyst=false}={}){
 const errors=validateSession(session,data.players);
 const date=Date.parse(session.match_date);
 if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==session.match_date)errors.push('実際の試合日を入力してください。');
 const metadata=matchMetadata(session);
 if(!legacyRound&&(!metadata||Object.entries(metadata).some(([key,value])=>session[key]!==value)))errors.push('カテゴリー・シーズンに対応する大会と大会段階、対戦相手を指定してください。');
 if(!legacyVenue&&!VENUE_SIDES.includes(session.venue_side))errors.push('開催区分を設定してください。');
 if(!legacyAnalyst&&!analystName(data,session.annotator_id))errors.push('登録済みのアナリストを指定してください。');
 if(matchingActiveSession(data,session))errors.push('同じ試合のセッションがすでにあります。既存の試合を使用してください。');
 return errors;
}
export const CATEGORIES=['A','B1','B2'];
export function sessionContext(session,player) {
 return {session_id:session.session_id,match_id:session.match_id,match_name:session.match_name,match_date:session.match_date,category:session.category??'',goalkeeper_id:player?.player_id??'',player_name:player?.player_name??'',team_name:session.category??'',opponent:session.opponent??'',competition:session.competition??'',competition_kind:session.competition_kind??'',competition_id:session.competition_id??'',match_stage:session.match_stage??'',recording_coverage:session.recording_coverage??'UNKNOWN',venue:session.venue??'',venue_side:session.venue_side??null,round_code:session.round_code??null,round_label:session.round_label??null,season_id:session.season_id??'',annotator_id:session.annotator_id??'analyst-01',pitch:clone(session.pitch),match_clock_offset_ms:0};
}
export function validateSession(s,players) {
 const errors=[];
 if(!s.session_id||!s.match_id||!s.match_name?.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(s.match_date??''))errors.push('試合名・試合日を入力してください。');
 if(!CATEGORIES.includes(s.category))errors.push('カテゴリーをA・B1・B2から選択してください。');
 if(!(s.pitch?.length>=33&&s.pitch.length<=150&&s.pitch.width>=40.32&&s.pitch.width<=120))errors.push('ピッチ寸法を確認してください。');
 if(!Array.isArray(s.roster_ids)||!s.roster_ids.length)errors.push('この試合に登録するGKを1人以上選択してください。');
 else if(new Set(s.roster_ids).size!==s.roster_ids.length||s.roster_ids.some(id=>!players.some(p=>p.player_id===id&&p.player_name?.trim())))errors.push('登録GKが見つからないか重複しています。');
 if(s.competition_kind&&!['LEAGUE','CUP','FRIENDLY','OTHER'].includes(s.competition_kind))errors.push('試合区分を確認してください。');
 if(s.competition_id&&!Object.hasOwn(COMPETITIONS,s.competition_id))errors.push('大会を確認してください。');
 if(s.competition_id&&s.competition_kind!==(Object.hasOwn(registeredCompetitions,s.competition_id)?registeredCompetitions[s.competition_id].kind:'CUP'))errors.push('大会と試合区分の組み合わせを確認してください。');
 if(s.recording_coverage&&!['COMPLETE','PARTIAL','UNKNOWN'].includes(s.recording_coverage))errors.push('供給の記録範囲を確認してください。');
 return errors;
}
export function validateSessionEvent(event,sessions,players) {
 const s=sessions.find(x=>x.session_id===event.context.session_id);
 if(!s)return ['試合セッションを選択してください。'];
 const issues=[];
 if(['0.2','0.3',FINAL_VERSION].includes(event.codebook_version)&&!CATEGORIES.includes(s.category))issues.push('試合セッションのカテゴリーを設定してください。');
 if(!s.roster_ids.includes(event.context.goalkeeper_id))issues.push('この試合に登録されているGKを選択してください。');
 if(!players.some(p=>p.player_id===event.context.goalkeeper_id))issues.push('選択したGKが登録されていません。');
 if(event.context.match_id!==s.match_id||event.context.category!==(s.category??'')||event.context.match_date!==s.match_date||event.context.pitch.length!==s.pitch.length||event.context.pitch.width!==s.pitch.width)issues.push('イベントの試合情報とセッションが一致しません。');
 return issues;
}
// Upgrade old match snapshots without discarding event IDs, coordinates, video links, or audit history.
export function migrateWorkspace(input) {
 const data=clone(input);
 if(data.schema_version===WORKSPACE_VERSION)return data;
 if(data.schema_version==='1.0'){
  data.schema_version=WORKSPACE_VERSION;
  data.analysts=[];
  data.sessions=data.sessions.map(session=>({...session,status:'ACTIVE'}));
  return data;
 }
 if(['0.2','0.3'].includes(data.schema_version)){data.schema_version='1.0';return migrateWorkspace(data);}
 if(data.schema_version!=='0.1')throw Error('対応していないバックアップの形式です。');
 data.sessions=[];data.players=[];data.session_drafts={};
 const eventList=[...data.events,...(data.draft?[data.draft]:[])],byMatch=new Map();
 const historicalEvents=data.revisions.flatMap(revision=>[revision.before,revision.after])
  .filter(record=>record?.event_id&&record.context?.match_id);
 for(const event of [...eventList,...historicalEvents.map(clone)]) {
  const c=event.context;
  // An empty pre-session draft does not create a phantom match.
  if(!c?.match_name?.trim()&&!event.delivery_type&&!Number.isFinite(event.scene_start_ms)&&!Object.keys(event.coordinates??{}).length)continue;
  let session=byMatch.get(c.match_id);
  if(!session){const id='session-'+(c.match_id||uid());session={session_id:id,match_id:c.match_id||id,match_name:c.match_name||'試合名未設定',match_date:c.match_date||new Date().toISOString().slice(0,10),category:CATEGORIES.includes(c.category)?c.category:CATEGORIES.includes(c.team_name)?c.team_name:'',opponent:c.opponent??'',competition:c.competition??'',venue:c.venue??'',season_id:c.season_id??'',annotator_id:c.annotator_id??'analyst-01',pitch:clone(c.pitch??{length:105,width:68}),roster_ids:[],created_at:event.created_at,updated_at:event.updated_at,legacy:true};byMatch.set(c.match_id,session);data.sessions.push(session);}
  if(c.goalkeeper_id&&c.player_name?.trim()){
   if(!data.players.some(p=>p.player_id===c.goalkeeper_id))data.players.push({player_id:c.goalkeeper_id,player_name:c.player_name,created_at:event.created_at});
   if(!session.roster_ids.includes(c.goalkeeper_id))session.roster_ids.push(c.goalkeeper_id);
  }
  c.session_id=session.session_id;c.category=session.category;
 }
 for(const video of data.videos){
  const session=byMatch.get(video.match_id)??[...eventList,...historicalEvents]
   .filter(event=>event.video_id===video.video_id).map(event=>byMatch.get(event.context.match_id)).find(Boolean);
  if(session)video.session_id=session.session_id;
 }
 data.active_session_id=data.draft?.context?.session_id??null;
 if(data.active_session_id)data.session_drafts[data.active_session_id]={event:clone(data.draft),step_key:data.step_key??'scene'};
 data.schema_version='1.0';
 return migrateWorkspace(data);
}
export function validateWorkspace(data) {
 validateBackup(data);
 if(data.schema_version!==WORKSPACE_VERSION||!Array.isArray(data.sessions)||!Array.isArray(data.players)||!data.session_drafts||typeof data.session_drafts!=='object')throw Error('試合セッションデータの形式が不正です。');
 if(Array.isArray(data.session_drafts))throw Error('下書きの形式が不正です。');
 const analysts=new Set();
 for(const a of data.analysts??[]){
  if(typeof a?.analyst_id!=='string'||!a.analyst_id.trim()||typeof a.analyst_name!=='string'||
     !a.analyst_name.trim()||!Number.isFinite(Date.parse(a.created_at))||analysts.has(a.analyst_id))throw Error('アナリストの登録データが不正です。');
  analysts.add(a.analyst_id);
 }
 const sids=new Set(),mids=new Set(),pids=new Set();
 for(const p of data.players){if(!p?.player_id||typeof p.player_name!=='string'||!p.player_name.trim()||pids.has(p.player_id))throw Error('GKの登録データが不正です。');pids.add(p.player_id);}
 const aliases=data.player_aliases??{};
 if(typeof aliases!=='object'||Array.isArray(aliases))throw Error('GK対応表の形式が不正です。');
 for(const [origin,target] of Object.entries(aliases)){
  if(!pids.has(origin)||!pids.has(target))throw Error('GK対応表の参照先がありません。');
  const seen=new Set([origin]);
  for(let id=target;Object.hasOwn(aliases,id);id=aliases[id]){
   if(seen.has(id))throw Error('GK対応表に循環があります。');
   seen.add(id);
  }
 }
 for(const evidence of data.height_confirmations??[]){
  if(evidence.definition!=='APEX_V1'||!evidence.confirmed_by?.trim()||
   !Number.isFinite(Date.parse(evidence.confirmed_at))||!Array.isArray(evidence.event_ids)||
   evidence.event_ids.some(id=>typeof id!=='string'||!id))throw Error('高さ確認の来歴が不正です。');
 }
 for(const s of data.sessions){if(!s?.session_id||!s.match_id||sids.has(s.session_id)||mids.has(s.match_id))throw Error('試合セッションIDが重複しています。');sids.add(s.session_id);mids.add(s.match_id);
  if(![undefined,'ACTIVE','DELETED'].includes(s.status)||
    (!isActive(s) ? !Number.isFinite(Date.parse(s.deleted_at))||typeof s.deleted_by!=='string'||!s.deleted_by.trim()
                  : s.deleted_at!=null||s.deleted_by!=null))throw Error('試合セッションの削除状態が不正です。');
  validateSessionMetadata(s);
  const issues=validateSession(s,data.players).filter(x=>!(s.legacy&&(x.includes('カテゴリー')||x.includes('登録するGK'))));if(issues.length)throw Error(issues[0]);
 }
 for(const ev of [...data.events,...(data.draft?.context?.session_id?[data.draft]:[]),...Object.values(data.session_drafts).map(d=>d.event)]) {
  if(!ev?.context?.session_id||!sids.has(ev.context.session_id))throw Error('イベントの試合セッションが見つかりません。');
  validateSessionMetadata(ev.context);
  if(ev.coding_status==='COMPLETE'){const issues=validateSessionEvent(ev,data.sessions,data.players);if(issues.length)throw Error(issues[0]);}
 }
 const active=activeSessions(data).find(s=>s.session_id===data.active_session_id);
 if(data.active_session_id&&!active)throw Error('選択中のセッションが見つからないか削除されています。');
 for(const id of [data.draft?.context?.session_id,data.context?.session_id]){
  if(id&&!isActive(data.sessions.find(s=>s.session_id===id)))throw Error('削除済みまたは存在しない試合が編集中です。');
 }
 return data;
}
function validateSessionMetadata(record){
 if(record.venue_side!=null&&!VENUE_SIDES.includes(record.venue_side))throw Error('開催区分が不正です。');
 if((record.round_code!=null||record.round_label!=null)&&
    [record.round_code,record.round_label].some(v=>typeof v!=='string'||!v.trim()))throw Error('大会段階の形式が不正です。');
}
export function makeSessionDraft(session,players,video=null,playerId=null, { codebookVersion=FINAL_VERSION } = {}) {
 const chosen=playerId??session.last_goalkeeper_id??(session.roster_ids.length===1?session.roster_ids[0]:null);
 const player=session.roster_ids.includes(chosen)?players.find(p=>p.player_id===chosen):null;
 return {...newEvent(sessionContext(session,player),video?.session_id===session.session_id?video:null),codebook_version:codebookVersion,outcome_definition:codebookVersion===FINAL_VERSION?FINAL_OUTCOME:'NEXT_PLAY_V1',period:null,plays:[]};
}
export function applySessionUpdate(data,updated) {
 const s=activeSessions(data).find(s=>s.session_id===updated.session_id);if(!s)throw Error('試合が見つかりません。');
 const events=[...data.events,...(data.draft?[data.draft]:[]),...Object.values(data.session_drafts).map(d=>d.event)].filter(ev=>ev.context.session_id===s.session_id);
 const recordedIds=new Set(data.events.map(e=>e.event_id));
 const occupied=events.some(ev=>Object.keys(ev.coordinates??{}).length);
 if(occupied&&(s.pitch.length!==updated.pitch.length||s.pitch.width!==updated.pitch.width))throw Error('座標入力後はピッチ寸法を変更できません。');
 if(events.some(ev=>ev.context.goalkeeper_id&&!updated.roster_ids.includes(ev.context.goalkeeper_id)))throw Error('記録済み・下書きのシーンで使用しているGKは登録から外せません。');
 const errors=validateSession(updated,data.players);if(errors.length)throw Error(errors[0]);
 const old=clone(s);Object.assign(s,clone(updated),{legacy:false,updated_at:new Date().toISOString()});
 for(const ev of events){
  const original=ev.context;
  const metadata=sessionContext(s,data.players.find(p=>p.player_id===original.goalkeeper_id));
  // An untouched draft belongs to the incoming analyst. Recorded observations keep their author.
  if(recordedIds.has(ev.event_id)||Number.isFinite(ev.scene_start_ms)||ev.delivery_type||
     Object.keys(ev.coordinates??{}).length)delete metadata.annotator_id;
  ev.context={...original,...metadata,match_clock_offset_ms:original.match_clock_offset_ms??0};
  ev.updated_at=s.updated_at;
 }
 data.revisions.push({revision_id:uid(),entity_type:'SESSION',session_id:s.session_id,action:'UPDATE',annotator_id:s.annotator_id,changed_at:s.updated_at,before:old,after:clone(s)});
 return s;
}

// Deleted records remain in revisions, so restoration survives a reload or JSON round trip.
export function deletedEvents(workspace){
 const latest=new Map();for(const r of workspace.revisions)if(r.event_id)latest.set(r.event_id,r);
 const present=new Set(workspace.events.map(e=>e.event_id));
 return [...latest.values()].filter(r=>r.action==='DELETE'&&r.before&&!present.has(r.event_id)).reverse();
}
export function changeSessionStatus(workspace,id,action,revision){
 const session=workspace.sessions.find(s=>s.session_id===id);
 if(!['DELETE','RESTORE'].includes(action)||!session||(action==='DELETE'?!isActive(session):isActive(session)))throw Error('試合の状態が変わりました。');
 if(action==='RESTORE'&&matchingActiveSession(workspace,session))throw Error('同じ試合の有効なセッションがあります。使用する試合を選んでから復元してください。');
 const before=clone(session);
 if(action==='DELETE'){
  session.status='DELETED';
  session.deleted_at=revision.changed_at;
  session.deleted_by=revision.annotator_id;
  if(workspace.active_session_id===id){
   if(workspace.draft?.context?.session_id===id)
    workspace.session_drafts[id]={event:clone(workspace.draft),step_key:workspace.step_key??'scene'};
   workspace.active_session_id=null;
   workspace.draft=null;
   workspace.context={};
   workspace.step_key='scene';
  }
 }else{
  session.status='ACTIVE';
  delete session.deleted_at;
  delete session.deleted_by;
 }
 workspace.revisions.push({...revision,entity_type:'SESSION',session_id:id,action,before,after:clone(session)});
 return session;
}
export function deletedEventSession(workspace,revision){
 const context=revision.before.context;
 return workspace.sessions.find(s=>context.session_id?s.session_id===context.session_id:s.match_id===context.match_id);
}
export function removeEvent(workspace,id,revision){
 const item=activeEvents(workspace).find(e=>e.event_id===id);if(!item)return false;
 workspace.revisions.push({...revision,event_id:id,action:'DELETE',before:structuredClone(item),after:null});
 workspace.events=workspace.events.filter(e=>e.event_id!==id);
 for(const [sessionId,draft]of Object.entries(workspace.session_drafts??{}))if(draft.event?.event_id===id)delete workspace.session_drafts[sessionId];
 return true;
}
export function restoreEvent(workspace,id,revision){
 const deleted=deletedEvents(workspace).find(r=>r.event_id===id);if(!deleted)return null;
 const parent=deletedEventSession(workspace,deleted);
 if(parent&&!isActive(parent))return null;
 const item=structuredClone(deleted.before);
 if(item.codebook_version==='0.1'&&!item.context.session_id){
  const session=workspace.sessions?.find(candidate=>candidate.match_id===item.context.match_id);
  if(session){
   item.context.session_id=session.session_id;
   item.context.category=session.category??'';
  }
 }
 item.updated_at=revision.changed_at;
 workspace.events.push(item);workspace.revisions.push({...revision,event_id:id,action:'RESTORE',before:null,after:structuredClone(item)});return item;
}

export const COMPETITIONS=Object.freeze({
 ...Object.fromEntries(Object.entries(registeredCompetitions).map(([id,c])=>[id,c.name])),
 EMPERORS_CUP:'天皇杯 JFA 全日本サッカー選手権大会',AMINO_VITAL:'「アミノバイタル®」カップ 関東大学サッカートーナメント大会',PRIME_MINISTER:'総理大臣杯 全日本大学サッカートーナメント',INTERCOLLEGE:'全日本大学サッカー選手権大会（インカレ）'});
export const COMPETITION_KINDS={LEAGUE:'リーグ戦',CUP:'カップ大会',FRIENDLY:'練習試合',OTHER:'その他'};
export const MATCH_STAGES={LEAGUE:'リーグ',GROUP:'グループステージ',KNOCKOUT:'ノックアウト',OTHER:'その他'};
export const COVERAGE={COMPLETE:'試合全体の対象供給を記録済み',PARTIAL:'一部の時間・場面のみ',UNKNOWN:'未確認'};
