import { clone, validateBackup } from './core.js?v=session-1';
import { migrateWorkspace, validateWorkspace, deletedEvents, isActive, sameMatch } from './sessions.js?v=session-1';

const cleanName = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const stable = value => {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));
  }
  return value;
};
const same = (left,right) => JSON.stringify(stable(left))===JSON.stringify(stable(right));

export function readWorkspaceBackup(data) {
  return validateWorkspace(migrateWorkspace(validateBackup(data)));
}

export function canonicalPlayerId(workspace, id) {
  const aliases = new Map(Object.entries(workspace.player_aliases??{}));
  const seen = new Set();
  while (aliases.has(id)) {
    if (seen.has(id)) throw Error('GK対応表に循環があります。');
    seen.add(id);
    id=aliases.get(id);
  }
  return id;
}

export function validateMergeReferences(workspace) {
  const players=new Set(workspace.players.map(player=>player.player_id));
  const sessions=new Map(workspace.sessions.map(session=>[session.session_id,session]));
  const videos=new Map(workspace.videos.map(video=>[video.video_id,video]));
  for (const id of Object.keys(workspace.player_aliases??{})) {
    if (!players.has(id)||!players.has(canonicalPlayerId(workspace,id))) throw Error('GK対応表の参照先がありません。');
  }
  const revisions=new Set();
  const liveEventIds=new Set(workspace.events.map(event=>event.event_id));
  const terminalRevisions=new Map(),sessionChanges=new Map();
  function checkEvent(event) {
    const context=event?.context;
    if (!context || !event.event_id) throw Error('イベントの参照が不正です。');
    const session=sessions.get(context.session_id);
    if (!session||context.match_id!==session.match_id) throw Error('イベントに対応する試合がありません。');
    if (context.goalkeeper_id&&!session.roster_ids.includes(context.goalkeeper_id)) throw Error('イベントのGKが試合名簿にありません。');
    if (event.video_id) {
      const video=videos.get(event.video_id);
      if (!video||(video.session_id&&video.session_id!==session.session_id)) throw Error('イベントの映像参照が試合と一致しません。');
    }
  }
  for (const video of videos.values()) if (video.session_id&&!sessions.has(video.session_id)) throw Error('映像に対応する試合がありません。');
  for (const event of workspace.events) checkEvent(event);
  if (workspace.draft?.context?.session_id) checkEvent(workspace.draft);
  for (const [sessionId,draft] of Object.entries(workspace.session_drafts)) {
    if (draft?.event?.context?.session_id!==sessionId) throw Error('下書きの試合参照が一致しません。');
    checkEvent(draft.event);
  }
  for (const revision of workspace.revisions) {
    if (!revision?.revision_id||revisions.has(revision.revision_id)) throw Error('修正履歴IDが不正または重複しています。');
    revisions.add(revision.revision_id);
    if(revision.entity_type==='SESSION'&&['DELETE','RESTORE'].includes(revision.action)){
      const id=revision.session_id;
      const deleting=revision.action==='DELETE';
      if(revision.event_id||!sessions.has(id)||revision.before?.session_id!==id||revision.after?.session_id!==id||
         isActive(revision.before)!==deleting||isActive(revision.after)===deleting||
         (deleting&&(revision.after.deleted_by!==revision.annotator_id||revision.after.deleted_at!==revision.changed_at)))
        throw Error('試合セッションの削除・復元履歴が不正です。');
      sessionChanges.set(id,revision);
    } else if (revision.action==='DELETE'||revision.action==='RESTORE') {
      const id=revision.event_id;
      const validShape=revision.action==='DELETE'
        ? revision.before?.event_id===id&&revision.after==null
        : revision.before==null&&revision.after?.event_id===id;
      if(!id||!validShape)throw Error('削除・復元履歴の形式が不正です。');
    }
    if(revision.event_id)terminalRevisions.set(revision.event_id,revision.action);
    for (const record of [revision.before,revision.after]) {
      if (record?.event_id && record.context?.session_id) {
        if (revision.event_id!==record.event_id) throw Error('修正履歴のイベントIDが一致しません。');
        // Historical roster/match metadata may legitimately differ from the current session.
        if (!sessions.has(record.context.session_id) ||
          (record.context.goalkeeper_id&&!players.has(record.context.goalkeeper_id)) ||
          (record.video_id&&!videos.has(record.video_id))) throw Error('修正履歴の参照先がありません。');
      }
    }
  }
  for(const session of sessions.values()){
    const change=sessionChanges.get(session.session_id);
    if((!isActive(session)&&(!change||change.action!=='DELETE'||
        session.deleted_at!==change.after.deleted_at||session.deleted_by!==change.after.deleted_by))||
       (isActive(session)&&change?.action==='DELETE'))throw Error('試合の削除状態と履歴が一致しません。');
  }
  for(const [id,action] of terminalRevisions){
    if(action==='DELETE'&&liveEventIds.has(id))throw Error('削除履歴と現在のイベントが矛盾しています：'+id);
    if(action==='RESTORE'&&!liveEventIds.has(id))throw Error('復元履歴に対応するイベントがありません：'+id);
  }
}

