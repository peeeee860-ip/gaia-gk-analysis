import {pitchMarkup} from './pitch.js';
import * as C from './core.js';
import * as Store from './storage.js';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'N/A';
const time=ms=>{if(!Number.isFinite(ms))return '未指定';const s=Math.max(0,ms)/1000;return `${String(Math.floor(s/60)).padStart(2,'0')}:${(s%60).toFixed(3).padStart(6,'0')}`;};
const iso=()=>new Date().toISOString();
const defaultContext=()=>({match_id:'match-001',match_name:'',match_date:new Date().toLocaleDateString('sv-SE'),goalkeeper_id:'gk-001',player_name:'',team_name:'',opponent:'',competition:'',venue:'',season_id:'',squad_number:'',annotator_id:'analyst-01',pitch:{length:105,width:68},match_clock_offset_ms:0});
let state={schema_version:C.VERSION,events:[],videos:[],revisions:[],context:defaultContext(),draft:null,step_key:'scene'};
let view='studio',stepKey='scene',mapMode='intervention',activeVideo=null,objectURL=null,ready=false,saveTimer=null,toastTimer=null,undo=[],tagging=false,analysisFilter={excludeShots:true,airOnly:false},dbFilter={},storageOK=true,storageReadBlocked=false,saveGeneration=0;
let latestVideoTime=0,frameHandle=null;
const video=$('#video');
function notify(message,error=false){$('#toast').textContent=message;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,error?8000:4000);}
function confirmAction(title,message){const d=$('#confirmDialog');$('#confirmTitle').textContent=title;$('#confirmText').textContent=message;d.showModal();return new Promise(resolve=>{const finish=v=>{d.close();resolve(v);};$('#confirmYes').onclick=()=>finish(true);$('#confirmNo').onclick=()=>finish(false);d.oncancel=e=>{e.preventDefault();finish(false);};});}
function e(){return state.draft;}
function captureUndo(){undo.push(C.clone(e()));if(undo.length>40)undo.shift();}
function normalize(){state.draft=C.normalize(e());}
function setStatus(s,error=false){$('#saveStatus').textContent=s;$('#saveStatus').classList.toggle('error',error);}
function dirty(){clearTimeout(saveTimer);setStatus('変更を保存中…');const generation=++saveGeneration;saveTimer=setTimeout(()=>persist(generation),300);}
async function persist(generation=saveGeneration){clearTimeout(saveTimer);saveTimer=null;if(storageReadBlocked){setStatus("保存領域の読み込みエラー：元データを保護中",true);return false;}state.step_key=stepKey;try{await Store.save(state);storageOK=true;if(generation===saveGeneration)setStatus('端末内に自動保存済み');return true;}catch(err){storageOK=false;setStatus('保存失敗：JSONを書き出してください',true);notify('端末への保存に失敗しました。JSONバックアップで保護してください。',true);return false;}}
function mutation(fn,{paint=true}={}){captureUndo();fn(e());normalize();e().updated_at=iso();dirty();if(paint)renderCoding();}
function currentSteps(){return C.steps(e());}
function currentStep(){const a=currentSteps();return a.find(s=>s.key===stepKey)??a[0];}
function setStep(key){stepKey=key;state.step_key=key;dirty();renderCoding();}
function next(){const a=currentSteps(),i=a.findIndex(s=>s.key===stepKey),s=a[i];if(s?.key==='review'){completeEvent();return;}if(s?.type==='category'&&!e()[s.key]){notify('選択肢を選んでください。',true);return;}if(s?.type==='coordinate'&&!e().coordinates[s.key]){notify('位置を指定するか、欠損理由を選んでください。',true);return;}if(i<a.length-1)setStep(a[i+1].key);}
function back(){const a=currentSteps(),i=a.findIndex(s=>s.key===stepKey);if(i>0)setStep(a[i-1].key);}
function now(){return Math.round((video.readyState>=2?latestVideoTime:video.currentTime||0)*1000);}
function seek(ms){if(!activeVideo||!Number.isFinite(ms))return;video.pause();video.currentTime=Math.max(0,Math.min(video.duration||Infinity,ms/1000));latestVideoTime=video.currentTime;}
function setEventTime(ev,id,ts){
 const p=ev.coordinates;
 if(id==='P1'||id==='P2'){ev.delivery_time_ms=ts;for(const k of ['P1','P2'])if(C.isPoint(p[k]))p[k].video_timestamp_ms=ts;}
 else if(id==='P3'||id==='P4'){ev.intervention_time_ms=ts;if(ev.contact_status==='CONTACT')ev.contact_time_ms=ts;for(const k of ['P3','P4'])if(C.isPoint(p[k]))p[k].video_timestamp_ms=ts;}
 else if(id==='P5'){ev.destination_time_ms=ts;if(C.isPoint(p.P5))p.P5.video_timestamp_ms=ts;}
}
function pointTimestamp(id){const t=C.times(e());return id==='P2'&&Number.isFinite(t.delivery)?t.delivery:id==='P4'&&Number.isFinite(t.intervention)?t.intervention:now();}
function setPoint(id,x,y,preserveTime=false){const pitch=e().context.pitch;x=Math.max(0,Math.min(pitch.length,x));y=Math.max(0,Math.min(pitch.width,y));if(id==='P1'&&e().delivery_type==='THROW_IN')y=y<pitch.width/2?0:pitch.width;
 mutation(ev=>{const ts=preserveTime&&C.isPoint(ev.coordinates[id])?ev.coordinates[id].video_timestamp_ms:pointTimestamp(id);const conf=ev.coordinates[id]?.confidence??'ESTIMATED';ev.coordinates[id]=C.point(x,y,pitch,ts,ev.reverse,conf);setEventTime(ev,id,ts);});}
