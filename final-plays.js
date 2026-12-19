const ACTOR_FROM_ARRIVAL = {
  GK_TOUCH: 'CHUO_GK', GK_RETOUCH: 'CHUO_GK',
  TEAMMATE_TOUCH: 'CHUO', OPPONENT_TOUCH: 'OPPONENT',
};
const BOUNDARIES = ['TOUCHLINE', 'GOAL_LINE', 'UNKNOWN'];
const TEAMS = ['CHUO', 'OPPONENT', 'UNKNOWN'];
const KINDS = ['TOUCH', 'OUT', 'GOAL', 'STOPPAGE', 'UNKNOWN'];
const ACTIONS = ['PASS', 'CLEARANCE', 'CARRY', 'SHOT', 'DEFLECT', 'SECURE', 'OTHER', 'UNKNOWN'];
const SHOTS = ['GOAL', 'SAVED', 'BLOCKED', 'OFF_TARGET', 'WOODWORK', 'UNKNOWN'];
const ATTACK = ['ENDED', 'CONTINUED', 'UNKNOWN'];

export function finalAnchor(event) {
  const isContact = event.contact_status === 'CONTACT';
  if (isContact && event.catch_completion === 'SECURED') {
    return { source: 'GK_SECURED', kind: 'TOUCH', actor: 'CHUO_GK', action: 'SECURE',
      time_ms: event.contact_time_ms ?? event.coordinates.P4?.video_timestamp_ms ?? null };
  }
  const source = isContact ? 'P5' : 'P6';
  const type = isContact ? event.destination_type : event.supply_end_type;
  const time_ms = (isContact ? event.destination_time_ms : event.supply_end_time_ms)
    ?? event.coordinates[source]?.video_timestamp_ms ?? null;

  if (type === 'GOAL') return { source, time_ms, kind: 'GOAL' };
  if (type === 'STOPPAGE') return { source, time_ms, kind: 'STOPPAGE' };
  if (type === 'UNKNOWN') return { source, time_ms, kind: 'UNKNOWN' };
  if (type === 'TOUCHLINE' || type === 'GOAL_LINE') {
    return { source, time_ms, kind: 'OUT', out_boundary: type };
  }
  return type ? { source, time_ms, kind: 'TOUCH',
    ...(ACTOR_FROM_ARRIVAL[type] && { actor: ACTOR_FROM_ARRIVAL[type] }) } : { source, time_ms };
}

const isGoal = play => play.kind === 'GOAL' || play.shot_result === 'GOAL';
// Keep the existing shot field; other actions record their own observed interruption.
export const actionStoppageKey = play => play.action === 'SHOT' ? 'shot_stoppage' : 'action_stoppage';
export const hasActionStoppage = play => play.kind === 'TOUCH' && play[actionStoppageKey(play)] === 'YES';
export const isInterrupted = play => isGoal(play) || ['OUT', 'STOPPAGE'].includes(play.kind) || hasActionStoppage(play);
const isUnavailable = play => play.kind === 'UNKNOWN';

export function restartOptions(play) {
  if (isGoal(play)) return ['KICK_OFF'];
  if (play.out_boundary === 'TOUCHLINE') return ['THROW_IN'];
  if (play.out_boundary === 'GOAL_LINE') return ['GOAL_KICK', 'CORNER_KICK'];
  if (play.kind === 'STOPPAGE' || hasActionStoppage(play)) return ['FREE_KICK', 'OTHER', 'UNKNOWN'];
  return ['UNKNOWN'];
}

export function automaticAttackStatus(play) {
  if (!play) return null;
  if (isUnavailable(play)) return 'UNKNOWN';
  if (isGoal(play)) return 'ENDED';
  if (isInterrupted(play)) {
    if (play.restart_team === 'CHUO') return 'ENDED';
    if (play.restart_team === 'OPPONENT') return 'CONTINUED';
    return 'UNKNOWN';
  }
  if (play.kind === 'TOUCH' && play.action === 'SECURE') {
    if (['CHUO_GK', 'CHUO'].includes(play.actor)) return 'ENDED';
    if (play.actor === 'OPPONENT') return 'CONTINUED';
  }
  return null;
}

