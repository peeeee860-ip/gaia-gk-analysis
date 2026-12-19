import {clone,uid,newEvent,validateBackup,FINAL_VERSION,FINAL_OUTCOME} from './core.js?v=recording-1';
export const WORKSPACE_VERSION='1.0';
export const CATEGORIES=['A','B1','B2'];
export function sessionContext(session,player) {
 return {session_id:session.session_id,match_id:session.match_id,match_name:session.match_name,match_date:session.match_date,category:session.category??'',goalkeeper_id:player?.player_id??'',player_name:player?.player_name??'',team_name:session.category??'',opponent:session.opponent??'',competition:session.competition??'',competition_kind:session.competition_kind??'',competition_id:session.competition_id??'',match_stage:session.match_stage??'',recording_coverage:session.recording_coverage??'UNKNOWN',venue:session.venue??'',season_id:session.season_id??'',annotator_id:session.annotator_id??'analyst-01',pitch:clone(session.pitch),match_clock_offset_ms:0};
}
export function validateSession(s,players) {
 const errors=[];
 if(!s.session_id||!s.match_id||!s.match_name?.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(s.match_date??''))errors.push('試合名・試合日を入力してください。');
 if(!CATEGORIES.includes(s.category))errors.push('カテゴリーをA・B1・B2から選択してください。');
 if(!(s.pitch?.length>=33&&s.pitch.length<=150&&s.pitch.width>=40.32&&s.pitch.width<=120))errors.push('ピッチ寸法を確認してください。');
 if(!Array.isArray(s.roster_ids)||!s.roster_ids.length)errors.push('この試合に登録するGKを1人以上選択してください。');
 else if(new Set(s.roster_ids).size!==s.roster_ids.length||s.roster_ids.some(id=>!players.some(p=>p.player_id===id&&p.player_name?.trim())))errors.push('登録GKが見つからないか重複しています。');
 if(s.competition_kind&&!['LEAGUE','CUP','FRIENDLY','OTHER'].includes(s.competition_kind))errors.push('試合区分を確認してください。');
 if(s.competition_id&&!(s.competition_id in COMPETITIONS))errors.push('大会を確認してください。');
 if(s.competition_id&&s.competition_kind!=='CUP')errors.push('登録大会を選択した場合はカップ大会を指定してください。');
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
 if(['0.2','0.3'].includes(data.schema_version)){data.schema_version=WORKSPACE_VERSION;return data;}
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
 data.schema_version=WORKSPACE_VERSION;
 return data;
}
export function validateWorkspace(data) {
 validateBackup(data);
 if(data.schema_version!==WORKSPACE_VERSION||!Array.isArray(data.sessions)||!Array.isArray(data.players)||!data.session_drafts||typeof data.session_drafts!=='object')throw Error('試合セッションデータの形式が不正です。');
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
  const issues=validateSession(s,data.players).filter(x=>!(s.legacy&&(x.includes('カテゴリー')||x.includes('登録するGK'))));if(issues.length)throw Error(issues[0]);
 }
 for(const ev of [...data.events,...(data.draft?.context?.session_id?[data.draft]:[]),...Object.values(data.session_drafts).map(d=>d.event)]) {
  if(!ev?.context?.session_id||!sids.has(ev.context.session_id))throw Error('イベントの試合セッションが見つかりません。');
  if(ev.coding_status==='COMPLETE'){const issues=validateSessionEvent(ev,data.sessions,data.players);if(issues.length)throw Error(issues[0]);}
 }
 if(data.active_session_id&&!sids.has(data.active_session_id))throw Error('選択中のセッションが見つかりません。');
 return data;
}
export function makeSessionDraft(session,players,video=null,playerId=null, { codebookVersion=FINAL_VERSION } = {}) {
 const chosen=playerId??session.last_goalkeeper_id??(session.roster_ids.length===1?session.roster_ids[0]:null);
 const player=session.roster_ids.includes(chosen)?players.find(p=>p.player_id===chosen):null;
 return {...newEvent(sessionContext(session,player),video?.session_id===session.session_id?video:null),codebook_version:codebookVersion,outcome_definition:codebookVersion===FINAL_VERSION?FINAL_OUTCOME:'NEXT_PLAY_V1',period:null,plays:[]};
}
export function applySessionUpdate(data,updated) {
 const s=data.sessions.find(s=>s.session_id===updated.session_id);if(!s)throw Error('試合が見つかりません。');
 const events=[...data.events,...(data.draft?[data.draft]:[]),...Object.values(data.session_drafts).map(d=>d.event)].filter(ev=>ev.context.session_id===s.session_id);
 const occupied=events.some(ev=>Object.keys(ev.coordinates??{}).length);
 if(occupied&&(s.pitch.length!==updated.pitch.length||s.pitch.width!==updated.pitch.width))throw Error('座標入力後はピッチ寸法を変更できません。');
 if(events.some(ev=>ev.context.goalkeeper_id&&!updated.roster_ids.includes(ev.context.goalkeeper_id)))throw Error('記録済み・下書きのシーンで使用しているGKは登録から外せません。');
 const errors=validateSession(updated,data.players);if(errors.length)throw Error(errors[0]);
 const old=clone(s);Object.assign(s,clone(updated),{legacy:false,updated_at:new Date().toISOString()});
 for(const ev of events){const offset=ev.context.match_clock_offset_ms??0;ev.context={...ev.context,...sessionContext(s,data.players.find(p=>p.player_id===ev.context.goalkeeper_id)),match_clock_offset_ms:offset};ev.updated_at=s.updated_at;}
 data.revisions.push({revision_id:uid(),entity_type:'SESSION',session_id:s.session_id,action:'UPDATE',annotator_id:s.annotator_id,changed_at:s.updated_at,before:old,after:clone(s)});
 return s;
}