export function planWorkspaceMerge(current, incoming, { playerMatches={}, distinctSessions=[] }={}) {
  const proposed = clone(current);
  proposed.analysts??=[];
  validateMergeReferences(incoming);
  const conflicts = [], duplicateCandidates = [], playerCandidates = [], notices = [];
  const counts={};
  const deleted=new Set(deletedEvents(current).map(revision=>revision.event_id));
  const currentPlayers = new Map(current.players.map(player=>[player.player_id,player]));
  const currentMatches = new Map(current.sessions.map(session=>[session.match_id,session]));
  const activeMatches = current.sessions.filter(isActive);
  const distinct = new Set(distinctSessions);
  const addCount=collection=>counts[collection]={added:0,skipped:0};
  const aliases=Object.assign(Object.create(null),current.player_aliases??{});
  const applyAlias=(id,target)=>{
    if (!target||id===target) return;
    if (Object.hasOwn(aliases,id)&&aliases[id]!==target) {
      conflicts.push('GK対応が既存の指定と異なります：'+id);
    } else aliases[id]=target;
  };

  function append(collection, idKey, accept=()=>true, equivalent=same) {
    const tally=addCount(collection);
    const index=new Map(proposed[collection].map(record=>[record[idKey],record]));
    for (const record of incoming[collection]??[]) {
      const id=record[idKey];
      const prior=index.get(id);
      if (!accept(record,prior)) {
        tally.skipped++;
      } else if (prior) {
        if (equivalent(prior,record)) tally.skipped++;
        else conflicts.push(collection+'：同一IDに異なる内容があります（'+id+'）');
      } else {
        const copy=clone(record);
        index.set(id,copy);
        proposed[collection].push(copy);
        tally.added++;
      }
    }
  }
  append('players','player_id',player=>{
    if (!currentPlayers.has(player.player_id)) {
      const matches=current.players.filter(prior=>cleanName(prior.player_name)===cleanName(player.player_name));
      if(matches.length&&!Object.hasOwn(aliases,player.player_id)) playerCandidates.push({player,matches});
      const target=Object.hasOwn(playerMatches,player.player_id)?playerMatches[player.player_id]:null;
      if (target&&!currentPlayers.has(target)) conflicts.push('選択した既存GKが見つかりません。');
      else applyAlias(player.player_id,target);
    } else if (Object.hasOwn(playerMatches,player.player_id)) {
      const target=playerMatches[player.player_id];
      if(target && canonicalPlayerId(current,player.player_id)!==target) conflicts.push('既存GKの対応を変更できません。');
    }
    return true;
  },(left,right)=>cleanName(left.player_name)===cleanName(right.player_name));
  for(const [id,target] of Object.entries(incoming.player_aliases??{})) applyAlias(id,target);
  proposed.player_aliases = Object.fromEntries(Object.entries(aliases));

  append('analysts','analyst_id',(analyst,prior)=>{
    if(!prior&&proposed.analysts.some(a=>a.analyst_name===analyst.analyst_name))
      notices.push('同名のアナリストを別IDで保持します：'+analyst.analyst_name+'（'+analyst.analyst_id+'）');
    return true;
  },(left,right)=>left.analyst_name===right.analyst_name);
  append('sessions','session_id',(session,prior)=>{
    if(prior){
      if(isActive(prior)!==isActive(session)){
        conflicts.push('同一の試合セッションに有効・削除状態の競合があります：'+session.match_name);
        return false;
      }
      return true;
    }
    if(currentMatches.has(session.match_id)){
      conflicts.push('別セッションが同じ試合IDを使用しています：'+session.match_name);
      return false;
    }
    if(!isActive(session))return true;
    const matches=activeMatches.filter(existing=>sameMatch(existing,session));
    if(matches.some(match=>match.round_code&&session.round_code&&match.competition_id&&session.competition_id)){
      conflicts.push('同じ試合の有効なセッションが複数あります：'+session.match_name);
      return false;
    }
    if(matches.length)duplicateCandidates.push({incoming:session,existing:matches[0],confirmed:distinct.has(session.session_id)});
    if(matches.length&&!distinct.has(session.session_id))return false;
    activeMatches.push(session);
    return true;
  },(left,right)=>same({...left,status:left.status??'ACTIVE'},{...right,status:right.status??'ACTIVE'}));
  append('videos','video_id');
  append('events','event_id',event=>{
    if(!deleted.has(event.event_id))return true;
    notices.push('削除済みイベントをスキップ：'+event.event_id);
    return false;
  });
  append('revisions','revision_id',revision=>!deleted.has(revision.event_id));
  const drafts=addCount('session_drafts');
  const incomingDrafts={...incoming.session_drafts};
  const activeDraft=incoming.draft;
  const activeId=activeDraft?.context?.session_id;
  if(activeId){
    const snapshot={event:activeDraft,step_key:incoming.step_key??'scene'};
    if(!Object.hasOwn(incomingDrafts,activeId)) Object.defineProperty(incomingDrafts,activeId,{value:snapshot,enumerable:true});
    else if(!same(incomingDrafts[activeId].event,activeDraft)){
      conflicts.push('バックアップ内で選択中の下書きと試合別の下書きが一致しません：'+activeId);
    }
  }
  for(const [id,draft] of Object.entries(incomingDrafts)){
    if(deleted.has(draft.event.event_id)){drafts.skipped++;continue;}
    const prior=Object.hasOwn(proposed.session_drafts,id)?proposed.session_drafts[id]:null;
    if(prior){
      if(!same(prior,draft)) conflicts.push('同一試合に異なる下書きがあります：'+id);
      else drafts.skipped++;
    }else{
      Object.defineProperty(proposed.session_drafts,id,{value:clone(draft),enumerable:true,configurable:true,writable:true});
      drafts.added++;
    }
  }
  for(const key of ['height_confirmations','merge_history']){
    const entries=proposed[key]??=[];
    for(const entry of incoming[key]??[])if(!entries.some(prior=>same(prior,entry))) entries.push(clone(entry));
    if(entries.length)proposed[key]=entries;
  }
  const pendingDuplicates=duplicateCandidates.some(candidate=>!candidate.confirmed);
  if (!conflicts.length&&!pendingDuplicates) {
    try { validateWorkspace(proposed); validateMergeReferences(proposed); }
    catch(error) { conflicts.push(error.message); }
  }
  return { proposed, counts, conflicts, duplicateCandidates, playerCandidates, notices,
    ready: !conflicts.length&&!pendingDuplicates };
}

// Use canonical identities in derived displays while leaving stored records and history intact.
export function projectPlayers(workspace, events) {
  const players=new Map(workspace.players.map(player=>[player.player_id,player.player_name]));
  return events.map(event=>{
    const old=event.context.goalkeeper_id;
    const id=canonicalPlayerId(workspace,old);
    if(id===old)return event;
    return {...event,original_goalkeeper_id:old,context:{...event.context,goalkeeper_id:id,player_name:players.get(id)??event.context.player_name}};
  });
}
