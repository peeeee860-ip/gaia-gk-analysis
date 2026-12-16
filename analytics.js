import { observedResults } from './final-plays.js?v=20261216-all-records';
import * as C from './core.js?v=20261216-all-records';
import * as P from './plays.js?v=20261216-all-records';
import {pitchMarkup,MARKERS,deliveryCurve} from './pitch.js?v=20261216-all-records';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number.isFinite(n)?n.toFixed(1):'—';
const rate=r=>`${r.value==null?'—':fmt(r.value*100)+'%'} (${r.numerator}/${r.denominator}・不明 ${r.missing??0})`;
export function distribution(values,total=values.length){const stats=C.describe(values,total);return {...stats,total:stats.n?values.filter(Number.isFinite).reduce((a,b)=>a+b,0):null};}
export function punchAngle(e){const p=e.coordinates;if(e.gk_action!=='PUNCH'||e.contact_status!=='CONTACT'||(C.isFinalEvent(e)?e.trajectory_modified!=='NO':e.prior_touch!=='NONE')||![p.P1,p.P4,p.P5].every(C.isPoint))return null;
 const a=[p.P4.x_m-p.P1.x_m,p.P4.y_m-p.P1.y_m],b=[p.P5.x_m-p.P4.x_m,p.P5.y_m-p.P4.y_m],den=Math.hypot(...a)*Math.hypot(...b);if(!den)return null;
 return Math.acos(Math.max(-1,Math.min(1,(a[0]*b[0]+a[1]*b[1])/den)))*180/Math.PI;
}
export function advancedMetrics(events){
 const a=events.filter(e=>e.coding_status==='COMPLETE'&&C.inScope(e)),attempts=a.filter(C.hasAttempt),contacts=attempts.filter(e=>e.contact_status==='CONTACT'),fails=attempts.filter(e=>e.contact_status==='NO_CONTACT'),punches=contacts.filter(e=>e.gk_action==='PUNCH'),next=a.filter(e=>C.isNextEvent(e)||C.isFinalEvent(e));
 const counts={};for(const e of next){const key=P.primaryOutcome(e).key;counts[key]=(counts[key]??0)+1;}
 return {contactDistance:distribution(contacts.map(e=>C.distance(e.coordinates.P2,e.coordinates.P4))),failedDistance:distribution(fails.map(e=>C.distance(e.coordinates.P2,e.coordinates.P3))),punchDistance:distribution(punches.map(e=>C.distance(e.coordinates.P4,e.coordinates.P5))),angles:distribution(punches.map(punchAngle)),counts,nextCount:next.length,legacyCount:a.filter(C.isWindowEvent).length,attempts,contacts,fails,punches};
}
export function gridKey(p,cols=7,rows=5){if(!C.isPoint(p)||p.x_normalized<0||p.x_normalized>.5||p.y_normalized<0||p.y_normalized>1)return null;return `${Math.min(rows-1,Math.floor(p.x_normalized*2*rows))}:${Math.min(cols-1,Math.floor(p.y_normalized*cols))}`;}
export function gridCells(events,basis='P1',cols=7,rows=5){const cells=new Map();for(const e of events){const key=gridKey(e.coordinates[basis],cols,rows);if(key===null)continue;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(e);}return cells;}
export function hull(points){const sorted=[...new Map(points.map(p=>[p.join(','),p])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);if(sorted.length<3)return [];const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);const half=ps=>{const r=[];for(const p of ps){while(r.length>=2&&cross(r.at(-2),r.at(-1),p)<=0)r.pop();r.push(p);}return r;};return [...half(sorted).slice(0,-1),...half([...sorted].reverse()).slice(0,-1)];}
function spatialTable(m){return `<div class="table-wrap"><table><thead><tr><th>位置間の推定直線距離</th><th>総計 m</th><th>平均 m</th><th>中央値 m</th><th>最小–最大 m</th><th>有効 / 欠損</th></tr></thead><tbody>${[['初期→ボール接触位置（接触成立のみ）',m.contactDistance],['初期→試行時の身体位置（非接触のみ）',m.failedDistance],['パンチング接触→次の到達位置',m.punchDistance]].map(([name,s])=>`<tr><td>${name}</td><td>${fmt(s.total)}</td><td>${fmt(s.mean)}</td><td>${fmt(s.median)}</td><td>${fmt(s.min)}–${fmt(s.max)}</td><td>${s.n} / ${s.missing}</td></tr>`).join('')}</tbody></table></div>`;}
function countsTable(a,key,title){const values=[...new Set(a.map(e=>key==='side'?C.side(e):e[key]??'UNKNOWN'))];return `<h3>${title}</h3><div class="table-wrap"><table><thead><tr><th>区分</th><th>供給 n</th><th>介入 n</th><th>介入率</th><th>接触成立率</th><th>次プレー失点 / 新方式記録数</th><th>旧5秒失点 / 失点判定済み</th></tr></thead><tbody>${values.map(v=>{const es=a.filter(e=>(key==='side'?C.side(e):e[key]??'UNKNOWN')===v),m=C.metrics(es),next=es.filter(e=>C.isNextEvent(e)||C.isFinalEvent(e)),legacy=es.filter(e=>C.isWindowEvent(e)&&['YES','NO'].includes(e.goal_conceded)),name=key==='side'?{LEFT:'GK基準 左',RIGHT:'GK基準 右',OUTSIDE:'対象外',UNKNOWN:'不明'}[v]:C.label(key,v);return `<tr><td>${esc(name)}</td><td>${es.length}</td><td>${m.attempts}</td><td>${rate(m.intervention_rate)}</td><td>${rate(m.rates.contact)}</td><td>${next.filter(e=>P.primaryOutcome(e).key==='GOAL').length} / ${next.length}（不明 ${next.filter(e=>P.primaryOutcome(e).key==='UNKNOWN').length}）</td><td>${legacy.filter(e=>e.goal_conceded==='YES').length} / ${legacy.length}</td></tr>`;}).join('')}</tbody></table></div>`;}
export const SORTS={name:'名前順',supplies:'供給数',attempts:'介入試行数',intervention:'介入率',contact:'接触成立率',contactDistance:'初期→接触の平均距離',punchDistance:'パンチング平均到達距離'};
function rankings(a,by,sort,min){const group=e=>by==='category'?e.context.category:by==='match'?e.context.match_id:e.context.goalkeeper_id;
 let rows=[...new Set(a.map(group))].map(id=>{const es=a.filter(e=>group(e)===id),m=C.metrics(es),v=advancedMetrics(es);return {name:by==='category'?id:es[0].context[by==='match'?'match_name':'player_name'],matches:new Set(es.map(e=>e.context.match_id)).size,supplies:es.length,attempts:m.attempts,intervention:m.intervention_rate.value,contact:m.rates.contact.value,contactDistance:v.contactDistance.mean,punchDistance:v.punchDistance.mean,m,v};});
 const sample=r=>sort==='contact'?r.m.rates.contact.denominator:sort==='intervention'?r.m.intervention_rate.denominator:sort==='contactDistance'?r.v.contactDistance.n:sort==='punchDistance'?r.v.punchDistance.n:sort==='attempts'?r.attempts:r.supplies;
 rows=rows.filter(r=>sample(r)>=min).sort((x,y)=>sort==='name'?String(x.name).localeCompare(String(y.name),'ja'):(y[sort]??-Infinity)-(x[sort]??-Infinity)||String(x.name).localeCompare(String(y.name),'ja'));
 return `<div class="table-wrap"><table><thead><tr><th>対象</th><th>記録のある試合数</th><th>供給 / 試行</th><th>介入率</th><th>接触成立率</th><th>初期→接触 平均m (n)</th><th>パンチング 平均m (n)</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.name||'未設定')}</td><td>${r.matches}</td><td>${r.supplies} / ${r.attempts}</td><td>${rate(r.m.intervention_rate)}</td><td>${rate(r.m.rates.contact)}</td><td>${fmt(r.contactDistance)} (${r.v.contactDistance.n})</td><td>${fmt(r.punchDistance)} (${r.v.punchDistance.n})</td></tr>`).join('')||'<tr><td colspan="7">該当する記録がありません。</td></tr>'}</tbody></table></div>`;
}
function histogram(values){const bins=Array(6).fill(0);for(const v of values.filter(Number.isFinite))bins[Math.min(5,Math.floor(v/30))]++;const max=Math.max(1,...bins);return `<div class="angle-histogram">${bins.map((n,i)=>`<div><span style="height:${n/max*100}px"></span><strong>${n}件</strong><small>${i*30}–${(i+1)*30}°</small></div>`).join('')}</div>`;}
const pointXY=(p,pitch)=>[p.x_normalized*pitch.length,p.y_normalized*pitch.width];
function dot(e,p,pitch,color,shape=false){const [x,y]=pointXY(p,pitch),r=MARKERS.analysis;return `<g data-study-event="${esc(e.event_id)}" tabindex="0" role="button" aria-label="${esc(e.context.player_name)} ${esc(e.context.match_name)}"><circle cx="${x}" cy="${y}" r="${MARKERS.hit}" fill="transparent"/>${shape?`<path d="M${x-r} ${y+r}l${r} ${-2*r}l${r} ${2*r}Z" fill="${color}" pointer-events="none"/>`:`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" pointer-events="none"/>`}</g>`;}
function gridMap(events,pitch,basis,cols,rows,selected,mode='count'){
 const cells=gridCells(events,basis,cols,rows),max=Math.max(1,...[...cells.values()].map(a=>a.length));let overlay='';
 for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){const key=`${row}:${col}`,a=cells.get(key)??[],x=row*pitch.length/2/rows,y=col*pitch.width/cols,w=pitch.length/2/rows,h=pitch.width/cols,cx=x+w/2,cy=y+h/2,m=C.metrics(a),r=mode==='intervention'?m.intervention_rate:m.rates.contact,text=mode!=='count'?(r.denominator?`${r.numerator}/${r.denominator}`:'—'):a.length||'',strength=mode!=='count'?(r.value??0):a.length/max;
 overlay+=`<g data-study-cell="${key}" tabindex="0" role="button" aria-label="区画 ${row+1}-${col+1} ${a.length}件"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${selected===key?'#d5a22a':'#277da1'}" fill-opacity="${a.length?.08+.65*strength:.025}" stroke="${selected===key?'#9b6500':'#999'}" stroke-width="${selected===key?.35:.08}"/>${mode!=='count'&&!r.denominator?`<path d="M${x} ${y}l${w} ${h}m${-w} 0l${w} ${-h}" fill="none" stroke="#a4aebb" stroke-width=".11" pointer-events="none"/>`:''}<text transform="rotate(-90 ${cx} ${cy})" x="${cx}" y="${cy}" dominant-baseline="central" text-anchor="middle" font-size="1.8" fill="${strength>.65?'white':'#111'}" pointer-events="none">${text}</text><title>${a.length}件 / ${mode==='intervention'?'試行 / 判定済み供給':'接触 / 判定済み試行'} ${r.numerator}/${r.denominator}・不明 ${r.missing}</title></g>`;
 }
 return pitchMarkup(pitch,{maxX:pitch.length/2,overlay,title:'区画を選択すると対応するイベントを表示'});
}
let selectedCell=null;
const studySettings={mode:'supply',resolution:'coarse',sort:'name',group:'player',min:'0',region:false};
export function renderStudy(events,{sections,targets,selectEvents,exportFigure}){
 const old=studySettings;
 const a=events,m=advancedMetrics(a),sizes=new Set(a.map(e=>JSON.stringify(e.context.pitch))),pitch=sizes.size===1?a[0].context.pitch:{length:105,width:68};
 const panels={distance:()=>`<section class="panel analytics-panel"><h2>Position Distances</h2>${spatialTable(m)}<p class="fineprint">手動推定の2地点間距離です。身体の実移動距離・積極性・介入可能範囲ではありません。総計は試行数の影響を受けます。パンチングの到達距離には転がりを含む場合があります。</p></section>`,outcomes:()=>`<section class="panel analytics-panel"><h2>Recorded Outcomes</h2><h3>接触成立時の動作内訳</h3><div class="outcome-chips">${Object.entries(C.BOOK.gk_action.options).map(([k,v])=>`<span>${esc(v)} <strong>${m.contacts.filter(e=>e.gk_action===k).length}</strong></span>`).join('')}</div><h3>次プレーの結果（介入・非介入を含む新方式 ${m.nextCount}件）</h3><div class="outcome-chips">${Object.entries(P.OUTCOMES).filter(([k])=>!['GK_POSSESSION','TEAM_POSSESSION','OPPONENT_POSSESSION','LOOSE_BALL'].includes(k)).map(([k,v])=>`<span style="border-left:4px solid ${P.OUTCOME_COLORS[k]}">${esc(v)} <strong>${m.counts[k]??0}</strong></span>`).join('')}</div><p class="fineprint">旧5秒方式 ${m.legacyCount}件は上記に含めません。「失点なし」は守備成功や、その後の攻撃全体で失点しなかったことを意味しません。</p>${a.some(C.isFinalEvent)?finalResultsTable(a):legacyResultsTable(a)}</section>`,
 spatial:()=>`<section class="panel analytics-panel"><h2>Linked Supply and Contact Zones</h2><div class="study-controls"><label>表示<select id="studyMode"><option value="supply">供給位置 → 対応する到達・接触</option><option value="contact">接触成立位置の件数</option><option value="failure">非接触の試行位置の件数</option><option value="rate">供給エリア別 接触成立数 / 判定済み試行数</option><option value="intervention">供給エリア別 介入試行数 / 判定済み供給数</option><option value="outcome">次プレー結果の色分け（新方式のみ）</option></select></label><label>区画<select id="studyResolution"><option value="coarse">7 × 5</option><option value="fine">14 × 10</option></select></label><label><input id="studyRegion" type="checkbox">接触点を囲む領域</label><button id="studyClear">区画の選択を解除</button></div><div class="study-maps"><div><h3 id="studyLeftTitle"></h3><div id="studyLeft"></div></div><div><h3>選択した記録の位置・軌道</h3><div id="studyRight"></div></div></div><p id="studyMapNote" class="fineprint"></p><div id="studyEvents" class="study-events"></div></section>`,
 angle:()=>`<section class="panel analytics-panel"><h2>Punch Direction Change</h2>${histogram(m.punches.map(punchAngle))}<p class="fineprint">供給→接触の直線と、接触→次の到達の直線の角度。0°は同じ方向、180°は反対方向。新定義は軌道変化なし、旧定義はprior_touch=NONEの記録のみ。角度有効 ${m.angles.n} / 算出不可 ${m.angles.missing}。曲線の接線や空中の三次元角度ではありません。</p></section>`,
 conditions:()=>`<section class="panel analytics-panel"><h2>Side and Swing</h2>${countsTable(a,'side','左右別')}${countsTable(a,'delivery_trajectory','スイング別')}<p class="fineprint">左右は自陣ゴールからピッチを見るGK基準です。スイング・サイドは上の共通フィルターで絞ると位置図にも反映されます。DF・相手・供給条件を調整していない値です。</p></section>`,
 ranking:()=>`<section class="panel analytics-panel"><h2>Metric Comparison</h2><div class="study-controls"><label>比較単位<select id="studyGroup"><option value="player">GK</option><option value="category">カテゴリー</option><option value="match">試合</option></select></label><label>並べ替え<select id="studySort">${Object.entries(SORTS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label><label>選択指標の最小件数<input id="studyMin" type="number" min="0" step="1" value="0"></label></div><div id="studyRanking"></div><p class="fineprint">能力の総合順位ではありません。少数例では値が大きく変動します。試合数は記録のある試合数で、GKの出場数・出場時間ではありません。介入率の分母は、GK非介入も含む記録方式で判定済みの抽出候補です。</p></section>`};
 for(const id of sections)targets[id].innerHTML=panels[id]();
 const find=id=>sections.map(key=>targets[key].querySelector('#'+id)).find(Boolean);
 for(const [id,key] of [['studyMode','mode'],['studyResolution','resolution'],['studySort','sort'],['studyGroup','group'],['studyMin','min']]){
  const element=find(id);if(element)element.value=old[key];
 }
 if(find('studyRegion'))find('studyRegion').checked=old.region;
 const root=targets.spatial;
 const draw=()=>{
  const mode=root.querySelector('#studyMode').value,fine=root.querySelector('#studyResolution').value==='fine',cols=fine?14:7,rows=fine?10:5;
  const base=mode==='contact'?m.contacts:mode==='failure'?m.fails:mode==='outcome'?a.filter(e=>C.isNextEvent(e)||C.isFinalEvent(e)):a,basis=mode==='contact'?'P4':mode==='failure'?'P3':'P1';
  if(selectedCell&&!base.some(e=>gridKey(e.coordinates[basis],cols,rows)===selectedCell))selectedCell=null;
  const chosen=selectedCell?base.filter(e=>gridKey(e.coordinates[basis],cols,rows)===selectedCell):base;
  root.querySelector('#studyLeftTitle').textContent={supply:'供給位置の件数',contact:'ボール接触位置の件数',failure:'触れなかった試行時の身体位置',rate:'供給位置を共通基準にした接触成立 / 試行',intervention:'供給位置を共通基準にした介入試行 / 判定済み供給',outcome:'新方式の供給位置'}[mode];
  root.querySelector('#studyLeft').innerHTML=gridMap(base,pitch,basis,cols,rows,selectedCell,['rate','intervention'].includes(mode)?mode:'count');
  for(const [id,title] of [['studyLeft','Linked Supply Zones'],['studyRight','Linked Event Locations']]){
   const target=root.querySelector('#'+id).parentElement;
   target.querySelector('.linked-actions')?.remove();
   const actions=document.createElement('div');actions.className='linked-actions export-controls';
   for(const type of ['PNG','SVG','CSV']){
    const button=document.createElement('button');button.textContent=type;
    button.onclick=()=>{
     const cells=gridCells(base,basis,cols,rows), isRate=['intervention','rate'].includes(mode);
     const exportedRows=id==='studyLeft'?Array.from({length:cols*rows},(_,index)=>{
      const row=Math.floor(index/cols),col=index%cols,cell=`${row}:${col}`,items=cells.get(cell)??[];
      const m=isRate?C.metrics(items):null,r=mode==='intervention'?m?.intervention_rate:m?.rates.contact;
      return {cell,row,col,n:items.length,mode,rate:r?.value,numerator:r?.numerator,denominator:r?.denominator,missing:r?.missing};
     }):C.coordinateRows(chosen);
     exportFigure(type.toLowerCase(),root.querySelector('#'+id),{title,rows:exportedRows,note:root.querySelector('#studyMapNote').textContent},{mode,grid:`${cols}×${rows}`,selection:id==='studyLeft'?'図全体':selectedCell??'図全体'});
    };
    actions.append(button);
   }
   target.append(actions);
  }
  let overlay='';if(root.querySelector('#studyRegion').checked){const pts=chosen.filter(e=>e.contact_status==='CONTACT'&&C.isPoint(e.coordinates.P4)).map(e=>pointXY(e.coordinates.P4,pitch)),boundary=hull(pts);if(boundary.length>=3)overlay+=`<polygon points="${boundary.map(p=>p.join(',')).join(' ')}" fill="#d13338" fill-opacity=".08" stroke="#d13338" stroke-width=".12" stroke-dasharray=".5 .5"/>`;}
  for(const e of chosen){const p=e.coordinates,start=p.P1,end=C.isSupplyEvent(e)?p.P6:p.P4,color=mode==='outcome'?P.OUTCOME_COLORS[P.primaryOutcome(e).key]:'#444';
   if(C.isPoint(start)&&C.isPoint(end)){const [x,y]=pointXY(start,pitch),[xx,yy]=pointXY(end,pitch);overlay+=`<path d="${deliveryCurve({x,y},{x:xx,y:yy},e.delivery_curve_bend).d}" fill="none" stroke="${color}" stroke-width=".15" marker-end="url(#vectorHead)"/>`;}
   if(C.isPoint(p.P4)&&C.isPoint(p.P5)){const [x,y]=pointXY(p.P4,pitch),[xx,yy]=pointXY(p.P5,pitch);overlay+=`<path d="M${x} ${y}L${xx} ${yy}" fill="none" stroke="${mode==='outcome'?color:C.COLORS.P5}" stroke-width=".2" stroke-dasharray=".7 .5" marker-end="url(#vectorHead)"/>`;}
   const attemptPoint=e.contact_status==='CONTACT'?p.P4:p.P3;
   if(C.hasAttempt(e)&&C.isPoint(p.P2)&&C.isPoint(attemptPoint)){
    const [x,y]=pointXY(p.P2,pitch),[xx,yy]=pointXY(attemptPoint,pitch);
    overlay+=`<path d="M${x} ${y}L${xx} ${yy}" fill="none" stroke="#65768a" stroke-width=".16" stroke-dasharray=".55 .45"/>`;
   }
   for(const id of ['P1','P6','P4','P5'])if(C.isPoint(p[id])&&!(id==='P4'&&e.supply_end_type==='GK_TOUCH'))overlay+=dot(e,p[id],pitch,mode==='outcome'?color:C.COLORS[id]);
   if(e.contact_status==='NO_CONTACT'&&C.isPoint(p.P3))overlay+=dot(e,p.P3,pitch,mode==='outcome'?color:C.COLORS.P3,true);
  }
  root.querySelector('#studyRight').innerHTML=pitchMarkup(pitch,{maxX:pitch.length/2,overlay,title:`選択 ${chosen.length}件`});
  const located=base.filter(e=>gridKey(e.coordinates[basis],cols,rows)!==null).length;
  root.querySelector('#studyMapNote').textContent=`位置を表示できる記録 ${located} / 対象 ${base.length}、選択 ${chosen.length}件。空白は記録0件で、供給機会なし・介入不可を意味しません。接触点を囲む領域の内側は未観測地点を含み、守備可能範囲ではありません。${sizes.size>1?'異なる寸法は105×68mへ正規化。':''}軌道変化ありの線は手動推定で、偶発接触点の記録はありません。ゴールは上。色は${mode==='outcome'?'失点＝赤、CHUO確保・プレー＝青系、OPPONENTシュート・プレー＝橙系、アウト・不明＝灰系':'供給＝青、到達＝紫、接触＝赤、非接触の身体＝緑三角'}。`;
  root.querySelector('#studyEvents').innerHTML=chosen.slice(0,25).map(e=>`<button data-study-event="${esc(e.event_id)}">${esc(e.context.category)} / ${esc(e.context.player_name)} / ${esc(e.context.match_name)} · 映像 ${fmt(C.times(e).delivery/1000)}秒 · ${esc(P.OUTCOMES[P.primaryOutcome(e).key])}</button>`).join('')||'<p>この区画の記録はありません。</p>';
  root.querySelectorAll('[data-study-cell]').forEach(el=>{const pick=()=>{selectedCell=el.dataset.studyCell;draw();
    const grouped=base.filter(e=>gridKey(e.coordinates[basis],cols,rows)===selectedCell);
    const r=C.metrics(grouped);
    selectEvents(grouped.map(e=>e.event_id),`区画 ${selectedCell} · ${mode==='rate'?`Contact ${r.rates.contact.numerator}/${r.rates.contact.denominator}・欠損 ${r.rates.contact.missing}`:mode==='intervention'?`Attempt ${r.intervention_rate.numerator}/${r.intervention_rate.denominator}・欠損 ${r.intervention_rate.missing}`:`n=${grouped.length}`}`);
    root.querySelector(`[data-study-cell="${selectedCell}"]`)?.focus();
   };el.onclick=pick;el.onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();pick();}};});
  root.querySelectorAll('[data-study-event]').forEach(el=>{el.onclick=()=>selectEvents([el.dataset.studyEvent],el.textContent.trim()||'ピッチ上の記録');el.onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();selectEvents([el.dataset.studyEvent],el.textContent.trim()||'ピッチ上の記録');}};});
 };
 const rank=()=>{find('studyRanking').innerHTML=rankings(a,old.group,old.sort,Math.max(0,Number(old.min)||0));};
 if(root){
  for(const [id,key] of [['studyMode','mode'],['studyResolution','resolution']])find(id).onchange=ev=>{old[key]=ev.target.value;selectedCell=null;selectEvents([]);draw();};
  find('studyRegion').onchange=ev=>{old.region=ev.target.checked;draw();};
  find('studyClear').onclick=()=>{selectedCell=null;selectEvents([]);draw();};
  draw();
 }
 if(targets.ranking){
  for(const [id,key] of [['studyGroup','group'],['studySort','sort'],['studyMin','min']])find(id).onchange=ev=>{old[key]=ev.target.value;rank();};
  rank();
 }
}

