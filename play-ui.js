import { isFinalEvent } from './final-book.js?v=recording-1';
import { finalAnchor, editFinalPlay, actionStoppageKey, hasActionStoppage, automaticAttackStatus, needsSecondPlay, restartOptions } from './final-plays.js?v=recording-1';
import * as P from './plays.js?v=recording-1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const select=(i,key,title,options,value,locked=false)=>`<label>${title}<select data-play="${i}" data-play-key="${key}" ${locked?'disabled':''}><option value="">選択してください</option>${Object.entries(options).map(([k,v])=>`<option value="${k}" ${k===value?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
export function playForm(e){if(isFinalEvent(e))return finalPlayForm(e);const a=P.anchor(e);return `<p class="field-note">${e.gk_participation==='ATTEMPT'?'GK介入':'供給の最初の接触'}を基準に、具体的な出来事を記録します。次の接触前は映像を進め、確認できなければ「映像不足・判別不能」。基本集計は最初の1件を使用します。</p>${(e.plays??[]).map((p,i)=>`<div class="play-card"><strong>${i===0?'基本のプレー':'追加のプレー '+(i+1)}</strong><div class="form-grid">${select(i,'kind','何が起きたか',P.KINDS,p.kind,i===0&&!!a.kind)}${p.kind==='TOUCH'?select(i,'actor','誰が触れたか',P.ACTORS,p.actor,i===0&&!!a.actor)+select(i,'action','その接触で何をしたか',P.ACTIONS,p.action,i===0&&!!a.action):''}${p.action==='SHOT'?select(i,'shot_result','シュート結果',P.SHOTS,p.shot_result):''}${p.kind==='GOAL'||p.shot_result==='GOAL'?select(i,'scoring_team','得点側',P.RESTARTS,p.scoring_team)+(p.scoring_team==='OPPONENT'?select(i,'goal_origin','失点の区分',P.GOAL_ORIGINS,p.goal_origin):''):''}${p.kind==='OUT'?select(i,'restart_type','再開方法',{CORNER_KICK:'コーナーキック',GOAL_KICK:'ゴールキック',THROW_IN:'スローイン',FREE_KICK:'フリーキック',OTHER:'その他',UNKNOWN:'判別不能'},p.restart_type)+select(i,'restart_team','再開側',P.RESTARTS,p.restart_team):''}<label>映像時刻（秒）<input type="number" min="0" step="0.001" data-play="${i}" data-play-key="time_ms" value="${Number.isFinite(p.time_ms)?p.time_ms/1000:''}" ${i===0&&a.source!=='AFTER_ATTEMPT'?'disabled':''}></label></div>${i===0&&a.source!=='AFTER_ATTEMPT'?'<p class="field-note">位置の記録時刻を使用します。変更は対応する位置のステップから行ってください。</p>':`<button data-play-now="${i}">現在の映像時刻を設定</button>`}${i?`<button data-play-remove="${i}" class="danger">このプレー以降を削除</button>`:''}</div>`).join('')}${!P.isTerminal(e.plays?.at(-1))?'<button id="addPlay">次のプレーを追加（任意）</button>':''}<p class="field-note">追加プレーの件数が違う場面の失点率は比較しません。接触、確保、失点は別の事実であり、GKの判断の良否は評価していません。</p><label class="field">メモ<textarea data-field="notes">${esc(e.notes)}</textarea></label>`;}
export function bindPlays({root,event,mutate,now,checkVideo}){
 root.querySelector('#finalAttack')?.addEventListener('change', ev=>mutate(e=>e.attack_status=ev.target.value));
 root.querySelectorAll('[data-play]').forEach(el=>el.addEventListener('change',()=>mutate(e=>{
  const index=Number(el.dataset.play);
  const key=el.dataset.playKey;
  const value=key==='time_ms'?(el.value===''?null:Math.round(Number(el.value)*1000)):el.value;
  if(isFinalEvent(e))editFinalPlay(e,index,key,value);
  else e.plays[index][key]=value;
 })));
 root.querySelectorAll('[data-play-now]').forEach(b=>b.onclick=()=>{if(checkVideo())mutate(e=>e.plays[+b.dataset.playNow].time_ms=now());});
 root.querySelectorAll('[data-play-remove]').forEach(b=>b.onclick=()=>mutate(e=>e.plays=e.plays.slice(0,+b.dataset.playRemove)));
 root.querySelector('#addPlay')?.addEventListener('click',()=>mutate(e=>{
  if(!isFinalEvent(e)||(e.plays.length===1&&needsSecondPlay(e.plays[0])))e.plays.push({time_ms:null});
 }));
 root.querySelector('#unavailablePlay')?.addEventListener('click',()=>mutate(e=>{
  if(e.plays.length===1&&needsSecondPlay(e.plays[0]))e.plays.push({kind:'UNKNOWN',time_ms:null});
 }));
 root.querySelector('#finalObservationNow')?.addEventListener('click',()=>{
  if(checkVideo())mutate(e=>e.observation_end_ms=now());
 });
 root.querySelector('#finalObservationClear')?.addEventListener('click',()=>mutate(e=>delete e.observation_end_ms));
}

