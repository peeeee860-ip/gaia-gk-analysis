import {readRecording,recordingExportEvents} from './recording.js?v=ja-1';
import {analysis} from './measures.js?v=session-1';
import { canonicalPlayerId, planWorkspaceMerge, projectPlayers } from './workspace-merge.js?v=ja-1';
import { validateFinalPlays } from './final-plays.js?v=session-1';
import * as Plays from './plays.js?v=ja-1';
import {playForm,bindPlays} from './play-ui.js?v=ja-1';
import * as S from './sessions.js?v=ja-1';
import {pitchMarkup,MARKERS,codingConnections,deliveryCurve,curveBend,bendAt} from './pitch.js?v=session-1';
import * as C from './core.js?v=ja-1';
import { FINAL_FIELD_LABELS } from './final-book.js?v=ja-1';
import * as Store from './storage.js?v=session-1';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'N/A';
const time=ms=>{if(!Number.isFinite(ms))return '未指定';const s=Math.max(0,ms)/1000;return `${String(Math.floor(s/60)).padStart(2,'0')}:${(s%60).toFixed(3).padStart(6,'0')}`;};
const iso=()=>new Date().toISOString();
const defaultContext=()=>({match_id:'match-001',match_name:'',match_date:new Date().toLocaleDateString('sv-SE'),goalkeeper_id:'gk-001',player_name:'',team_name:'',opponent:'',competition:'',venue:'',season_id:'',squad_number:'',annotator_id:'',pitch:{length:105,width:68},match_clock_offset_ms:0});
let state={schema_version:S.WORKSPACE_VERSION,events:[],videos:[],revisions:[],sessions:[],players:[],analysts:[],session_drafts:{},active_session_id:null,context:defaultContext(),draft:null,step_key:'scene'};
let view='sessions',stepKey='scene',activeVideo=null,objectURL=null,ready=false,saveTimer=null,toastTimer=null,undo=[],redo=[],tagging=false,dbFilter={},storageOK=true,storageReadBlocked=false,saveGeneration=0;
let dbPage=0, dbSort='date', dbDescending=true;
const dbColumns=new Set(['date','gk','delivery','contact','status']);
let latestVideoTime=0,frameHandle=null;
const video=$('#video');
const sidebar=$('#appSidebar'),sidebarToggle=$('#sidebarToggle'),compactSaveStatus=$('#compactSaveStatus');
const sidebarPreference='gaia.sidebarCollapsed';
function setSidebarCollapsed(collapsed){
 sidebar.hidden=collapsed;
 document.body.classList.toggle('sidebar-collapsed',collapsed);
 sidebarToggle.setAttribute('aria-expanded',String(!collapsed));
 sidebarToggle.textContent=collapsed?'サイドバーを開く':'サイドバーを閉じる';
 const status=$('#saveStatus');
 if(collapsed)compactSaveStatus.append(status);
 else if(status.parentElement!==sidebar)sidebar.insertBefore(status,$('#helpButton'));
 compactSaveStatus.hidden=!collapsed;
}
let sidebarCollapsed=false;
try{sidebarCollapsed=localStorage.getItem(sidebarPreference)==='1';}catch{}
setSidebarCollapsed(sidebarCollapsed);
sidebarToggle.hidden=false;
sidebarToggle.onclick=()=>{
 const collapsed=!sidebar.hidden;
 setSidebarCollapsed(collapsed);
 try{localStorage.setItem(sidebarPreference,collapsed?'1':'0');}catch{}
};
function notify(message,error=false){$('#toast').textContent=message;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,error?8000:4000);}
function confirmAction(title,message){const d=$('#confirmDialog');$('#confirmTitle').textContent=title;$('#confirmText').textContent=message;d.showModal();return new Promise(resolve=>{const finish=v=>{d.close();resolve(v);};$('#confirmYes').onclick=()=>finish(true);$('#confirmNo').onclick=()=>finish(false);d.oncancel=e=>{e.preventDefault();finish(false);};});}
function e(){return state.draft;}
function currentSession(){return S.activeSessions(state).find(s=>s.session_id===state.active_session_id);}
function issuesFor(event){return [...C.validate(event,S.activeEvents(state)),...S.validateSessionEvent(event,S.activeSessions(state),state.players)];}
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
 if(id==='P1'||id==='P2'){ev.delivery_time_ms=ts;for(const k of ['P1','P2'])if(p[k])p[k].video_timestamp_ms=ts;}
 else if(id==='P3'||id==='P4'){ev.intervention_time_ms=ts;if(ev.contact_status==='CONTACT')ev.contact_time_ms=ts;for(const k of ['P3','P4'])if(p[k])p[k].video_timestamp_ms=ts;}
 else if(id==='P6'){ev.supply_end_time_ms=ts;if(p.P6)p.P6.video_timestamp_ms=ts;}
 else if(id==='P5'){ev.destination_time_ms=ts;if(p.P5)p.P5.video_timestamp_ms=ts;}
}
function pointTimestamp(id){const t=C.times(e());if(id==='P3'&&!C.isFinalEvent(e())&&C.isSupplyEvent(e())&&e().supply_end_type==='GK_TOUCH'&&Number.isFinite(t.supply_end))return t.supply_end;return id==='P2'?(t.delivery??null):id==='P4'&&!C.isFinalEvent(e())&&Number.isFinite(t.intervention)?t.intervention:now();}
function setPoint(id,x,y,preserveTime=true){const pitch=e().context.pitch;if(!Number.isFinite(x)||!Number.isFinite(y)||y<0||y>68||x<0||x>105||(e().reverse?105-x:x)>52.5)return notify('自陣半面の範囲外です。',true);y=Math.max(0,Math.min(pitch.width,y));if(id==='P1'&&e().delivery_type==='THROW_IN')y=y<pitch.width/2?0:pitch.width;
 mutation(ev=>{const ts=preserveTime&&ev.coordinates[id]?ev.coordinates[id].video_timestamp_ms:pointTimestamp(id);const conf=ev.coordinates[id]?.confidence??'ESTIMATED';ev.coordinates[id]=C.point(x,y,pitch,ts,ev.reverse,conf);setEventTime(ev,id,ts);});}