const playAttackStatus = play => automaticAttackStatus(play) ?? play.attack_status;

export function needsSecondPlay(play) {
  return !!play?.kind && !isInterrupted(play) && !isUnavailable(play)
    && playAttackStatus(play) !== 'ENDED';
}

function normalizePlay(play) {
  const next = { ...play };
  if (next.kind !== 'TOUCH') {
    delete next.actor;
    delete next.action;
  }
  if (next.action !== 'SHOT') {
    delete next.shot_result;
    delete next.shot_stoppage;
  }
  if (next.kind !== 'TOUCH' || next.action === 'SHOT') delete next.action_stoppage;
  if (isGoal(next)) {
    delete next.shot_stoppage;
    delete next.out_boundary;
    next.restart_type = 'KICK_OFF';
    next.restart_team = next.scoring_team === 'CHUO' ? 'OPPONENT'
      : next.scoring_team === 'OPPONENT' ? 'CHUO' : 'UNKNOWN';
  } else {
    delete next.scoring_team;
    delete next.goal_origin;
  }
  if (!isInterrupted(next)) {
    delete next.out_boundary;
    delete next.restart_type;
    delete next.restart_team;
  } else if (!isGoal(next)) {
    const options = restartOptions(next);
    if (options.length === 1) next.restart_type = options[0];
    else if (!options.includes(next.restart_type)) delete next.restart_type;
  }
  const automatic = automaticAttackStatus(next);
  if (automatic) delete next.attack_status;
  return next;
}

// An edit to a play's cause must not retain dependent facts from the prior answer.
export function editFinalPlay(event, index, key, value) {
  const play = event.plays[index];
  if (play[key] === value) return;
  // A corrected timestamp or participant does not invalidate an independent play.
  // normalizeFinalPlays prunes the next play when the corrected event ends play.
  if (['kind','action','shot_result','scoring_team'].includes(key)) {
    delete play.attack_status;
    if (index === 0 && ['kind','action'].includes(key)) event.plays = event.plays.slice(0, 1);
    delete event.observation_end_ms;
  }
  if (['kind', 'action', 'shot_result'].includes(key)) {
    delete play.shot_stoppage;
    delete play.action_stoppage;
    delete play.out_boundary;
    delete play.restart_type;
    delete play.restart_team;
  }
  if (key === 'out_boundary') {
    delete play.restart_type;
    delete play.restart_team;
  }
  if (key === 'scoring_team') delete play.goal_origin;
  play[key] = value;
}

export function normalizeFinalPlays(event) {
  if (event.supply_scope !== 'CENTRAL_ENTRY') return event;
  const anchor = finalAnchor(event);
  const signature = JSON.stringify({...anchor,time_ms:undefined});
  let plays = Array.isArray(event.plays) ? event.plays : [];
  if (event.play_anchor && event.play_anchor !== signature) {
    delete event.attack_status;
    plays = [];
    delete event.observation_end_ms;
  }
  const first = normalizePlay({ ...plays[0], ...anchor });
  event.play_anchor = signature;
  event.plays = needsSecondPlay(first) ? [first, ...plays.slice(1).map(normalizePlay)] : [first];
  if (!anchor.kind || anchor.kind==='UNKNOWN') event.plays=[];
  delete event.observation_complete;
  return event;
}

