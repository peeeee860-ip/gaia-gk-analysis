export const FINAL_VERSION = '1.0';
export const FINAL_OUTCOME = 'OBSERVED_TWO_V1';
export const isFinalEvent = event => event.codebook_version === FINAL_VERSION;

// Presentation only: stored field names, codes, ordering and branching are unchanged.
export const QUESTIONS = {
  delivery_type: 'どの方法で供給されたか？',
  delivery_height: '元の供給でボールはどの高さまで上がったか？',
  delivery_trajectory: 'ボールはどのような軌道だったか？',
  supply_scope: '元の供給がサイドレーンから内側に入ったか？',
  supply_end_type: '元の供給は何で終わったか？',
  trajectory_modified: '元の供給中に選手に偶然当たったか？',
  gk_participation: 'GKは元の供給に触れようとしたか？',
  contact_status: 'GKは元の供給に触れたか？',
  gk_action: 'GKは何をしようとしたか？',
  catch_completion: 'キャッチでボールを確保できたか？',
  pressure_status: '相手との競り合い・味方の干渉はあったか？',
  destination_type: 'GKが触れた後、最初に何が起きたか？',
};
export const FINAL_FIELD_LABELS = {
  delivery_type: '供給方法', delivery_height: 'ボールの高さ',
  delivery_trajectory: 'ボールの軌道', trajectory_modified: '偶然の接触',
  gk_participation: 'GKが触れようとしたか', contact_status: 'GKが触れたか',
  gk_action: 'GKの動作', pressure_status: '競り合い・干渉',
  attack_status: '相手の攻撃状況',
};
export const FINAL_POINTS = {
  P1: '供給位置', P2: 'GK初期位置', P3: 'GKの身体位置（触れなかったとき）',
  P4: 'GKのボール接触位置', P5: 'GK接触後の到達位置', P6: '供給終了位置',
};
export const FINAL_OPTIONS = {
  delivery_height: {
    HIGH_BALL: '肩より上',
    MID_HEIGHT: '膝以上・肩以下',
    GROUND_BALL: '膝より下',
    UNKNOWN: '判別不能',
  },
  trajectory_modified: { YES: '偶然当たった', NO: '偶然当たっていない', UNKNOWN: '判別不能' },
  gk_participation: { ATTEMPT: '触れようとした', NONE: '触れようとしなかった', UNKNOWN: '判別不能' },
  contact_status: { CONTACT: '触れた', NO_CONTACT: '触れなかった', UNKNOWN: '判別不能' },
  catch_completion: { SECURED: '確保できた', DROPPED: '触れたが確保できなかった', UNKNOWN: '判別不能' },
  gk_action: { CATCH: 'キャッチ', PUNCH: 'パンチング', DEFLECTION: 'はじく・そらす', FOOT_CLEARANCE: '足でクリア', OTHER: 'その他', UNKNOWN: '判別不能' },
  pressure_status: { UNCONTESTED: 'なし', OPPONENT_CONTEST: '相手との競り合い', TEAMMATE_INTERFERENCE: '味方の物理的な干渉', BOTH: '両方', UNKNOWN: '判別不能' },
  supply_end_type: { GK_TOUCH: 'GKの接触', TEAMMATE_TOUCH: '中央大学のフィールド選手の接触', OPPONENT_TOUCH: '相手選手の接触', TOUCHLINE: 'タッチライン通過', GOAL_LINE: 'ゴールライン通過（枠外）', UNKNOWN: '判別不能', GOAL: 'ゴール' },
  destination_type: { NEXT_TOUCH: '次の選手の接触', GK_RETOUCH: 'GKが再び触れた', TOUCHLINE: 'タッチライン通過', GOAL_LINE: 'ゴールライン通過（枠外）', UNKNOWN: '判別不能', GOAL: 'ゴール' },
  attack_status: { ENDED: '攻撃終了', CONTINUED: '攻撃継続', UNKNOWN: '判別不能' },
};
export const sharesArrival = event =>
  event.supply_end_type === 'GK_TOUCH' &&
  event.contact_status === 'CONTACT';