async function chooseFile(file){
 const sessionId=currentSession()?.session_id;
 if(workspaceCommitInProgress)return;
 if(!sessionId)return notify('先に試合セッションを作成してください。',true);
 if(!file||!(/\.mp4$/i.test(file.name)||file.type==='video/mp4'))return notify('MP4形式のファイルを選んでください。',true);

 // Fingerprint only bounded slices; never read a long match file into memory.
 const sample=new Uint8Array(await file.slice(0,65536).arrayBuffer()),tail=new Uint8Array(await file.slice(Math.max(0,file.size-65536)).arrayBuffer());
 const combined=new Uint8Array(sample.length+tail.length);combined.set(sample);combined.set(tail,sample.length);
 let hash;if(globalThis.crypto?.subtle){hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',combined)),x=>x.toString(16).padStart(2,'0')).join('');}else{notify('HTTPSまたはlocalhostから開いてください。',true);return;}
 if(workspaceCommitInProgress||currentSession()?.session_id!==sessionId)return;
 const fingerprint=`${file.size}:${hash}`;
 let meta=state.videos.find(v=>v.file_fingerprint===fingerprint&&v.session_id===state.active_session_id);
 if(e().video_id&&meta?.video_id!==e().video_id&&hasDraftContent()){notify('このMP4は下書きの映像と一致しません。先に下書きを保存して新しいシーンを作成してください。',true);return;}
 if(!meta){meta={video_id:C.uid(),session_id:state.active_session_id,file_name:file.name,file_fingerprint:fingerprint,file_size:file.size,last_modified:file.lastModified,match_id:e().context.match_id,duration_ms:null,frame_rate_metadata:null,resolution:null};state.videos.push(meta);}
 if(objectURL)URL.revokeObjectURL(objectURL);activeVideo=meta;objectURL=URL.createObjectURL(file);latestVideoTime=0;ready=false;video.src=objectURL;video.load();$('#videoEmpty').hidden=true;$('#videoError').hidden=true;$('#videoName').textContent=`${file.name} · ${(file.size/1024/1024).toFixed(1)} MB · 端末内`;
 if(!e().video_id||!hasDraftContent())e().video_id=meta.video_id;
 dirty();renderAll();
}
video.addEventListener('loadedmetadata',()=>{if(!activeVideo||!objectURL)return;const meta=state.videos.find(v=>v.video_id===activeVideo.video_id);if(!meta)return;activeVideo=meta;activeVideo.duration_ms=Math.round(video.duration*1000);activeVideo.resolution={width:video.videoWidth,height:video.videoHeight};ready=true;video.playbackRate=Number($('#speed').value);if(e().video_id===activeVideo.video_id&&Number.isFinite(e().scene_start_ms))seek(e().scene_start_ms);dirty();renderTimeline();});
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
function renderTimeline(){
 const draft=e();
 const duration=state.videos.find(video=>video.video_id===draft.video_id)?.duration_ms;
 $('#sceneRange').textContent=`${time(draft.scene_start_ms)} – ${time(draft.scene_end_ms)}`;
 const scenes=Number.isFinite(duration)&&duration>0?S.activeEvents(state).filter(event=>
  event.context.session_id===state.active_session_id&&event.video_id===draft.video_id&&
  Number.isFinite(event.scene_start_ms)&&event.scene_start_ms<=duration&&
  (event.scene_start_ms>=0||event.scene_end_ms>0)):[];

 $('#timeline').innerHTML=scenes.map(event=>{
  const start=Math.max(0,event.scene_start_ms);
  const hasEnd=Number.isFinite(event.scene_end_ms)&&event.scene_end_ms>event.scene_start_ms;
  const end=hasEnd?Math.min(event.scene_end_ms,duration):start;
  const label=`${event.context.player_name||'シーン'} ${time(event.scene_start_ms)} – ${hasEnd?time(event.scene_end_ms):'終了未指定'}`;
  return `<button type="button" class="${event.coding_status==='DRAFT'?'draft':''}" data-open="${esc(event.event_id)}" title="${esc(label)}" aria-label="${esc(label)}" style="--scene-start:${start/duration*100}%;--scene-span:${(end-start)/duration*100}%"></button>`;
 }).join('');
}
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
 delivery_height:'P1からP6までの最高点を、直立時の肩・膝の高さで判定します。',
 trajectory_modified:'軌道が変わらなくても記録。クリア・パス・シュートなど別のプレーは供給終了として扱います。',
 supply_end_type:'最初の有効な接触、アウト、ゴール、中断。偶然当たっただけ、落下・静止は終了に含めません。',
 supply_scope:'元の供給がサイドレーンの内側に入ったかを確認。別のプレーで入った場合は対象外。',
 delivery_trajectory:'自陣ゴールに向かう曲がりをインスイング、離れる曲がりをアウトスイングとします。',
 gk_participation:'位置調整や、元の供給とは別のシュートに対するセーブは含めません。',
 pressure_status:'近くにいるだけでは含めません。',
 destination_type:'偶然当たっただけ、落下・静止は到達に含めません。',
 gk_action:'',
};
function categoryNote(k){if(C.isFinalEvent(e())&&Object.hasOwn(finalNotes,k))return finalNotes[k]?'<p class="field-note">'+finalNotes[k]+'</p>':'';const messages={supply_scope:'内側の帯はペナルティーエリアと同じ幅（40.32m）をハーフコート全体へ延長した領域です。図のサイドレーン境界を越える前のブロックは別集計です。',supply_end_type:'最初の選手接触またはラインを越えた出来事を選択します。地面に落ちただけでは到達確定にしません。',destination_type:'GK接触後、次の選手接触またはアウト・ゴールを選択します。',gk_action:'動作の種類を記録します。キャッチ動作は、保持成立を意味しません。',delivery_height:'実測高度ではなく、目視の暫定分類です。',shot_conceded:'介入から原則5秒以内。守備側保持・ゴール・アウト等で観測を終了します。',goal_conceded:'失点の有無を記録します。介入が失点原因であるとは断定しません。',pressure_status:'映像から観測できる競合・物理的干渉だけを記録します。'};return messages[k]?`<p class="field-note" style="margin-top:14px">${messages[k]}</p>`:'';}
function coordinateForm(id){const p=e().coordinates[id],pitch=e().context.pitch,t=C.times(e()),ts=id==='P1'||id==='P2'?t.delivery:id==='P3'||id==='P4'?t.intervention:id==='P6'?t.supply_end:t.destination;
 return `<p class="field-note">${id==='P6'&&C.isFinalEvent(e())?'元の供給が最初の有効な接触・アウト・ゴール・中断で終わった位置。偶然当たっただけでは原則終了しません。':id==='P3'&&C.isFinalEvent(e())?'触れようとした瞬間の身体位置。途中でやめた場合は最後に明確に触れようとした瞬間。':id==='P6'?'供給後、最初の選手接触・アウト・ゴールの位置。地面への落下・バウンド・静止だけでは確定しません。映像が切れたら映像不足を選択。':id==='P2'?'供給時の両足の中間地点を指定。P1と同じ時刻で記録します。':id==='P3'?'ボールに触れなかった試行時のGKの身体中心の位置。接触位置とは区別して記録します。':id==='P4'?(C.isFinalEvent(e())?'GKがボールに触れた点を地面に投影した位置。P6と同じ接触なら自動入力します。':'GKがボールに触れた位置の地面への投影。最初の到達がGKの接触の場合はP6から自動で引き継ぎます。'):id==='P5'?(C.isFinalEvent(e())?'GK接触後、次の有効な接触・アウト・ゴール・中断のボール位置。落下・静止は含めません。':'次の選手の接触・アウト・ゴールの位置。地面へのバウンドは到達に含めません。'):'供給の瞬間へ映像を移動し、ピッチ上で位置を指定。スローインはタッチラインに自動配置します。'}</p>
${p?`<div class="point-readout">${C.isPoint(p)?`正規化後：X ${fmt(p.x_m,2)} m / Y ${fmt(p.y_m,2)} m<br>映像 ${time(p.video_timestamp_ms)}`:`座標：${C.MISSING[p.missing_reason]}`}</div>`:''}
<div class="coordinate-fields"><label class="field">会場X（m）<input id="pointX" type="number" min="0" max="${pitch.length}" step="0.01" value="${C.isPoint(p)?fmt(p.original_x_m??p.x_m,2):''}"></label><label class="field">会場Y（m）<input id="pointY" type="number" min="0" max="${pitch.width}" step="0.01" value="${C.isPoint(p)?fmt(p.original_y_m??p.y_m,2):''}"></label><button id="applyPoint">座標を設定</button></div>
<div class="point-actions"><button id="pointTime">現在時刻を設定</button>${C.isFinalEvent(e())?'<button id="pointUnknownTime">時刻不明</button>':''}${Number.isFinite(ts)?`<button data-jump="${ts}">${time(ts)} を表示</button>`:''}<button data-missing="UNKNOWN">判別不能</button><button data-missing="VIDEO_UNAVAILABLE">映像不足</button></div><p class="field-note" style="margin-top:12px">${C.isFinalEvent(e())?'位置と時刻は別々に記録します。判別できない値は不明にできます。':'座標が不明でも、供給・最初の到達・介入の該当時刻を設定してください。'}</p>`;}
function observationForm(){const base=C.observationStart(e());return `<p class="field-note">${C.hasAttempt(e())?'介入':'供給の最初の到達'} ${time(base)} から原則5秒。守備側の保持・ゴール・アウト等の時点で早期終了します。映像不足は前の項目で指定してください。</p><div class="form-grid">${inputField('観測終了（映像秒）','observation_end_ms',Number.isFinite(e().observation_end_ms)?e().observation_end_ms/1000:'','number','step="0.001" min="0"')}</div><div class="point-actions" style="margin-top:15px"><button id="observationNow">現在の時刻</button><button id="observationFive" ${Number.isFinite(base)?'':'disabled'}>基準時刻の5秒後</button></div><label class="field" style="margin-top:15px">メモ<textarea data-field="notes" class="notes-field">${esc(e().notes??'')}</textarea></label>`;}
function reviewForm(){const issues=issuesFor(e()),t=C.times(e());return `${issues.length?`<div class="error-box"><strong>保存前に確認してください</strong><ul>${issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:'<div class="success-box">入力の整合性を確認できました。イベントを保存できます。</div>'}<div class="review-grid"><div class="review-row"><small>試合 / GK</small><button data-step="scene">${esc(e().context.category||'未設定')} / ${esc(e().context.match_name)} / ${esc(e().context.player_name)}</button></div><div class="review-row"><small>シーン / 供給時刻</small><span>${time(e().scene_start_ms)}–${time(e().scene_end_ms)} / ${time(t.delivery)}</span></div>${(C.isNextEvent(e())||C.isFinalEvent(e())&&C.inScope(e()))?`<div class="review-row"><small>${C.isFinalEvent(e())?'Play 1の概要 / 記録件数 / 最終攻撃状況':'次のプレー'}</small><button data-step="plays">${esc(Plays.OUTCOMES[Plays.primaryOutcome(e()).key])} / ${e().plays?.length??0}件${C.isFinalEvent(e())?' / '+esc(C.label('attack_status',e().attack_status,e())):''}</button></div>`:''}${currentSteps().filter(s=>s.type==='category'||s.type==='coordinate').map(s=>`<div class="review-row"><small>${s.label}</small><button data-step="${s.key}">${s.type==='category'?esc(C.optionsFor(e(),s.key)[e()[s.key]]??'未入力'):C.isPoint(e().coordinates[s.key])?`X ${fmt(e().coordinates[s.key].x_m,2)} / Y ${fmt(e().coordinates[s.key].y_m,2)} / ${time(e().coordinates[s.key].video_timestamp_ms)}`:C.MISSING[e().coordinates[s.key]?.missing_reason]??'未入力'}</button></div>`).join('')}</div><p class="field-note" style="margin-top:15px">直近の修正履歴：${state.revisions.filter(r=>r.event_id===e().event_id).length}件。下書きは分析に含まれません。</p>${C.isFinalEvent(e())?`<label class="field">備考<textarea data-field="notes">${esc(e().notes??'')}</textarea></label>`:''}`;}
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
  $$('[data-missing]').forEach(b=>b.onclick=()=>{mutation(ev=>{const previous=ev.coordinates[s.key]?.video_timestamp_ms;ev.coordinates[s.key]=C.missing(b.dataset.missing);setEventTime(ev,s.key,previous===undefined?(ready?pointTimestamp(s.key):null):previous);});});
 }
 $('#observationNow')?.addEventListener('click',()=>{if(checkVideo())mutation(ev=>ev.observation_end_ms=now());});
 $('#observationFive')?.addEventListener('click',()=>mutation(ev=>ev.observation_end_ms=C.observationStart(ev)+5000));
}
function codingOptions(key){
 const entries=Object.entries(C.optionsFor(e(),key)).filter(([value])=>value!=='NOT_APPLICABLE');
 if(key==='gk_participation'&&e().supply_end_type==='GK_TOUCH')return entries.filter(([value])=>value!=='NONE');
 return C.isFinalEvent(e())&&key==='contact_status'&&e().supply_end_type==='GK_TOUCH'
  ? entries.filter(([value])=>value==='CONTACT') : entries;
}
function chooseOption(value){const s=currentStep();if(s.type!=='category'||!codingOptions(s.key).some(([key])=>key===value))return;const oldType=e()[s.key];mutation(ev=>{
 if(s.key==='supply_end_type'&&oldType==='GK_TOUCH'&&value!=='GK_TOUCH'){
   delete ev.contact_status;
   delete ev.coordinates.P4;
 }
 ev[s.key]=value;ev.confidence[s.key]??='CLEAR';if(s.key==='gk_action'&&oldType!==value)delete ev.catch_completion;});if($('#autoNext').checked)next();}

function renderPitch(){const pitch=e().context.pitch,s=currentStep(),span=$('#pitchZoom').value==='third'?Math.min(25,pitch.length/2):pitch.length/2,minX=e().reverse?pitch.length-span:0,maxX=e().reverse?pitch.length:span;
 const points=Object.entries(e().coordinates).filter(([id,p])=>C.isPoint(p)&&!(id==='P3'&&e().contact_status==='CONTACT')&&!(id==='P4'&&C.isSupplyEvent(e())&&e().supply_end_type==='GK_TOUCH'));
 const xy=p=>[p.original_x_m??(e().reverse?pitch.length-p.x_m:p.x_m),p.original_y_m??(e().reverse?pitch.width-p.y_m:p.y_m)];
 let curve=null,overlay='';for(const {from,to,kind}of codingConnections(e())){const [x1,y1]=xy(e().coordinates[from]),[x2,y2]=xy(e().coordinates[to]);if(kind==='delivery'){const a={x:x1,y:y1},b={x:x2,y:y2};curve={a,b,...deliveryCurve(a,b,e().delivery_curve_bend)};overlay+=`<path data-connection="delivery" d="${curve.d}" fill="none" stroke="#222" stroke-width=".2" marker-end="url(#vectorHead)"/><g data-curve-handle="true" tabindex="0" role="slider" aria-label="軌道の曲がり調整" aria-valuemin="-50" aria-valuemax="50" aria-valuenow="${Math.round(curveBend(e().delivery_curve_bend)*100)}" style="cursor:grab"><circle cx="${curve.handle.x}" cy="${curve.handle.y}" r="1.5" fill="transparent" pointer-events="all"/><circle data-curve-dot="true" cx="${curve.handle.x}" cy="${curve.handle.y}" r=".45" fill="white" stroke="#555" stroke-width=".15" pointer-events="none"/></g>`;continue;}overlay+=`<line data-connection="${kind}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${kind==='delivery'?'#111':'#666'}" stroke-width=".2" opacity=".85" ${kind==='displacement'?'stroke-dasharray=".7 .7"':'marker-end="url(#vectorHead)"'}/>`;}
 overlay+=points.map(([id,p])=>{const [x,y]=xy(p);return `<g data-point="${id}" tabindex="0" role="button" aria-label="${C.pointsFor(e())[id]} ${fmt(x,2)} ${fmt(y,2)}" style="cursor:grab"><circle data-hit="true" cx="${x}" cy="${y}" r="${MARKERS.hit}" fill="transparent" pointer-events="all"/><circle data-position-marker="true" cx="${x}" cy="${y}" r="${s.key===id?MARKERS.active:MARKERS.coding}" fill="${C.COLORS[id]}" stroke="${C.COLORS[id]}" stroke-width=".1" pointer-events="none"/><text transform="rotate(${e().reverse?90:-90} ${x} ${y})" x="${x+1}" y="${y-.8}" font-size="1.9" font-family="system-ui,sans-serif" fill="${C.COLORS[id]}" pointer-events="none">${id}</text></g>`;}).join('');
 $('#pitchContainer').innerHTML=pitchMarkup(pitch,{minX,maxX,lanes:$('#sideLanes').checked,title:e().reverse?'自陣ゴール：上（会場座標を180°正規化）':'自陣ゴール：上',overlay});
 $('#pitchContainer svg').classList.toggle('active-point',s.type==='coordinate');
 $('#pointLegend').innerHTML=Object.entries(C.pointsFor(e())).filter(([id])=>id!=='P3'||e().contact_status!=='CONTACT').map(([id,name])=>`<button class="point-chip ${s.key===id?'active':''}" data-point-step="${id}"><i class="point-dot" style="background:${C.COLORS[id]}"></i>${id} ${id==='P6'&&e().supply_end_type==='GK_TOUCH'?(C.isFinalEvent(e())?'供給終了位置・GK接触位置':'最初の到達・GK介入位置'):name}${C.isPoint(e().coordinates[id])?' ✓':''}</button>`).join('');
 $('#pitchTrajectory').textContent=`ボールの軌道：${C.label('delivery_trajectory',e().delivery_trajectory,e())}${C.isPoint(e().coordinates.P1)&&C.isPoint(e().coordinates[C.isSupplyEvent(e())?'P6':'P4'])?(C.isFinalEvent(e())?' · 線：供給→供給終了（手動推定）':' · 線：供給→最初の到達（手動推定）'):''}`;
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
let committingEvent=false;
async function upsert(status){
 if(committingEvent||workspaceCommitInProgress)return false;
 committingEvent=true;
 try{return await commitEvent(status)}finally{committingEvent=false}
}
async function commitEvent(status){
 normalize();
 const item=C.clone(e());
 item.coding_status=status;
 const i=state.events.findIndex(event=>event.event_id===item.event_id);
 const before=i>=0?C.clone(state.events[i]):null;
 // Opening and leaving a saved scene must not change its audit history.
 if(unchangedSavedEvent(before,item))return persist();
 item.updated_at=iso();
 if(i>=0)state.events[i]=item;else state.events.push(item);
 const revisionId=C.uid();state.revisions.push({revision_id:revisionId,event_id:item.event_id,action:before?'UPDATE':'CREATE',annotator_id:currentSession()?.annotator_id||item.context.annotator_id,changed_at:iso(),before,after:C.clone(item),codebook_version:item.codebook_version});
 state.draft=C.clone(item);state.context=C.clone(item.context);
 if(await persist())return true;
 if(before)state.events[i]=before;else state.events.splice(state.events.indexOf(item),1);
 state.revisions=state.revisions.filter(r=>r.revision_id!==revisionId);
 if(e().event_id===item.event_id)state.draft.coding_status='DRAFT';
 return false;
}
async function completeEvent(){normalize();const issues=issuesFor(e());if(issues.length){notify(issues[0],true);setStep('review');return;}if(await upsert('COMPLETE')){notify('イベントを保存しました。');renderAll();} }
async function preserveDraft(){
 if(!hasDraftContent()||unchangedSavedEvent(state.events.find(item=>item.event_id===e().event_id),e()))return persist();
 return upsert(e().coding_status==='COMPLETE'&&issuesFor(e()).length===0?'COMPLETE':'DRAFT');
}
async function openEvent(id){const found=S.activeEvents(state).find(x=>x.event_id===id);if(!found)return;if(!await activateSession(found.context.session_id,found))return;if(activeVideo?.video_id===found.video_id)seek(found.scene_start_ms);else notify(`映像を再リンクしてください：${state.videos.find(v=>v.video_id===found.video_id)?.file_name??'元のMP4'}`);}
function hasDraftContent(){return !!e()&&(Number.isFinite(e().scene_start_ms)||Object.keys(e().coordinates).length||e().delivery_type);}
async function startNew(){const session=currentSession();if(!session)return notify('先に試合セッションを作成してください。',true);if(!await preserveDraft())return;const previous=e();state.draft=S.makeSessionDraft(session,state.players,activeVideo,previous.context.goalkeeper_id||null);state.draft.reverse=previous.reverse;state.draft.context.match_clock_offset_ms=previous.context.match_clock_offset_ms??0;state.context=C.clone(e().context);stepKey='scene';undo=[];redo=[];tagging=false;dirty();renderAll();}

async function deleteEvent(id){if(workspaceCommitInProgress)return;const item=S.activeEvents(state).find(x=>x.event_id===id);if(!item)return;if(!await confirmAction('シーンを削除',`${item.context.player_name} / ${time(item.scene_start_ms)} のシーンを削除します。「削除したシーン」から復元できます。`))return;const previous=C.clone(state),previousStep=stepKey;S.removeEvent(state,id,revisionMeta());if(e().event_id===id){state.draft=S.makeSessionDraft(currentSession(),state.players,activeVideo,e().context.goalkeeper_id);stepKey='scene';undo=[];redo=[];tagging=false;}if(!await persist()){state=previous;stepKey=previousStep;renderAll();return;}renderAll();notify('シーンを削除しました。「削除したシーン」から復元できます。');}
async function deleteCurrent(){if(state.events.some(x=>x.event_id===e().event_id))return deleteEvent(e().event_id);if(!hasDraftContent())return notify('削除する入力はありません。');if(!await confirmAction('入力中のシーンを削除','入力をクリアして最初からやり直します。「元に戻す」で取り消せます。'))return;captureUndo();const keeper=e().context.goalkeeper_id;state.draft=S.makeSessionDraft(currentSession(),state.players,activeVideo,keeper);stepKey='scene';tagging=false;dirty();renderAll();notify('入力をクリアしました。「元に戻す」で取り消せます。');}
function renderDeleted(){const a=S.deletedEvents(state);$('#deletedList').innerHTML=a.length?a.map(r=>`<div class="deleted-item"><div><strong>${esc(r.before.context.player_name)} / ${esc(r.before.context.match_name)}</strong><small>${time(r.before.scene_start_ms)} · ${esc(r.before.context.match_date)}</small></div>${S.deletedEventSession(state,r)?.status==='DELETED'?'<small>先に試合セッションを復元してください。</small>':`<button data-restore="${esc(r.event_id)}" class="small">復元</button>`}</div>`).join(''):'<p class="fineprint">削除したシーンはありません。</p>';}
async function restoreDeleted(id){if(workspaceCommitInProgress)return;const entry=S.deletedEvents(state).find(r=>r.event_id===id);if(entry&&S.deletedEventSession(state,entry)?.status==='DELETED')return notify('先に試合セッションを復元してください。',true);const previous=C.clone(state),item=S.restoreEvent(state,id,revisionMeta());if(!item)return;const issues=issuesFor(item);if(issues.length)item.coding_status='DRAFT';state.revisions.at(-1).after=C.clone(item);if(!await persist()){state=previous;renderAll();return;}renderAll();renderDeleted();notify(issues.length?'シーンを下書きとして復元しました。試合情報・入力内容を確認して保存してください。':'シーンを復元しました。');}

function renderRecent(){const events=S.activeEvents(state),a=events.filter(x=>x.context.session_id===state.active_session_id).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,8);$('#recentList').innerHTML=a.length?a.map((x,i)=>`<div class="recent-item"><span class="event-number">${String(events.indexOf(x)+1).padStart(2,'0')}</span><div class="details"><strong>${esc(x.context.player_name||'GK未設定')} / ${C.hasAttempt(x)?esc(C.label('gk_action',x.gk_action,x)):esc(C.label('gk_participation',x.gk_participation,x))}</strong><small>${time(x.scene_start_ms)} · ${esc(x.context.match_name||'試合未設定')}</small></div><span class="badge ${x.coding_status==='DRAFT'?'draft':''}">${!C.inScope(x)?'対象外・判定保留':x.coding_status==='COMPLETE'?'完了':'下書き'}</span><button data-open="${esc(x.event_id)}" class="small">開く</button><button data-delete="${esc(x.event_id)}" class="small danger">削除</button></div>`).join(''):'<div class="empty">まだイベントはありません。<br>映像を読み込み、最初のシーンをマークしましょう。</div>';$('#eventCount').textContent=events.length;}
function switchView(name){view=name;for(const v of ['sessions','studio','database'])$(`#${v}View`).hidden=v!==name;$$('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===name);b.setAttribute('aria-pressed',String(b.dataset.view===name));});$('#pageTitle').textContent={sessions:'Match Sessions',studio:'Coding Studio',database:'Event Database'}[name];if(name==='sessions')renderSessions();if(name==='studio')renderAll();if(name==='database')renderDatabase();}
function uniqueContext(key,name){
 const map=new Map();
 for(const x of projectPlayers(state,S.activeEvents(state)))if(x.context[key])map.set(x.context[key],x.context[name]);
 if(key==='match_id')for(const session of S.activeSessions(state))map.set(session.match_id,session.match_name);
 if(key==='goalkeeper_id'){
  const ids=new Set(S.activeSessions(state).flatMap(session=>session.roster_ids.map(id=>canonicalPlayerId(state,id))));
  for(const player of state.players)if(ids.has(player.player_id))map.set(player.player_id,player.player_name);
 }
 return [...map.entries()];
}
function selectFilter(key,title,options,f){return `<label>${title}<select data-filter="${key}"><option value="">すべて</option>${options.map(([k,v])=>`<option value="${esc(k)}" ${f[key]===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;}
function renderFilters(where,f){
 if(f.match&&!uniqueContext('match_id','match_name').some(([id])=>id===f.match))delete f.match;
 if(f.player&&!uniqueContext('goalkeeper_id','player_name').some(([id])=>id===f.player))delete f.player;
 const selects=[
  ['category','カテゴリー',S.CATEGORIES.map(c=>[c,c])],
  ['player','GK',uniqueContext('goalkeeper_id','player_name')],
  ['match','試合',uniqueContext('match_id','match_name')],
  ['competition_kind','試合区分',Object.entries(S.COMPETITION_KINDS)],
  ['competition_id','大会',Object.entries(S.COMPETITIONS)],
  ['match_stage','大会内の方式',Object.entries(S.MATCH_STAGES)],
  ['side','供給サイド',[['LEFT','左'],['RIGHT','右']]],
 ];
 for(const [filter,key] of Object.entries({delivery:'delivery_type',delivery_height:'delivery_height',
  trajectory:'delivery_trajectory',trajectory_modified:'trajectory_modified',gk_participation:'gk_participation',
  contact_status:'contact_status',action:'gk_action',pressure:'pressure_status',attack_status:'attack_status'})){
  const options=C.optionsFor({codebook_version:C.FINAL_VERSION},key);
  if(key==='contact_status')options.NOT_APPLICABLE=C.MISSING.NOT_APPLICABLE;
  selects.push([filter,FINAL_FIELD_LABELS[key]??C.BOOK[key].label,Object.entries(options)]);
 }
 const root=$(where);
 root.innerHTML=selects.map(args=>selectFilter(...args,f)).join('')+
  ['from','to','search'].map((key,i)=>`<label>${['開始日','終了日','検索'][i]}<input data-filter="${key}" type="${i===2?'search':'date'}" value="${esc(f[key])}"></label>`).join('')+
  '<button id="clearFilters">リセット</button>';
 root.onchange=ev=>{
   if(!ev.target.dataset.filter)return;
   f[ev.target.dataset.filter]=ev.target.value;
   dbPage=0;renderDatabase();
 };
 $('#clearFilters').onclick=()=>{dbFilter={};dbPage=0;renderDatabase()};
}
const dbFields={
 date:['Time / Match',e=>e.context.match_date,e=>`${time(e.scene_start_ms)}<small>${esc(e.context.category||'—')} / ${esc(e.context.match_name)} · ${esc(e.context.match_date)}</small>`],
 gk:['GK',e=>e.context.player_name,e=>`${esc(e.context.player_name)}<small>${esc(e.context.goalkeeper_id)}</small>`],
 delivery:['Delivery / Action',e=>e.delivery_type,e=>`${esc(C.label('delivery_type',e.delivery_type,e))}<small>${esc(C.label('delivery_trajectory',e.delivery_trajectory,e))} / ${esc(C.hasAttempt(e)?C.label('gk_action',e.gk_action,e):C.label('gk_participation',e.gk_participation,e))}</small>`],
 contact:['Contact / Outcome',e=>e.contact_status,e=>`${esc(C.label('contact_status',e.contact_status,e))}<small>${esc(C.label('attack_status',e.attack_status,e))}</small>`],
 status:['Status',e=>e.coding_status,e=>!C.inScope(e)?'対象外・判定保留':e.coding_status==='COMPLETE'?'完了':'下書き'],
};
function renderDatabase(){
 renderFilters('#dbFilters',dbFilter,false);
 const a=C.filterEvents(projectPlayers(state,S.activeEvents(state)),dbFilter), current=dbFields[dbSort], pageSize=50;
 a.sort((x,y)=>(String(current[1](x)??'').localeCompare(String(current[1](y)??''))||(x.scene_start_ms??0)-(y.scene_start_ms??0))*(dbDescending?-1:1));
 const columns=Object.keys(dbFields).filter(key=>dbColumns.has(key)), pages=Math.max(1,Math.ceil(a.length/pageSize));
 dbPage=Math.min(dbPage,pages-1);
 $('#dbColumns div').innerHTML=Object.entries(dbFields).map(([key,[name]])=>`<label><input type="checkbox" data-db-column="${key}" ${dbColumns.has(key)?'checked':''}> ${name}</label>`).join('');
 $('#dbHead').innerHTML=`<tr>${columns.map(key=>`<th scope="col" aria-sort="${key===dbSort?(dbDescending?'descending':'ascending'):'none'}"><button class="sort-button" data-db-sort="${key}">${dbFields[key][0]}${key===dbSort?(dbDescending?' ↓':' ↑'):''}</button></th>`).join('')}<th scope="col">Actions</th></tr>`;
 $('#eventTable').innerHTML=a.slice(dbPage*pageSize,(dbPage+1)*pageSize).map(e=>`<tr>${columns.map(key=>`<td>${dbFields[key][2](e)}</td>`).join('')}<td class="actions"><button data-open="${esc(e.event_id)}" class="small">映像・編集</button><button data-delete="${esc(e.event_id)}" class="small danger">削除</button></td></tr>`).join('')||`<tr><td colspan="${columns.length+1}" class="empty">対象イベントはありません。</td></tr>`;
 $('#dbCount').textContent=`${a.length} 件`;$('#dbPage').textContent=`${dbPage+1} / ${pages}`;
 $('#dbPrev').disabled=dbPage===0;$('#dbNext').disabled=dbPage>=pages-1;
}
function download(name,content,type){const blob=content instanceof Blob?content:new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
async function backup(){if(!storageReadBlocked)await persist();const content=JSON.stringify({...state,exported_at:iso()},null,2);download(`gaia-backup-${new Date().toLocaleDateString('sv-SE')}.json`,content,'application/json');notify('JSONを書き出しました。映像本体は含まれません。');}
async function importBackup(file){
 if(!file)return;
 if(!/\.json$/i.test(file.name)||file.size>100*1024*1024)return notify('100MB以下のJSONを指定してください。',true);
 try{
  const data=readRecording(JSON.parse(await file.text()));
  const accepted=await confirmAction('バックアップを復元','現在のブラウザ内データ全体を置き換えます。追加統合には別の「JSONを追加統合」を使います。必要なら先にJSONバックアップを保存してください。');
  if(!accepted||workspaceCommitInProgress||committingEvent||switchingSession)return;
  ++saveGeneration;
  const context=data.context?.pitch?data.context:defaultContext();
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

function renderAll(){const hasSession=!!currentSession();$('#noSessionHint').hidden=hasSession;$('#sceneIdentity').hidden=!hasSession;$('#editToolbar').hidden=!hasSession;$('#studioWorkspace').hidden=!hasSession;if(hasSession)renderCoding();renderSessions();renderRecent();if($('#deletedDialog').open)renderDeleted();if($('#deletedSessionsDialog').open)renderDeletedSessions();if(view==='database')renderDatabase();}
function detachVideo(){video.pause();if(objectURL)URL.revokeObjectURL(objectURL);objectURL=null;activeVideo=null;ready=false;latestVideoTime=0;video.removeAttribute('src');video.load();$('#videoEmpty').hidden=false;$('#videoError').hidden=true;$('#videoName').textContent='映像が選択されていません';$('#videoTime').textContent='00:00.000';}
let switchingSession=false;
async function activateSession(id,found=null){
 const session=S.activeSessions(state).find(s=>s.session_id===id);
 if(!session||workspaceCommitInProgress||switchingSession)return false;
 switchingSession=true;
 try{
 if(!await preserveDraft())return false;
 const wasVideo=activeVideo;state.active_session_id=id;const stored=state.session_drafts[id];state.draft=found?C.clone(found):stored?.event?C.clone(stored.event):S.makeSessionDraft(session,state.players,wasVideo);stepKey=found?(found.coding_status==='COMPLETE'?'review':'scene'):stored?.step_key??'scene';state.context=C.clone(e().context);undo=[];redo=[];tagging=false;
 if(wasVideo?.session_id!==id||e().video_id&&e().video_id!==wasVideo?.video_id)detachVideo();
 if(!activeVideo&&e().video_id)$('#videoName').textContent=`再リンク待ち：${state.videos.find(v=>v.video_id===e().video_id)?.file_name??'元のMP4'}`;
 await persist();switchView('studio');renderAll();return true;
 }finally{switchingSession=false;}
}
function renderIdentity(){const session=currentSession();if(!session)return;const roster=session.roster_ids.map(id=>state.players.find(p=>p.player_id===id)).filter(Boolean);$('#sceneIdentity').innerHTML=`<div><span class="badge">${esc(session.category||'カテゴリー未設定')}</span><strong>${esc(session.match_name)}</strong><small>${esc(session.match_date)}${session.opponent?' / '+esc(session.opponent):''} · 登録GK：${roster.map(p=>esc(p.player_name)).join(' / ')}</small></div><label>このシーンのGK<select id="sceneKeeper"><option value="">GKを選択してください</option>${roster.map(p=>`<option value="${esc(p.player_id)}" ${p.player_id===e().context.goalkeeper_id?'selected':''}>${esc(p.player_name)}</option>`).join('')}</select></label><button data-edit-session="${esc(session.session_id)}">試合情報・登録GK</button>`;
 $('#codingIdentity').textContent=`${session.category||'未設定'} / ${session.match_name} / GK：${e().context.player_name||'未選択'}`;
 $('#sceneKeeper').onchange=ev=>{const player=state.players.find(p=>p.player_id===ev.target.value);mutation(x=>{x.context.goalkeeper_id=player?.player_id??'';x.context.player_name=player?.player_name??'';session.last_goalkeeper_id=player?.player_id??null;state.context=C.clone(x.context);});};}
let sessionDateDescending=true;
function renderSessions(){
 const filter=$('#sessionCategoryFilter').value,query=$('#sessionSearch').value.trim().toLowerCase(),from=$('#sessionFrom').value,to=$('#sessionTo').value;
 const players=new Map(state.players.map(player=>[player.player_id,player.player_name]));
 const sessions=S.activeSessions(state).filter(s=>(!from||s.match_date>=from)&&(!to||s.match_date<=to)&&(!filter||(filter==='UNSET'?!s.category:s.category===filter))&&(!query||[s.match_name,s.opponent,...s.roster_ids.map(id=>players.get(id)??'')].join(' ').toLowerCase().includes(query))).sort((a,b)=>(a.match_date.localeCompare(b.match_date)||a.created_at?.localeCompare(b.created_at??''))*(sessionDateDescending?-1:1));
 const grouped=new Map();
 for(const event of S.activeEvents(state)){const id=event.context.session_id;if(!grouped.has(id))grouped.set(id,[]);grouped.get(id).push(event);}
 const rows=sessions.map(s=>{
  const events=grouped.get(s.session_id)??[],m=C.metrics(events),draft=state.session_drafts[s.session_id]?.event;
  const values=[s.match_date,s.category,s.match_name,s.opponent,s.competition,S.analystName(state,s.annotator_id)??(s.annotator_id?'旧記録者（未対応）':'—'),s.roster_ids.map(id=>players.get(id)??'GK不明').join(' / '),m.deliveries];
  return `<tr>${values.map((value,i)=>`<td>${esc(value??'—')}${i===7?`<small>試行 ${m.attempts} · 下書き ${events.filter(e=>e.coding_status==='DRAFT').length}${draft?.coding_status==='DRAFT'&&hasContent(draft)?' · 入力途中あり':''}</small>`:''}</td>`).join('')}<td class="actions"><button data-start-session="${esc(s.session_id)}">${s.session_id===state.active_session_id?'記録を続ける':'記録開始'}</button><button data-edit-session="${esc(s.session_id)}">編集</button><button data-delete-session="${esc(s.session_id)}" class="danger">削除</button></td></tr>`;
 }).join('');
 $('#sessionList').innerHTML=`<table><thead><tr><th scope="col" aria-sort="${sessionDateDescending?'descending':'ascending'}"><button class="sort-button" data-session-sort>Date ${sessionDateDescending?'↓':'↑'}</button></th>${['Category','Match','Opponent','Competition','Analyst','GK','Events','Actions'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows||'<tr><td colspan="9" class="empty">該当する試合セッションがありません。</td></tr>'}</tbody></table>`;
}
function hasContent(ev){return Number.isFinite(ev.scene_start_ms)||!!ev.delivery_type||Object.keys(ev.coordinates??{}).length>0;}
const originalSession=()=>S.activeSessions(state).find(s=>s.session_id===editingSessionId);
const field=id=>$('#session'+id);
const selection=(key,label)=>`<option value="${esc(key)}">${esc(label)}</option>`;
function sessionSelection(){
 const category=field('Category').value,season_id=field('Season').value;
 const competition_id=field('CompetitionId').value;
 const raw=field('LeagueRound').value;
 const round_code=competition_id==='I_LEAGUE'
  ? /^\d+$/.test(raw)&&Number(raw)>0?`LEAGUE_${Number(raw)}`:''
  : field('Round').value;
 return {category,season_id,competition_id,round_code,opponent:field('Opponent').value};
}
function renderSessionOpponentHint(){
 field('OpponentHint').textContent=['B1','B2'].includes(field('Category').value)
  ? '例：〇〇大学U-22A（チーム識別名称を含む）'
  : '例：明治大学、日本大学（略称不可）';
}
function renderSessionVenueHint(){
 const definition=$(`[data-guide-venue="${field('VenueSide').value}"]`);
 field('VenueSideHint').textContent=definition?.textContent??'実際の開催区分を選択してください。';
}
function configureSessionGuide(editing){
 $('#openSessionGuide').hidden=editing;
 for(const hint of $$('#sessionForm [data-hint-for]')){
  const control=document.getElementById(hint.dataset.hintFor);
  hint.hidden=editing;
  if(editing)control.removeAttribute('aria-describedby');
  else control.setAttribute('aria-describedby',hint.id);
 }
 renderSessionOpponentHint();
 renderSessionVenueHint();
}
function openSessionGuide(){
 const guide=$('#sessionGuideDialog');
 if(guide.open)return;
 const list=$('#sessionGuideCompetitions');
 const competitions=Object.values(S.competitionsFor(field('Season').value,'A'));
 list.replaceChildren(...competitions.map(({name})=>{
  const item=document.createElement('li');
  item.textContent=name;
  return item;
 }));
 list.hidden=!competitions.length;
 $('#sessionGuideMissingSeason').hidden=!!competitions.length;
 guide.showModal();
 $('.session-guide-body').scrollTop=0;
}
function updateSessionPreview(){
 const input=sessionSelection(),old=originalSession();
 const metadata=S.matchMetadata(input);
 field('Name').textContent=metadata?.match_name??(input.competition_id==='@legacy'?old?.match_name:'')??'';
 if(!field('Name').textContent)field('Name').textContent='—';
}
function renderSessionChoices(competitionId='',roundCode='',keepLegacy=false){
 const old=originalSession();
 field('Legacy').textContent=old?.venue?'旧会場名：'+old.venue:'';
 const choices=S.competitionsFor(field('Season').value,field('Category').value);
 const competition=field('CompetitionId');
 const numbered=Object.hasOwn(choices,'I_LEAGUE');
 competition.innerHTML=selection('','選択してください')+Object.entries(choices).map(([id,c])=>selection(id,c.name)).join('');
 if(keepLegacy)competition.insertAdjacentHTML('beforeend',selection('@legacy','従来の大会・試合名を保持'));
 competition.value=keepLegacy?'@legacy':numbered?'I_LEAGUE':Object.hasOwn(choices,competitionId)?competitionId:'';
 competition.disabled=numbered&&!keepLegacy;
 field('Season').required=!keepLegacy;
 renderSessionRound(roundCode);
 if(!Object.keys(choices).length&&field('Category').value&&field('Season').value)
  field('Legacy').textContent+=(field('Legacy').textContent?' ／ ':'')+(old?'この年度の大会マスターはありません。従来の情報は保持できます。':'この年度の大会マスターはありません。');
 field('Legacy').hidden=!field('Legacy').textContent;
}
function renderSessionRound(roundCode=''){
 const input=sessionSelection(),c=S.competitionsFor(input.season_id,input.category)[input.competition_id];
 field('RoundField').hidden=!c||!!c.numbered;
 field('LeagueRoundField').hidden=!c?.numbered;
 field('Round').innerHTML=selection('','選択してください')+Object.entries(c?.rounds??{}).map(([id,r])=>selection(id,r.label)).join('');
 field('Round').value=c?.rounds&&Object.hasOwn(c.rounds,roundCode)?roundCode:'';
 field('LeagueRound').value=c?.numbered&&/^LEAGUE_\d+$/.test(roundCode)?roundCode.slice(7):'';
 updateSessionPreview();
}
function showSessionDialog(id=null){
 if(workspaceCommitInProgress||switchingSession)return;
 editingSessionId=id;
 const session=originalSession();
 if(id&&!session)return;
 $('#sessionForm').reset();
 $('#sessionDialogTitle').textContent=session?'試合情報・登録GKを編集':'試合セッションを作成';
 const date=new Date().toLocaleDateString('sv-SE');
 field('Category').value=session?.category??'';
 field('Date').value=session?.match_date??date;
 field('Season').value=session?(session.season_id??''):date.slice(0,4);
 field('Opponent').value=session?.opponent??'';
 field('Opponents').innerHTML=[...new Set(S.activeSessions(state).map(s=>s.opponent).filter(Boolean))].map(name=>selection(name,name)).join('');
 field('VenueSide').value=session?.venue_side??'';
 if(session&&!session.venue_side)field('VenueSide').options[0].textContent='従来の開催区分を保持（未設定）';
 else field('VenueSide').options[0].textContent='選択してください';
 const keepLegacy=!!session&&(!session.round_code||!Object.hasOwn(S.competitionsFor(session.season_id,session.category),session.competition_id));
 renderSessionChoices(session?.competition_id,session?.round_code,keepLegacy);
 const analysts=state.analysts;
 const legacy=!!session&&!S.analystName(state,session.annotator_id);
 field('Annotator').innerHTML=selection('',legacy?'旧記録者（未対応）を保持':'選択してください')+
  analysts.map(a=>selection(a.analyst_id,a.analyst_name+(analysts.filter(other=>other.analyst_name===a.analyst_name).length>1?'（'+a.analyst_id+'）':''))).join('')+
  selection('@new','新しいアナリストを登録');
 field('Annotator').value=legacy?'':session?.annotator_id??'';
 field('NewAnalystField').hidden=true;
 $('#sessionRosterChoices').innerHTML=state.players.length?state.players.filter(p=>canonicalPlayerId(state,p.player_id)===p.player_id||session?.roster_ids.includes(p.player_id)).map(p=>`<label><input type="checkbox" name="roster" value="${esc(p.player_id)}" ${session?.roster_ids.includes(p.player_id)?'checked':''}>${esc(p.player_name)}</label>`).join(''):'<p class="field-note">下の欄から新しいGKを登録できます。</p>';
 $('#sessionFormError').hidden=true;
 $('#sessionEditNote').textContent=session?'イベントの試合情報も更新します。過去の記録者IDは引き継ぎます。':'';
 $('#submitSession').textContent=session?'変更を保存':'登録して記録開始';
 configureSessionGuide(!!session);
 $('#sessionDialog').showModal();
}

async function commitSessionWorkspace(next){
 if(storageReadBlocked)throw Error('保存領域の読み込みエラーがあるため、先にバックアップを復元してください。');
 if(workspaceCommitInProgress||switchingSession||committingEvent)throw Error('保存処理が終わってから再度お試しください。');
 S.validateWorkspace(next);
 const resumeAutosave=!!saveTimer;
 clearTimeout(saveTimer);saveTimer=null;
 ++saveGeneration;
 workspaceCommitInProgress=true;
 const surfaces=$$('header.topbar, main, dialog');
 surfaces.forEach(el=>el.inert=true);
 try{
  await Store.save(next);
  state=next;
  stepKey=next.step_key??'scene';
  storageOK=true;
  setStatus('端末内に保存済み');
 }catch(error){
  storageOK=false;
  if(resumeAutosave)dirty();else setStatus('保存に失敗しました',true);
  throw error;
 }finally{
  surfaces.forEach(el=>el.inert=false);
  workspaceCommitInProgress=false;
 }
}
async function submitSession(ev){
 ev.preventDefault();
 if(workspaceCommitInProgress)return;
 const old=originalSession(),next=workspaceSnapshot();
 const roster=$$('#sessionRosterChoices input:checked').map(el=>el.value);
 try{
  for(const raw of field('NewPlayers').value.split(/\r?\n/)){
   const name=raw.trim().replace(/\s+/g,' ');
   if(!name)continue;
   let player=next.players.find(p=>p.player_name===name);
   if(player)player=next.players.find(p=>p.player_id===canonicalPlayerId(next,player.player_id))??player;
   if(!player){player={player_id:C.uid(),player_name:name,created_at:iso()};next.players.push(player);}
   if(!roster.includes(player.player_id))roster.push(player.player_id);
  }
  const input=sessionSelection();
  const legacyRound=!!old&&input.competition_id==='@legacy'&&input.category===old.category&&input.season_id===(old.season_id??'');
  const metadata=S.matchMetadata(input);
  const chosen=field('Annotator').value;
  const analystId=chosen==='@new'?S.registerAnalyst(next.analysts,field('NewAnalyst').value).analyst_id:chosen||old?.annotator_id||'';
  const id=old?.session_id??C.uid();
  const session={...old,...(legacyRound?{opponent:S.cleanOpponent(input.opponent)}:{...input,...metadata}),
   session_id:id,match_id:old?.match_id??C.uid(),match_date:field('Date').value,
   venue_side:field('VenueSide').value||null,annotator_id:analystId,
   recording_coverage:old?.recording_coverage??'UNKNOWN',venue:old?.venue??'',
   pitch:{length:105,width:68},roster_ids:roster,status:'ACTIVE',legacy:false,created_at:old?.created_at??iso(),updated_at:iso()};
  const errors=S.validateSessionInput(session,next,{legacyRound,legacyVenue:!!old&&!old.venue_side,legacyAnalyst:!!old&&!chosen&&!S.analystName(state,old.annotator_id)});
  if(errors.length)throw Error(errors.join(' '));
  if(old){
   S.applySessionUpdate(next,session);
   if(next.active_session_id===id&&next.draft)next.context=C.clone(next.draft.context);
  }else{
   next.sessions.push(session);
   next.revisions.push({revision_id:C.uid(),entity_type:'SESSION',session_id:id,action:'CREATE',annotator_id:analystId,changed_at:iso(),before:null,after:C.clone(session)});
  }
  await commitSessionWorkspace(next);
  undo=[];redo=[];
  $('#sessionDialog').close();
  if(old){renderAll();notify('試合情報・登録GKを更新しました。');}
  else{await activateSession(id);notify('試合セッションを作成しました。MP4を選択して記録できます。');}
 }catch(err){$('#sessionFormError').textContent=err.message;$('#sessionFormError').hidden=false;}
}

function renderDeletedSessions(){
 $('#deletedSessionsError').hidden=true;
 const list=state.sessions.filter(s=>!S.isActive(s));
 $('#deletedSessionsList').innerHTML=list.length?list.map(s=>`<div class="deleted-item"><div><strong>${esc(s.match_name)}</strong><small>${esc(s.category)} · ${esc(s.match_date)} · 削除日 ${esc(s.deleted_at?.slice(0,10))}</small></div><button data-restore-session="${esc(s.session_id)}">復元</button></div>`).join(''):'<p>削除した試合セッションはありません。</p>';
}
let sessionDeletePrompt=false;
async function changeSessionStatus(id,action){
 if(workspaceCommitInProgress||committingEvent||switchingSession||sessionDeletePrompt)return;
 const session=state.sessions.find(s=>s.session_id===id);
 if(!session)return;
 const deleting=action==='DELETE';
 if(deleting){
  const events=S.activeEvents(state).filter(e=>e.context.session_id===id);
  const complete=C.completedEvents(events).length;
  const working=(state.active_session_id===id?e():state.session_drafts[id]?.event);
  const videos=state.videos.filter(v=>v.session_id===id).length;
  sessionDeletePrompt=true;
  try{
   if(!await confirmAction('試合セッションを削除',`${session.match_name}（${session.category}・${session.match_date}）。確定 ${complete} 件、保存下書き ${events.length-complete} 件、入力途中 ${working?.coding_status==='DRAFT'&&hasContent(working)?'あり':'なし'}。映像参照 ${videos} 件は保持します。選択中の映像は再生を停止します。削除した試合セッションから復元できます。`))return;
  }finally{sessionDeletePrompt=false;}
 }
 try{
  const next=workspaceSnapshot();
  const detached=deleting&&state.active_session_id===id;
  const actor=currentSession()?.annotator_id||session.annotator_id||'legacy-unassigned';
  S.changeSessionStatus(next,id,action,{revision_id:C.uid(),annotator_id:actor,changed_at:iso()});
  await commitSessionWorkspace(next);
  if(detached){
   state.context=defaultContext();
   state.draft=C.newEvent(state.context,null);
   detachVideo();undo=[];redo=[];tagging=false;
  }
  renderAll();
  notify(deleting?'試合セッションを削除しました。':'試合セッションを復元しました。');
 }catch(error){
  const message='試合の状態を変更できません：'+(error?.message??'保存に失敗しました');
  if($('#deletedSessionsDialog').open){
   $('#deletedSessionsError').textContent=message;
   $('#deletedSessionsError').hidden=false;
  }else notify(message,true);
 }
}
field('Category').onchange=()=>{renderSessionChoices();renderSessionOpponentHint();};
field('VenueSide').onchange=renderSessionVenueHint;
field('Season').oninput=()=>renderSessionChoices();
field('Date').onchange=()=>{
 if(!originalSession()&&!field('Season').dataset.edited){field('Season').value=field('Date').value.slice(0,4);renderSessionChoices();}
};
field('Season').addEventListener('input',()=>field('Season').dataset.edited='true');
field('CompetitionId').onchange=()=>{field('Season').required=field('CompetitionId').value!=='@legacy';renderSessionRound();};
for(const id of ['Opponent','Round','LeagueRound'])field(id).oninput=updateSessionPreview;
field('Annotator').onchange=()=>field('NewAnalystField').hidden=field('Annotator').value!=='@new';
$('#createSession').onclick=()=>{delete field('Season').dataset.edited;showSessionDialog();};
$('#closeSessionDialog').onclick=()=>$('#sessionDialog').close();
$('#openSessionGuide').onclick=openSessionGuide;
$('#closeSessionGuide').onclick=()=>$('#sessionGuideDialog').close();
$('#sessionGuideDialog').addEventListener('close',()=>{
 if($('#sessionDialog').open)$('#openSessionGuide').focus();
});
$('#sessionForm').onsubmit=submitSession;
$('#sessionCategoryFilter').onchange=renderSessions;
$('#sessionSearch').oninput=renderSessions;
$('#showDeletedSessions').onclick=()=>{renderDeletedSessions();$('#deletedSessionsDialog').showModal();};
$('#closeDeletedSessions').onclick=()=>$('#deletedSessionsDialog').close();
for(const dialog of [$('#sessionDialog'),$('#deletedSessionsDialog')])
 dialog.addEventListener('cancel',event=>{if(workspaceCommitInProgress)event.preventDefault();});
document.addEventListener('click',ev=>{
 const button=ev.target.closest('button');
 if(!button)return;
 if(button.dataset.startSession)activateSession(button.dataset.startSession);
 if(button.dataset.editSession)showSessionDialog(button.dataset.editSession);
 if(button.dataset.deleteSession)changeSessionStatus(button.dataset.deleteSession,'DELETE');
 if(button.dataset.restoreSession)changeSessionStatus(button.dataset.restoreSession,'RESTORE');
});

// Delegated interactions survive panel redraws.
document.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;if(b.dataset.view)switchView(b.dataset.view);if(b.dataset.step)setStep(b.dataset.step);if(b.dataset.open)openEvent(b.dataset.open);if(b.dataset.delete)deleteEvent(b.dataset.delete);if(b.dataset.restore)restoreDeleted(b.dataset.restore);if(b.hasAttribute('data-show-deleted')){renderDeleted();$('#deletedDialog').showModal();}if(b.dataset.jump!==undefined){if(checkVideo())seek(+b.dataset.jump);}if(b.dataset.pointStep){const key=b.dataset.pointStep==='P4'&&C.isSupplyEvent(e())&&e().supply_end_type==='GK_TOUCH'?'P6':b.dataset.pointStep;if(currentSteps().some(s=>s.key===key))setStep(key);else notify('この座標は現在の接触条件では適用外です。');}});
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
const completedDatabaseEvents=()=>recordingExportEvents(state,dbFilter);
function exportCsvDataset(dataset,kind,prefix){
 const events=C.withHeightDefinitions(dataset,state.height_confirmations);
 const summaryKeys={matches:'match_id',players:'goalkeeper_id',categories:'category'};
 const rows=kind==='coordinates'?C.coordinateRows(events)
  :kind==='plays'?C.playRows(events)
  :Object.hasOwn(summaryKeys,kind)?C.summaryRows(events,summaryKeys[kind])
  :C.eventRows(events);
 download(`${prefix}-${kind}.csv`,C.csv(rows),'text/csv;charset=utf-8');
}
$('#analysisJson').onclick=()=>{
 const events=analysis(completedDatabaseEvents());
 download('gaia-analysis.json',JSON.stringify({kind:'analysis',schema_version:C.ANALYSIS_VERSION,events},null,2),'application/json');
};
$('#csvExport').onclick=()=>exportCsvDataset(
 completedDatabaseEvents(),$('#csvType').value,'gaia');

for(const id of ['sessionFrom','sessionTo'])$('#'+id).onchange=renderSessions;
$('#sessionList').onclick=event=>{if(event.target.closest('[data-session-sort]')){sessionDateDescending=!sessionDateDescending;renderSessions();$('[data-session-sort]').focus();}};
$('#dbHead').onclick=event=>{const sort=event.target.closest('[data-db-sort]')?.dataset.dbSort;if(sort){dbDescending=dbSort===sort?!dbDescending:false;dbSort=sort;renderDatabase();$(`[data-db-sort="${sort}"]`)?.focus();}};
$('#dbColumns').onchange=event=>{const key=event.target.dataset.dbColumn;if(key){event.target.checked?dbColumns.add(key):dbColumns.delete(key);renderDatabase();$(`[data-db-column="${key}"]`)?.focus();}};
$('#dbPrev').onclick=()=>{dbPage--;renderDatabase();};$('#dbNext').onclick=()=>{dbPage++;renderDatabase();};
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
async function boot(){try{const saved=await Store.load();if(saved){state=readRecording(saved);if(!state.context?.pitch)state.context=defaultContext();}setStatus('端末内のデータを復元済み');}catch(err){storageOK=false;storageReadBlocked=true;setStatus('保存領域を確認してください',true);notify('データを読み込めませんでした。元データを上書きしないよう、この画面では保存を止めています。JSONバックアップがあれば復元してください。',true);}
 if(!state.draft)state.draft=C.newEvent(state.context,null);stepKey=state.step_key??'scene';renderAll();switchView('sessions');if(e().video_id){const meta=state.videos.find(v=>v.video_id===e().video_id);$('#videoName').textContent=`再リンク待ち：${meta?.file_name??'元のMP4'}`;}}
boot();

const mergeDialog=$('#mergeBackupDialog');
const mergeLabels={players:'GK',analysts:'アナリスト',sessions:'試合',videos:'映像参照',events:'イベント',revisions:'修正履歴',session_drafts:'下書き'};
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
  mergeInput=readRecording(JSON.parse(await file.text()));
  mergeOptions={playerMatches:Object.create(null),distinctSessions:[]};
  showMergePreview();
  mergeDialog.showModal();
 }catch(error){notify('追加統合できません：'+error.message,true);}
};
$('#mergeBackupCancel').onclick=()=>mergeDialog.close();
$('#mergeBackupSaveCurrent').onclick=backup;
$('#mergeBackupCommit').onclick=async()=>{
 if(storageReadBlocked||workspaceCommitInProgress||switchingSession||committingEvent||!mergeInput)return;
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
