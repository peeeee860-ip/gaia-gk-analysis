import {validateMergeReferences} from './workspace-merge.js?v=recording-1';
import {validateBackup,FINAL_VERSION,FINAL_OUTCOME} from './core.js?v=recording-1';
import {validateWorkspace,WORKSPACE_VERSION} from './sessions.js?v=recording-1';

export function readRecording(data){
  if(data?.schema_version!==WORKSPACE_VERSION||data.kind==='analysis')
    throw Error('記録用バックアップ 1.0 を指定してください。既存データは変更しません。');
  const result=validateWorkspace(validateBackup(data));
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
