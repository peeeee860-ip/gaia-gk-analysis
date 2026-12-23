import {projectPlayers,validateMergeReferences} from './workspace-merge.js?v=session-1';
import {completedEvents,filterEvents,inScope,validateBackup,FINAL_VERSION,FINAL_OUTCOME} from './core.js?v=session-1';
import {activeEvents,analystName,validateWorkspace,migrateWorkspace,WORKSPACE_VERSION} from './sessions.js?v=session-1';

export function readRecording(data){
  if(!['1.0',WORKSPACE_VERSION].includes(data?.schema_version)||data.kind==='analysis')
    throw Error('記録用バックアップ 1.0 または 1.1 を指定してください。既存データは変更しません。');
  const raw=validateBackup(data);
  if(!Array.isArray(raw.sessions)||(raw.schema_version===WORKSPACE_VERSION&&
     (!Array.isArray(raw.analysts)||raw.sessions.some(s=>!['ACTIVE','DELETED'].includes(s?.status)))))
    throw Error('試合セッションまたはアナリストの形式が不正です。');
  if(raw.schema_version==='1.0'&&(raw.sessions.some(s=>s?.status==='DELETED')||raw.analysts!==undefined))
    throw Error('バックアップの版とセッション構造が一致しません。');
  const result=validateWorkspace(migrateWorkspace(raw));
  const sessions=new Map(result.sessions.map(s=>[s.session_id,s]));
  const videos=new Map(result.videos.map(v=>[v.video_id,v]));
  for(const s of sessions.values()){
    if(s.pitch?.length!==105||s.pitch.width!==68||s.legacy)throw Error('セッションの形式が異なります。');
  }
  for(const [id,v] of videos)if(!id||!sessions.has(v.session_id))throw Error('映像の試合参照が不正です。');
  for(const [id,d] of Object.entries(result.session_drafts))
    if(d.event.context.session_id!==id)throw Error('下書きの試合参照が不正です。');
  validateMergeReferences(result);
  const drafts=Object.values(result.session_drafts).map(d=>d.event);
  if(result.draft?.context?.session_id)drafts.push(result.draft);
  for(const e of [...result.events,...drafts]){
    if(!e.event_id||!e.coordinates||!e.confidence||!['DRAFT','COMPLETE'].includes(e.coding_status)||e.codebook_version!==FINAL_VERSION||e.outcome_definition!==FINAL_OUTCOME||e.derived||
       Object.keys(e).some(k=>/^D[SPBIO]\d\d$/.test(k))||!Array.isArray(e.plays)||e.plays.length>2)
      throw Error('記録形式が異なります。');
    if(e.video_id&&videos.get(e.video_id)?.session_id!==e.context.session_id)
      throw Error('試合に紐付く映像が見つかりません。');
  }
  return result;
}

// Database exports share the same population. The backup path stores the full workspace.
export function recordingExportEvents(workspace,filters){
  return completedEvents(filterEvents(projectPlayers(workspace,activeEvents(workspace)),filters))
    .filter(inScope).map(event=>{
      const context=event.context;
      return {...event,context:{...context,venue_side:context.venue_side??null,
        round_code:context.round_code??null,round_label:context.round_label??null,
        analyst_id:context.annotator_id??null,analyst_name:analystName(workspace,context.annotator_id)??null}};
    });
}