export function validateFinalPlays(event, {allowStoredAttackConflict=false}={}) {
  const plays = event.plays;
  if (!ATTACK.includes(event.attack_status)) return ['最終攻撃状況を選択してください。'];
  if (!Array.isArray(plays)) return ['プレー記録が不正です。'];
  if (!plays.length) return finalAnchor(event).kind==='UNKNOWN'?[]:['供給終了事象とプレーを確認してください。'];
  const errors = [];
  // Older backups allowed a manually recorded end to be followed by a final CONTINUED.
  // Preserve readability of those records while requiring a correction when editing.
  const ended = allowStoredAttackConflict ? automaticAttackStatus : playAttackStatus;
  if (event.attack_status==='CONTINUED' && plays.some(play=>ended(play)==='ENDED')) {
    errors.push('攻撃終了後に同じ攻撃を「継続」とすることはできません。プレーまたは最終攻撃状況を確認してください。');
  }
  const anchor = finalAnchor(event);
  if (plays.length > 2) errors.push('プレーは最大2件です。');

  if (!needsSecondPlay(plays[0]) && plays.length !== 1) errors.push('終了後のプレーは記録できません。');
  let previous = null;
  for (const [index, play] of plays.entries()) {
    const at = 'Play ' + (index + 1) + '：';
    if (!KINDS.includes(play.kind)) errors.push(at + '事象を選択してください。');
    if (!index && (play.source !== anchor.source || (play.time_ms != null && play.time_ms !== anchor.time_ms)
      || play.kind !== anchor.kind || (anchor.actor && play.actor !== anchor.actor)
      || (anchor.action && play.action !== anchor.action))) errors.push(at + '到達の記録と一致しません。');
    if (play.time_ms != null && (!Number.isSafeInteger(play.time_ms) || play.time_ms < event.scene_start_ms
      || play.time_ms > event.scene_end_ms || (previous != null && play.time_ms <= previous))) {
      errors.push(at + '独立したプレーの時刻をシーン内で順に指定してください。');
    }
    if (Number.isFinite(play.time_ms)) previous = play.time_ms;
    if (play.kind === 'TOUCH') {
      if (![...Object.values(ACTOR_FROM_ARRIVAL), 'UNKNOWN'].includes(play.actor) || !ACTIONS.includes(play.action)) {
        errors.push(at + '接触者とアクションを選択してください。');
      }
      if (play.action !== 'SHOT' && play.action_stoppage != null && !['YES','NO','UNKNOWN'].includes(play.action_stoppage)) {
        errors.push(at + 'アクション後の中断の有無を選択してください。');
      }
      if (play.action === 'SHOT') {
        if (!SHOTS.includes(play.shot_result)) errors.push(at + 'シュート結果を選択してください。');
        if (play.shot_result !== 'GOAL' && !['YES','NO','UNKNOWN'].includes(play.shot_stoppage)) {
          errors.push(at + 'シュート後の中断の有無を選択してください。');
        }
      }
    }
    if (isGoal(play)) {
      if (!TEAMS.includes(play.scoring_team)) errors.push(at + '得点側を選択してください。');
      if (play.scoring_team === 'OPPONENT' && !['OPPONENT_SHOT', 'OWN_GOAL', 'OTHER', 'UNKNOWN'].includes(play.goal_origin)) {
        errors.push(at + '失点区分を選択してください。');
      }
    } else if (isInterrupted(play)) {
      if ((play.kind === 'OUT' || hasActionStoppage(play)) && !BOUNDARIES.includes(play.out_boundary)) {
        errors.push(at + '通過したラインまたは判別不能を選択してください。');
      }
      if (!restartOptions(play).includes(play.restart_type) || !TEAMS.includes(play.restart_team)) {
        errors.push(at + '実際の中断に対応する再開方法・再開側を選択してください。');
      }
    }
    if (index===0 && plays.length>1 && !automaticAttackStatus(play) && !ATTACK.includes(play.attack_status)) errors.push(at + '攻撃状況を選択してください。');
  }
  if (event.observation_end_ms != null && (!Number.isFinite(event.observation_end_ms)
    || event.observation_end_ms < (previous ?? event.scene_start_ms)
    || event.observation_end_ms > event.scene_end_ms)) errors.push('観測終了時刻を最後のプレー以降・シーン内に指定してください。');
  return errors;
}

const unclear = value => value == null || value === '' || value === 'UNKNOWN';
const observedPlay = play => KINDS.includes(play.kind) && !isUnavailable(play)
  && (play.kind!=='TOUCH' || ACTIONS.includes(play.action) && !unclear(play.action));