async function chooseFile(file){
 if(!file||!(/\.mp4$/i.test(file.name)||file.type==='video/mp4'))return notify('MP4形式のファイルを選んでください。',true);

 // Fingerprint only bounded slices; never read a long match file into memory.
 const sample=new Uint8Array(await file.slice(0,65536).arrayBuffer()),tail=new Uint8Array(await file.slice(Math.max(0,file.size-65536)).arrayBuffer());
 const combined=new Uint8Array(sample.length+tail.length);combined.set(sample);combined.set(tail,sample.length);
 let hash;if(globalThis.crypto?.subtle){hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',combined)),x=>x.toString(16).padStart(2,'0')).join('');}else{notify('HTTPSまたはlocalhostから開いてください。',true);return;}
 const fingerprint=`${file.size}:${hash}`;
 let meta=state.videos.find(v=>v.file_fingerprint===fingerprint);
 if(e().video_id&&meta?.video_id!==e().video_id&&hasDraftContent()){notify('このMP4は下書きの映像と一致しません。先に下書きを保存して新しいシーンを作成してください。',true);return;}
 if(!meta){meta={video_id:C.uid(),file_name:file.name,file_fingerprint:fingerprint,file_size:file.size,last_modified:file.lastModified,match_id:e().context.match_id,duration_ms:null,frame_rate_metadata:null,resolution:null};state.videos.push(meta);}
 if(objectURL)URL.revokeObjectURL(objectURL);activeVideo=meta;objectURL=URL.createObjectURL(file);latestVideoTime=0;ready=false;video.src=objectURL;video.load();$('#videoEmpty').hidden=true;$('#videoError').hidden=true;$('#videoName').textContent=`${file.name} · ${(file.size/1024/1024).toFixed(1)} MB · 端末内`;
 if(!e().video_id||!hasDraftContent())e().video_id=meta.video_id;
 dirty();renderAll();
}
video.addEventListener('loadedmetadata',()=>{activeVideo.duration_ms=Math.round(video.duration*1000);activeVideo.resolution={width:video.videoWidth,height:video.videoHeight};ready=true;dirty();renderTimeline();});
video.addEventListener('error',()=>{ready=false;$('#videoError').hidden=false;$('#videoError').textContent='このMP4を再生できません。ブラウザ非対応のコーデック、破損、ファイルへのアクセスを確認してください。H.264映像＋AAC音声のMP4をお試しください。';});
video.addEventListener('seeked',()=>{latestVideoTime=video.currentTime;updateClock();});
video.addEventListener('timeupdate',()=>{latestVideoTime=video.currentTime;updateClock();});
video.addEventListener('play',()=>{$('#playButton').textContent='停止';if(video.requestVideoFrameCallback)frameHandle=video.requestVideoFrameCallback(trackFrame);});
video.addEventListener('pause',()=>{$('#playButton').textContent='再生';if(frameHandle!==null&&video.cancelVideoFrameCallback)video.cancelVideoFrameCallback(frameHandle);});
function trackFrame(_,metadata){latestVideoTime=metadata.mediaTime;updateClock();if(!video.paused)frameHandle=video.requestVideoFrameCallback(trackFrame);}
function updateClock(){$('#videoTime').textContent=time(now());if($('#loopScene').checked&&e().video_id===activeVideo?.video_id&&Number.isFinite(e().scene_start_ms)&&Number.isFinite(e().scene_end_ms)&&!video.paused&&video.currentTime*1000>=e().scene_end_ms)video.currentTime=e().scene_start_ms/1000;}
function togglePlay(){if(!ready)return notify('再生できるMP4を選択してください。',true);if(video.paused)video.play().catch(err=>notify('再生を開始できません：'+err.message,true));else video.pause();}
function checkVideo(){if(!ready||e().video_id!==activeVideo?.video_id){notify('このシーンに対応するMP4を選び直してください。',true);return false;}return true;}
function tag(which){if(!checkVideo())return;mutation(ev=>{ev[which==='start'?'scene_start_ms':'scene_end_ms']=now();});tagging=which==='start';renderTimeline();}
function renderTimeline(){const meta=state.videos.find(v=>v.video_id===e().video_id),duration=meta?.duration_ms??0;$('#sceneRange').textContent=`${time(e().scene_start_ms)} – ${time(e().scene_end_ms)}`;$('#timeline').innerHTML=duration?state.events.filter(x=>x.video_id===e().video_id&&Number.isFinite(x.scene_start_ms)).map(x=>`<button class="${x.coding_status==='DRAFT'?'draft':''}" data-open="${esc(x.event_id)}" title="${esc(x.context.player_name)} ${time(x.scene_start_ms)}" style="left:${x.scene_start_ms/duration*100}%;width:${Math.max(.5,((x.scene_end_ms??x.scene_start_ms+1000)-x.scene_start_ms)/duration*100)}%"></button>`).join(''):'';}
function renderCoding(){
 normalize();const a=currentSteps();if(!a.some(s=>s.key===stepKey))stepKey=a[0].key;const s=currentStep(),i=a.findIndex(x=>x.key===s.key);
 $('#progressBar').style.width=`${(i+1)/a.length*100}%`;
 $('#stepTabs').innerHTML=a.map((t,j)=>`<button data-step="${t.key}" class="${j===i?'current':hasValue(t)?'done':''}" title="${esc(t.label)}" aria-label="${j+1} ${esc(t.label)}" ${j===i?'aria-current="step"':''}>${j+1}</button>`).join('');
 const conf=s.type==='category'?e().confidence[s.key]??'CLEAR':s.type==='coordinate'?e().coordinates[s.key]?.confidence??'ESTIMATED':null;
 const header=`<span class="step-label">STEP ${String(i+1).padStart(2,'0')} / ${a.length}</span><div class="step-header"><h3>${esc(s.label)}</h3>${conf?`<select id="confidence" class="confidence-select" aria-label="この項目の判定確信度">${Object.entries(C.CONFIDENCE).map(([k,v])=>`<option value="${k}" ${k===conf?'selected':''}>${v}</option>`).join('')}</select>`:''}</div>`;
 let html='';
 if(s.type==='scene')html=sceneForm();
 if(s.type==='category')html=`<div class="options">${Object.entries(C.BOOK[s.key].options).map(([k,v],j)=>`<button data-option="${k}" class="${e()[s.key]===k?'selected':''}"><span class="option-number">${j+1}</span>${v}</button>`).join('')}</div>${categoryNote(s.key)}`;
 if(s.type==='coordinate')html=coordinateForm(s.key);
 if(s.type==='observation')html=observationForm();
 if(s.type==='review')html=reviewForm();
 $('#codingBody').innerHTML=header+html;
 $('#backStep').disabled=i===0;$('#nextStep').textContent=s.type==='review'?'イベントを保存':'確定して次へ';
 $('#confidence')?.addEventListener('change',ev=>mutation(x=>{if(s.type==='category')x.confidence[s.key]=ev.target.value;else if(x.coordinates[s.key])x.coordinates[s.key].confidence=ev.target.value;}));
 bindStep(s);renderPitch();renderTimeline();
}
function hasValue(s){return s.type==='category'?!!e()[s.key]:s.type==='coordinate'?!!e().coordinates[s.key]:s.key==='scene'?Number.isFinite(e().scene_end_ms):false;}
function inputField(title,key,value,type='text',extra=''){return `<label>${title}<input data-field="${key}" type="${type}" value="${esc(value)}" ${extra}></label>`;}
function sceneForm(){const c=e().context;return `<p class="field-note">開始・終了をマークして、試合と選手を設定します。IDを変えると別の試合・GKとして集計されます。</p><div class="form-grid">
${inputField('試合名','context.match_name',c.match_name)}${inputField('GK名','context.player_name',c.player_name)}${inputField('試合ID','context.match_id',c.match_id)}${inputField('GK ID','context.goalkeeper_id',c.goalkeeper_id)}${inputField('試合日','context.match_date',c.match_date,'date')}${inputField('分析者ID','context.annotator_id',c.annotator_id)}
<label>ピリオド<select data-field="period">${[['1','前半'],['2','後半'],['ET1','延長前半'],['ET2','延長後半']].map(([k,v])=>`<option value="${k}" ${e().period===k?'selected':''}>${v}</option>`).join('')}</select></label>${inputField('映像0秒時の試合時計（分）','context.clock_minutes',c.match_clock_offset_ms/60000,'number','step="0.1"')}
${inputField('ピッチ縦（m）','pitch.length',c.pitch.length,'number','min="33" max="150" step="0.01"')}${inputField('ピッチ横（m）','pitch.width',c.pitch.width,'number','min="40.32" max="120" step="0.01"')}
<label class="wide check-field"><input data-field="reverse" type="checkbox" ${e().reverse?'checked':''}> 会場座標で自陣ゴールが右：保存時に180°反転</label>
${inputField('シーン開始（秒）','scene_start_ms',Number.isFinite(e().scene_start_ms)?e().scene_start_ms/1000:'','number','step="0.001" min="0"')}${inputField('シーン終了（秒）','scene_end_ms',Number.isFinite(e().scene_end_ms)?e().scene_end_ms/1000:'','number','step="0.001" min="0"')}
<details class="wide"><summary>試合の追加情報</summary><div class="form-grid">${inputField('チーム','context.team_name',c.team_name)}${inputField('対戦相手','context.opponent',c.opponent)}${inputField('大会','context.competition',c.competition)}${inputField('会場','context.venue',c.venue)}${inputField('シーズン','context.season_id',c.season_id)}${inputField('背番号','context.squad_number',c.squad_number)}</div></details></div>`;}
function categoryNote(k){const messages={gk_action:'動作の種類を記録します。キャッチ動作は、保持成立を意味しません。',delivery_height:'実測高度ではなく、目視の暫定分類です。',shot_conceded:'介入から原則5秒以内。守備側保持・ゴール・アウト等で観測を終了します。',goal_conceded:'失点の有無を記録します。介入が失点原因であるとは断定しません。',pressure_status:'映像から観測できる競合・物理的干渉だけを記録します。'};return messages[k]?`<p class="field-note" style="margin-top:14px">${messages[k]}</p>`:'';}
function coordinateForm(id){const p=e().coordinates[id],pitch=e().context.pitch,t=C.times(e()),ts=id==='P1'||id==='P2'?t.delivery:id==='P3'||id==='P4'?t.intervention:t.destination;
 return `<p class="field-note">${id==='P2'?'供給時の両足の中間地点を指定。P1と同じ時刻で記録します。':id==='P3'?'接触・試行時の身体中心の地面への投影位置。':id==='P4'?'最初のボール接触位置の地面への投影。P3と同じ時刻で記録します。':id==='P5'?'次の選手の接触・アウト・静止の位置。地面へのバウンドは到達に含めません。':'供給の瞬間へ映像を移動し、ピッチ上で位置を指定。スローインはタッチラインに自動配置します。'}</p>
${p?`<div class="point-readout">${C.isPoint(p)?`正規化後：X ${fmt(p.x_m,2)} m / Y ${fmt(p.y_m,2)} m<br>映像 ${time(p.video_timestamp_ms)}`:`座標：${C.MISSING[p.missing_reason]}`}</div>`:''}
<div class="coordinate-fields"><label class="field">会場X（m）<input id="pointX" type="number" min="0" max="${pitch.length}" step="0.01" value="${C.isPoint(p)?fmt(p.original_x_m??p.x_m,2):''}"></label><label class="field">会場Y（m）<input id="pointY" type="number" min="0" max="${pitch.width}" step="0.01" value="${C.isPoint(p)?fmt(p.original_y_m??p.y_m,2):''}"></label><button id="applyPoint">座標を設定</button></div>
<div class="point-actions"><button id="pointTime">現在時刻を設定</button>${Number.isFinite(ts)?`<button data-jump="${ts}">${time(ts)} を表示</button>`:''}<button data-missing="UNKNOWN">判別不能</button><button data-missing="VIDEO_UNAVAILABLE">映像不足</button></div><p class="field-note" style="margin-top:12px">座標が不明でも供給・介入の映像時刻を設定してください。座標を入力したら「確定して次へ」。</p>`;}
function observationForm(){const t=C.times(e());return `<p class="field-note">介入 ${time(t.intervention)} から原則5秒。守備側の保持・ゴール・アウト等の時点で早期終了します。映像不足は前の項目で指定してください。</p><div class="form-grid">${inputField('観測終了（映像秒）','observation_end_ms',Number.isFinite(e().observation_end_ms)?e().observation_end_ms/1000:'','number','step="0.001" min="0"')}</div><div class="point-actions" style="margin-top:15px"><button id="observationNow">現在の時刻</button><button id="observationFive" ${Number.isFinite(t.intervention)?'':'disabled'}>介入の5秒後</button></div><label class="field" style="margin-top:15px">メモ<textarea data-field="notes" class="notes-field">${esc(e().notes??'')}</textarea></label>`;}
function reviewForm(){const issues=C.validate(e(),state.events),t=C.times(e());return `${issues.length?`<div class="error-box"><strong>保存前に確認してください</strong><ul>${issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:'<div class="success-box">入力の整合性を確認できました。イベントを保存できます。</div>'}<div class="review-grid"><div class="review-row"><small>試合 / GK</small><button data-step="scene">${esc(e().context.match_name)} / ${esc(e().context.player_name)}</button></div><div class="review-row"><small>シーン / 供給時刻</small><span>${time(e().scene_start_ms)}–${time(e().scene_end_ms)} / ${time(t.delivery)}</span></div>${currentSteps().filter(s=>s.type==='category'||s.type==='coordinate').map(s=>`<div class="review-row"><small>${s.label}</small><button data-step="${s.key}">${s.type==='category'?esc(C.label(s.key,e()[s.key])):C.isPoint(e().coordinates[s.key])?`X ${fmt(e().coordinates[s.key].x_m,2)} / Y ${fmt(e().coordinates[s.key].y_m,2)}`:C.MISSING[e().coordinates[s.key]?.missing_reason]??'未入力'}</button></div>`).join('')}</div><p class="field-note" style="margin-top:15px">直近の修正履歴：${state.revisions.filter(r=>r.event_id===e().event_id).length}件。下書きは分析に含まれません。</p>`;}
function bindStep(s){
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
  $('#pointTime').onclick=()=>{if(checkVideo())mutation(ev=>setEventTime(ev,s.key,now()));};
  $$('[data-missing]').forEach(b=>b.onclick=()=>{mutation(ev=>{ev.coordinates[s.key]=C.missing(b.dataset.missing);if(checkVideo())setEventTime(ev,s.key,pointTimestamp(s.key));});});
 }
 $('#observationNow')?.addEventListener('click',()=>{if(checkVideo())mutation(ev=>ev.observation_end_ms=now());});
 $('#observationFive')?.addEventListener('click',()=>mutation(ev=>ev.observation_end_ms=C.times(ev).intervention+5000));
}
function chooseOption(value){const s=currentStep();if(s.type!=='category')return;const oldType=e()[s.key];mutation(ev=>{ev[s.key]=value;ev.confidence[s.key]??='CLEAR';if(s.key==='gk_action'&&oldType!==value)delete ev.catch_completion;});if($('#autoNext').checked)next();}

function renderPitch(){const pitch=e().context.pitch,s=currentStep(),span=$('#pitchZoom').value==='third'?Math.min(25,pitch.length/2):pitch.length/2,minX=e().reverse?pitch.length-span:0,maxX=e().reverse?pitch.length:span;
 const points=Object.entries(e().coordinates).filter(([,p])=>C.isPoint(p));
 const xy=p=>[p.original_x_m??(e().reverse?pitch.length-p.x_m:p.x_m),p.original_y_m??(e().reverse?pitch.width-p.y_m:p.y_m)];
 let overlay='';for(const [a,b]of [['P1','P4'],['P2','P3'],['P4','P5']]){const pa=e().coordinates[a],pb=e().coordinates[b];if(C.isPoint(pa)&&C.isPoint(pb)){const [x1,y1]=xy(pa),[x2,y2]=xy(pb);overlay+=`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${C.COLORS[b]}" stroke-width=".35" opacity=".55" stroke-dasharray="1 1"/>`;}}
 overlay+=points.map(([id,p])=>{const [x,y]=xy(p);return `<g data-point="${id}" tabindex="0" role="button" aria-label="${C.POINTS[id]} ${fmt(x,2)} ${fmt(y,2)}" style="cursor:grab"><circle cx="${x}" cy="${y}" r="${s.key===id?1.5:1.15}" fill="${id==='P3'?'white':C.COLORS[id]}" stroke="#111111" stroke-width=".25"/><text transform="rotate(${e().reverse?90:-90} ${x} ${y})" x="${x+1.8}" y="${y-1.4}" font-size="2.4" font-family="system-ui,sans-serif" fill="${C.COLORS[id]}">${id}</text></g>`;}).join('');
 $('#pitchContainer').innerHTML=pitchMarkup(pitch,{minX,maxX,lanes:$('#sideLanes').checked,title:e().reverse?'自陣ゴール：上（会場座標を180°正規化）':'自陣ゴール：上',overlay});
 $('#pitchContainer svg').classList.toggle('active-point',s.type==='coordinate');
 $('#pointLegend').innerHTML=Object.entries(C.POINTS).map(([id,name])=>`<button class="point-chip ${s.key===id?'active':''}" data-point-step="${id}"><i class="point-dot" style="background:${C.COLORS[id]}"></i>${id} ${name}${C.isPoint(e().coordinates[id])?' ✓':''}</button>`).join('');
 $('#pitchHint').textContent=s.type==='coordinate'?`${s.key} ${s.label}を指定（座標は映像からの推定）`:'マーカーをドラッグして位置修正・ダブルクリックで映像へ';
 const svg=$('#pitchContainer svg');let drag=null;
 const svgXY=ev=>{const p=svg.createSVGPoint();p.x=ev.clientX;p.y=ev.clientY;return p.matrixTransform(svg.querySelector('[data-pitch-plane]').getScreenCTM().inverse());};
 svg.addEventListener('pointerdown',ev=>{const p=svgXY(ev),id=ev.target.closest('[data-point]')?.dataset.point;if(id){ev.preventDefault();drag={id,start:p,last:p,moved:false};svg.setPointerCapture(ev.pointerId);}});
 svg.addEventListener('pointermove',ev=>{if(!drag)return;const p=svgXY(ev);drag.last=p;if(Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>.2)drag.moved=true;const marker=svg.querySelector(`[data-point="${drag.id}"]`);marker.setAttribute('transform',`translate(${p.x-drag.start.x} ${p.y-drag.start.y})`);});
 svg.addEventListener('pointerup',ev=>{if(drag){const d=drag;drag=null;if(d.moved){if(checkVideo())setPoint(d.id,d.last.x,d.last.y,true);else renderPitch();}else if(s.type==='coordinate'&&s.key===d.id){seek(e().coordinates[d.id].video_timestamp_ms);}else setStep(d.id);return;}if(s.type!=='coordinate')return;const p=svgXY(ev);if(p.x<minX||p.x>maxX||p.y<0||p.y>pitch.width)return;if(checkVideo())setPoint(s.key,p.x,p.y);});
 svg.addEventListener('pointercancel',()=>{drag=null;renderPitch();});
 svg.addEventListener('dblclick',ev=>{const id=ev.target.closest('[data-point]')?.dataset.point;if(id&&C.isPoint(e().coordinates[id]))seek(e().coordinates[id].video_timestamp_ms);});
 svg.addEventListener('keydown',ev=>{const id=ev.target.closest('[data-point]')?.dataset.point;if(id&&ev.key==='Enter'){ev.preventDefault();seek(e().coordinates[id].video_timestamp_ms);setStep(id);}});
}
async function saveAsDraft(){e().coding_status='DRAFT';await upsert('DRAFT');renderAll();notify('下書きを保存しました。');}
async function upsert(status){
 normalize();const item=C.clone(e());item.coding_status=status;item.updated_at=iso();const i=state.events.findIndex(x=>x.event_id===item.event_id),before=i>=0?C.clone(state.events[i]):null;
 if(i>=0)state.events[i]=item;else state.events.push(item);
 state.revisions.push({revision_id:C.uid(),event_id:item.event_id,action:before?'UPDATE':'CREATE',annotator_id:item.context.annotator_id,changed_at:iso(),before,after:C.clone(item),codebook_version:C.VERSION});
 state.draft=C.clone(item);state.context=C.clone(item.context);return persist();
}
async function completeEvent(){normalize();const issues=C.validate(e(),state.events);if(issues.length){notify(issues[0],true);setStep('review');return;}if(await upsert('COMPLETE')){notify('イベントを保存しました。分析に反映しています。');renderAll();} }
async function openEvent(id){const found=state.events.find(x=>x.event_id===id);if(!found)return;
 if(e().event_id!==id&&hasDraftContent())await upsert(e().coding_status==='COMPLETE'&&C.validate(e(),state.events).length===0?'COMPLETE':'DRAFT');
 state.draft=C.clone(found);stepKey=found.coding_status==='COMPLETE'?'review':'scene';undo=[];tagging=false;switchView('studio');renderAll();dirty();
 if(activeVideo?.video_id===found.video_id)seek(found.scene_start_ms);else notify(`映像を再リンクしてください：${state.videos.find(v=>v.video_id===found.video_id)?.file_name??'元のMP4'}`);
}
function hasDraftContent(){return Number.isFinite(e().scene_start_ms)||Object.keys(e().coordinates).length||e().delivery_type;}
async function startNew(){if(hasDraftContent())await upsert(e().coding_status==='COMPLETE'&&C.validate(e(),state.events).length===0?'COMPLETE':'DRAFT');state.draft=C.newEvent(state.context,activeVideo);stepKey='scene';undo=[];tagging=false;dirty();renderAll();}
async function deleteEvent(id){const item=state.events.find(x=>x.event_id===id);if(!item)return;if(!await confirmAction('イベントを削除',`${item.context.player_name} / ${time(item.scene_start_ms)} のイベントを削除します。削除前の値はJSON内の修正履歴に保持します。`))return;state.revisions.push({revision_id:C.uid(),event_id:id,action:'DELETE',annotator_id:state.context.annotator_id,changed_at:iso(),before:C.clone(item),after:null,codebook_version:C.VERSION});state.events=state.events.filter(x=>x.event_id!==id);if(e().event_id===id){state.draft=C.newEvent(state.context,activeVideo);stepKey='scene';}await persist();renderAll();}
function renderRecent(){const a=[...state.events].sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,8);$('#recentList').innerHTML=a.length?a.map((x,i)=>`<div class="recent-item"><span class="event-number">${String(state.events.indexOf(x)+1).padStart(2,'0')}</span><div class="details"><strong>${esc(x.context.player_name||'GK未設定')} / ${esc(C.label('gk_action',x.gk_action))}</strong><small>${time(x.scene_start_ms)} · ${esc(x.context.match_name||'試合未設定')}</small></div><span class="badge ${x.coding_status==='DRAFT'?'draft':''}">${x.coding_status==='COMPLETE'?'完了':'下書き'}</span><button data-open="${esc(x.event_id)}" class="small">開く</button></div>`).join(''):'<div class="empty">まだイベントはありません。<br>映像を読み込み、最初のシーンをマークしましょう。</div>';$('#eventCount').textContent=state.events.length;}
function switchView(name){view=name;for(const v of ['studio','database','analytics'])$(`#${v}View`).hidden=v!==name;$$('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===name);b.setAttribute('aria-pressed',String(b.dataset.view===name));});$('#pageTitle').textContent={studio:'コーディングスタジオ',database:'イベントデータベース',analytics:'GK介入の集計・空間分析'}[name];if(name==='database')renderDatabase();if(name==='analytics')renderAnalytics();}
function uniqueContext(key,name){const map=new Map();for(const x of state.events)map.set(x.context[key],x.context[name]);return [...map.entries()];}
function selectFilter(key,title,options,f){return `<label>${title}<select data-filter="${key}"><option value="">すべて</option>${options.map(([k,v])=>`<option value="${esc(k)}" ${f[key]===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;}
function renderFilters(where,f,isAnalysis){const options=key=>Object.entries(C.BOOK[key].options);$(where).innerHTML=selectFilter('player','GK',uniqueContext('goalkeeper_id','player_name'),f)+selectFilter('match','試合',uniqueContext('match_id','match_name'),f)+selectFilter('period','ピリオド',[['1','前半'],['2','後半'],['ET1','延長前半'],['ET2','延長後半']],f)+selectFilter('action','GK動作',options('gk_action'),f)+selectFilter('side','供給サイド',[['LEFT','左'],['RIGHT','右'],['UNKNOWN','不明']],f)+selectFilter('delivery','供給方法',options('delivery_type'),f)+selectFilter('pressure','競合',options('pressure_status'),f)+`<label>開始日<input data-filter="from" type="date" value="${esc(f.from??'')}"></label><label>終了日<input data-filter="to" type="date" value="${esc(f.to??'')}"></label>${isAnalysis?`<label class="filter-check"><input data-filter="excludeShots" type="checkbox" ${f.excludeShots?'checked':''}>直接シュートを除外</label><label class="filter-check"><input data-filter="airOnly" type="checkbox" ${f.airOnly?'checked':''}>グラウンダーを除外</label>`:`<label>検索<input data-filter="search" value="${esc(f.search??'')}" placeholder="選手・試合・メモ"></label>`}<span class="filter-total">${C.filterEvents(state.events,f).filter(x=>!isAnalysis||x.coding_status==='COMPLETE').length} 件${isAnalysis?' / 完了イベント':''}</span>`;
 $(where).querySelectorAll('[data-filter]').forEach(el=>el.addEventListener('change',()=>{f[el.dataset.filter]=el.type==='checkbox'?el.checked:el.value;isAnalysis?renderAnalytics():renderDatabase();}));}
function renderDatabase(){renderFilters('#dbFilters',dbFilter,false);const a=C.filterEvents(state.events,dbFilter);$('#eventTable').innerHTML=a.length?a.map(x=>`<tr><td class="number">${time(x.scene_start_ms)}<small>${esc(x.context.match_name)} · ${esc(x.context.match_date)}</small></td><td>${esc(x.context.player_name)}<small>${esc(x.context.goalkeeper_id)}</small></td><td>${esc(C.label('delivery_type',x.delivery_type))}<small>${esc(C.label('gk_action',x.gk_action))}</small></td><td>${esc(C.label('contact_status',x.contact_status))}<small>${esc(C.label('immediate_outcome',x.immediate_outcome))}</small></td><td><span class="badge ${x.coding_status==='DRAFT'?'draft':''}">${x.coding_status==='COMPLETE'?'完了':'下書き'}</span></td><td class="actions"><button data-open="${esc(x.event_id)}" class="small">映像・編集</button><button data-delete="${esc(x.event_id)}" class="small danger">削除</button></td></tr>`).join(''):'<tr><td colspan="6" class="empty">対象イベントはありません。</td></tr>';}
const RATE_NAMES={contact:'接触成立率',secured_share:'保持成立キャッチの構成比',catch_completion:'キャッチ保持成立率',punch_share:'パンチング構成比',punch_contact:'パンチング接触率',team_possession:'自チーム保持率',shot:'シュートを許した割合',goal:'失点があった割合'};
const METRIC_NAMES={starting_depth:'GK初期深度 (m)',contact_depth:'接触深度 (m)',gk_displacement:'GK直線変位 (m)',punch_distance:'パンチング直線距離 (m)',deflection_distance:'ディフレクション直線距離 (m)',delivery_to_intervention:'供給→介入 (s)',delivery_to_contact:'供給→接触 (s)',contact_to_destination:'接触→到達 (s)',displacement_speed:'直線変位速度 (m/s)'};
const MAPS={delivery:'供給位置',intervention:'介入位置',displacement:'GK変位',punch:'パンチング方向',heatmap:'接触ヒートマップ',contact:'接触・非接触'};
function analysisEvents(){return C.filterEvents(state.events,analysisFilter).filter(x=>x.coding_status==='COMPLETE');}
const pct=r=>r.value===null?'N/A':`${fmt(r.value*100,1)}%`;
function renderAnalytics(){renderFilters('#analysisFilters',analysisFilter,true);const a=analysisEvents(),m=C.metrics(a);$('#kpis').innerHTML=[['介入試行',`${m.attempts}`,`接触 ${m.contacts} / 非接触 ${m.no_contacts} / 不明 ${m.attempts-m.contacts-m.no_contacts}`],['接触成立率',pct(m.rates.contact),`${m.rates.contact.numerator} / ${m.rates.contact.denominator} · 欠損 ${m.rates.contact.missing}`],['保持成立キャッチ',`${m.catches_secured}`,`パンチング ${m.punches} / ディフレクション ${m.deflections}`],['平均接触深度',`${fmt(m.spatial.contact_depth.mean)}<em>m</em>`,`有効 ${m.spatial.contact_depth.n} / 欠損 ${m.spatial.contact_depth.missing}`]].map(([name,v,sub])=>`<div class="kpi"><label>${name}</label><strong>${v}</strong><small>${sub}</small></div>`).join('');
 $('#rateStats').innerHTML=Object.entries(m.rates).map(([k,r])=>`<div class="rate-row"><span>${RATE_NAMES[k]}<small>分子 ${r.numerator} / 分母 ${r.denominator} · 欠損 ${r.missing}</small></span><strong>${pct(r)}</strong></div>`).join('');
 $('#spatialStats').innerHTML=`<table><thead><tr><th>指標</th><th>有効n</th><th>欠損</th><th>平均</th><th>中央値</th><th>標本SD</th><th>最小</th><th>最大</th><th>Q1</th><th>Q3</th><th>IQR</th><th>P90</th></tr></thead><tbody>${Object.entries(m.spatial).map(([k,s])=>`<tr><td>${METRIC_NAMES[k]}</td><td>${s.n}</td><td>${s.missing}</td>${['mean','median','sd','min','max','q1','q3','iqr','p90'].map(k=>`<td>${fmt(s[k],2)}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="fineprint">距離は2地点間の直線距離。変位速度は走速度ではありません。時間差が0以下の場合は算出しません。適用外は母数から除外し、対象内の欠損を表示します。</p>`;
 renderAnalysisMap();renderComparison(a);
}
function renderComparison(a){const by=$('#compareBy').value;const group=e=>({player:e.context.goalkeeper_id,match:e.context.match_id,period:e.period,side:C.side(e),delivery:e.delivery_type,action:e.gk_action,pressure:e.pressure_status,month:e.context.match_date?.slice(0,7)})[by];const groups=[...new Set(a.map(group))];
 $('#comparison').innerHTML=`<table><thead><tr><th>条件</th><th>試合n / GK n</th><th>介入n</th><th>接触率 (分子/分母・欠損)</th><th>保持成立n</th><th>平均接触深度 (有効/欠損)</th><th>供給条件</th></tr></thead><tbody>${groups.map(key=>{const ev=a.filter(e=>group(e)===key),m=C.metrics(ev),r=m.rates.contact,s=m.spatial.contact_depth;let name=key;if(by==='player')name=ev[0].context.player_name;if(by==='match')name=ev[0].context.match_name;if(by==='action')name=C.label('gk_action',key);if(by==='delivery')name=C.label('delivery_type',key);if(by==='pressure')name=C.label('pressure_status',key);return `<tr><td>${esc(name)}</td><td>${new Set(ev.map(e=>e.context.match_id)).size} / ${new Set(ev.map(e=>e.context.goalkeeper_id)).size}</td><td>${m.attempts}</td><td>${pct(r)} (${r.numerator}/${r.denominator}・${r.missing})</td><td>${m.catches_secured}</td><td>${fmt(s.mean)} m (${s.n}/${s.missing})</td><td>${[...new Set(ev.map(e=>C.label('delivery_type',e.delivery_type)))].map(esc).join(' / ')}</td></tr>`;}).join('')||'<tr><td colspan="7" class="empty">完了イベントを保存すると比較できます。</td></tr>'}</tbody></table>`;
}
function mapProjection(p,e,pitch){return {x:p.x_normalized*pitch.length,y:p.y_normalized*pitch.width};}
function mapDot(p,e,pitch,color,r=1){const v=mapProjection(p,e,pitch);if(mapMode==='contact'&&e.contact_status==='NO_CONTACT')return `<path data-map-event="${esc(e.event_id)}" tabindex="0" role="button" aria-label="${esc(e.context.player_name)} 非接触" d="M${v.x} ${v.y-r*1.4}l${r*1.3} ${r*2.4}h${-r*2.6}Z" fill="white" stroke="#111" stroke-width=".25"/>`;const hollow=mapMode==='intervention'&&r===1;return `<circle data-map-event="${esc(e.event_id)}" tabindex="0" role="button" aria-label="${esc(e.context.player_name)} ${time(e.scene_start_ms)}" cx="${v.x}" cy="${v.y}" r="${r}" fill="${hollow?'white':color}" stroke="#111111" stroke-width=".25"><title>${esc(e.context.player_name)} ${time(e.scene_start_ms)}</title></circle>`;}
function mapLine(pa,pb,e,pitch,color='#202020'){const a=mapProjection(pa,e,pitch),b=mapProjection(pb,e,pitch);return `<g data-map-event="${esc(e.event_id)}" tabindex="0" role="button" aria-label="${esc(e.context.player_name)} ${time(e.scene_start_ms)}"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${color}" stroke-width=".55" marker-end="url(#vectorHead)"/><circle cx="${a.x}" cy="${a.y}" r=".7" fill="${color}"/><title>${esc(e.context.player_name)} ${time(e.scene_start_ms)}</title></g>`;}
function mapData(a,pitch){let overlay='',n=0;
 if(mapMode==='heatmap'){
  const cols=21,rows=14,grid=new Map();for(const e of a){const p=e.coordinates.P4;if(e.contact_status!=='CONTACT'||!C.isPoint(p))continue;n++;const col=Math.min(cols-1,Math.floor(p.x_normalized*cols)),row=Math.min(rows-1,Math.floor(p.y_normalized*rows)),k=`${col},${row}`;grid.set(k,(grid.get(k)??0)+1);}const max=Math.max(1,...grid.values());for(const [k,v]of grid){const [x,y]=k.split(',').map(Number);overlay+=`<rect x="${x*pitch.length/cols}" y="${y*pitch.width/rows}" width="${pitch.length/cols}" height="${pitch.width/rows}" fill="#333333" opacity="${.15+.7*v/max}"><title>${v}件</title></rect>`;}
 }else for(const e of a){const p=e.coordinates;
  if(mapMode==='delivery'&&C.isPoint(p.P1)){overlay+=mapDot(p.P1,e,pitch,'#202020');n++;if(C.isPoint(p.P4))overlay+=mapLine(p.P1,p.P4,e,pitch,'#666666');}
  if(mapMode==='intervention'&&C.isPoint(p.P3)){overlay+=mapDot(p.P3,e,pitch,'#444444');n++;if(e.contact_status==='CONTACT'&&C.isPoint(p.P4))overlay+=mapDot(p.P4,e,pitch,'#202020',.7);}
  if(mapMode==='displacement'&&C.isPoint(p.P2)&&C.isPoint(p.P3)){overlay+=mapLine(p.P2,p.P3,e,pitch);n++;}
  if(mapMode==='punch'&&e.gk_action==='PUNCH'&&e.contact_status==='CONTACT'&&C.isPoint(p.P4)&&C.isPoint(p.P5)){overlay+=mapLine(p.P4,p.P5,e,pitch);n++;}
  if(mapMode==='contact'){const use=e.contact_status==='CONTACT'?p.P4:p.P3;if(C.isPoint(use)){overlay+=mapDot(use,e,pitch,e.contact_status==='CONTACT'?'#202020':e.contact_status==='NO_CONTACT'?'#ffffff':'#888888');n++;}}
 }
 return {overlay,n};
}
function filterDescription(a){const players=[...new Set(a.map(e=>e.context.player_name))].join('・')||'選手未指定',dates=a.map(e=>e.context.match_date).sort();const filters=Object.entries(analysisFilter).filter(([,v])=>v).map(([k,v])=>`${{player:'GK',match:'試合',period:'期',action:'動作',side:'供給サイド',delivery:'供給',pressure:'競合',from:'開始',to:'終了',excludeShots:'直接シュート除外',airOnly:'グラウンダー除外'}[k]??k}=${v===true?'有効':v}`).join(' / ');return {players,period:dates.length?`${dates[0]}–${dates.at(-1)}`:'期間未指定',filters:filters||'すべて'};}
function analysisPitch(a){const sizes=new Set(a.map(e=>`${e.context.pitch.length}x${e.context.pitch.width}`));return sizes.size===1?C.clone(a[0].context.pitch):{length:105,width:68};}
function renderAnalysisMap(){const a=analysisEvents(),pitch=analysisPitch(a),data=mapData(a,pitch),desc=filterDescription(a);$('#mapTabs').innerHTML=Object.entries(MAPS).map(([k,v])=>`<button data-map="${k}" class="${mapMode===k?'active':''}">${v}</button>`).join('');$('#analysisMap').innerHTML=pitchMarkup(pitch,{maxX:pitch.length/2,title:`${MAPS[mapMode]} · ${desc.players} · 有効 ${data.n} / 対象 ${a.length}`,overlay:data.overlay});$('#mapNote').textContent=`${mapMode==='heatmap'?'21×14セルの件数ヒートマップ（KDEではありません）。 ':''}${{delivery:'黒丸：供給位置 / 線：接触位置まで',intervention:'白丸：身体位置 / 黒丸：接触位置',displacement:'線：初期位置→身体介入位置',punch:'線：接触位置→到達位置',heatmap:'グレーの濃さ：接触件数',contact:'黒丸：接触位置 / 白三角：非接触の身体位置 / 灰色：接触不明'}[mapMode]}。有効 ${data.n} / 対象 ${a.length}。自陣ハーフコートを実寸比で表示。寸法が異なるイベントを混在させた場合のみ105×68mへ正規化。`;$('#mapEventDetails').innerHTML='';}
function inspectMapEvent(id){const ev=state.events.find(e=>e.event_id===id);if(!ev)return;const d=C.derived(ev);$('#mapEventDetails').innerHTML=`<strong>${esc(ev.context.player_name)} / ${esc(ev.context.match_name)}</strong><br>${time(ev.scene_start_ms)} · ${esc(C.label('gk_action',ev.gk_action))} · ${esc(C.label('contact_status',ev.contact_status))}<br>GK変位 ${fmt(d.gk_displacement)}m / パンチ距離 ${fmt(d.punch_distance)}m / 方向 ${fmt(d.punch_direction)}° <button data-open="${esc(id)}" class="small">映像・イベントへ</button>`;}
function exportMap(){const a=analysisEvents(),pitch=analysisPitch(a),data=mapData(a,pitch),d=filterDescription(a);const max=pitch.width,W=pitch.length/2;const lines=[`${d.players} / ${d.period}`,d.filters,`有効 n=${data.n} / 対象 N=${a.length} / GKの潜在的守備範囲を示すものではありません`,{delivery:'黒丸：供給 / 線：供給→接触',intervention:'白丸：身体 / 黒丸：接触',displacement:'矢印：初期位置→介入時身体位置',punch:'矢印：接触→到達位置（直線距離）',heatmap:'21×14セルの接触件数 / グレーが濃いほど多い（KDEなし）',contact:'黒丸：接触 / 白三角：非接触の身体位置 / 灰：不明'}[mapMode], `表示範囲 ${pitch.length/2}×${pitch.width}m（自陣ハーフコート） / 複数寸法の混在時は正規化 / 手動推定座標`];
 // Wrap long metadata so filter conditions and player names stay inside the export.
 const wrapped=lines.flatMap(line=>{const out=[];let buf='',units=0;for(const ch of line){const width=/[\u0020-\u007e]/.test(ch)?.56:1;if(units+width>max/1.7-2){out.push(buf);buf='';units=0;}buf+=ch;units+=width;}if(buf)out.push(buf);return out;});
 const footer=wrapped.map((line,i)=>`<text x="0" y="${W+9+i*3.5}" font-family="system-ui,sans-serif" font-size="1.7" fill="#333333">${esc(line)}</text>`).join('');return pitchMarkup(pitch,{maxX:pitch.length/2,title:`GAIA | ${MAPS[mapMode]}`,overlay:data.overlay,footer,height:wrapped.length*3.5+8});}
function download(name,content,type){const blob=content instanceof Blob?content:new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
async function backup(){await persist();const content=JSON.stringify({...state,exported_at:iso()},null,2);download(`gaia-backup-${new Date().toLocaleDateString('sv-SE')}.json`,content,'application/json');notify('JSONを書き出しました。映像本体は含まれません。');}
async function importBackup(file){if(!file)return;if(file.size>100*1024*1024)return notify('100MB以下のJSONを指定してください。',true);try{const data=C.validateBackup(JSON.parse(await file.text()));if(!await confirmAction('バックアップを復元','現在のブラウザ内データ全体を置き換えます。必要なら先にJSONバックアップを保存してください。'))return;clearTimeout(saveTimer);storageReadBlocked=false;const previous=state;state={...data,context:data.context??defaultContext(),draft:data.draft??C.newEvent(data.context??defaultContext(),null)};if(!await persist()){state=previous;return;}if(objectURL)URL.revokeObjectURL(objectURL);objectURL=null;activeVideo=null;ready=false;video.removeAttribute('src');video.load();$('#videoEmpty').hidden=false;$('#videoName').textContent='対応するMP4を再選択してください';stepKey=state.step_key??'scene';undo=[];renderAll();notify('JSONを復元しました。同じMP4を選択して映像を再リンクできます。');}catch(err){notify('復元できません：'+err.message,true);}}
async function exportPNG(){try{const svg=exportMap(),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})),img=new Image();img.src=url;await img.decode();const bounds=svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);const vb=bounds[2]/bounds[3],canvas=document.createElement('canvas');canvas.width=2200;canvas.height=Math.round(2200/vb);const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(url);canvas.toBlob(blob=>{if(blob)download(`gaia-${mapMode}.png`,blob,'image/png');else notify('PNGを作成できませんでした。',true);});}catch(err){notify('PNG出力に失敗しました：'+err.message,true);}}
function renderAll(){renderCoding();renderRecent();if(view==='database')renderDatabase();if(view==='analytics')renderAnalytics();}
// Delegated interactions survive panel redraws.
document.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;if(b.dataset.view)switchView(b.dataset.view);if(b.dataset.step)setStep(b.dataset.step);if(b.dataset.open)openEvent(b.dataset.open);if(b.dataset.delete)deleteEvent(b.dataset.delete);if(b.dataset.jump!==undefined){if(checkVideo())seek(+b.dataset.jump);}if(b.dataset.pointStep){const key=b.dataset.pointStep;if(currentSteps().some(s=>s.key===key))setStep(key);else notify('この座標は現在の接触条件では適用外です。');}if(b.dataset.map){mapMode=b.dataset.map;renderAnalysisMap();}if(b.dataset.mapEvent)inspectMapEvent(b.dataset.mapEvent);});
$('#analysisMap').addEventListener('click',ev=>{const target=ev.target.closest('[data-map-event]');if(target)inspectMapEvent(target.dataset.mapEvent);});
$('#analysisMap').addEventListener('keydown',ev=>{if(ev.key==='Enter'){const target=ev.target.closest('[data-map-event]');if(target)inspectMapEvent(target.dataset.mapEvent);}});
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
$('#undoPoint').onclick=()=>{if(!undo.length)return notify('取り消せる変更はありません。');state.draft=undo.pop();dirty();renderCoding();};
$('#sideLanes').onchange=renderPitch;$('#pitchZoom').onchange=renderPitch;
$('#helpButton').onclick=()=>$('#helpDialog').showModal();$('#closeHelp').onclick=()=>$('#helpDialog').close();
$('#backupButton').onclick=backup;$('#importButton').onclick=()=>$('#jsonFile').click();$('#jsonFile').onchange=ev=>{importBackup(ev.target.files[0]);ev.target.value='';};
$('#csvExport').onclick=()=>{const a=C.filterEvents(state.events,dbFilter),k=$('#csvType').value,rows=k==='coordinates'?C.coordinateRows(a):k==='matches'?C.summaryRows(a,'match_id'):k==='players'?C.summaryRows(a,'goalkeeper_id'):C.eventRows(a);download(`gaia-${k}.csv`,C.csv(rows),'text/csv;charset=utf-8');};
$('#svgExport').onclick=()=>download(`gaia-${mapMode}.svg`,exportMap(),'image/svg+xml');$('#pngExport').onclick=exportPNG;
$('#compareBy').onchange=()=>renderComparison(analysisEvents());
document.addEventListener('keydown',ev=>{
 if(ev.target.closest('input,textarea,select,button,video')||$$('dialog').some(d=>d.open))return;
 if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==='s'){ev.preventDefault();saveAsDraft();return;}
 if(view!=='studio')return;
 if(ev.key===' '){ev.preventDefault();togglePlay();}else if(ev.key==='ArrowLeft'||ev.key==='ArrowRight'){ev.preventDefault();const d=ev.key==='ArrowLeft'?-1:1;ev.shiftKey?seek((video.currentTime+d*5)*1000):frame(d);}
 else if(ev.key.toLowerCase()==='t'){ev.preventDefault();tag(tagging?'end':'start');}
 else if(/^[1-9]$/.test(ev.key)&&currentStep().type==='category'){const choices=Object.keys(C.BOOK[currentStep().key].options),k=choices[+ev.key-1];if(k)chooseOption(k);}
 else if(ev.key==='Enter'){ev.preventDefault();next();}else if(ev.key==='Backspace'){ev.preventDefault();back();}else if(ev.key==='Escape'){persist();setStep('scene');}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)persist();});
window.addEventListener('beforeunload',ev=>{if(saveTimer||!storageOK){ev.preventDefault();ev.returnValue='';}});
window.addEventListener('error',ev=>{if(!ev.target?.tagName||ev.target===window)notify('処理エラー：'+(ev.message??'画面を再読み込みしてください。'),true);});
async function boot(){try{const saved=await Store.load();if(saved){C.validateBackup(saved);state=saved;state.context??=defaultContext();}setStatus('端末内のデータを復元済み');}catch(err){storageOK=false;storageReadBlocked=true;setStatus('保存領域を確認してください',true);notify('データを読み込めませんでした。元データを上書きしないよう、この画面では保存を止めています。JSONバックアップがあれば復元してください。',true);}
 if(!state.draft)state.draft=C.newEvent(state.context,null);stepKey=state.step_key??'scene';renderAll();if(e().video_id){const meta=state.videos.find(v=>v.video_id===e().video_id);$('#videoName').textContent=`再リンク待ち：${meta?.file_name??'元のMP4'}`;}}
boot();