const ATTACK_LABELS = { ENDED:'Ended（終了）', CONTINUED:'Continued（継続）', UNKNOWN:'Unknown（未確定）' };
const RESTART_NAMES = {
 KICK_OFF:'キックオフ', CORNER_KICK:'コーナーキック', GOAL_KICK:'ゴールキック',
 THROW_IN:'スローイン', FREE_KICK:'フリーキック', OTHER:'その他', UNKNOWN:'判別不能',
};

function finalPlayCard(play, index, anchor) {
 const first = index === 0;
 const field = (key,title,options,locked=false) => select(index,key,title,options,play[key],locked);
 const fields = [field('kind','何が起きたか',{...P.KINDS,STOPPAGE:'その他のプレー停止'},first)];
 const goal = play.kind === 'GOAL' || play.shot_result === 'GOAL';
 if(play.kind === 'TOUCH') {
  fields.push(field('actor','誰がプレーしたか',P.ACTORS,first&&!!anchor.actor));
  fields.push(field('action','どの独立したアクションか',P.ACTIONS,first&&!!anchor.action));
 }
 if(play.action === 'SHOT') fields.push(field('shot_result','シュート結果',P.SHOTS));
 if(play.kind === 'TOUCH' && play.action && !goal && (play.action !== 'SHOT' || play.shot_result)) {
  fields.push(field(actionStoppageKey(play),'このアクションの結果としてプレーが中断したか',{
   YES:'中断した',NO:'インプレー',UNKNOWN:'判別不能',
  }));
 }
 if(goal){
  fields.push(field('scoring_team','得点側',P.RESTARTS));
  if(play.scoring_team === 'OPPONENT') fields.push(field('goal_origin','失点区分',P.GOAL_ORIGINS));
 }
 if(!goal && (play.kind === 'OUT' || play.kind === 'STOPPAGE' || hasActionStoppage(play))) {
  if(play.kind === 'OUT' || hasActionStoppage(play)) {
   fields.push(field('out_boundary','ボールが越えたライン',{
    TOUCHLINE:'タッチライン',GOAL_LINE:'ゴールライン（枠外）',UNKNOWN:'判別不能・その他の中断',
   },first&&!!anchor.out_boundary));
  }
  const restarts=restartOptions(play);
  fields.push(field('restart_type','再開方法',Object.fromEntries(restarts.map(k=>[k,RESTART_NAMES[k]])),restarts.length===1));
  fields.push(field('restart_team','再開側',P.RESTARTS));
 }
 const automatic=automaticAttackStatus(play);
 if(play.kind && !automatic) fields.push(field('attack_status','このプレーを確認した時点の攻撃状況',ATTACK_LABELS));
 fields.push(`<label>映像時刻（秒）<input type="number" min="0" step="0.001" data-play="${index}" data-play-key="time_ms" value="${Number.isFinite(play.time_ms)?play.time_ms/1000:''}" ${first?'disabled':''}></label>`);
 return `<div class="play-card"><strong>Play ${index+1}</strong><div class="form-grid">${fields.join('')}</div>
 ${automatic?`<p class="field-note">攻撃状況：${ATTACK_LABELS[automatic]}</p>`:''}
 ${first?'<p class="field-note">対応する位置・到達事象と時刻を共有します。変更はそのステップから行います。</p>':
 `<button data-play-now="${index}">現在の映像時刻を設定</button><button data-play-remove="${index}">このプレーを取り消す</button>`}
 </div>`;
}

function finalPlayForm(event) {
 const plays = event.plays ?? [];
 const requiresSecond = plays.length === 1 && needsSecondPlay(plays[0]);
 const end = Number.isFinite(event.observation_end_ms) ? `${event.observation_end_ms/1000}秒` : '未指定';
 return `<p class="field-note">トラップから直後のパス・シュートまでは一つのプレーです。セーブ・ブロックはシュートの結果に記録し、別のプレーはその後の独立したアクションから数えます。</p>
 ${plays.map((play,index)=>finalPlayCard(play,index,finalAnchor(event))).join('')}
 ${requiresSecond?'<p class="field-note">独立した次のプレーがあれば記録します。</p><button id="addPlay">Play 2を記録</button> <button id="unavailablePlay">Play 2は映像不足</button>':''}
 <label>最終攻撃状況<select id="finalAttack"><option value="">選択</option>${Object.entries(ATTACK_LABELS).map(([k,v])=>`<option value="${k}" ${event.attack_status===k?'selected':''}>${v}</option>`).join('')}</select></label>
 <p class="field-note">観測終了（任意）：${end}</p><button id="finalObservationNow">現在の時刻を観測終了に設定</button> <button id="finalObservationClear">終了時刻を未指定に戻す</button>
 <label class="field">備考<textarea data-field="notes">${esc(event.notes)}</textarea></label>`;
}
