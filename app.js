import {createWorkspaces,selectionMarkup,figureCsv,allRecordOverview,analysisDefinitionFilters} from './analytic-workspaces.js?v=20261216-all-records';
import { canonicalPlayerId, planWorkspaceMerge, projectPlayers, readWorkspaceBackup } from './workspace-merge.js?v=20261216-all-records';
import { validateFinalPlays } from './final-plays.js?v=20261216-all-records';
import {renderStudy} from './analytics.js?v=20261216-all-records';
import * as Plays from './plays.js?v=20261216-all-records';
import {playForm,bindPlays} from './play-ui.js?v=20261216-all-records';
import * as S from './sessions.js?v=20261216-all-records';
import * as Charts from './charts.js?v=20261216-all-records';
import {pitchMarkup,MARKERS,codingConnections,deliveryCurve,curveBend,bendAt} from './pitch.js?v=20261216-all-records';
import * as C from './core.js?v=20261216-all-records';
import * as Store from './storage.js?v=20261216-all-records';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'N/A';
const time=ms=>{if(!Number.isFinite(ms))return '未指定';const s=Math.max(0,ms)/1000;return `${String(Math.floor(s/60)).padStart(2,'0')}:${(s%60).toFixed(3).padStart(6,'0')}`;};
const iso=()=>new Date().toISOString();
const defaultContext=()=>({match_id:'match-001',match_name:'',match_date:new Date().toLocaleDateString('sv-SE'),goalkeeper_id:'gk-001',player_name:'',team_name:'',opponent:'',competition:'',venue:'',season_id:'',squad_number:'',annotator_id:'analyst-01',pitch:{length:105,width:68},match_clock_offset_ms:0});
let state={schema_version:S.WORKSPACE_VERSION,events:[],videos:[],revisions:[],sessions:[],players:[],session_drafts:{},active_session_id:null,context:defaultContext(),draft:null,step_key:'scene'};
let view='sessions',stepKey='scene',mapMode='delivery',activeVideo=null,objectURL=null,ready=false,saveTimer=null,toastTimer=null,undo=[],redo=[],tagging=false,analysisFilter={codebook_version:'',excludeShots:true,airOnly:false},dbFilter={},storageOK=true,storageReadBlocked=false,saveGeneration=0;
let activeAnalyticsTab='overview', selection=null, currentAnalysisEvents=[], dbPage=0, dbSort='date', dbDescending=true;
const dbColumns=new Set(['date','gk','delivery','contact','status']);
const workspaces=createWorkspaces({selectEvents:selectAnalyticsEvents,download,notify,getMetadata:()=>({
 codebook_version:analysisFilter.codebook_version,outcome_definition:C.outcomeDefinition({codebook_version:analysisFilter.codebook_version}),filter_summary:filterDescription(currentAnalysisEvents).filters,scope_n:currentAnalysisEvents.length,
})});
let latestVideoTime=0,frameHandle=null;
const video=$('#video');
function notify(message,error=false){$('#toast').textContent=message;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,error?8000:4000);}
function confirmAction(title,message){const d=$('#confirmDialog');$('#confirmTitle').textContent=title;$('#confirmText').textContent=message;d.showModal();return new Promise(resolve=>{const finish=v=>{d.close();resolve(v);};$('#confirmYes').onclick=()=>finish(true);$('#confirmNo').onclick=()=>finish(false);d.oncancel=e=>{e.preventDefault();finish(false);};});}
function e(){return state.draft;}
function currentSession(){return state.sessions.find(s=>s.session_id===state.active_session_id);}
function issuesFor(event){return [...C.validate(event,state.events),...S.validateSessionEvent(event,state.sessions,state.players)];}
let editingSessionId=null;
let workspaceCommitInProgress=false;
function captureUndo(){undo.push({event:C.clone(e()),step:stepKey});if(undo.length>40)undo.shift();redo=[];}
function undoEdit(forward=false){const source=forward?redo:undo,target=forward?undo:redo;if(!source.length)return;target.push({event:C.clone(e()),step:stepKey});const snapshot=source.pop();state.draft=snapshot.event;state.context=C.clone(e().context);stepKey=snapshot.step;tagging=false;dirty();renderCoding();}
function renderEditActions(){$('#undoEdit').disabled=!undo.length;$('#redoEdit').disabled=!redo.length;$('#undoPoint').disabled=!undo.length;$('#deleteCurrent').disabled=!currentSession();}
function revisionMeta(){return {revision_id:C.uid(),annotator_id:state.context.annotator_id,changed_at:iso(),codebook_version:e()?.codebook_version??C.SUPPLY_VERSION};}
function normalize(){state.draft=C.normalize(e());}
function setStatus(s,error=false){$('#saveStatus').textContent=s;$('#saveStatus').classList.toggle('error',error);}
function dirty(){clearTimeout(saveTimer);setStatus('変更を保存中…');const generation=++saveGeneration;saveTimer=setTimeout(()=>persist(generation),300);}
async function persist(generation=saveGeneration){if(workspaceCommitInProgress)return false;clearTimeout(saveTimer);saveTimer=null;if(storageReadBlocked){setStatus("保存領域の読み込みエラー：元データを保護中",true);return false;}state.step_key=stepKey;if(currentSession()&&e()?.context.session_id===state.active_session_id)state.session_drafts[state.active_session_id]={event:C.clone(e()),step_key:stepKey};try{await Store.save(state);storageOK=true;if(generation===saveGeneration)setStatus('端末内に自動保存済み');return true;}catch(err){storageOK=false;setStatus('保存失敗：JSONを書き出してください',true);notify('端末への保存に失敗しました。JSONバックアップで保護してください。',true);return false;}}
function mutation(fn,{paint=true}={}){const before=e().plays?.length;captureUndo();fn(e());normalize();if(C.isFinalEvent(e())&&before>1&&(e().plays?.length??0)<before)notify('上流の変更に合わせて後続プレーを解除しました。必要に応じて再入力してください。');e().updated_at=iso();dirty();if(paint)renderCoding();else renderEditActions();}
function currentSteps(){return C.steps(e());}
function currentStep(){const a=currentSteps();return a.find(s=>s.key===stepKey)??a[0];}
function setStep(key){stepKey=key;state.step_key=key;dirty();renderCoding();}
function next(){if(!currentSession())return notify('先に試合セッションを作成してください。',true);if(!e().context.goalkeeper_id)return notify('このシーンのGKを選択してください。',true);const a=currentSteps(),i=a.findIndex(s=>s.key===stepKey),s=a[i];if(s?.key==='review'){completeEvent();return;}if(s?.type==='category'&&!e()[s.key]){notify('選択肢を選んでください。',true);return;}if(s?.type==='plays'){const issues=(C.isFinalEvent(e())?validateFinalPlays:Plays.validatePlays)(e());if(issues.length){notify(issues[0],true);return;}}if(s?.type==='coordinate'&&!e().coordinates[s.key]){notify('位置を指定するか、欠損理由を選んでください。',true);return;}if(i<a.length-1)setStep(a[i+1].key);}
function back(){const a=currentSteps(),i=a.findIndex(s=>s.key===stepKey);if(i>0)setStep(a[i-1].key);}
function now(){return Math.round((video.readyState>=2?latestVideoTime:video.currentTime||0)*1000);}
function seek(ms){if(!activeVideo||!Number.isFinite(ms))return;video.pause();video.currentTime=Math.max(0,Math.min(video.duration||Infinity,ms/1000));latestVideoTime=video.currentTime;}
function setEventTime(ev,id,ts){
 const p=ev.coordinates;
 if(id==='P1'||id==='P2'){ev.delivery_time_ms=ts;for(const k of ['P1','P2'])if(C.isPoint(p[k]))p[k].video_timestamp_ms=ts;}
 else if(id==='P3'||id==='P4'){ev.intervention_time_ms=ts;if(ev.contact_status==='CONTACT')ev.contact_time_ms=ts;for(const k of ['P3','P4'])if(C.isPoint(p[k]))p[k].video_timestamp_ms=ts;}
 else if(id==='P6'){ev.supply_end_time_ms=ts;if(C.isPoint(p.P6))p.P6.video_timestamp_ms=ts;}
 else if(id==='P5'){ev.destination_time_ms=ts;if(C.isPoint(p.P5))p.P5.video_timestamp_ms=ts;}
}
function pointTimestamp(id){const t=C.times(e());if(id==='P3'&&!C.isFinalEvent(e())&&C.isSupplyEvent(e())&&e().supply_end_type==='GK_TOUCH'&&Number.isFinite(t.supply_end))return t.supply_end;return id==='P2'&&Number.isFinite(t.delivery)?t.delivery:id==='P4'&&!C.isFinalEvent(e())&&Number.isFinite(t.intervention)?t.intervention:now();}
function setPoint(id,x,y,preserveTime=true){const pitch=e().context.pitch;x=Math.max(0,Math.min(pitch.length,x));y=Math.max(0,Math.min(pitch.width,y));if(id==='P1'&&e().delivery_type==='THROW_IN')y=y<pitch.width/2?0:pitch.width;
 mutation(ev=>{const ts=preserveTime&&C.isPoint(ev.coordinates[id])?ev.coordinates[id].video_timestamp_ms:pointTimestamp(id);const conf=ev.coordinates[id]?.confidence??'ESTIMATED';ev.coordinates[id]=C.point(x,y,pitch,ts,ev.reverse,conf);setEventTime(ev,id,ts);});}