function unresolvedPlay(play) {
  if (!observedPlay(play)) return true;
  if (play.kind==='TOUCH' && unclear(play.actor)) return true;
  if (isGoal(play)) return unclear(play.scoring_team)
    || play.scoring_team==='OPPONENT' && unclear(play.goal_origin);
  if (play.action==='SHOT' && (unclear(play.shot_result) || unclear(play.shot_stoppage))) return true;
  if (play.action_stoppage==='UNKNOWN') return true;
  return isInterrupted(play) && (unclear(play.restart_type) || unclear(play.restart_team)
    || play.kind==='OUT' && unclear(play.out_boundary));
}

function observationStatus(event, plays) {
  const [first,second] = plays;
  if (!first) {
    const arrival = event.contact_status==='CONTACT' ? event.destination_type : event.supply_end_type;
    return arrival==='UNKNOWN'?'UNKNOWN':'INCOMPLETE';
  }
  const requiresSecond = needsSecondPlay(first);
  if (unresolvedPlay(first)) return 'UNKNOWN';
  // The existing Play 2 placeholder is what the UI saves for missing footage.
  if (requiresSecond && (!second || isUnavailable(second))) return 'INCOMPLETE';
  if (requiresSecond && unresolvedPlay(second)) return 'UNKNOWN';
  return 'COMPLETE';
}

export function outcome(e){
  const plays=e.plays??[];
  const seconds=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>=a?(b-a)/1000:null;
  const [first,second]=plays;
  const closed=!!first&&(isInterrupted(first)||playAttackStatus(first)==='ENDED'||!!second);
  // A metric may be known even if an unrelated required field is unknown.
  const confirmed=closed&&plays.every(observedPlay);
  const shot=plays.some(p=>p.action==='SHOT'&&p.actor==='OPPONENT'||isGoal(p)&&p.scoring_team==='OPPONENT'&&p.goal_origin==='OPPONENT_SHOT');
  const conceded=plays.some(p=>isGoal(p)&&p.scoring_team==='OPPONENT');
  const ambiguousShot=plays.some(p=>p.action==='SHOT'&&unclear(p.actor)||isGoal(p)&&
    (unclear(p.scoring_team)||p.scoring_team==='OPPONENT'&&unclear(p.goal_origin)));
  const ambiguousGoal=plays.some(p=>isGoal(p)&&unclear(p.scoring_team)||p.action==='SHOT'&&unclear(p.shot_result));
  return {
    DO01:shot?'YES':confirmed&&!ambiguousShot?'NO':'UNKNOWN',
    DO02:conceded?'YES':confirmed&&!ambiguousGoal?'NO':'UNKNOWN',
    DO03:plays.length===2&&plays.every(observedPlay)?seconds(plays[0].time_ms,plays[1].time_ms):null,
    DO04:plays.filter(observedPlay).length,
    DO05:observationStatus(e,plays),
    DO06:seconds(e.scene_start_ms,e.scene_end_ms),
    DO07:e.gk_participation==='ATTEMPT'&&e.gk_action==='CATCH'?
      e.contact_status==='NO_CONTACT'?'MISSED':e.contact_status==='CONTACT'?e.catch_completion??'UNKNOWN':'UNKNOWN':null
  };
}

export function observedResults(events) {
  const shot = { yes: 0, no: 0, unknown: 0 };
  const goal = { yes: 0, no: 0, unknown: 0 };
  const attack = { ENDED: 0, CONTINUED: 0, UNKNOWN: 0 };
  const restarts = {};
  for (const event of events) {
    const plays = event.plays ?? [];
    const d=outcome(event);
    shot[d.DO01.toLowerCase()]++;
    goal[d.DO02.toLowerCase()]++;
    attack[event.attack_status??'UNKNOWN']++;
    for (const play of plays) if(isInterrupted(play)) {
      const key = (play.restart_type??'UNKNOWN') + ' / ' + (play.restart_team??'UNKNOWN');
      restarts[key]=(restarts[key]??0)+1;
    }
  }
  return { shot, goal, attack, restarts };
}