export function finalSteps(event, category, coord) {
  const question = key => ({ ...category(key), label: QUESTIONS[key] ?? category(key).label });
  const point = key => ({ ...coord(key), label: FINAL_POINTS[key] });
  const review = { key: 'review', label: '確認して保存', type: 'review' };
  const steps = [
    { key: 'scene', label: 'シーン・担当GK', type: 'scene' },
    question('delivery_type'), point('P1'),
  ];

  steps.push(point('P2'));
  if (event.delivery_type !== 'THROW_IN') steps.push(question('delivery_trajectory'));
  steps.push(
    question('delivery_height'), question('trajectory_modified'), point('P6'),
    question('supply_end_type'), question('gk_participation'),
  );
  if (event.gk_participation === 'ATTEMPT') {
    if (!sharesArrival(event)) steps.push(question('contact_status'));
    if (event.contact_status) {
      steps.push(question('gk_action'), question('pressure_status'));
      if (event.contact_status === 'NO_CONTACT') steps.push(point('P3'));
      if (event.contact_status === 'CONTACT') {
        if (!sharesArrival(event)) steps.push(point('P4'));
        if (event.gk_action === 'CATCH') steps.push(question('catch_completion'));
        if (event.catch_completion !== 'SECURED') steps.push(point('P5'), question('destination_type'));
      }
    }
  }
  if (sharesArrival(event) && event.gk_participation === 'UNKNOWN') {
    steps.push(question('gk_action'));
    if (event.gk_action === 'CATCH') steps.push(question('catch_completion'));
    if (event.catch_completion !== 'SECURED') steps.push(point('P5'), question('destination_type'));
  }
  return [...steps, { key: 'plays', label: 'Play 1・Play 2', type: 'plays' }, review];
}

function prune(event, fields, ids = []) {
  for (const field of fields) {
    delete event[field];
    delete event.confidence[field];
  }
  for (const id of ids) delete event.coordinates[id];
}

export function normalizeFinalCoding(event) {
  event.supply_scope = 'CENTRAL_ENTRY';
  event.period = null;
  const p=event.coordinates;
  if(p.P2) p.P2.video_timestamp_ms=p.P1?.video_timestamp_ms??null;
  if(event.supply_end_type==='GK_TOUCH') {
    event.contact_status='CONTACT';
    if(event.gk_participation!=='ATTEMPT') prune(event,['pressure_status']);
  }
  event.outcome_definition = FINAL_OUTCOME;
  const attemptFields = ['gk_action', 'pressure_status', 'intervention_time_ms', 'contact_time_ms'];
  const postFields = ['destination_type', 'destination_time_ms'];
  prune(event, ['prior_touch', 'immediate_outcome', 'shot_conceded', 'goal_conceded', 'restart_type', 'restart_team']);
  if (event.delivery_type === 'THROW_IN') event.delivery_trajectory = 'NOT_APPLICABLE';
  else if (event.delivery_trajectory === 'NOT_APPLICABLE') delete event.delivery_trajectory;

  if (event.gk_participation !== 'ATTEMPT' && !sharesArrival(event)) {
    prune(event, [...attemptFields, ...postFields], ['P3', 'P4', 'P5']);
    event.contact_status = 'NOT_APPLICABLE';
    event.catch_completion = 'NOT_APPLICABLE';
    return event;
  }
  if (event.contact_status === 'NOT_APPLICABLE') delete event.contact_status;
  if (event.contact_status !== 'NO_CONTACT') prune(event, [], ['P3']);
  if (event.contact_status !== 'CONTACT') {
    prune(event, ['contact_time_ms', ...postFields], ['P4', 'P5']);
    if (event.contact_status !== 'NO_CONTACT') delete event.intervention_time_ms;
  } else if (sharesArrival(event)) {
    if (event.coordinates.P6) event.coordinates.P4 = structuredClone(event.coordinates.P6);
    else delete event.coordinates.P4;
    const time = event.coordinates.P6?.video_timestamp_ms ?? null;
    event.intervention_time_ms = time;
    event.contact_time_ms = time;
  }
  if (event.gk_action !== 'CATCH') event.catch_completion = 'NOT_APPLICABLE';
  else if (event.contact_status === 'NO_CONTACT') delete event.catch_completion;
  else if (event.contact_status === 'UNKNOWN') event.catch_completion = 'UNKNOWN';
  else if (['MISSED', 'NOT_APPLICABLE'].includes(event.catch_completion)) delete event.catch_completion;

  if (event.catch_completion === 'SECURED') prune(event, postFields, ['P5']);
  return event;
}
