export const FINAL_VERSION = '0.4';
export const FINAL_OUTCOME = 'NEXT_TWO_PLAYS_V1';
export const isFinalEvent = event => event.codebook_version === FINAL_VERSION;

export const QUESTIONS = {
  delivery_type: 'どの方法で供給されたか？',
  delivery_height: '供給軌道の最高到達点はどの高さか？',
  supply_scope: '元の供給がサイドレーンから内側へ進入したか？',
  supply_end_type: '最初の有効な到達は何か？',
  trajectory_modified: '偶発的な接触で軌道が変化したか？',
  gk_participation: 'GKはこの供給への介入を試みたか？',
  contact_status: 'ボールに接触したか？',
  gk_action: 'どの動作を試みたか？',
  catch_completion: 'ボールを確保できたか？',
  pressure_status: '明確な競合・物理的干渉があったか？',
};
export const FINAL_OPTIONS = {
  delivery_height: {
    HIGH_BALL: '肩より上',
    MID_HEIGHT: '膝以上・肩以下',
    GROUND_BALL: '膝より下',
    UNKNOWN: '判別不能',
  },
  trajectory_modified: { YES: '変化あり', NO: '変化なし', UNKNOWN: '判別不能' },
  gk_participation: { ATTEMPT: '試行あり', NONE: '試行なし', UNKNOWN: '判別不能' },
  contact_status: { CONTACT: '接触成立', NO_CONTACT: '接触不成立', UNKNOWN: '判別不能' },
  catch_completion: { SECURED: '確保成立', DROPPED: '確保不成立', UNKNOWN: '判別不能' },
};
export const sharesArrival = event =>
  event.supply_end_type === 'GK_TOUCH' &&
  event.gk_participation === 'ATTEMPT' &&
  event.contact_status === 'CONTACT';

export function finalSteps(event, category, coord) {
  const question = key => ({ ...category(key), label: QUESTIONS[key] ?? category(key).label });
  const review = { key: 'review', label: '確認して保存', type: 'review' };
  const steps = [
    { key: 'scene', label: 'シーン・担当GK', type: 'scene' },
    question('delivery_type'), question('supply_scope'), coord('P1'),
  ];
  if (event.supply_scope !== 'CENTRAL_ENTRY') return [...steps, review];
  steps.push(coord('P2'));
  if (event.delivery_type !== 'THROW_IN') steps.push(question('delivery_trajectory'));
  steps.push(
    question('delivery_height'), question('trajectory_modified'), coord('P6'),
    question('supply_end_type'), question('gk_participation'),
  );
  if (event.gk_participation === 'ATTEMPT') {
    steps.push(question('contact_status'));
    if (event.contact_status) {
      steps.push(question('gk_action'), question('pressure_status'));
      if (event.contact_status === 'NO_CONTACT') steps.push(coord('P3'));
      if (event.contact_status === 'CONTACT') {
        if (!sharesArrival(event)) steps.push(coord('P4'));
        if (event.gk_action === 'CATCH') steps.push(question('catch_completion'));
        if (event.catch_completion !== 'SECURED') steps.push(coord('P5'), question('destination_type'));
      }
    }
  }
  return [...steps, { key: 'plays', label: 'どのプレーが起きたか？', type: 'plays' }, review];
}

function prune(event, fields, ids = []) {
  for (const field of fields) {
    delete event[field];
    delete event.confidence[field];
  }
  for (const id of ids) delete event.coordinates[id];
}

export function normalizeFinalCoding(event) {
  event.period = null;
  event.outcome_definition = FINAL_OUTCOME;
  const attemptFields = ['gk_action', 'pressure_status', 'intervention_time_ms', 'contact_time_ms'];
  const postFields = ['destination_type', 'destination_time_ms'];
  prune(event, ['prior_touch', 'immediate_outcome', 'shot_conceded', 'goal_conceded', 'restart_type', 'restart_team']);
  if (event.delivery_type === 'THROW_IN') event.delivery_trajectory = 'NOT_APPLICABLE';
  else if (event.delivery_trajectory === 'NOT_APPLICABLE') delete event.delivery_trajectory;

  if (event.supply_scope !== 'CENTRAL_ENTRY') {
    prune(event, [...attemptFields, ...postFields, 'gk_participation', 'contact_status',
      'catch_completion', 'delivery_trajectory', 'delivery_height', 'trajectory_modified',
      'supply_end_type', 'supply_end_time_ms', 'plays', 'play_anchor', 'attack_status',
      'observation_end_ms', 'observation_complete'], ['P2', 'P3', 'P4', 'P5', 'P6']);
    return event;
  }
  if (event.gk_participation !== 'ATTEMPT') {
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
    const time = event.supply_end_time_ms ?? event.coordinates.P6?.video_timestamp_ms ?? null;
    event.intervention_time_ms = time;
    event.contact_time_ms = time;
  }
  if (event.gk_action !== 'CATCH') event.catch_completion = 'NOT_APPLICABLE';
  else if (event.contact_status === 'NO_CONTACT') event.catch_completion = 'MISSED';
  else if (event.contact_status === 'UNKNOWN') event.catch_completion = 'UNKNOWN';
  else if (['MISSED', 'NOT_APPLICABLE'].includes(event.catch_completion)) delete event.catch_completion;

  if (event.catch_completion === 'SECURED') prune(event, postFields, ['P5']);
  return event;
}