// Deleted records remain in revisions, so restoration survives a reload or JSON round trip.
export function deletedEvents(workspace){
 const latest=new Map();for(const r of workspace.revisions)if(r.event_id)latest.set(r.event_id,r);
 const present=new Set(workspace.events.map(e=>e.event_id));
 return [...latest.values()].filter(r=>r.action==='DELETE'&&r.before&&!present.has(r.event_id)).reverse();
}
export function removeEvent(workspace,id,revision){
 const item=workspace.events.find(e=>e.event_id===id);if(!item)return false;
 workspace.revisions.push({...revision,event_id:id,action:'DELETE',before:structuredClone(item),after:null});
 workspace.events=workspace.events.filter(e=>e.event_id!==id);
 for(const [sessionId,draft]of Object.entries(workspace.session_drafts??{}))if(draft.event?.event_id===id)delete workspace.session_drafts[sessionId];
 return true;
}
export function restoreEvent(workspace,id,revision){
 const deleted=deletedEvents(workspace).find(r=>r.event_id===id);if(!deleted)return null;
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

export const COMPETITIONS={EMPERORS_CUP:'天皇杯 JFA 全日本サッカー選手権大会',AMINO_VITAL:'「アミノバイタル®」カップ 関東大学サッカートーナメント大会',PRIME_MINISTER:'総理大臣杯 全日本大学サッカートーナメント',INTERCOLLEGE:'全日本大学サッカー選手権大会（インカレ）'};
export const COMPETITION_KINDS={LEAGUE:'リーグ戦',CUP:'カップ大会',FRIENDLY:'練習試合',OTHER:'その他'};
export const MATCH_STAGES={LEAGUE:'リーグ',GROUP:'グループステージ',KNOCKOUT:'ノックアウト',OTHER:'その他'};
export const COVERAGE={COMPLETE:'試合全体の対象供給を記録済み',PARTIAL:'一部の時間・場面のみ',UNKNOWN:'未確認'};