async function chooseFile(file){
 if(!currentSession())return notify('先に試合セッションを作成してください。',true);
 if(!file||!(/\.mp4$/i.test(file.name)||file.type==='video/mp4'))return notify('MP4形式のファイルを選んでください。',true);

 // Fingerprint only bounded slices; never read a long match file into memory.
 const sample=new Uint8Array(await file.slice(0,65536).arrayBuffer()),tail=new Uint8Array(await file.slice(Math.max(0,file.size-65536)).arrayBuffer());
 const combined=new Uint8Array(sample.length+tail.length);combined.set(sample);combined.set(tail,sample.length);
 let hash;if(globalThis.crypto?.subtle){hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',combined)),x=>x.toString(16).padStart(2,'0')).join('');}else{notify('HTTPSまたはlocalhostから開いてください。',true);return;}
 const fingerprint=`${file.size}:${hash}`;
 let meta=state.videos.find(v=>v.file_fingerprint===fingerprint&&v.session_id===state.active_session_id);
 if(e().video_id&&meta?.video_id!==e().video_id&&hasDraftContent()){notify('このMP4は下書きの映像と一致しません。先に下書きを保存して新しいシーンを作成してください。',true);return;}
 if(!meta){meta={video_id:C.uid(),session_id:state.active_session_id,file_name:file.name,file_fingerprint:fingerprint,file_size:file.size,last_modified:file.lastModified,match_id:e().context.match_id,duration_ms:null,frame_rate_metadata:null,resolution:null};state.videos.push(meta);}
 if(objectURL)URL.revokeObjectURL(objectURL);activeVideo=meta;objectURL=URL.createObjectURL(file);latestVideoTime=0;ready=false;video.src=objectURL;video.load();$('#videoEmpty').hidden=true;$('#videoError').hidden=true;$('#videoName').textContent=`${file.name} · ${(file.size/1024/1024).toFixed(1)} MB · 端末内`;
 if(!e().video_id||!hasDraftContent())e().video_id=meta.video_id;
 dirty();renderAll();
}
video.addEventListener('loadedmetadata',()=>{if(!activeVideo||!objectURL)return;activeVideo.duration_ms=Math.round(video.duration*1000);activeVideo.resolution={width:video.videoWidth,height:video.videoHeight};ready=true;video.playbackRate=Number($('#speed').value);if(e().video_id===activeVideo.video_id&&Number.isFinite(e().scene_start_ms))seek(e().scene_start_ms);dirty();renderTimeline();});
video.addEventListener('error',()=>{if(!objectURL)return;ready=false;$('#videoError').hidden=false;$('#videoError').textContent='このMP4を再生できません。ブラウザ非対応のコーデック、破損、ファイルへのアクセスを確認してください。H.264映像＋AAC音声のMP4をお試しください。';});
video.addEventListener('seeked',()=>{latestVideoTime=video.currentTime;updateClock();});
video.addEventListener('timeupdate',()=>{latestVideoTime=video.currentTime;updateClock();});
video.addEventListener('play',()=>{$('#playButton').textContent='停止';if(video.requestVideoFrameCallback)frameHandle=video.requestVideoFrameCallback(trackFrame);});
video.addEventListener('pause',()=>{$('#playButton').textContent='再生';if(frameHandle!==null&&video.cancelVideoFrameCallback)video.cancelVideoFrameCallback(frameHandle);});
function trackFrame(_,metadata){latestVideoTime=metadata.mediaTime;updateClock();if(!video.paused)frameHandle=video.requestVideoFrameCallback(trackFrame);}
function updateClock(){$('#videoTime').textContent=time(now());if($('#loopScene').checked&&e().video_id===activeVideo?.video_id&&Number.isFinite(e().scene_start_ms)&&Number.isFinite(e().scene_end_ms)&&!video.paused&&video.currentTime*1000>=e().scene_end_ms)video.currentTime=e().scene_start_ms/1000;}
function togglePlay(){if(!ready)return notify('再生できるMP4を選択してください。',true);if(video.paused)video.play().catch(err=>notify('再生を開始できません：'+err.message,true));else video.pause();}
function checkVideo(){if(!ready||e().video_id!==activeVideo?.video_id){notify('このシーンに対応するMP4を選び直してください。',true);return false;}return true;}
function tag(which){if(!checkVideo())return;mutation(ev=>{ev[which==='start'?'scene_start_ms':'scene_end_ms']=now();});tagging=which==='start';renderTimeline();}
function renderTimeline(){const meta=state.videos.find(v=>v.video_id===e().video_id),duration=meta?.duration_ms??0;$('#sceneRange').textContent=`${time(e().scene_start_ms)} – ${time(e().scene_end_ms)}`;$('#timeline').innerHTML=duration?state.events.filter(x=>x.context.session_id===state.active_session_id&&x.video_id===e().video_id&&Number.isFinite(x.scene_start_ms)).map(x=>`<button class="${x.coding_status==='DRAFT'?'draft':''}" data-open="${esc(x.event_id)}" title="${esc(x.context.player_name)} ${time(x.scene_start_ms)}" style="left:${x.scene_start_ms/duration*100}%;width:${Math.max(.5,((x.scene_end_ms??x.scene_start_ms+1000)-x.scene_start_ms)/duration*100)}%"></button>`).join(''):'';}
function renderCoding(){
 if(!currentSession())return;renderIdentity();normalize();if(stepKey==='P3'&&e().contact_status==='CONTACT')stepKey=C.isSupplyEvent(e())&&e().supply_end_type==='GK_TOUCH'?'P6':'P4';const a=currentSteps();if(!a.some(s=>s.key===stepKey))stepKey=a[0].key;const s=currentStep(),i=a.findIndex(x=>x.key===s.key);
 $('#progressBar').style.width=`${(i+1)/a.length*100}%`;
 $('#stepTabs').innerHTML=a.map((t,j)=>`<button data-step="${t.key}" class="${j===i?'current':hasValue(t)?'done':''}" title="${esc(t.label)}" aria-label="${j+1} ${esc(t.label)}" ${j===i?'aria-current="step"':''}>${j+1}</button>`).join('');
 const conf=s.type==='category'?e().confidence[s.key]??'CLEAR':s.type==='coordinate'?e().coordinates[s.key]?.confidence??'ESTIMATED':null;
 const header=`<span class="step-label">STEP ${String(i+1).padStart(2,'0')} / ${a.length}</span><div class="step-header"><h3>${esc(s.label)}</h3>${conf?`<select id="confidence" class="confidence-select" aria-label="この項目の判定確信度">${Object.entries(C.CONFIDENCE).map(([k,v])=>`<option value="${k}" ${k===conf?'selected':''}>${v}</option>`).join('')}</select>`:''}</div>`;
 let html='';
 if(s.type==='scene')html=sceneForm();
 if(s.type==='category')html=`<div class="options">${codingOptions(s.key).map(([k,v],j)=>`<button data-option="${k}" class="${e()[s.key]===k?'selected':''}"><span class="option-number">${j+1}</span>${v}</button>`).join('')}</div>${categoryNote(s.key)}`;
 if(s.type==='coordinate')html=coordinateForm(s.key);
 if(s.type==='observation')html=observationForm();
 if(s.type==='plays')html=playForm(e());
 if(s.type==='review')html=(!C.inScope(e())?'<div class="error-box">この供給は対象外または進入判定が保留のため、分析集計には含めません。</div>':'')+reviewForm();
 $('#codingBody').innerHTML=header+html;
 $('#backStep').disabled=i===0;$('#nextStep').textContent=s.type==='review'?'イベントを保存':'確定して次へ';
 $('#confidence')?.addEventListener('change',ev=>mutation(x=>{if(s.type==='category')x.confidence[s.key]=ev.target.value;else if(x.coordinates[s.key])x.coordinates[s.key].confidence=ev.target.value;}));
 bindStep(s);renderPitch();renderTimeline();renderEditActions();
}
function hasValue(s){return s.type==='category'?!!e()[s.key]:s.type==='coordinate'?!!e().coordinates[s.key]:s.key==='scene'?Number.isFinite(e().scene_end_ms):false;}
function inputField(title,key,value,type='text',extra=''){return `<label>${title}<input data-field="${key}" type="${type}" value="${esc(value)}" ${extra}></label>`;}
function sceneForm(){const c=e().context;return `<p class="field-note">${esc(c.category||'カテゴリー未設定')} / ${esc(c.match_name)} / ${esc(c.match_date)}<br>担当GK：<strong>${esc(c.player_name||'上の選択欄からGKを選んでください')}</strong>。試合情報はセッションから引き継ぎます。</p><div class="form-grid">${inputField('映像0秒時の試合時計（分）','context.clock_minutes',c.match_clock_offset_ms/60000,'number','step="0.1"')}<label class="wide check-field"><input data-field="reverse" type="checkbox" ${e().reverse?'checked':''}> 会場座標で自陣ゴールが右：保存時に180°反転</label>${inputField('シーン開始（秒）','scene_start_ms',Number.isFinite(e().scene_start_ms)?e().scene_start_ms/1000:'','number','step="0.001" min="0"')}${inputField('シーン終了（秒）','scene_end_ms',Number.isFinite(e().scene_end_ms)?e().scene_end_ms/1000:'','number','step="0.001" min="0"')}</div><p class="field-note" style="margin-top:14px">登録GK：${currentSession().roster_ids.map(id=>esc(state.players.find(p=>p.player_id===id)?.player_name??'')).join(' / ')}</p>`;}

const finalNotes={
 delivery_height:'P1からP6までの元の供給で、最も高い点を立位相当の肩・膝で判定。跳躍や屈曲で基準を動かさない。',
 trajectory_modified:'偶発的に当たり、元の供給のまま明確に軌道が変わった場合。独立したクリア・パス・シュートは到達事象。',
 supply_end_type:'最初の独立したプレー接触、アウト、ゴール、プレー停止を選択。落下や静止、偶発的な当たりは含めない。',
 supply_scope:'供給位置側のラインを元の供給が内側へ越えたかを映像で確認。独立したプレー後に初めて越えた場合は元の供給を除外。',
 delivery_trajectory:'自陣ゴールに向かって曲がる球はインスイング、離れる方向に曲がる球はアウトスイング。',
 gk_participation:'元の供給に対する明確な接触動作を試行とします。位置調整や、相手の独立したシュートへのセーブは含めません。',
 pressure_status:'物理的干渉や競り合いを記録。近くにいるだけでは競合としません。',
};
function categoryNote(k){if(C.isFinalEvent(e())&&finalNotes[k])return '<p class="field-note">'+finalNotes[k]+'</p>';const messages={supply_scope:'内側の帯はペナルティーエリアと同じ幅（40.32m）をハーフコート全体へ延長した領域です。図のサイドレーン境界を越える前のブロックは別集計です。',supply_end_type:'最初の選手接触またはラインを越えた出来事を選択します。地面に落ちただけでは到達確定にしません。',destination_type:'GK接触後、次の選手接触またはアウト・ゴールを選択します。',gk_action:'動作の種類を記録します。キャッチ動作は、保持成立を意味しません。',delivery_height:'実測高度ではなく、目視の暫定分類です。',shot_conceded:'介入から原則5秒以内。守備側保持・ゴール・アウト等で観測を終了します。',goal_conceded:'失点の有無を記録します。介入が失点原因であるとは断定しません。',pressure_status:'映像から観測できる競合・物理的干渉だけを記録します。'};return messages[k]?`<p class="field-note" style="margin-top:14px">${messages[k]}</p>`:'';}
function coordinateForm(id){const p=e().coordinates[id],pitch=e().context.pitch,t=C.times(e()),ts=id==='P1'||id==='P2'?t.delivery:id==='P3'||id==='P4'?t.intervention:id==='P6'?t.supply_end:t.destination;
 return `<p class="field-note">${id==='P6'&&C.isFinalEvent(e())?'元の供給への最初の明確なプレー接触・アウト・ゴール・プレー停止の位置。偶発接触は原則含めません。':id==='P3'&&C.isFinalEvent(e())?'腕を伸ばす、跳ぶ、足を出すなど、明確な試行動作の瞬間の身体位置。中止した場合は最後に明確な試行が確認できた瞬間。':id==='P6'?'供給後、最初の選手接触・アウト・ゴールの位置。地面への落下・バウンド・静止だけでは確定しません。映像が切れたら映像不足を選択。':id==='P2'?'供給時の両足の中間地点を指定。P1と同じ時刻で記録します。':id==='P3'?'ボールに触れなかった試行時のGKの身体中心の位置。接触位置とは区別して記録します。':id==='P4'?'GKがボールに触れた位置の地面への投影。最初の到達がGKの接触の場合はP6から自動で引き継ぎます。':id==='P5'?'次の選手の接触・アウト・ゴールの位置。地面へのバウンドは到達に含めません。':'供給の瞬間へ映像を移動し、ピッチ上で位置を指定。スローインはタッチラインに自動配置します。'}</p>
${p?`<div class="point-readout">${C.isPoint(p)?`正規化後：X ${fmt(p.x_m,2)} m / Y ${fmt(p.y_m,2)} m<br>映像 ${time(p.video_timestamp_ms)}`:`座標：${C.MISSING[p.missing_reason]}`}</div>`:''}
<div class="coordinate-fields"><label class="field">会場X（m）<input id="pointX" type="number" min="0" max="${pitch.length}" step="0.01" value="${C.isPoint(p)?fmt(p.original_x_m??p.x_m,2):''}"></label><label class="field">会場Y（m）<input id="pointY" type="number" min="0" max="${pitch.width}" step="0.01" value="${C.isPoint(p)?fmt(p.original_y_m??p.y_m,2):''}"></label><button id="applyPoint">座標を設定</button></div>
<div class="point-actions"><button id="pointTime">現在時刻を設定</button>${C.isFinalEvent(e())?'<button id="pointUnknownTime">時刻不明</button>':''}${Number.isFinite(ts)?`<button data-jump="${ts}">${time(ts)} を表示</button>`:''}<button data-missing="UNKNOWN">判別不能</button><button data-missing="VIDEO_UNAVAILABLE">映像不足</button></div><p class="field-note" style="margin-top:12px">${C.isFinalEvent(e())?'位置と時刻は別々に記録します。判別できない値は不明にできます。':'座標が不明でも、供給・最初の到達・介入の該当時刻を設定してください。'}</p>`;}
function observationForm(){const base=C.observationStart(e());return `<p class="field-note">${C.hasAttempt(e())?'介入':'供給の最初の到達'} ${time(base)} から原則5秒。守備側の保持・ゴール・アウト等の時点で早期終了します。映像不足は前の項目で指定してください。</p><div class="form-grid">${inputField('観測終了（映像秒）','observation_end_ms',Number.isFinite(e().observation_end_ms)?e().observation_end_ms/1000:'','number','step="0.001" min="0"')}</div><div class="point-actions" style="margin-top:15px"><button id="observationNow">現在の時刻</button><button id="observationFive" ${Number.isFinite(base)?'':'disabled'}>基準時刻の5秒後</button></div><label class="field" style="margin-top:15px">メモ<textarea data-field="notes" class="notes-field">${esc(e().notes??'')}</textarea></label>`;}
function reviewForm(){const issues=issuesFor(e()),t=C.times(e());return `${issues.length?`<div class="error-box"><strong>保存前に確認してください</strong><ul>${issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:'<div class="success-box">入力の整合性を確認できました。イベントを保存できます。</div>'}<div class="review-grid"><div class="review-row"><small>試合 / GK</small><button data-step="scene">${esc(e().context.category||'未設定')} / ${esc(e().context.match_name)} / ${esc(e().context.player_name)}</button></div><div class="review-row"><small>シーン / 供給時刻</small><span>${time(e().scene_start_ms)}–${time(e().scene_end_ms)} / ${time(t.delivery)}</span></div>${(C.isNextEvent(e())||C.isFinalEvent(e())&&C.inScope(e()))?`<div class="review-row"><small>次のプレー</small><button data-step="plays">${esc(Plays.OUTCOMES[Plays.primaryOutcome(e()).key])} / ${e().plays?.length??0}件${C.isFinalEvent(e())?' / '+esc(C.label('attack_status',e().attack_status)):''}</button></div>`:''}${currentSteps().filter(s=>s.type==='category'||s.type==='coordinate').map(s=>`<div class="review-row"><small>${s.label}</small><button data-step="${s.key}">${s.type==='category'?esc(C.optionsFor(e(),s.key)[e()[s.key]]??'未入力'):C.isPoint(e().coordinates[s.key])?`X ${fmt(e().coordinates[s.key].x_m,2)} / Y ${fmt(e().coordinates[s.key].y_m,2)} / ${time(e().coordinates[s.key].video_timestamp_ms)}`:C.MISSING[e().coordinates[s.key]?.missing_reason]??'未入力'}</button></div>`).join('')}</div><p class="field-note" style="margin-top:15px">直近の修正履歴：${state.revisions.filter(r=>r.event_id===e().event_id).length}件。下書きは分析に含まれません。</p>${C.isFinalEvent(e())?`<label class="field">備考<textarea data-field="notes">${esc(e().notes??'')}</textarea></label>`:''}`;}
function bindStep(s){
 if(s.type==='plays')bindPlays({root:$('#codingBody'),event:e(),mutate:mutation,now,checkVideo});
 $$('[data-field]').forEach(el=>el.addEventListener(el.matches('select,[type=checkbox]')||el.dataset.field.startsWith('pitch.')?'change':'input',async()=>{const k=el.dataset.field;let value=el.type==='checkbox'?el.checked:el.type==='number'?(el.value===''?null:Number(el.value)):el.value;
  if(k.startsWith('pitch.')){if(!Number.isFinite(value)||value<(k==='pitch.width'?40.32:33)||value>(k==='pitch.width'?120:150)){notify('ピッチ寸法が範囲外です。',true);renderCoding();return;}if(Object.values(e().coordinates).some(C.isPoint)&&!await confirmAction('ピッチ寸法を変更','入力済みの座標をクリアして寸法を変更します。イベントの映像時刻は保持します。')){renderCoding();return;}}
  mutation(ev=>{if(k.startsWith('context.')){const key=k.slice(8);if(key==='clock_minutes')ev.context.match_clock_offset_ms=(value??0)*60000;else ev.context[key]=value;state.context=C.clone(ev.context);}
   else if(k.startsWith('pitch.')){ev.context.pitch[k.slice(6)]=value;ev.coordinates={};state.context=C.clone(ev.context);}
   else if(k==='reverse'){ev.reverse=value;for(const [id,p]of Object.entries(ev.coordinates))if(C.isPoint(p))ev.coordinates[id]=C.point(p.original_x_m??p.x_m,p.original_y_m??p.y_m,ev.context.pitch,p.video_timestamp_ms,value,p.confidence);}
   else if(k.endsWith('_ms'))ev[k]=value===null?null:Math.round(value*1000);else ev[k]=value;
  },{paint:false});renderPitch();renderTimeline();
 }));
 if(s.type==='category')$$('[data-option]').forEach(b=>b.onclick=()=>chooseOption(b.dataset.option));
 if(s.type==='coordinate'){
  $('#applyPoint').onclick=()=>{const x=$('#pointX').value,y=$('#pointY').value;if(x===''||y===''||!Number.isFinite(+x)||!Number.isFinite(+y)||+x<0||+x>e().context.pitch.length||+y<0||+y>e().context.pitch.width)return notify('ピッチ内の数値を入力してください。',true);if(checkVideo())setPoint(s.key,+x,+y);};
  $('#pointUnknownTime')?.addEventListener('click',()=>mutation(ev=>setEventTime(ev,s.key,null)));
  $('#pointTime').onclick=()=>{if(checkVideo())mutation(ev=>setEventTime(ev,s.key,now()));};
  $$('[data-missing]').forEach(b=>b.onclick=()=>{mutation(ev=>{ev.coordinates[s.key]=C.missing(b.dataset.missing);if(!C.isFinalEvent(ev)&&checkVideo())setEventTime(ev,s.key,pointTimestamp(s.key));});});
 }
 $('#observationNow')?.addEventListener('click',()=>{if(checkVideo())mutation(ev=>ev.observation_end_ms=now());});
 $('#observationFive')?.addEventListener('click',()=>mutation(ev=>ev.observation_end_ms=C.observationStart(ev)+5000));
}
function codingOptions(key){
 const entries=Object.entries(C.optionsFor(e(),key));
 return C.isFinalEvent(e())&&key==='contact_status'&&e().supply_end_type==='GK_TOUCH'
  ? entries.filter(([value])=>value==='CONTACT') : entries;
}
function chooseOption(value){const s=currentStep();if(s.type!=='category'||!codingOptions(s.key).some(([key])=>key===value))return;const oldType=e()[s.key];mutation(ev=>{ev[s.key]=value;ev.confidence[s.key]??='CLEAR';if(s.key==='gk_action'&&oldType!==value)delete ev.catch_completion;});if($('#autoNext').checked)next();}

function renderPitch(){const pitch=e().context.pitch,s=currentStep(),span=$('#pitchZoom').value==='third'?Math.min(25,pitch.length/2):pitch.length/2,minX=e().reverse?pitch.length-span:0,maxX=e().reverse?pitch.length:span;
 const points=Object.entries(e().coordinates).filter(([id,p])=>C.isPoint(p)&&!(id==='P3'&&e().contact_status==='CONTACT')&&!(id==='P4'&&C.isSupplyEvent(e())&&e().supply_end_type==='GK_TOUCH'));
 const xy=p=>[p.original_x_m??(e().reverse?pitch.length-p.x_m:p.x_m),p.original_y_m??(e().reverse?pitch.width-p.y_m:p.y_m)];
 let curve=null,overlay='';for(const {from,to,kind}of codingConnections(e())){const [x1,y1]=xy(e().coordinates[from]),[x2,y2]=xy(e().coordinates[to]);if(kind==='delivery'){const a={x:x1,y:y1},b={x:x2,y:y2};curve={a,b,...deliveryCurve(a,b,e().delivery_curve_bend)};overlay+=`<path data-connection="delivery" d="${curve.d}" fill="none" stroke="#222" stroke-width=".2" marker-end="url(#vectorHead)"/><g data-curve-handle="true" tabindex="0" role="slider" aria-label="軌道の曲がり調整" aria-valuemin="-50" aria-valuemax="50" aria-valuenow="${Math.round(curveBend(e().delivery_curve_bend)*100)}" style="cursor:grab"><circle cx="${curve.handle.x}" cy="${curve.handle.y}" r="1.5" fill="transparent" pointer-events="all"/><circle data-curve-dot="true" cx="${curve.handle.x}" cy="${curve.handle.y}" r=".45" fill="white" stroke="#555" stroke-width=".15" pointer-events="none"/></g>`;continue;}overlay+=`<line data-connection="${kind}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${kind==='delivery'?'#111':'#666'}" stroke-width=".2" opacity=".85" ${kind==='displacement'?'stroke-dasharray=".7 .7"':'marker-end="url(#vectorHead)"'}/>`;}
 overlay+=points.map(([id,p])=>{const [x,y]=xy(p);return `<g data-point="${id}" tabindex="0" role="button" aria-label="${C.POINTS[id]} ${fmt(x,2)} ${fmt(y,2)}" style="cursor:grab"><circle data-hit="true" cx="${x}" cy="${y}" r="${MARKERS.hit}" fill="transparent" pointer-events="all"/><circle data-position-marker="true" cx="${x}" cy="${y}" r="${s.key===id?MARKERS.active:MARKERS.coding}" fill="${C.COLORS[id]}" stroke="${C.COLORS[id]}" stroke-width=".1" pointer-events="none"/><text transform="rotate(${e().reverse?90:-90} ${x} ${y})" x="${x+1}" y="${y-.8}" font-size="1.9" font-family="system-ui,sans-serif" fill="${C.COLORS[id]}" pointer-events="none">${id}</text></g>`;}).join('');
 $('#pitchContainer').innerHTML=pitchMarkup(pitch,{minX,maxX,lanes:$('#sideLanes').checked,title:e().reverse?'自陣ゴール：上（会場座標を180°正規化）':'自陣ゴール：上',overlay});
 $('#pitchContainer svg').classList.toggle('active-point',s.type==='coordinate');
 $('#pointLegend').innerHTML=Object.entries(C.POINTS).filter(([id])=>id!=='P3'||e().contact_status!=='CONTACT').map(([id,name])=>`<button class="point-chip ${s.key===id?'active':''}" data-point-step="${id}"><i class="point-dot" style="background:${C.COLORS[id]}"></i>${id} ${id==='P6'&&e().supply_end_type==='GK_TOUCH'?'最初の到達・GK介入位置':name}${C.isPoint(e().coordinates[id])?' ✓':''}</button>`).join('');
 $('#pitchTrajectory').textContent=`ボールの軌道：${C.label('delivery_trajectory',e().delivery_trajectory)}${C.isPoint(e().coordinates.P1)&&C.isPoint(e().coordinates[C.isSupplyEvent(e())?'P6':'P4'])?' · 線：供給→最初の到達（手動推定）':''}`;
 $('#curveControls').hidden=!curve;$('#curveBend').value=String(Math.round(curveBend(e().delivery_curve_bend)*100));$('#curveValue').textContent=`${Math.round(curveBend(e().delivery_curve_bend)*100)}%`;
 $('#pitchHint').textContent=s.type==='coordinate'?`${s.key} ${s.label}を指定。他の点と同じ位置にも記録できます。点の選択は下の凡例から行います。`:'マーカーをドラッグして位置修正・ダブルクリックで映像へ';
 const svg=$('#pitchContainer svg');let drag=null;
 const svgXY=ev=>{const p=svg.createSVGPoint();p.x=ev.clientX;p.y=ev.clientY;return p.matrixTransform(svg.querySelector('[data-pitch-plane]').getScreenCTM().inverse());};
 svg.addEventListener('pointerdown',ev=>{const p=svgXY(ev),id=ev.target.closest('[data-point]')?.dataset.point;if(s.type!=='coordinate'&&curve&&ev.target.closest('[data-curve-handle]')){ev.preventDefault();drag={curve:true,bend:curveBend(e().delivery_curve_bend)};svg.setPointerCapture(ev.pointerId);return;}if(id&&(s.type!=='coordinate'||s.key===id)){ev.preventDefault();drag={id,start:p,last:p,moved:false};svg.setPointerCapture(ev.pointerId);}});
 svg.addEventListener('pointermove',ev=>{if(!drag)return;const p=svgXY(ev);if(drag.curve){drag.bend=bendAt(curve.a,curve.b,p);const preview=deliveryCurve(curve.a,curve.b,drag.bend);svg.querySelector('[data-connection="delivery"]').setAttribute('d',preview.d);svg.querySelectorAll('[data-curve-handle] circle').forEach(c=>{c.setAttribute('cx',preview.handle.x);c.setAttribute('cy',preview.handle.y);});$('#curveBend').value=String(Math.round(drag.bend*100));$('#curveValue').textContent=`${Math.round(drag.bend*100)}%`;return;}drag.last=p;if(Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>.2)drag.moved=true;const marker=svg.querySelector(`[data-point="${drag.id}"]`);marker.setAttribute('transform',`translate(${p.x-drag.start.x} ${p.y-drag.start.y})`);});
 svg.addEventListener('pointerup',ev=>{if(drag){const d=drag;drag=null;if(d.curve){mutation(ev=>ev.delivery_curve_bend=d.bend);return;}if(d.moved){if(checkVideo())setPoint(d.id,d.last.x,d.last.y,true);else renderPitch();}else if(s.type==='coordinate'){if(checkVideo())setPoint(s.key,d.start.x,d.start.y);}else setStep(d.id);return;}if(s.type!=='coordinate')return;const p=svgXY(ev);if(p.x<minX||p.x>maxX||p.y<0||p.y>pitch.width)return;if(checkVideo())setPoint(s.key,p.x,p.y);});
 svg.addEventListener('pointercancel',()=>{drag=null;renderPitch();});
 svg.addEventListener('dblclick',ev=>{if(s.type==='coordinate')return;const id=ev.target.closest('[data-point]')?.dataset.point;if(id&&C.isPoint(e().coordinates[id]))seek(e().coordinates[id].video_timestamp_ms);});
 svg.addEventListener('keydown',ev=>{if(ev.target.closest('[data-curve-handle]')&&['ArrowLeft','ArrowRight','Home'].includes(ev.key)){ev.preventDefault();mutation(event=>event.delivery_curve_bend=ev.key==='Home'?0:curveBend(curveBend(event.delivery_curve_bend)+(ev.key==='ArrowRight'?.01:-.01)));return;}const id=ev.target.closest('[data-point]')?.dataset.point;if(id&&ev.key==='Enter'){ev.preventDefault();seek(e().coordinates[id].video_timestamp_ms);setStep(id);}});
}
async function saveAsDraft(){if(!currentSession())return notify('先に試合セッションを作成してください。',true);e().coding_status='DRAFT';await upsert('DRAFT');renderAll();notify('下書きを保存しました。');}
function unchangedSavedEvent(saved, current){
 return saved&&JSON.stringify(C.normalize(saved))===JSON.stringify({...C.normalize(current),updated_at:saved.updated_at});
}
async function upsert(status){
 normalize();
 const item=C.clone(e());
 item.coding_status=status;
 const i=state.events.findIndex(event=>event.event_id===item.event_id);
 const before=i>=0?C.clone(state.events[i]):null;
 // Opening and leaving a saved scene must not change its audit history.
 if(unchangedSavedEvent(before,item))return persist();
 item.updated_at=iso();
 if(i>=0)state.events[i]=item;else state.events.push(item);
 state.revisions.push({revision_id:C.uid(),event_id:item.event_id,action:before?'UPDATE':'CREATE',annotator_id:item.context.annotator_id,changed_at:iso(),before,after:C.clone(item),codebook_version:item.codebook_version});
 state.draft=C.clone(item);state.context=C.clone(item.context);return persist();
}
async function completeEvent(){normalize();const issues=issuesFor(e());if(issues.length){notify(issues[0],true);setStep('review');return;}if(await upsert('COMPLETE')){notify('イベントを保存しました。分析に反映しています。');renderAll();} }
async function preserveDraft(){
 if(!hasDraftContent()||unchangedSavedEvent(state.events.find(item=>item.event_id===e().event_id),e()))return persist();
 return upsert(e().coding_status==='COMPLETE'&&issuesFor(e()).length===0?'COMPLETE':'DRAFT');
}
async function openEvent(id){const found=state.events.find(x=>x.event_id===id);if(!found)return;await activateSession(found.context.session_id,found);if(activeVideo?.video_id===found.video_id)seek(found.scene_start_ms);else notify(`映像を再リンクしてください：${state.videos.find(v=>v.video_id===found.video_id)?.file_name??'元のMP4'}`);}
function hasDraftContent(){return !!e()&&(Number.isFinite(e().scene_start_ms)||Object.keys(e().coordinates).length||e().delivery_type);}
async function startNew(){const session=currentSession();if(!session)return notify('先に試合セッションを作成してください。',true);if(!await preserveDraft())return;const previous=e();state.draft=S.makeSessionDraft(session,state.players,activeVideo,previous.context.goalkeeper_id||null);state.draft.reverse=previous.reverse;state.draft.context.match_clock_offset_ms=previous.context.match_clock_offset_ms??0;state.context=C.clone(e().context);stepKey='scene';undo=[];redo=[];tagging=false;dirty();renderAll();}

async function deleteEvent(id){const item=state.events.find(x=>x.event_id===id);if(!item)return;if(!await confirmAction('シーンを削除',`${item.context.player_name} / ${time(item.scene_start_ms)} のシーンを削除します。「削除したシーン」から復元できます。`))return;const previous=C.clone(state),previousStep=stepKey;S.removeEvent(state,id,revisionMeta());if(e().event_id===id){state.draft=S.makeSessionDraft(currentSession(),state.players,activeVideo,e().context.goalkeeper_id);stepKey='scene';undo=[];redo=[];tagging=false;}if(!await persist()){state=previous;stepKey=previousStep;renderAll();return;}renderAll();notify('シーンを削除しました。「削除したシーン」から復元できます。');}
async function deleteCurrent(){if(state.events.some(x=>x.event_id===e().event_id))return deleteEvent(e().event_id);if(!hasDraftContent())return notify('削除する入力はありません。');if(!await confirmAction('入力中のシーンを削除','入力をクリアして最初からやり直します。「元に戻す」で取り消せます。'))return;captureUndo();const keeper=e().context.goalkeeper_id;state.draft=S.makeSessionDraft(currentSession(),state.players,activeVideo,keeper);stepKey='scene';tagging=false;dirty();renderAll();notify('入力をクリアしました。「元に戻す」で取り消せます。');}
function renderDeleted(){const a=S.deletedEvents(state);$('#deletedList').innerHTML=a.length?a.map(r=>`<div class="deleted-item"><div><strong>${esc(r.before.context.player_name)} / ${esc(r.before.context.match_name)}</strong><small>${time(r.before.scene_start_ms)} · ${esc(r.before.context.match_date)}</small></div><button data-restore="${esc(r.event_id)}" class="small">復元</button></div>`).join(''):'<p class="fineprint">削除したシーンはありません。</p>';}
async function restoreDeleted(id){const previous=C.clone(state),item=S.restoreEvent(state,id,revisionMeta());if(!item)return;const issues=issuesFor(item);if(issues.length)item.coding_status='DRAFT';state.revisions.at(-1).after=C.clone(item);if(!await persist()){state=previous;renderAll();return;}renderAll();renderDeleted();notify(issues.length?'シーンを下書きとして復元しました。試合情報・入力内容を確認して保存してください。':'シーンを復元しました。');}

function renderRecent(){const a=state.events.filter(x=>x.context.session_id===state.active_session_id).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,8);$('#recentList').innerHTML=a.length?a.map((x,i)=>`<div class="recent-item"><span class="event-number">${String(state.events.indexOf(x)+1).padStart(2,'0')}</span><div class="details"><strong>${esc(x.context.player_name||'GK未設定')} / ${C.hasAttempt(x)?esc(C.label('gk_action',x.gk_action)):esc(C.label('gk_participation',x.gk_participation))}</strong><small>${time(x.scene_start_ms)} · ${esc(x.context.match_name||'試合未設定')}</small></div><span class="badge ${x.coding_status==='DRAFT'?'draft':''}">${!C.inScope(x)?'対象外・判定保留':x.coding_status==='COMPLETE'?'完了':'下書き'}</span><button data-open="${esc(x.event_id)}" class="small">開く</button><button data-delete="${esc(x.event_id)}" class="small danger">削除</button></div>`).join(''):'<div class="empty">まだイベントはありません。<br>映像を読み込み、最初のシーンをマークしましょう。</div>';$('#eventCount').textContent=state.events.length;}
function switchView(name){view=name;for(const v of ['sessions','studio','database','analytics'])$(`#${v}View`).hidden=v!==name;$$('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===name);b.setAttribute('aria-pressed',String(b.dataset.view===name));});$('#pageTitle').textContent={sessions:'Match Sessions',studio:'Coding Studio',database:'Event Database',analytics:'Analytics'}[name];if(name==='sessions')renderSessions();if(name==='studio')renderAll();if(name==='database')renderDatabase();if(name==='analytics')renderAnalytics();}
function uniqueContext(key,name){const map=new Map();for(const x of state.events)map.set(x.context[key],x.context[name]);if(key==='goalkeeper_id'){map.clear();for(const p of state.players)if(canonicalPlayerId(state,p.player_id)===p.player_id)map.set(p.player_id,p.player_name);}if(key==='match_id')for(const s of state.sessions)map.set(s.match_id,s.match_name);return [...map.entries()];}
function selectFilter(key,title,options,f){return `<label>${title}<select data-filter="${key}"><option value="">すべて</option>${options.map(([k,v])=>`<option value="${esc(k)}" ${f[key]===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;}
function versionOptions(){return [[C.FINAL_VERSION,'最初の有効な到達・最大2プレー'],['0.3','旧：最初の接触・追加プレー任意'],['0.2','旧：供給を含む5秒方式'],['0.1','旧：介入場面のみ・5秒方式']];}
const ALL_RECORDS_LABEL='全記録（定義横断）';
let lastDetailDefinition=null;
function renderFilters(where,f,isAnalysis){
 const compatible=C.compatibleFilters(f);
 for(const key of Object.keys(f))if(!Object.hasOwn(compatible,key))delete f[key];
 const options=key=>Object.entries(C.BOOK[key].options);$(where).innerHTML=(isAnalysis?`<label>記録定義<select data-filter="codebook_version">${[['',ALL_RECORDS_LABEL],...versionOptions()].map(([key,name])=>`<option value="${key}" ${f.codebook_version===key?'selected':''}>${name}</option>`).join('')}</select></label>`:selectFilter('codebook_version','記録定義',versionOptions(),f))+selectFilter('category','カテゴリー',S.CATEGORIES.map(c=>[c,c]),f)+selectFilter('gk_participation','GK介入',Object.entries(C.BOOK.gk_participation.options),f)+selectFilter('collection','収集定義',[['ALL_SUPPLIES','抽出候補を記録（GK非介入を含む）'],['GK_ATTEMPTS_ONLY','介入のみ収集（旧版）']],f)+(isAnalysis?`<label>GK（複数選択）<select data-filter="players" multiple size="3" aria-label="比較するGKを複数選択"><option value="" ${!f.players?.length?'selected':''}>すべて</option>${uniqueContext('goalkeeper_id','player_name').map(([id,name])=>`<option value="${esc(id)}" ${f.players?.includes(id)?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`:selectFilter('player','GK',uniqueContext('goalkeeper_id','player_name'),f))+(isAnalysis?`<label>試合（複数選択）<select data-filter="matches" multiple size="3"><option value="">すべて</option>${uniqueContext('match_id','match_name').map(([id,name])=>`<option value="${esc(id)}" ${f.matches?.includes(id)||f.match===id?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`:selectFilter('match','試合',uniqueContext('match_id','match_name'),f))+selectFilter('competition_kind','試合区分',Object.entries(S.COMPETITION_KINDS),f)+selectFilter('competition_id','大会',Object.entries(S.COMPETITIONS),f)+selectFilter('match_stage','大会内の方式',Object.entries(S.MATCH_STAGES),f)+selectFilter('outcome_definition','結果の定義',C.outcomeFilterOptions(f.codebook_version),f)+selectFilter('trajectory_modified','偶発接触による軌道変化',[...options('trajectory_modified'),['NOT_CODED','未取得']],f)+selectFilter('contact_status','接触成否',[...options('contact_status'),['NOT_APPLICABLE','該当なし'],['NOT_CODED','未取得']],f)+selectFilter('attack_status','攻撃状況',[...options('attack_status'),['NOT_CODED','未取得']],f)+selectFilter('delivery_height',f.codebook_version===C.FINAL_VERSION?'供給軌道の最高点':'高さ（記録定義を確認）',Object.entries(C.optionsFor({codebook_version:f.codebook_version},'delivery_height')),f)+selectFilter('coverage','供給の記録範囲',Object.entries(S.COVERAGE),f)+selectFilter('outcome','結果',Object.entries(Plays.OUTCOMES),f)+selectFilter('action','GK動作',options('gk_action'),f)+selectFilter('side','供給サイド',[['LEFT','左'],['RIGHT','右'],['UNKNOWN','不明']],f)+selectFilter('delivery','供給方法',options('delivery_type'),f)+selectFilter('trajectory','ボールの軌道',options('delivery_trajectory'),f)+selectFilter('pressure','競合',options('pressure_status'),f)+`<label>開始日<input data-filter="from" type="date" value="${esc(f.from??'')}"></label><label>終了日<input data-filter="to" type="date" value="${esc(f.to??'')}"></label>${isAnalysis?`<label class="filter-check"><input data-filter="excludeShots" type="checkbox" ${f.excludeShots?'checked':''}>直接シュートを除外</label><label class="filter-check"><input data-filter="airOnly" type="checkbox" ${f.airOnly?'checked':''}>グラウンダーを除外</label>`:`<label>検索<input data-filter="search" value="${esc(f.search??'')}" placeholder="選手・試合・メモ"></label>`}<span class="filter-total">${(isAnalysis?currentAnalysisEvents:C.filterEvents(projectPlayers(state,state.events),f)).length} 件${isAnalysis?' / 完了イベント':''}</span>`;
 if(isAnalysis){
  const root=$(where), original=[...root.children], primary=new Set(['codebook_version','category','players','matches','from','to']);
  if(!f.codebook_version){
   for(const key of ['outcome_definition','outcome','delivery_height','attack_status','trajectory_modified']){
    root.querySelector(`[data-filter="${key}"]`).closest('label').remove();
   }
  }
  const more=document.createElement('details');more.className='more-filters';more.open=analysisMoreOpen;
  more.innerHTML='<summary>詳細フィルター</summary><div class="filters"></div>';
  more.ontoggle=()=>{if(more.isConnected)analysisMoreOpen=more.open;};
  for(const label of original)if(label.parentElement===root&&!primary.has(label.querySelector('[data-filter]')?.dataset.filter))more.lastElementChild.append(label);
  const labels=Object.fromEntries([...root.querySelectorAll('label')].map(label=>[label.querySelector('[data-filter]').dataset.filter,label]));
  for(const key of primary)if(labels[key])root.append(labels[key]);
  const seasons=[...new Set(state.sessions.map(session=>session.season_id).filter(Boolean))].sort();
  if(seasons.length)root.insertAdjacentHTML('beforeend',selectFilter('season','シーズン',seasons.map(v=>[v,v]),f));
  root.append(more);
  root.insertAdjacentHTML('beforeend','<button data-filter-reset>リセット</button>');
  $('#filterChips').innerHTML=Object.entries(f).filter(([key,value])=>key!=='codebook_version'&&(Array.isArray(value)?value.length:!!value)).map(([key,value])=>{
   const input=root.querySelector(`[data-filter="${key}"]`), title=(input?.parentElement.textContent===undefined?null:[...input.parentElement.childNodes].filter(node=>node.nodeType===3).map(node=>node.textContent.trim()).find(Boolean))??({match:'試合',season:'シーズン'}[key]??key);
   const shown=input?.tagName==='SELECT'?[...input.options].filter(o=>Array.isArray(value)?value.includes(o.value):value===o.value).map(o=>o.textContent).join(' / '):typeof value==='boolean'?'':value;
   return `<button data-filter-clear="${esc(key)}" aria-label="${esc(title)} を解除">${esc(title)}${shown?' · '+esc(shown):''} ×</button>`;
  }).join('');
 }
 $(where).querySelectorAll('[data-filter]').forEach(el=>el.addEventListener('change',()=>{const previousVersion=f.codebook_version;if(el.dataset.filter==='matches')delete f.match;f[el.dataset.filter]=el.multiple?[...el.selectedOptions].map(o=>o.value).filter(Boolean):el.type==='checkbox'?el.checked:el.value;if(el.dataset.filter==='codebook_version'){
  const compatible=isAnalysis?analysisDefinitionFilters(f,previousVersion):C.compatibleFilters(f,previousVersion);
  for(const key of Object.keys(f))if(!Object.hasOwn(compatible,key))delete f[key];
 }
 if(isAnalysis){
  if(el.dataset.filter==='codebook_version'&&!f.codebook_version)activeAnalyticsTab='overview';
  $('#analysisPreset').value='';renderAnalytics();
 }else{dbPage=0;renderDatabase();}$(where).querySelector(`[data-filter="${el.dataset.filter}"]`)?.focus();}));}
const dbFields={
 date:['Time / Match',e=>e.context.match_date,e=>`${time(e.scene_start_ms)}<small>${esc(e.context.category||'—')} / ${esc(e.context.match_name)} · ${esc(e.context.match_date)}</small>`],
 gk:['GK',e=>e.context.player_name,e=>`${esc(e.context.player_name)}<small>${esc(e.context.goalkeeper_id)}</small>`],
 delivery:['Delivery / Action',e=>e.delivery_type,e=>`${esc(C.label('delivery_type',e.delivery_type))}<small>${esc(C.label('delivery_trajectory',e.delivery_trajectory))} / ${esc(C.hasAttempt(e)?C.label('gk_action',e.gk_action):C.label('gk_participation',e.gk_participation))}</small>`],
 contact:['Contact / Outcome',e=>e.contact_status,e=>`${esc(C.label('contact_status',e.contact_status))}<small>${esc(Plays.OUTCOMES[Plays.primaryOutcome(e).key]??'未入力')}</small>`],
 status:['Status',e=>e.coding_status,e=>!C.inScope(e)?'対象外・判定保留':e.coding_status==='COMPLETE'?'完了':'下書き'],
};
function renderDatabase(){
 renderFilters('#dbFilters',dbFilter,false);
 const a=C.filterEvents(projectPlayers(state,state.events),dbFilter), current=dbFields[dbSort], pageSize=50;
 a.sort((x,y)=>(String(current[1](x)??'').localeCompare(String(current[1](y)??''))||(x.scene_start_ms??0)-(y.scene_start_ms??0))*(dbDescending?-1:1));
 const columns=Object.keys(dbFields).filter(key=>dbColumns.has(key)), pages=Math.max(1,Math.ceil(a.length/pageSize));
 dbPage=Math.min(dbPage,pages-1);
 $('#dbColumns div').innerHTML=Object.entries(dbFields).map(([key,[name]])=>`<label><input type="checkbox" data-db-column="${key}" ${dbColumns.has(key)?'checked':''}> ${name}</label>`).join('');
 $('#dbHead').innerHTML=`<tr>${columns.map(key=>`<th scope="col" aria-sort="${key===dbSort?(dbDescending?'descending':'ascending'):'none'}"><button class="sort-button" data-db-sort="${key}">${dbFields[key][0]}${key===dbSort?(dbDescending?' ↓':' ↑'):''}</button></th>`).join('')}<th scope="col">Actions</th></tr>`;
 $('#eventTable').innerHTML=a.slice(dbPage*pageSize,(dbPage+1)*pageSize).map(e=>`<tr>${columns.map(key=>`<td>${dbFields[key][2](e)}</td>`).join('')}<td class="actions"><button data-open="${esc(e.event_id)}" class="small">映像・編集</button><button data-delete="${esc(e.event_id)}" class="small danger">削除</button></td></tr>`).join('')||`<tr><td colspan="${columns.length+1}" class="empty">対象イベントはありません。</td></tr>`;
 $('#dbCount').textContent=`${a.length} 件`;$('#dbPage').textContent=`${dbPage+1} / ${pages}`;
 $('#dbPrev').disabled=dbPage===0;$('#dbNext').disabled=dbPage>=pages-1;
}
const RATE_NAMES={supply_contact:'供給当たり介入接触率',contact:'接触成立率',secured_share:'保持成立キャッチの構成比',catch_completion:'キャッチ保持成立率',punch_share:'パンチング構成比',punch_contact:'パンチング接触率',team_possession:'旧5秒方式：CHUO保持率',shot:'旧5秒方式：シュートあり',goal:'旧5秒方式：失点あり'};
const METRIC_NAMES={starting_depth:'GK初期深度 (m)',contact_depth:'接触深度 (m)',gk_displacement:'初期→接触・試行の距離 (m)',punch_distance:'パンチング直線距離 (m)',deflection_distance:'はじく・そらす直線距離 (m)',delivery_to_intervention:'供給→介入 (s)',delivery_to_contact:'供給→接触 (s)',contact_to_destination:'接触→到達 (s)',displacement_speed:'初期→接触・試行の距離/時間 (m/s)'};
Object.assign(METRIC_NAMES,{contact_gap:'初期→ボール接触位置 (m)',failed_gap:'初期→非接触の身体位置 (m)'});
const MAPS={delivery:'供給線・到達位置',intervention:'介入位置（接触）',displacement:'初期→接触・試行',punch:'パンチング方向',heatmap:'区画別接触件数',contact:'接触・非接触'};
function analysisEvents(filters=analysisFilter){return C.filterEvents(projectPlayers(state,state.events),filters).filter(x=>x.coding_status==='COMPLETE'&&C.inScope(x)&&(!filters.season||x.context.season_id===filters.season));}
function overviewSessions(){
 const {category,match,matches,from,to,season,players,competition_kind,competition_id,match_stage,coverage}=analysisFilter;
 return state.sessions.filter(s=>(!category||s.category===category)&&(!match||s.match_id===match)
  &&(!matches?.length||matches.includes(s.match_id))&&(!from||s.match_date>=from)&&(!to||s.match_date<=to)
  &&(!season||s.season_id===season)&&(!competition_kind||s.competition_kind===competition_kind)
  &&(!competition_id||s.competition_id===competition_id)&&(!match_stage||s.match_stage===match_stage)
  &&(!coverage||(s.recording_coverage??'UNKNOWN')===coverage)
  &&(!players?.length||s.roster_ids.some(id=>players.includes(canonicalPlayerId(state,id)))));
}
function selectAnalysisDefinition(version){
 analysisFilter=analysisDefinitionFilters({...analysisFilter,codebook_version:version},analysisFilter.codebook_version);
 if(!version)activeAnalyticsTab='overview';
}

const pct=r=>r.value===null?'N/A':`${fmt(r.value*100,1)}%`;
let analysisMoreOpen=false;
function selectAnalyticsEvents(ids,label){
 if(!ids?.length){selection=null;renderSelection();return;}
 selection={ids:[...new Set(ids)],label,page:0};
 renderSelection();
}
function renderSelection(){
 const root=$('#selectionPanel');
 root.hidden=!selection;
 if(selection)root.innerHTML=selectionMarkup(selection,currentAnalysisEvents,time);
}
function setAnalyticsTab(tab,focus=false){
 if(tab===activeAnalyticsTab)return;
 const outgoing={
  overview:['overviewContent','trendChart'],
  spatial:['study-spatial','analysisMap','mapEventDetails'],
  intervention:['interventionContent','rateStats','spatialStats','study-distance'],
  technique:['techniqueContent','actionChart','study-angle'],
  outcomes:['outcomesContent','study-outcomes'],
  comparison:['comparisonContent','comparisonChart','comparison','study-conditions','study-ranking'],
 }[activeAnalyticsTab];
 for(const id of outgoing)$('#'+id).replaceChildren();
 $(`[data-explorer-slot="${activeAnalyticsTab}"]`)?.replaceChildren();
 activeAnalyticsTab=tab;
 const needsDefinition=tab!=='overview'&&!analysisFilter.codebook_version;
 if(needsDefinition){
  const visibleVersions=new Set(currentAnalysisEvents.map(e=>e.codebook_version));
  const recent=visibleVersions.has(lastDetailDefinition)?lastDetailDefinition:versionOptions().find(([v])=>visibleVersions.has(v))?.[0];
  selectAnalysisDefinition(recent??C.FINAL_VERSION);
 }
 renderAnalytics(needsDefinition);
 if(focus)$(`#tab-${tab}`).focus();
}
function renderAnalytics(refresh=true){
 analysisFilter=analysisDefinitionFilters(analysisFilter);
 const version=analysisFilter.codebook_version;
 if(version)lastDetailDefinition=version;
 else activeAnalyticsTab='overview';
 const a=refresh?analysisEvents():currentAnalysisEvents;
 currentAnalysisEvents=a;
 if(refresh){
  renderFilters('#analysisFilters',analysisFilter,true);
  const scope=filterDescription(a), coverage=Object.entries(Object.groupBy(a,x=>x.context.recording_coverage??'UNKNOWN')).map(([key,rows])=>`${S.COVERAGE[key]??key} ${rows.length}`).join(' / ');
  const unavailable=a.filter(x=>x.observation_complete==='VIDEO_UNAVAILABLE').length;
  const unclear=a.filter(x=>x.gk_participation==='UNKNOWN'||x.contact_status==='UNKNOWN').length;
  $('#activeFilterNote').textContent=`記録 n=${a.length} · ${version?'':'記録定義='+ALL_RECORDS_LABEL+' / '}${scope.filters} · 収集範囲 ${coverage||'—'} · 映像不足 ${unavailable} · 判別不能 ${unclear}`;
  if(selection){const ids=new Set(a.map(e=>e.event_id));selection.ids=selection.ids.filter(id=>ids.has(id));if(!selection.ids.length)selection=null;}
 }
 for(const b of $$('[data-analytics-tab]')){
  const on=b.dataset.analyticsTab===activeAnalyticsTab;
  b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;
  document.getElementById(b.getAttribute('aria-controls')).hidden=!on;
 }
 $('#trendChart').closest('section').hidden=!version;
 if(!version){
  const overview=$('#overviewContent');
  overview.innerHTML=allRecordOverview(a,overviewSessions(),versionOptions());
  renderSelection();
  return;
 }
 workspaces.render(activeAnalyticsTab,a,version);
 if(activeAnalyticsTab==='spatial')renderAnalysisMap(a);
 if(activeAnalyticsTab==='comparison')renderComparison(a);
 if(['overview','technique','comparison'].includes(activeAnalyticsTab))renderCharts(a);
 if(activeAnalyticsTab==='intervention'){
  const m=C.metrics(a);
  $('#rateStats').innerHTML=Object.entries(m.rates).map(([k,r])=>`<div class="rate-row"><span>${RATE_NAMES[k]}<small>分子 ${r.numerator} / 分母 ${r.denominator} · 欠損 ${r.missing}</small></span><strong>${pct(r)}</strong></div>`).join('');
 $('#spatialStats').innerHTML=`<table><thead><tr><th>指標</th><th>有効n</th><th>欠損</th><th>平均</th><th>中央値</th><th>標本SD</th><th>最小</th><th>最大</th><th>Q1</th><th>Q3</th><th>IQR</th><th>P90</th></tr></thead><tbody>${Object.entries(m.spatial).map(([k,s])=>`<tr><td>${METRIC_NAMES[k]}</td><td>${s.n}</td><td>${s.missing}</td>${['mean','median','sd','min','max','q1','q3','iqr','p90'].map(k=>`<td>${fmt(s[k],2)}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="fineprint">距離は2地点間の直線距離。変位速度は走速度ではありません。時間差が0以下の場合は算出しません。適用外は母数から除外し、対象内の欠損を表示します。</p>`;

 }
 const sections={intervention:['distance'],spatial:['spatial'],technique:['angle'],outcomes:['outcomes'],comparison:['conditions','ranking']};
 if(sections[activeAnalyticsTab])renderStudy(a,{
  sections:sections[activeAnalyticsTab],selectEvents:selectAnalyticsEvents,exportFigure:(type,node,data,meta)=>workspaces.exportFigure(type,node,data,{codebook_version:analysisFilter.codebook_version,filter_summary:filterDescription(a).filters,scope_n:a.length,...meta}),
  targets:Object.fromEntries(sections[activeAnalyticsTab].map(key=>[key,$('#study-'+key)])),
 });
 renderSelection();
}
function renderComparison(a){const by=$('#compareBy').value;const group=e=>({trajectory:e.delivery_trajectory,competition:e.context.competition||'未設定',category:e.context.category||'未設定',player:e.context.goalkeeper_id,match:e.context.match_id,period:e.period,side:C.side(e),delivery:e.delivery_type,action:e.gk_action,pressure:e.pressure_status,height:e.delivery_height,month:e.context.match_date?.slice(0,7)})[by];const groups=[...new Set(a.map(group))];
 $('#comparison').innerHTML=`<table><thead><tr><th>条件</th><th>試合n / GK n</th><th>介入n</th><th>接触率 (分子/分母・欠損)</th><th>保持成立n</th><th>平均接触深度 (有効/欠損)</th><th>供給条件</th></tr></thead><tbody>${groups.map(key=>{const ev=a.filter(e=>group(e)===key),m=C.metrics(ev),r=m.rates.contact,s=m.spatial.contact_depth;let name=key;if(by==='player')name=ev[0].context.player_name;if(by==='match')name=ev[0].context.match_name;if(by==='trajectory')name=C.label('delivery_trajectory',key);if(by==='action')name=C.label('gk_action',key);if(by==='delivery')name=C.label('delivery_type',key);if(by==='pressure')name=C.label('pressure_status',key);if(by==='height')name=C.optionsFor(ev[0],'delivery_height')[key]??key;return `<tr><td>${esc(name)}</td><td>${new Set(ev.map(e=>e.context.match_id)).size} / ${new Set(ev.map(e=>e.context.goalkeeper_id)).size}</td><td>${m.attempts}</td><td>${pct(r)} (${r.numerator}/${r.denominator}・${r.missing})</td><td>${m.catches_secured}</td><td>${fmt(s.mean)} m (${s.n}/${s.missing})</td><td>${[...new Set(ev.map(e=>C.label('delivery_type',e.delivery_type)))].map(esc).join(' / ')}</td></tr>`;}).join('')||'<tr><td colspan="7" class="empty">完了イベントを保存すると比較できます。</td></tr>'}</tbody></table>`;
}
function mapProjection(p,e,pitch){return {x:p.x_normalized*pitch.length,y:p.y_normalized*pitch.width};}
function mapDot(p,e,pitch,color,r=MARKERS.analysis){const v=mapProjection(p,e,pitch),hollow=false;const target=`data-map-event="${esc(e.event_id)}" tabindex="0" role="button" aria-label="${esc(e.context.player_name)} ${time(e.scene_start_ms)}"`;
 const symbol=mapMode==='contact'&&e.contact_status==='NO_CONTACT'?`<path data-position-marker="true" d="M${v.x} ${v.y-r*1.4}l${r*1.3} ${r*2.4}h${-r*2.6}Z" fill="${color}" stroke="${color}" stroke-width=".1" pointer-events="none"/>`:`<circle data-position-marker="true" cx="${v.x}" cy="${v.y}" r="${r}" fill="${hollow?'white':color}" stroke="#111111" stroke-width=".1" pointer-events="none"/>`;
 return `<g ${target}><circle data-hit="true" cx="${v.x}" cy="${v.y}" r="${MARKERS.hit}" fill="transparent" pointer-events="all"/>${symbol}<title>${esc(e.context.player_name)} ${time(e.scene_start_ms)} / ${esc(C.label('delivery_trajectory',e.delivery_trajectory))}</title></g>`;}
function mapLine(pa,pb,e,pitch,color='#202020'){const a=mapProjection(pa,e,pitch),b=mapProjection(pb,e,pitch),d=deliveryCurve(a,b,mapMode==='delivery'?e.delivery_curve_bend:0).d;return `<g data-map-event="${esc(e.event_id)}" tabindex="0" role="button" aria-label="${esc(e.context.player_name)} ${time(e.scene_start_ms)}"><path d="${d}" fill="none" stroke="transparent" stroke-width="2" pointer-events="stroke"/><path data-supply-vector="true" d="${d}" fill="none" stroke="${color}" stroke-width=".2" marker-end="url(#vectorHead)" pointer-events="none"/><circle data-position-marker="true" cx="${a.x}" cy="${a.y}" r="${MARKERS.secondary}" fill="${color}" pointer-events="none"/><title>${esc(e.context.player_name)} ${time(e.scene_start_ms)} / ${esc(C.label('delivery_trajectory',e.delivery_trajectory))}</title></g>`;}

function mapData(a,pitch){let overlay='',n=0;
 if(mapMode==='heatmap'){
  const cols=14,rows=11,grid=new Map();for(const e of a){const p=e.coordinates.P4;if(!C.hasAttempt(e)||e.contact_status!=='CONTACT'||!C.isPoint(p)||p.x_normalized>.5)continue;n++;const col=Math.min(cols-1,Math.floor(p.y_normalized*cols)),row=Math.min(rows-1,Math.floor(p.x_normalized*2*rows)),k=`${col},${row}`;grid.set(k,(grid.get(k)??0)+1);}const max=Math.max(1,...grid.values()),cw=pitch.width/cols,ch=(pitch.length/2)/rows,shade=$('#heatShade').checked;
  for(let col=0;col<cols;col++)for(let row=0;row<rows;row++){const value=grid.get(`${col},${row}`)??0,x=row*ch,y=col*cw,cx=x+ch/2,cy=y+cw/2;overlay+=`<rect x="${x}" y="${y}" width="${ch}" height="${cw}" fill="${value&&shade?'#444':'none'}" fill-opacity="${value&&shade?.12+.65*value/max:1}" stroke="#bbb" stroke-width=".08"><title>記録 ${value}件（供給機会・能力は表さない）</title></rect>`;if(value)overlay+=`<text transform="rotate(-90 ${cx} ${cy})" x="${cx}" y="${cy}" dominant-baseline="central" text-anchor="middle" fill="${shade&&value/max>.55?'white':'#111'}" font-size="1.7" font-family="system-ui,sans-serif">${value}</text>`;}
 }else for(const e of a){const p=e.coordinates;
  if(mapMode==='delivery'&&C.isPoint(p.P1)){overlay+=mapDot(p.P1,e,pitch,C.COLORS.P1);n++;const end=C.isSupplyEvent(e)?p.P6:p.P4;if(C.isPoint(end)){overlay+=mapLine(p.P1,end,e,pitch,'#333333');overlay+=mapDot(end,e,pitch,C.COLORS[C.isSupplyEvent(e)?'P6':'P4'],MARKERS.secondary);}}
  if(mapMode==='intervention'&&C.hasAttempt(e)&&e.contact_status==='CONTACT'&&C.isPoint(p.P4)){overlay+=mapDot(p.P4,e,pitch,C.COLORS.P4);n++;}
  if(mapMode==='displacement'&&C.hasAttempt(e)&&C.isPoint(p.P2)&&C.isPoint(C.interventionPoint(e))){const end=C.interventionPoint(e),color=e.contact_status==='CONTACT'?C.COLORS.P4:C.COLORS.P3;overlay+=mapLine(p.P2,end,e,pitch)+mapDot(p.P2,e,pitch,C.COLORS.P2)+mapDot(end,e,pitch,color);n++;}
  if(mapMode==='punch'&&e.gk_action==='PUNCH'&&e.contact_status==='CONTACT'&&C.isPoint(p.P4)&&C.isPoint(p.P5)){overlay+=mapLine(p.P4,p.P5,e,pitch)+mapDot(p.P4,e,pitch,C.COLORS.P4)+mapDot(p.P5,e,pitch,C.COLORS.P5);n++;}
  if(mapMode==='contact'&&C.hasAttempt(e)){const use=e.contact_status==='CONTACT'?p.P4:p.P3;if(C.isPoint(use)){overlay+=mapDot(use,e,pitch,e.contact_status==='CONTACT'?C.COLORS.P4:C.COLORS.P3);n++;}}
 }
 return {overlay,n};
}
function filterDescription(a){
 const players=[...new Set(a.map(e=>e.context.player_name))].join('・')||'選手未指定',dates=a.map(e=>e.context.match_date).sort();
 const names={codebook_version:'記録定義',trajectory_modified:'軌道変化',attack_status:'攻撃状況',contact_status:'接触成否',delivery_height:'高さ',category:'カテゴリー',gk_participation:'GK介入',collection:'収集定義',trajectory:'軌道',player:'GK',players:'GK',match:'試合',matches:'試合',action:'動作',side:'供給サイド',delivery:'供給',pressure:'競合',from:'開始',to:'終了',season:'シーズン',excludeShots:'直接シュート除外',airOnly:'グラウンダー除外',competition_kind:'試合区分',competition_id:'大会',match_stage:'大会内の方式',outcome_definition:'結果定義',coverage:'記録範囲',outcome:'結果'};
 const values={codebook_version:Object.fromEntries(versionOptions()),competition_kind:S.COMPETITION_KINDS,competition_id:S.COMPETITIONS,match_stage:S.MATCH_STAGES,coverage:S.COVERAGE,outcome:Plays.OUTCOMES,outcome_definition:{[C.outcomeDefinition({codebook_version:C.FINAL_VERSION})]:'最大2プレー',NEXT_PLAY_V1:'次のプレー',WINDOW_5S_V1:'旧5秒'},side:{LEFT:'GK基準 左',RIGHT:'GK基準 右',UNKNOWN:'不明'},collection:{ALL_SUPPLIES:'抽出候補（GK非介入を含む）',GK_ATTEMPTS_ONLY:'介入のみ'},players:Object.fromEntries(uniqueContext('goalkeeper_id','player_name')),matches:Object.fromEntries(uniqueContext('match_id','match_name'))};values.player=values.players;values.match=values.matches;
 for(const [k,b]of Object.entries({gk_participation:'gk_participation',trajectory:'delivery_trajectory',action:'gk_action',delivery:'delivery_type',pressure:'pressure_status'}))values[k]=C.BOOK[b].options;
 const filters=Object.entries(analysisFilter).filter(([,v])=>Array.isArray(v)?v.length:v).map(([k,v])=>`${names[k]??k}=${(Array.isArray(v)?v:[v]).map(x=>x===true?'有効':values[k]?.[x]??x).join('・')}`).join(' / ');
 return {players,period:dates.length?`${dates[0]}–${dates.at(-1)}`:'期間未指定',filters:filters||'すべて'};
}
function analysisPitch(a){const sizes=new Set(a.map(e=>`${e.context.pitch.length}x${e.context.pitch.width}`));return sizes.size===1?C.clone(a[0].context.pitch):{length:105,width:68};}
function renderAnalysisMap(a=currentAnalysisEvents){$('.map-settings').hidden=mapMode!=='heatmap';const pitch=analysisPitch(a),data=mapData(a,pitch),desc=filterDescription(a);$('#mapTabs').innerHTML=Object.entries(MAPS).map(([k,v])=>`<button data-map="${k}" class="${mapMode===k?'active':''}">${v}</button>`).join('');$('#analysisMap').innerHTML=pitchMarkup(pitch,{maxX:pitch.length/2,title:`${MAPS[mapMode]} · ${desc.players} · 有効 ${data.n} / 対象 ${a.length}`,overlay:data.overlay});$('#mapNote').textContent=`${mapMode==='heatmap'?'14×11の等面積区画。数値は接触記録の件数。空欄は記録0件で、供給なし・介入不可を意味しません。 ':''}${{delivery:'青：供給 / 紫：最初の到達（旧定義は赤：GK接触） / 曲線は映像に基づく手動推定',intervention:'赤：GKのボール接触位置。非接触の試行は「接触・非接触」で表示',displacement:'線：初期位置→接触位置（非接触時は試行時の身体位置）',punch:'線：接触位置→到達位置',heatmap:'区画内の数字：接触記録件数（濃淡は補助表示）',contact:'赤丸：接触位置 / 緑三角：非接触の身体位置 / 緑丸：接触不明'}[mapMode]}。有効 ${data.n} / 対象 ${a.length}。自陣ハーフコートを実寸比で表示。寸法が異なるイベントを混在させた場合のみ105×68mへ正規化。`;$('#mapEventDetails').innerHTML='';}
function inspectMapEvent(id){const ev=currentAnalysisEvents.find(e=>e.event_id===id);if(!ev)return;selectAnalyticsEvents([id],ev.context.player_name+' / '+time(C.times(ev).delivery??ev.scene_start_ms));const d=C.derived(ev);const gap=ev.contact_status==='CONTACT'?d.contact_gap:d.failed_gap;$('#mapEventDetails').innerHTML=`<strong>${esc(ev.context.category||'カテゴリー未設定')} / ${esc(ev.context.player_name)} / ${esc(ev.context.match_name)}</strong><br>映像 ${time(C.times(ev).delivery??ev.scene_start_ms)} / 試合時計 ${time((C.times(ev).delivery??ev.scene_start_ms)+(ev.context.match_clock_offset_ms??0))} · 軌道：${esc(C.label('delivery_trajectory',ev.delivery_trajectory))} · ${C.hasAttempt(ev)?esc(C.label('gk_action',ev.gk_action)):esc(C.label('gk_participation',ev.gk_participation))} · ${esc(C.label('contact_status',ev.contact_status))}<br>初期→接触・試行 ${fmt(gap)}m / パンチ距離 ${fmt(d.punch_distance)}m / 方向 ${fmt(d.punch_direction)}° <button data-open="${esc(id)}" class="small">映像・イベントへ</button>`;}
function exportMap(){const a=analysisEvents(),pitch=analysisPitch(a),data=mapData(a,pitch),d=filterDescription(a);const max=pitch.width,W=pitch.length/2;const lines=[`${d.players} / ${d.period}`,d.filters,`有効 n=${data.n} / 対象 N=${a.length} / GKの潜在的守備範囲を示すものではありません`,{delivery:'青：供給 / 紫：到達（旧定義は赤） / 曲線：手動推定',intervention:'赤：GKのボール接触位置（接触のみ）',displacement:'矢印：初期位置→接触位置／非接触の試行位置',punch:'矢印：接触→到達位置（直線距離）',heatmap:'14×11区画の接触記録件数 / 空欄は記録0件（供給なし・介入不可を意味しない）',contact:'赤丸：接触 / 緑三角：非接触の身体位置 / 緑丸：不明'}[mapMode], `表示範囲 ${pitch.length/2}×${pitch.width}m（自陣ハーフコート） / 複数寸法の混在時は正規化 / 手動推定座標`];
 // Wrap long metadata so filter conditions and player names stay inside the export.
 const wrapped=lines.flatMap(line=>{const out=[];let buf='',units=0;for(const ch of line){const width=/[\u0020-\u007e]/.test(ch)?.56:1;if(units+width>max/1.7-2){out.push(buf);buf='';units=0;}buf+=ch;units+=width;}if(buf)out.push(buf);return out;});
 const footer=wrapped.map((line,i)=>`<text x="0" y="${W+9+i*3.5}" font-family="system-ui,sans-serif" font-size="1.7" fill="#333333">${esc(line)}</text>`).join('');return pitchMarkup(pitch,{maxX:pitch.length/2,title:`GAIA | ${MAPS[mapMode]}`,overlay:data.overlay,footer,height:wrapped.length*3.5+8});}
function download(name,content,type){const blob=content instanceof Blob?content:new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
async function backup(){if(!storageReadBlocked)await persist();const content=JSON.stringify({...state,exported_at:iso()},null,2);download(`gaia-backup-${new Date().toLocaleDateString('sv-SE')}.json`,content,'application/json');notify('JSONを書き出しました。映像本体は含まれません。');}
async function importBackup(file){
 if(!file)return;
 if(!/\.json$/i.test(file.name)||file.size>100*1024*1024)return notify('100MB以下のJSONを指定してください。',true);
 try{
  const data=readWorkspaceBackup(JSON.parse(await file.text()));
  const accepted=await confirmAction('バックアップを復元','現在のブラウザ内データ全体を置き換えます。追加統合には別の「JSONを追加統合」を使います。必要なら先にJSONバックアップを保存してください。');
  if(!accepted||workspaceCommitInProgress)return;
  const context=data.context??defaultContext();
  const replacement={...data,context,draft:data.draft??C.newEvent(context,null)};
  clearTimeout(saveTimer);
  saveTimer=null;
  workspaceCommitInProgress=true;
  try{await Store.save(replacement);}finally{workspaceCommitInProgress=false;}
  state=replacement;
  storageReadBlocked=false;
  storageOK=true;
  setStatus('端末内に保存済み');
  detachVideo();
  $('#videoName').textContent='対応するMP4を再選択してください';
  stepKey=state.step_key??'scene';
  undo=[];redo=[];renderAll();
  notify('JSONを復元しました。同じMP4を選択して映像を再リンクできます。');
 }catch(error){notify('復元できません：'+error.message,true);}
}

async function exportPNG(){try{const svg=exportMap(),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})),img=new Image();img.src=url;await img.decode();const bounds=svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);const vb=bounds[2]/bounds[3],canvas=document.createElement('canvas');canvas.width=2200;canvas.height=Math.round(2200/vb);const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(url);canvas.toBlob(blob=>{if(blob)download(`gaia-${mapMode}.png`,blob,'image/png');else notify('PNGを作成できませんでした。',true);});}catch(err){notify('PNG出力に失敗しました：'+err.message,true);}}
function renderAll(){const hasSession=!!currentSession();$('#noSessionHint').hidden=hasSession;$('#sceneIdentity').hidden=!hasSession;$('#editToolbar').hidden=!hasSession;$('#studioWorkspace').hidden=!hasSession;if(hasSession)renderCoding();renderSessions();renderRecent();if($('#deletedDialog').open)renderDeleted();if(view==='database')renderDatabase();if(view==='analytics')renderAnalytics();}
function detachVideo(){video.pause();if(objectURL)URL.revokeObjectURL(objectURL);objectURL=null;activeVideo=null;ready=false;latestVideoTime=0;video.removeAttribute('src');video.load();$('#videoEmpty').hidden=false;$('#videoError').hidden=true;$('#videoName').textContent='映像が選択されていません';$('#videoTime').textContent='00:00.000';}
async function activateSession(id,found=null){const session=state.sessions.find(s=>s.session_id===id);if(!session)return;if(!await preserveDraft())return;
 const wasVideo=activeVideo;state.active_session_id=id;const stored=state.session_drafts[id];state.draft=found?C.clone(found):stored?.event?C.clone(stored.event):S.makeSessionDraft(session,state.players,wasVideo);stepKey=found?(found.coding_status==='COMPLETE'?'review':'scene'):stored?.step_key??'scene';state.context=C.clone(e().context);undo=[];redo=[];tagging=false;
 if(wasVideo?.session_id!==id||e().video_id&&e().video_id!==wasVideo?.video_id)detachVideo();
 if(!activeVideo&&e().video_id)$('#videoName').textContent=`再リンク待ち：${state.videos.find(v=>v.video_id===e().video_id)?.file_name??'元のMP4'}`;
 await persist();switchView('studio');renderAll();}
function renderIdentity(){const session=currentSession();if(!session)return;const roster=session.roster_ids.map(id=>state.players.find(p=>p.player_id===id)).filter(Boolean);$('#sceneIdentity').innerHTML=`<div><span class="badge">${esc(session.category||'カテゴリー未設定')}</span><strong>${esc(session.match_name)}</strong><small>${esc(session.match_date)}${session.opponent?' / '+esc(session.opponent):''} · 登録GK：${roster.map(p=>esc(p.player_name)).join(' / ')}</small></div><label>このシーンのGK<select id="sceneKeeper"><option value="">GKを選択してください</option>${roster.map(p=>`<option value="${esc(p.player_id)}" ${p.player_id===e().context.goalkeeper_id?'selected':''}>${esc(p.player_name)}</option>`).join('')}</select></label><button data-edit-session="${esc(session.session_id)}">試合情報・登録GK</button>`;
 $('#codingIdentity').textContent=`${session.category||'未設定'} / ${session.match_name} / GK：${e().context.player_name||'未選択'}`;
 $('#sceneKeeper').onchange=ev=>{const player=state.players.find(p=>p.player_id===ev.target.value);mutation(x=>{x.context.goalkeeper_id=player?.player_id??'';x.context.player_name=player?.player_name??'';session.last_goalkeeper_id=player?.player_id??null;state.context=C.clone(x.context);});};}
let sessionDateDescending=true;
function renderSessions(){
 const filter=$('#sessionCategoryFilter').value,query=$('#sessionSearch').value.trim().toLowerCase(),from=$('#sessionFrom').value,to=$('#sessionTo').value;
 const players=new Map(state.players.map(player=>[player.player_id,player.player_name]));
 const sessions=state.sessions.filter(s=>(!from||s.match_date>=from)&&(!to||s.match_date<=to)&&(!filter||(filter==='UNSET'?!s.category:s.category===filter))&&(!query||[s.match_name,s.opponent,...s.roster_ids.map(id=>players.get(id)??'')].join(' ').toLowerCase().includes(query))).sort((a,b)=>(a.match_date.localeCompare(b.match_date)||a.created_at?.localeCompare(b.created_at??''))*(sessionDateDescending?-1:1));
 const grouped=new Map();
 for(const event of state.events){const id=event.context.session_id;if(!grouped.has(id))grouped.set(id,[]);grouped.get(id).push(event);}
 const rows=sessions.map(s=>{
  const events=grouped.get(s.session_id)??[],m=C.metrics(events),draft=state.session_drafts[s.session_id]?.event;
  const values=[s.match_date,s.category,s.match_name,s.opponent,s.competition,s.roster_ids.map(id=>players.get(id)??'GK不明').join(' / '),S.COVERAGE[s.recording_coverage],m.deliveries];
  return `<tr>${values.map((value,i)=>`<td>${esc(value??'—')}${i===7?`<small>試行 ${m.attempts} · 下書き ${events.filter(e=>e.coding_status==='DRAFT').length}${draft?.coding_status==='DRAFT'&&hasContent(draft)?' · 入力途中あり':''}</small>`:''}</td>`).join('')}<td class="actions"><button data-start-session="${esc(s.session_id)}">${s.session_id===state.active_session_id?'分析を続ける':'分析開始'}</button><button data-session-analysis="${esc(s.session_id)}">集計</button><button data-edit-session="${esc(s.session_id)}">編集</button></td></tr>`;
 }).join('');
 $('#sessionList').innerHTML=`<table><thead><tr><th scope="col" aria-sort="${sessionDateDescending?'descending':'ascending'}"><button class="sort-button" data-session-sort>Date ${sessionDateDescending?'↓':'↑'}</button></th>${['Category','Match','Opponent','Competition','GK','Coverage','Events','Actions'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows||'<tr><td colspan="9" class="empty">該当する試合セッションがありません。</td></tr>'}</tbody></table>`;
}
function hasContent(ev){return Number.isFinite(ev.scene_start_ms)||!!ev.delivery_type||Object.keys(ev.coordinates??{}).length>0;}
function showSessionDialog(id=null){editingSessionId=id;const session=id?state.sessions.find(s=>s.session_id===id):null;if(id&&!session)return;$('#sessionForm').reset();$('#sessionDialogTitle').textContent=session?'試合情報・登録GKを編集':'試合セッションを作成';$('#sessionCategory').value=session?.category??'';$('#sessionName').value=session?.match_name??'';$('#sessionDate').value=session?.match_date??new Date().toLocaleDateString('sv-SE');$('#sessionOpponent').value=session?.opponent??'';$('#sessionCompetition').value=session?.competition??'';for(const [id,key]of [['sessionCompetitionKind','competition_kind'],['sessionCompetitionId','competition_id'],['sessionStage','match_stage'],['sessionCoverage','recording_coverage']])$('#'+id).value=session?.[key]??'';$('#sessionVenue').value=session?.venue??'';$('#sessionSeason').value=session?.season_id??'';$('#sessionAnnotator').value=session?.annotator_id??'analyst-01';$('#sessionLength').value=session?.pitch.length??105;$('#sessionWidth').value=session?.pitch.width??68;
 const locked=!session||[...state.events,...(e()?[e()]:[]),...Object.values(state.session_drafts).map(d=>d.event)].some(ev=>ev.context.session_id===session.session_id&&Object.keys(ev.coordinates??{}).length);$('#sessionLength').disabled=locked;$('#sessionWidth').disabled=locked;
 $('#sessionRosterChoices').innerHTML=state.players.length?state.players.filter(p=>canonicalPlayerId(state,p.player_id)===p.player_id||session?.roster_ids.includes(p.player_id)).map(p=>`<label><input type="checkbox" name="roster" value="${esc(p.player_id)}" ${session?.roster_ids.includes(p.player_id)?'checked':''}>${esc(p.player_name)}</label>`).join(''):'<p class="field-note">まだ登録GKがいません。下の欄から名前を登録してください。</p>';
 $('#sessionFormError').hidden=true;$('#sessionEditNote').textContent=session?'このセッションに属するイベントの試合情報も更新します。記録に使用したGKは登録から外せません。'+(locked?' 座標入力済みのためピッチ寸法は固定です。':''):'新規試合のピッチは105×68mで固定します。実際の寸法が異なる場合もこの寸法で手動推定します。登録GKは他の試合でも選択できます。';$('#submitSession').textContent=session?'変更を保存':'登録して分析開始';$('#sessionDialog').showModal();}
async function submitSession(ev){ev.preventDefault();const old=editingSessionId?state.sessions.find(s=>s.session_id===editingSessionId):null;const players=C.clone(state.players),roster=$$('#sessionRosterChoices input:checked').map(el=>el.value);for(const raw of $('#sessionNewPlayers').value.split(/\r?\n/)){const name=raw.trim().replace(/\s+/g,' ');if(!name)continue;let player=players.find(p=>p.player_name===name);if(player)player=players.find(p=>p.player_id===canonicalPlayerId(state,player.player_id))??player;if(!player){player={player_id:C.uid(),player_name:name,created_at:iso()};players.push(player);}if(!roster.includes(player.player_id))roster.push(player.player_id);}
 const id=old?.session_id??C.uid(),session={...(old??{}),session_id:id,match_id:old?.match_id??id,category:$('#sessionCategory').value,match_name:$('#sessionName').value.trim(),match_date:$('#sessionDate').value,opponent:$('#sessionOpponent').value.trim(),competition:$('#sessionCompetition').value.trim()||S.COMPETITIONS[$('#sessionCompetitionId').value]||'',competition_kind:$('#sessionCompetitionKind').value,competition_id:$('#sessionCompetitionId').value,match_stage:$('#sessionStage').value,recording_coverage:$('#sessionCoverage').value||'UNKNOWN',venue:$('#sessionVenue').value.trim(),season_id:$('#sessionSeason').value.trim(),annotator_id:$('#sessionAnnotator').value.trim(),pitch:old?C.clone(old.pitch):{length:105,width:68},roster_ids:roster,legacy:false,created_at:old?.created_at??iso(),updated_at:iso()};
 const errors=S.validateSession(session,players);if(errors.length){$('#sessionFormError').textContent=errors.join(' ');$('#sessionFormError').hidden=false;return;}
 const previous=C.clone(state);try{state.players=players;if(old){S.applySessionUpdate(state,session);if(currentSession()?.session_id===id)state.context=C.clone(e().context);if(!await persist())throw Error('セッションを保存できませんでした。');$('#sessionDialog').close();renderAll();notify('試合情報・登録GKを更新しました。');}else{state.sessions.push(session);state.revisions.push({revision_id:C.uid(),entity_type:'SESSION',session_id:id,action:'CREATE',annotator_id:session.annotator_id,changed_at:iso(),before:null,after:C.clone(session)});if(!await persist())throw Error('セッションを保存できませんでした。');$('#sessionDialog').close();await activateSession(id);notify('試合セッションを作成しました。MP4を選択して分析できます。');}}catch(err){state=previous;$('#sessionFormError').textContent=err.message;$('#sessionFormError').hidden=false;}}
function renderCharts(events=currentAnalysisEvents){
 const metric=$('#chartMetric').value||'deliveries',by=$('#chartGroup').value;
 if(activeAnalyticsTab==='comparison')$('#comparisonChart').innerHTML=Charts.bars(Charts.chartGroups(events,by,metric),metric);
 if(activeAnalyticsTab==='technique')$('#actionChart').innerHTML=Charts.actionBars(events);
 if(activeAnalyticsTab==='overview')$('#trendChart').innerHTML=Charts.trend(Charts.chartGroups(events,'match',metric),metric);
}
for(const [id,values]of [['sessionCompetitionKind',S.COMPETITION_KINDS],['sessionCompetitionId',S.COMPETITIONS],['sessionStage',S.MATCH_STAGES],['sessionCoverage',S.COVERAGE]])$('#'+id).innerHTML='<option value="">未設定</option>'+Object.entries(values).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('');
$('#sessionCompetitionId').onchange=()=>{const id=$('#sessionCompetitionId').value;if(id){$('#sessionCompetitionKind').value='CUP';$('#sessionCompetition').value=S.COMPETITIONS[id];}};
$('#createSession').onclick=()=>showSessionDialog();$('#closeSessionDialog').onclick=()=>$('#sessionDialog').close();$('#sessionForm').onsubmit=submitSession;$('#sessionCategoryFilter').onchange=renderSessions;$('#sessionSearch').oninput=renderSessions;
$('#chartMetric').innerHTML=Object.entries(Charts.CHART_METRICS).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');$('#chartMetric').onchange=()=>renderCharts();$('#chartGroup').onchange=()=>renderCharts();$('#heatShade').onchange=renderAnalysisMap;
document.addEventListener('click',ev=>{const button=ev.target.closest('button');if(!button)return;if(button.dataset.startSession)activateSession(button.dataset.startSession);if(button.dataset.editSession)showSessionDialog(button.dataset.editSession);if(button.dataset.sessionAnalysis){analysisFilter={codebook_version:''};activeAnalyticsTab='overview';analysisFilter.match=state.sessions.find(s=>s.session_id===button.dataset.sessionAnalysis)?.match_id??'';switchView('analytics');}});

// Delegated interactions survive panel redraws.
document.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;if(b.dataset.view)switchView(b.dataset.view);if(b.dataset.step)setStep(b.dataset.step);if(b.dataset.open)openEvent(b.dataset.open);if(b.dataset.delete)deleteEvent(b.dataset.delete);if(b.dataset.restore)restoreDeleted(b.dataset.restore);if(b.hasAttribute('data-show-deleted')){renderDeleted();$('#deletedDialog').showModal();}if(b.dataset.jump!==undefined){if(checkVideo())seek(+b.dataset.jump);}if(b.dataset.pointStep){const key=b.dataset.pointStep==='P4'&&C.isSupplyEvent(e())&&e().supply_end_type==='GK_TOUCH'?'P6':b.dataset.pointStep;if(currentSteps().some(s=>s.key===key))setStep(key);else notify('この座標は現在の接触条件では適用外です。');}if(b.dataset.map){mapMode=b.dataset.map;renderAnalysisMap();}if(b.dataset.mapEvent)inspectMapEvent(b.dataset.mapEvent);});
$('#analysisMap').addEventListener('click',ev=>{const target=ev.target.closest('[data-map-event]');if(target)inspectMapEvent(target.dataset.mapEvent);});
$('#analysisMap').addEventListener('keydown',ev=>{if(['Enter',' '].includes(ev.key)){const target=ev.target.closest('[data-map-event]');if(target){ev.preventDefault();inspectMapEvent(target.dataset.mapEvent);}}});
$('#videoFile').onchange=ev=>{chooseFile(ev.target.files[0]).catch(err=>notify(err.message,true));ev.target.value='';};
$('#dropZone').addEventListener('dragover',ev=>{ev.preventDefault();$('#dropZone').classList.add('dragging');});
$('#dropZone').addEventListener('dragleave',()=>$('#dropZone').classList.remove('dragging'));
$('#dropZone').addEventListener('drop',ev=>{ev.preventDefault();$('#dropZone').classList.remove('dragging');chooseFile(ev.dataTransfer.files[0]).catch(err=>notify(err.message,true));});
$('#playButton').onclick=togglePlay;
$$('[data-seek]').forEach(b=>b.onclick=()=>seek((video.currentTime+Number(b.dataset.seek))*1000));
function frame(delta){const fps=Math.max(1,Math.min(240,Number($('#fps').value)||30));seek((video.currentTime+delta/fps)*1000);}
$$('[data-frame]').forEach(b=>b.onclick=()=>frame(Number(b.dataset.frame)));
$('#speed').onchange=()=>video.playbackRate=+$('#speed').value;
$('#fullscreen').onclick=()=>video.requestFullscreen?.().catch(err=>notify(err.message,true));
$('#tagStart').onclick=()=>tag('start');$('#tagEnd').onclick=()=>tag('end');
$('#newEvent').onclick=startNew;$('#backStep').onclick=back;$('#nextStep').onclick=next;$('#saveDraft').onclick=saveAsDraft;
$('#undoPoint').onclick=()=>undoEdit();$('#undoEdit').onclick=()=>undoEdit();$('#redoEdit').onclick=()=>undoEdit(true);$('#deleteCurrent').onclick=deleteCurrent;$('#closeDeleted').onclick=()=>$('#deletedDialog').close();
$('#curveBend').oninput=()=>{mutation(ev=>ev.delivery_curve_bend=Number($('#curveBend').value)/100,{paint:false});renderPitch();};$('#curveReset').onclick=()=>mutation(ev=>ev.delivery_curve_bend=0);
$('#sideLanes').onchange=renderPitch;$('#pitchZoom').onchange=renderPitch;
$('#helpButton').onclick=()=>$('#helpDialog').showModal();$('#closeHelp').onclick=()=>$('#helpDialog').close();
$('#backupButton').onclick=backup;$('#importButton').onclick=()=>$('#jsonFile').click();$('#jsonFile').onchange=ev=>{importBackup(ev.target.files[0]);ev.target.value='';};
function exportCsvDataset(dataset,kind,prefix){
 const events=C.withHeightDefinitions(dataset,state.height_confirmations);
 const summaryKeys={matches:'match_id',players:'goalkeeper_id',categories:'category'};
 const rows=kind==='coordinates'?C.coordinateRows(events)
  :kind==='plays'?C.playRows(events)
  :Object.hasOwn(summaryKeys,kind)?C.summaryRows(events,summaryKeys[kind])
  :C.eventRows(events);
 download(`${prefix}-${kind}.csv`,C.csv(rows),'text/csv;charset=utf-8');
}
$('#csvExport').onclick=()=>exportCsvDataset(
 C.filterEvents(projectPlayers(state,state.events),dbFilter),$('#csvType').value,'gaia');

for(const id of ['sessionFrom','sessionTo'])$('#'+id).onchange=renderSessions;
$('#sessionList').onclick=event=>{if(event.target.closest('[data-session-sort]')){sessionDateDescending=!sessionDateDescending;renderSessions();$('[data-session-sort]').focus();}};
$('#dbHead').onclick=event=>{const sort=event.target.closest('[data-db-sort]')?.dataset.dbSort;if(sort){dbDescending=dbSort===sort?!dbDescending:false;dbSort=sort;renderDatabase();$(`[data-db-sort="${sort}"]`)?.focus();}};
$('#dbColumns').onchange=event=>{const key=event.target.dataset.dbColumn;if(key){event.target.checked?dbColumns.add(key):dbColumns.delete(key);renderDatabase();$(`[data-db-column="${key}"]`)?.focus();}};
$('#dbPrev').onclick=()=>{dbPage--;renderDatabase();};$('#dbNext').onclick=()=>{dbPage++;renderDatabase();};
$('.analysis-tabs').onclick=event=>{const key=event.target.closest('[data-analytics-tab]')?.dataset.analyticsTab;if(key)setAnalyticsTab(key);};
$('.analysis-tabs').onkeydown=event=>{
 const tabs=$$('[data-analytics-tab]'),index=tabs.indexOf(event.target);
 if(index<0||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 event.preventDefault();
 const target=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
 setAnalyticsTab(tabs[target].dataset.analyticsTab,true);
};
$('#overviewContent').onclick=event=>{
 const definition=event.target.closest('[data-overview-definition]');
 if(definition){
  selectAnalysisDefinition(definition.dataset.overviewDefinition);
  renderAnalytics();
  $('#analysisFilters [data-filter="codebook_version"]').focus();
  return;
 }
 const match=event.target.closest('[data-overview-match]');
 if(match){
  selectAnalyticsEvents(currentAnalysisEvents.filter(e=>e.context.match_id===match.dataset.overviewMatch).map(e=>e.event_id),match.textContent.trim());
  return;
 }
 const key=event.target.closest('[data-go-tab]')?.dataset.goTab;
 if(key)setAnalyticsTab(key,true);
};
$('#analysisFilters').onclick=event=>{if(event.target.closest('[data-filter-reset]')){analysisFilter={codebook_version:''};activeAnalyticsTab='overview';$('#analysisPreset').value='';renderAnalytics();$('[data-filter-reset]').focus();}};
$('#filterChips').onclick=event=>{const key=event.target.closest('[data-filter-clear]')?.dataset.filterClear;if(key){delete analysisFilter[key];if(key==='match')delete analysisFilter.matches;$('#analysisPreset').value='';renderAnalytics();$('#analysisFilters [data-filter]').focus();}};
$('#selectionPanel').onclick=event=>{
 if(event.target.closest('[data-selection-clear]')){selection=null;renderSelection();$(`#tab-${activeAnalyticsTab}`).focus();}
 const target=event.target.closest('[data-selection-page]');
 if(target&&selection){selection.page=Number(target.dataset.selectionPage);renderSelection();$('#selectionPanel button').focus();}
};
$('#mapCsv').onclick=()=>{
 const a=currentAnalysisEvents, coordinates={delivery:['P1','P6','P4'],intervention:['P4'],displacement:['P2','P3','P4'],punch:['P4','P5'],heatmap:['P4'],contact:['P3','P4']}[mapMode];
 const pitch=analysisPitch(a),valid=a.filter(e=>mapData([e],pitch).n);
 const rows=mapMode==='heatmap'?[...valid.reduce((grid,e)=>{
  const p=e.coordinates.P4,col=Math.min(13,Math.floor(p.y_normalized*14)),row=Math.min(10,Math.floor(p.x_normalized*22)),key=`${row}:${col}`;
  grid.set(key,(grid.get(key)??0)+1);return grid;
 },new Map())].map(([cell,n])=>({cell,n})):valid.flatMap(event=>{
  const chosen=mapMode==='delivery'?(C.isSupplyEvent(event)?['P1','P6']:['P1','P4']):mapMode==='contact'?[event.contact_status==='CONTACT'?'P4':'P3']:mapMode==='displacement'?['P2',event.contact_status==='CONTACT'?'P4':'P3']:coordinates;
  return C.coordinateRows([event]).filter(row=>chosen.includes(row.coordinate_type)&&C.isPoint(event.coordinates[row.coordinate_type])).map(row=>({...row,...mapProjection(event.coordinates[row.coordinate_type],event,pitch)}));
 });
 download(`gaia-${mapMode}.csv`,figureCsv(rows,{mode:MAPS[mapMode],definition:analysisFilter.codebook_version,filters:filterDescription(a).filters,n:valid.length,N:a.length}),'text/csv;charset=utf-8');
};
$('#svgExport').onclick=()=>download(`gaia-${mapMode}.svg`,exportMap(),'image/svg+xml');$('#pngExport').onclick=exportPNG;
$('#compareBy').onchange=()=>renderComparison(analysisEvents());
document.addEventListener('keydown',ev=>{
 if(ev.target.closest('input,textarea,select,button,video')||$$('dialog').some(d=>d.open))return;
 if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==='s'){ev.preventDefault();saveAsDraft();return;}
 if(view!=='studio'||!currentSession())return;
 if((ev.metaKey||ev.ctrlKey)&&['z','y'].includes(ev.key.toLowerCase())){ev.preventDefault();undoEdit(ev.shiftKey||ev.key.toLowerCase()==='y');return;}
 if(ev.key===' '){ev.preventDefault();togglePlay();}else if(ev.key==='ArrowLeft'||ev.key==='ArrowRight'){ev.preventDefault();const d=ev.key==='ArrowLeft'?-1:1;ev.shiftKey?seek((video.currentTime+d*5)*1000):frame(d);}
 else if(ev.key.toLowerCase()==='t'){ev.preventDefault();tag(tagging?'end':'start');}
 else if(/^[1-9]$/.test(ev.key)&&currentStep().type==='category'){const choices=codingOptions(currentStep().key).map(([key])=>key),k=choices[+ev.key-1];if(k)chooseOption(k);}
 else if(ev.key==='Enter'){ev.preventDefault();next();}else if(ev.key==='Backspace'){ev.preventDefault();back();}else if(ev.key==='Escape'){persist();setStep('scene');}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)persist();});
window.addEventListener('beforeunload',ev=>{if(saveTimer||!storageOK){ev.preventDefault();ev.returnValue='';}});
window.addEventListener('error',ev=>{if(!ev.target?.tagName||ev.target===window)notify('処理エラー：'+(ev.message??'画面を再読み込みしてください。'),true);});
async function boot(){try{const saved=await Store.load();if(saved){state=S.validateWorkspace(S.migrateWorkspace(C.validateBackup(saved)));state.context??=defaultContext();}setStatus('端末内のデータを復元済み');}catch(err){storageOK=false;storageReadBlocked=true;setStatus('保存領域を確認してください',true);notify('データを読み込めませんでした。元データを上書きしないよう、この画面では保存を止めています。JSONバックアップがあれば復元してください。',true);}
 if(!state.draft)state.draft=C.newEvent(state.context,null);stepKey=state.step_key??'scene';renderAll();switchView('sessions');if(e().video_id){const meta=state.videos.find(v=>v.video_id===e().video_id);$('#videoName').textContent=`再リンク待ち：${meta?.file_name??'元のMP4'}`;}}
boot();

$('#analysisPreset').onchange=()=>{const v=$('#analysisPreset').value;if(!v)return;const codebook=analysisFilter.codebook_version;analysisFilter=v==='ALL'?{}:v==='A_LEAGUE'?{category:'A',competition_kind:'LEAGUE'}:v==='A_CUP'?{category:'A',competition_kind:'CUP'}:{category:v};analysisFilter.codebook_version=codebook;renderAnalytics();};
$('#saveAnalysisPreset').onclick=()=>{state.analysis_preset=C.clone(analysisFilter);dirty();notify('現在の集計条件を保存しました。');};
$('#loadAnalysisPreset').onclick=()=>{if(!state.analysis_preset)return notify('保存した集計条件がありません。');analysisFilter={codebook_version:'',...C.clone(state.analysis_preset)};renderAnalytics();};

const mergeDialog=$('#mergeBackupDialog');
const mergeLabels={players:'GK',sessions:'試合',videos:'映像参照',events:'イベント',revisions:'修正履歴',session_drafts:'下書き'};
let mergeInput=null;
let mergeOptions=null;

function workspaceSnapshot(){
 const snapshot=C.clone(state);
 if(currentSession()&&e()?.context.session_id===state.active_session_id){
  snapshot.session_drafts[state.active_session_id]={event:C.clone(e()),step_key:stepKey};
 }
 snapshot.step_key=stepKey;
 return snapshot;
}

function showMergePreview(){
 const result=planWorkspaceMerge(workspaceSnapshot(),mergeInput,mergeOptions);
 const available=state.players.filter(player=>canonicalPlayerId(state,player.player_id)===player.player_id);
 const candidateNames=new Map(result.playerCandidates.map(candidate=>[candidate.player.player_id,candidate.matches.map(player=>player.player_name).join('、')]));
 const existing=new Set(state.players.map(player=>player.player_id));
 const additions=mergeInput.players.filter(player=>!existing.has(player.player_id)&&!Object.hasOwn(mergeInput.player_aliases??{},player.player_id));
 const counts=Object.entries(result.counts).map(([key,{added,skipped}])=>`<li>${mergeLabels[key]}　追加 ${added} ／ スキップ ${skipped}</li>`).join('');
 const candidates=result.duplicateCandidates.map(({incoming,existing,confirmed})=>`<label><input type="checkbox" data-distinct-match="${esc(incoming.session_id)}" ${confirmed?'checked':''}> 別試合と確認する：${esc(incoming.match_name)}（${esc(incoming.match_date)}、${esc(incoming.category)}、既存 ${esc(existing.match_id)} ／ 追加 ${esc(incoming.match_id)}）</label>`).join('');
 const playerChoices=additions.map(player=>`<label>${esc(player.player_name)}（${esc(player.player_id)}）${candidateNames.has(player.player_id)?' ／ 同名候補あり':''}
 <select data-player-match="${esc(player.player_id)}"><option value="">別のGKとして保持</option>${available.map(target=>`<option value="${esc(target.player_id)}" ${mergeOptions.playerMatches[player.player_id]===target.player_id?'selected':''}>${esc(target.player_name)}（${esc(target.player_id)}）と同一</option>`).join('')}</select></label>`).join('');
 const warnings=[...result.conflicts,...result.notices].map(message=>`<li>${esc(message)}</li>`).join('');
 $('#mergeBackupPreview').innerHTML=`<ul>${counts}</ul>${warnings?`<ul>${warnings}</ul>`:''}
 ${candidates?`<p>重複候補です。別試合であることが確認できた場合のみ選択してください。</p><div class="form-grid">${candidates}</div>`:''}
 ${playerChoices?`<h3>追加するGKの対応</h3><div class="form-grid">${playerChoices}</div>`:''}`;
 $('#mergeBackupCommit').disabled=!result.ready;
 $$('[data-distinct-match]').forEach(input=>input.onchange=()=>{
  const id=input.dataset.distinctMatch;
  mergeOptions.distinctSessions=mergeOptions.distinctSessions.filter(candidate=>candidate!==id);
  if(input.checked)mergeOptions.distinctSessions.push(id);
  showMergePreview();
 });
 $$('[data-player-match]').forEach(input=>input.onchange=()=>{
  mergeOptions.playerMatches[input.dataset.playerMatch]=input.value;
  showMergePreview();
 });
}

$('#mergeBackupButton').onclick=()=>{
 if(storageReadBlocked)return notify('保存領域の読み込みエラーがあるため追加統合できません。',true);
 $('#mergeBackupFile').click();
};
$('#mergeBackupFile').onchange=async event=>{
 const file=event.target.files[0];
 event.target.value='';
 if(!file)return;
 if(!/\.json$/i.test(file.name)||file.size>100*1024*1024)return notify('100MB以下のJSONを指定してください。',true);
 try{
  mergeInput=readWorkspaceBackup(JSON.parse(await file.text()));
  mergeOptions={playerMatches:Object.create(null),distinctSessions:[]};
  showMergePreview();
  mergeDialog.showModal();
 }catch(error){notify('追加統合できません：'+error.message,true);}
};
$('#mergeBackupCancel').onclick=()=>mergeDialog.close();
$('#mergeBackupSaveCurrent').onclick=backup;
$('#mergeBackupCommit').onclick=async()=>{
 if(storageReadBlocked||workspaceCommitInProgress||!mergeInput)return;
 let result;
 try{
  result=planWorkspaceMerge(workspaceSnapshot(),mergeInput,mergeOptions);
  if(!result.ready)return showMergePreview();
  const added=Object.values(result.counts).reduce((sum,count)=>sum+count.added,0);
  const priorAliases=state.player_aliases??{};
  const aliases=Object.entries(result.proposed.player_aliases).filter(([id,target])=>priorAliases[id]!==target);
  const evidenceAdded=(result.proposed.height_confirmations?.length??0)!==(state.height_confirmations?.length??0);
  const historyAdded=(result.proposed.merge_history?.length??0)!==(state.merge_history?.length??0);
  if(!added&&!aliases.length&&!evidenceAdded&&!historyAdded){
   mergeDialog.close();
   return notify('追加0件。既存と同じ内容または削除済みの記録をスキップしました。');
  }
  result.proposed.merge_history=[...(result.proposed.merge_history??[]),{
   merge_id:C.uid(),merged_at:iso(),counts:result.counts,player_matches:Object.fromEntries(aliases),
  }];
  clearTimeout(saveTimer);
  saveTimer=null;
  workspaceCommitInProgress=true;
  $('#mergeBackupCommit').disabled=true;
  $('#mergeBackupCancel').disabled=true;
  $('#mergeBackupSaveCurrent').disabled=true;
  mergeDialog.oncancel=event=>event.preventDefault();
  await Store.save(result.proposed);
  state=result.proposed;
  storageOK=true;
  setStatus('端末内に保存済み');
  mergeDialog.close();
  renderAll();
  notify(`追加統合しました。試合 ${result.counts.sessions.added} 件、イベント ${result.counts.events.added} 件、イベントスキップ ${result.counts.events.skipped} 件、GK対応 ${aliases.length} 件。`);
 }catch(error){
  notify('追加統合を保存できません。元のデータを保持しました：'+error.message,true);
  if(result?.ready)$('#mergeBackupCommit').disabled=false;
 }finally{
  workspaceCommitInProgress=false;
  mergeDialog.oncancel=null;
  $('#mergeBackupCancel').disabled=false;
  $('#mergeBackupSaveCurrent').disabled=false;
 }
};

$('#analyticsCsv').onclick=()=>exportCsvDataset(analysisEvents(),$('#analysisCsvType').value,'gaia-analysis');

let legacyHeightSelection=[];
$('#confirmLegacyHeight').onclick=()=>{
 if(!dbFilter.codebook_version||dbFilter.codebook_version===C.FINAL_VERSION){
  return notify('対象の旧記録定義を選び、試合などで確認範囲を絞ってください。',true);
 }
 legacyHeightSelection=C.filterEvents(projectPlayers(state,state.events),dbFilter).filter(event=>event.delivery_height);
 if(!legacyHeightSelection.length)return notify('確認対象の旧高さ記録がありません。',true);
 $('#legacyHeightForm').reset();
 const matches=[...new Set(legacyHeightSelection.map(event=>event.context.match_name))];
 $('#legacyHeightScope').textContent=`${matches.join('、')} ／ ${legacyHeightSelection.length}件。元のイベントの値は変更せず、対象IDと確認者、確認日を保存します。`;
 $('#legacyHeightDialog').showModal();
};
$('#legacyHeightCancel').onclick=()=>$('#legacyHeightDialog').close();
$('#legacyHeightForm').onsubmit=async event=>{
 event.preventDefault();
 if(!$('#legacyHeightConsent').checked)return;
 const previous=state.height_confirmations;
 try{
  const evidence=C.heightConfirmation(legacyHeightSelection,$('#legacyHeightReviewer').value,iso());
  state.height_confirmations=[...(previous??[]),evidence];
  if(!await persist())throw Error('保存できませんでした。');
  $('#legacyHeightDialog').close();
  notify('高さ定義の確認来歴を保存しました。');
 }catch(error){state.height_confirmations=previous;notify(error.message,true);}
};

$('#heightComparisonClose').onclick=()=>$('#heightComparisonDialog').close();
$('#compareApexHeight').onclick=()=>{
 const filter={...analysisFilter,codebook_version:'',outcome_definition:'',outcome:'',attack_status:'',trajectory_modified:''};
 const candidates=C.filterEvents(projectPlayers(state,state.events),filter)
  .filter(event=>event.coding_status==='COMPLETE'&&C.inScope(event));
 const verified=C.withHeightDefinitions(candidates,state.height_confirmations)
  .filter(event=>C.isFinalEvent(event)||event.height_definition==='APEX_V1');
 const heights=C.optionsFor({codebook_version:C.FINAL_VERSION},'delivery_height');
 const groups=versionOptions().map(([version,label])=>[label,verified.filter(e=>e.codebook_version===version)]);
 $('#heightComparisonTable').innerHTML=`<table><thead><tr><th>記録定義</th>
 ${Object.values(heights).map(label=>`<th>${esc(label)}</th>`).join('')}<th>対象</th></tr></thead><tbody>
 ${groups.map(([label,events])=>`<tr><td>${esc(label)}</td>
 ${Object.keys(heights).map(code=>`<td>${events.filter(event=>event.delivery_height===code).length}</td>`).join('')}
 <td>${events.length}</td></tr>`).join('')}</tbody></table>
 <p class="fineprint">最高点方式が未確認のため除外 ${candidates.length-verified.length}件。P6・攻撃状況・結果の定義は変更しません。</p>`;
 $('#heightComparisonDialog').showModal();
};