function finalResultsTable(events) {
 if(!events.length)return '';
 const { shot,goal,attack,restarts }=observedResults(events);
 const first=new Map();
 for(const event of events){
  const play=event.plays?.[0]??{};
  const key=[P.ACTORS[play.actor],P.ACTIONS[play.action],P.SHOTS[play.shot_result]].filter(Boolean).join(' / ')
    || P.OUTCOMES[P.primaryOutcome(event).key];
  first.set(key,(first.get(key)??0)+1);
 }
 const facts=(label,data)=>`<p>${label} ${data.yes}件 / 判定済み ${data.yes+data.no}件、未判定 ${data.unknown}件</p>`;
 const chips=entries=>`<div class="outcome-chips">${entries.map(([key,n])=>`<span>${esc(key)} <strong>${n}</strong></span>`).join('')}</div>`;
 return `<h3>Play 1の接触者・アクション・シュート結果</h3>${chips([...first])}
 <h3>最大2プレー内の観測結果</h3>
 ${facts('OPPONENTシュート',shot)}${facts('失点',goal)}
 <h3>最終の攻撃状況</h3>${chips(Object.entries(attack))}
 <h3>中断時の再開方法／再開側</h3>${chips(Object.entries(restarts).map(([key,n])=>{
  const [type,team]=key.split(' / ');
  return [C.label('restart_type',type)+' / '+(P.RESTARTS[team]??team),n];
 }))}
 <p class="fineprint">最大2プレー内の記述です。映像不足は未判定に含めます。Hudl候補由来の件数は試合全体の網羅性を保証しません。</p>`;
}

function legacyResultsTable(events){
 const m=C.metrics(events);
 return `<h3>Legacy observation</h3><p class="fineprint">適用中の記録定義のみを表示しています。</p><div class="outcome-chips">${['team_possession','shot','goal'].map(key=>{const r=m.rates[key];return `<span>${key} <strong>${r.numerator}/${r.denominator}</strong> · 欠損 ${r.missing}</span>`;}).join('')}</div>`;
}
