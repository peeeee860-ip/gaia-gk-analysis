import * as C from './core.js?v=20261216-all-records';
import * as P from './plays.js?v=20261216-all-records';
import {pitchMarkup,deliveryCurve} from './pitch.js?v=20261216-all-records';
import {METRICS,metricResult,groupEvents,groupLabels,outcomeFlow} from './analytics-model.js?v=20261216-all-records';
import {escape,number,displayValue,buildChart,makeSankey,groupColor} from './analytic-figures.js?v=20261216-all-records';

export function figureCsv(rows, metadata={}) {
  return C.csv((rows.length?rows:[{}]).map(row=>({...metadata,...row})));
}
const cell=(value,content='')=>`<td>${escape(value)}${content}</td>`;
const panel=(title,content)=>`<section class="panel analytics-panel"><h2>${escape(title)}</h2>${content}</section>`;
const table=(headers,body)=>`<div class="table-wrap table-scroll"><table><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${body||`<tr><td colspan="${headers.length}">対象レコードがありません。</td></tr>`}</tbody></table></div>`;
const selectControl=(label,key,options,value)=>`<label>${label}<select data-setting="${key}">${options.map(([id,name])=>`<option value="${escape(id)}" ${value===id?'selected':''}>${escape(name)}</option>`).join('')}</select></label>`;
const settings=(values,labels=groupLabels)=>values.map(value=>[value,labels[value]]);
const eventIds=items=>items.map(event=>event.event_id);
const metricHelp=keys=>`<details class="metric-help"><summary>指標の定義</summary><dl>${keys.map(key=>`<dt>${METRICS[key].name}</dt><dd>${METRICS[key].definition}</dd>`).join('')}</dl></details>`;
const metricCell=(key,r,ci=false)=>cell(displayValue(key,r.value),`<small>${r.denominator===null?'':r.numerator===null?`n=${r.n}`:`${r.numerator}/${r.denominator}`}${r.missing?' · 欠損 '+r.missing:''}${ci&&r.ci?`<span data-table-ci><br>95% CI ${displayValue(key,r.ci[0])}–${displayValue(key,r.ci[1])}</span>`:''}</small>`);
const definitionOnlyFilters=['outcome_definition','outcome','delivery_height','attack_status','trajectory_modified'];

export function analysisDefinitionFilters(filters, previousVersion=filters.codebook_version){
  const version=filters.codebook_version;
  if(['0.1','0.2','0.3',C.FINAL_VERSION].includes(version))return C.compatibleFilters(filters,previousVersion);
  const compatible={...filters,codebook_version:''};
  for(const key of definitionOnlyFilters)delete compatible[key];
  return compatible;
}

export function allRecordOverview(events,sessions,definitions){
  const matches=new Map(sessions.map(session=>[session.match_id,{
    ...session,records:0,versions:new Map(),
  }]));
  const groups=new Map(definitions.map(([version])=>[version,[]]));
  for(const event of events){
    const {match_id:id}=event.context;
    if(!matches.has(id))matches.set(id,{...event.context,records:0,versions:new Map()});
    const match=matches.get(id),version=event.codebook_version;
    match.records++;
    match.versions.set(version,(match.versions.get(version)??0)+1);
    groups.get(version).push(event);
  }
  const present=definitions.filter(([version])=>groups.get(version).length>0);
  const first=panel('Recording Definitions',
    '<p>完了・採用されたイベントの件数を合計しています。介入率と接触率は定義ごとの分母で表示します。</p>'+
    table(['記録定義','記録件数','介入試行','介入率','接触率'],present.map(([version,label])=>{
      const records=groups.get(version),metrics=C.metrics(records);
      return `<tr><td><button class="text-button" data-overview-definition="${version}">${escape(label)} (${version})</button></td>${cell(records.length)}${cell(metrics.attempts)}${metricCell('intervention',metricResult('intervention',records,'mean',metrics))}${metricCell('contact',metricResult('contact',records,'mean',metrics))}</tr>`;
    }).join('')));
  const sorted=[...matches.values()].sort((a,b)=>(a.match_date??'').localeCompare(b.match_date??'')||
    (a.match_name??'').localeCompare(b.match_name??'','ja',{numeric:true}));
  const matchTable=panel('Match Records',table(['試合','日付','カテゴリー','合計',...present.map(([version])=>version)],sorted.map(match=>{
    const label=escape(match.match_name);
    const name=match.records?`<button class="text-button" data-overview-match="${escape(match.match_id)}">${label}</button>`:label;
    return `<tr><td>${name}</td>${cell(match.match_date)}${cell(match.category||'—')}${cell(match.records)}${present.map(([version])=>cell(match.versions.get(version)??0)).join('')}</tr>`;
  }).join('')));
  const breakdown=(key,title)=>panel(title,table([key==='category'?'カテゴリー':'GK','合計',...present.map(([version])=>version)],
    groupEvents(events,key).map(group=>{
      const byVersion=new Map();
      for(const event of group.events)byVersion.set(event.codebook_version,(byVersion.get(event.codebook_version)??0)+1);
      return `<tr>${cell(group.label)}${cell(group.events.length)}${present.map(([version])=>cell(byVersion.get(version)??0)).join('')}</tr>`;
    }).join('')));
  return `<section class="summary-band"><div><span>全記録</span><strong>${events.length}</strong><small>表示条件に合う完了・採用イベント</small></div><div><span>試合セッション</span><strong>${matches.size}</strong><small>記録あり ${sorted.filter(match=>match.records).length}</small></div><div><span>記録定義</span><strong>${present.length}</strong><small>表示対象に含まれる方式</small></div></section>`+
    matchTable+first+'<div class="overview-grid">'+breakdown('category','Category Records')+breakdown('player','GK Records')+'</div>';
}

const actions=['CATCH','PUNCH','DEFLECTION','OTHER'];
const actionNames={CATCH:'Catch',PUNCH:'Punch',DEFLECTION:'Deflection',OTHER:'Other'};
const chartNames={scatter:'Scatter',dot:'Dot',bar:'Bar',box:'Box',histogram:'Histogram',line:'Line'};
const commonMetrics=['deliveries','attempts','intervention','contact','catch','contact_gap','shot','goal','attack'];
const explorerDefaults={
  intervention:{chart:'scatter',unit:'player',x:'intervention',y:'contact_gap',color:'category',summary:'mean',method:'pearson',min:1,ci:true},
  technique:{chart:'histogram',unit:'event',x:'contact_depth',y:'punch_distance',color:'none',summary:'mean',method:'pearson',min:1,ci:true},
  comparison:{chart:'dot',unit:'category',x:'intervention',y:'contact',color:'category',summary:'mean',method:'pearson',min:1,ci:true},
};

export function createWorkspaces({selectEvents,download,notify,getMetadata}) {
  const explorers=Object.fromEntries(Object.entries(explorerDefaults).map(([key,value])=>[key,{...value}]));
  const compare={group:'category',sort:'name',descending:false,min:0,columns:new Set(commonMetrics.slice(0,6))};
  let technique='CATCH';
  let outcomeCI=true;

  async function exportFigure(format,node,data,metadata) {
    const name=data.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'figure';
    if(format==='csv'){download(`gaia-${name}.csv`,figureCsv(data.rows,metadata),'text/csv;charset=utf-8');return;}
    const svg=node.querySelector('svg').cloneNode(true);
    const [width,height]=svg.getAttribute('viewBox').split(/[\s,]+/).slice(2).map(Number);
    const exportWidth=760;
    const contentHeight=Math.min(1000,height*exportWidth/width);
    svg.setAttribute('width',exportWidth);
    svg.setAttribute('height',contentHeight);
    svg.setAttribute('x','0');svg.setAttribute('y','22');
    const legend=[...(data.legend??[])].filter(([key])=>key!=='all');
    const legendLine=legend.map(([label,color],i)=>`<tspan fill="${color}">■</tspan> ${escape(label)}${i+1<legend.length?'　':''}`).join('');
    const footer=Object.entries(metadata).map(([key,value])=>`${key} · ${value}`).flatMap(line=>line.match(/.{1,63}/gu)??['']);
    const footerY=contentHeight+47;
    const totalHeight=footerY+28+footer.length*17;
    const outer=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${exportWidth} ${totalHeight}" width="${exportWidth}" height="${totalHeight}"><rect width="100%" height="100%" fill="#fff"/><text x="18" y="17" fill="#202833" font-family="system-ui, sans-serif" font-size="13" font-weight="600">${escape(data.title)}</text>${new XMLSerializer().serializeToString(svg)}<text x="18" y="${footerY}" fill="#202833" font-family="system-ui, sans-serif" font-size="11">${legendLine}${footer.map(line=>`<tspan x="18" dy="17">${escape(line)}</tspan>`).join('')}</text></svg>`;
    const blob=new Blob([outer],{type:'image/svg+xml;charset=utf-8'});
    if(format==='svg'){download(`gaia-${name}.svg`,blob,'image/svg+xml');return;}
    const url=URL.createObjectURL(blob);
    try {
      const image=new Image();
      image.src=url;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=exportWidth*2;
      canvas.height=Math.round(totalHeight*canvas.width/exportWidth);
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!png)throw Error('PNGを作成できませんでした。');
      download(`gaia-${name}.png`,png,'image/png');
    }catch(error){notify(error.message,true);}
    finally{URL.revokeObjectURL(url);}
  }
  function wireFigure(container,data) {
    const note=data.note??'', legend=[...(data.legend??[])].filter(([key])=>key!=='all');
    container.innerHTML=`<div class="figure-toolbar"><strong>${escape(data.title)}</strong><div class="export-controls">${['png','svg','csv'].map(type=>`<button data-figure-export="${type}" type="button">${type.toUpperCase()}</button>`).join('')}</div></div><div class="figure-plot">${data.svg}</div>${legend.length?`<div class="figure-legend">${legend.map(([label,color])=>`<span><i style="background:${color}"></i>${escape(label)}</span>`).join('')}</div>`:''}<p class="fineprint">${escape(note)}</p>${data.definition?`<p class="fineprint">${escape(data.definition)}</p>`:''}`;
    const activate=target=>{
      const mark=target.closest('[data-mark]');
      if(mark)selectEvents(data.marks[mark.dataset.mark],mark.getAttribute('aria-label'));
    };
    container.onclick=event=>{
      const button=event.target.closest('[data-figure-export]');
      if(button)exportFigure(button.dataset.figureExport,container,data,{...getMetadata(),title:data.title,definition:data.definition??'',statistics:note,scope:'図全体',...data.metadata});
      else activate(event.target);
    };
    container.onkeydown=event=>{
      if(['Enter',' '].includes(event.key)&&event.target.closest('[data-mark]')){
        event.preventDefault();activate(event.target);
      }
    };
  }

  function explorer(tab,events,version,defaults={}) {
    const root=document.querySelector(`[data-explorer-slot="${tab}"]`);
    const state={...explorers[tab],...defaults};
    const draw=()=>{
      const observed=['box','histogram'].includes(state.chart), grouped=!observed&&state.chart!=='scatter';
      if(observed)state.unit='event';
      else if(grouped&&state.unit==='event')state.unit='player';
      const metrics=Object.entries(METRICS).filter(([,metric])=>(metric.applies?.(version)??true)&&metric.charts.includes(state.chart)&&metric.groups.includes(state.unit));
      const eligibleKeys=metrics.map(([key])=>key);
      if(!eligibleKeys.includes(state.y))state.y=eligibleKeys.includes('contact_gap')?'contact_gap':eligibleKeys[0];
      if(state.chart==='scatter'&&(!eligibleKeys.includes(state.x)||state.x===state.y))state.x=eligibleKeys.find(key=>key!==state.y);
      const definition=METRICS[state.y];
      const chartOptions=settings(Object.keys(chartNames),chartNames);
      const unitOptions=settings(observed?['event']:state.chart==='line'?['match']:grouped?['player','category','match']:['event','player','category','match']);
      if(state.chart==='line')state.unit='match';
      root.innerHTML=panel('Chart Explorer',`<div class="explorer-controls">
        ${selectControl('グラフ','chart',chartOptions,state.chart)}
        ${selectControl('分析単位','unit',unitOptions,state.unit)}
        ${state.chart==='scatter'?selectControl('X','x',metrics.filter(([k])=>k!==state.y).map(([k,m])=>[k,m.name]),state.x):''}
        ${selectControl(observed?'変数':'Y','y',metrics.map(([k,m])=>[k,m.name]),state.y)}
        ${selectControl('色・群','color',settings(['none','category','player','delivery','side']),state.color)}
        ${!observed&&definition.kind==='continuous'&&state.unit!=='event'?selectControl('集約','summary',[['mean','Mean'],['median','Median']],state.summary):''}
        ${state.chart==='scatter'?selectControl('相関','method',[['pearson','Pearson r'],['spearman','Spearman ρ']],state.method):''}
        <label>最小n<input aria-label="最小n" data-setting="min" type="number" min="1" value="${state.min}"></label>
        <label class="inline-check"><input data-setting="ci" type="checkbox" ${state.ci?'checked':''}> 95% CI</label>
        </div><p class="fineprint">${observed?'分布図はイベントの観測値を使用。率や群平均は選択できません。':state.unit==='event'?'イベント単位では個々の数値を使用。集約率は選択できません。':state.chart==='line'?'試合日と選んだ色の群ごとに集約。同じ日・群の記録を合算します。':'各群の記録から集約。率は分子と分母を合算します。'} 数値は手動記録に由来し、条件差や同一選手・試合内の依存を調整していません。</p><div data-explorer-figure></div>`);
      if(tab==='intervention'){
        for(const interval of document.querySelectorAll('#interventionContent [data-table-ci]'))interval.hidden=!state.ci;
      }
      const figure=buildChart(events,state);
      wireFigure(root.querySelector('[data-explorer-figure]'),figure);
      for(const input of root.querySelectorAll('[data-setting]'))input.onchange=()=>{
        const key=input.dataset.setting;
        state[key]=key==='min'?Math.max(1,Math.trunc(Number(input.value))||1):key==='ci'?input.checked:input.value;
        explorers[tab]={...state};draw();root.querySelector(`[data-setting="${key}"]`)?.focus();
      };
    };
    draw();
  }

  function comparisons(root,events,onRedraw,compact=false) {
    const keys=compact?['deliveries','attempts','intervention','contact','contact_gap']:[...compare.columns];
    const group=['name','matches'].includes(compare.sort)?'deliveries':compare.sort;
    const data=groupEvents(events,compact?'category':compare.group).map(item=>{
      const m=C.metrics(item.events);
      return {...item,matches:new Set(item.events.map(e=>e.context.match_id)).size,results:Object.fromEntries([...new Set([...keys,group])].filter(key=>METRICS[key]).map(key=>[key,metricResult(key,item.events,'mean',m)]))};
    });
    const visible=data.filter(item=>compact||!compare.min||(item.results[group]?.n??item.matches)>=compare.min);
    const sort=(a,b)=>{
      if(compare.sort==='name'||compact)return a.label.localeCompare(b.label)*(compare.descending&&!compact?-1:1);
      const va=compare.sort==='matches'?a.matches:a.results[group].value,vb=compare.sort==='matches'?b.matches:b.results[group].value;
      if(va===null||vb===null)return va===vb?0:va===null?1:-1;
      return (va-vb)*(compare.descending?-1:1);
    };
    const header=(label,key)=>compact?label:`<button class="sort-button" data-sort="${key}">${label}${compare.sort===key?(compare.descending?' ↓':' ↑'):''}</button>`;
    const controls=compact?'':`<div class="explorer-controls">${selectControl('比較単位','group',settings(['player','category','match','date','delivery','side','height','swing','pressure']),compare.group)}<label>最小n（${escape(METRICS[group]?.name??'Matches')}）<input type="number" min="0" data-setting="min" value="${compare.min}"></label><details class="column-chooser"><summary>表示列</summary>${commonMetrics.map(key=>`<label><input type="checkbox" data-column="${key}" ${compare.columns.has(key)?'checked':''}> ${METRICS[key].name}</label>`).join('')}</details></div>`;
    root.innerHTML=panel(compact?'Category Summary':'Group Comparison',controls+table([header('Group','name'),header('Matches n','matches'),...keys.map(key=>header(METRICS[key].name,key))],visible.sort(sort).map((item,i)=>`<tr><td><button class="text-button" data-group-row="${i}">${escape(item.label)}</button></td>${cell(item.matches)}${keys.map(key=>metricCell(key,item.results[key])).join('')}</tr>`).join(''))+`<p class="fineprint">${visible.length} / ${data.length}群。試合数は記録のある試合数。率は群の分子・分母から集計します。</p>`+metricHelp(keys));
    root.onclick=event=>{
      const row=event.target.closest('[data-group-row]'), order=event.target.closest('[data-sort]');
      if(row){const item=visible[row.dataset.groupRow];selectEvents(eventIds(item.events),item.label);}
      if(order){const key=order.dataset.sort;compare.descending=compare.sort===key?!compare.descending:key!=='name';compare.sort=key;onRedraw();}
    };
    root.onchange=event=>{
      const target=event.target,key=target.dataset.setting, column=target.dataset.column;
      if(key)compare[key]=key==='min'?Math.max(0,Number(target.value)||0):target.value;
      if(column)target.checked?compare.columns.add(column):compare.columns.delete(column);
      onRedraw();
      if(column){root.querySelector('details').open=true;root.querySelector(`[data-column="${column}"]`).focus();}
    };
  }

  function pitchFigure(events,title,mode='overview') {
    const split=new Set(events.map(e=>e.context.pitch.length+'x'+e.context.pitch.width));
    const pitch=split.size===1?events[0].context.pitch:{length:105,width:68};
    const scale=p=>({x:p.x_normalized*pitch.length,y:p.y_normalized*pitch.width});
    const ids=[],rows=[];
    let overlay='',located=0;
    const points=mode==='overview'?['P1','P4']:['P4','P5'];
    const colors={P1:'#285f9b',P4:'#ad3a45',P5:'#49744d'};
    for(const event of events){
      const coords=event.coordinates, available=points.filter(key=>C.isPoint(coords[key])&&coords[key].x_normalized<=.5);
      if(available.length)located++;
      const index=ids.push([event.event_id])-1;
      if(mode!=='overview'&&available.length===2){
        const {d}=deliveryCurve(scale(coords.P4),scale(coords.P5),0);
        overlay+=`<path d="${d}" fill="none" stroke="#285f9b" stroke-width=".21" marker-end="url(#vectorHead)"/>`;
      }
      for(const key of available){
        const p=coords[key],{x,y}=scale(p);
        overlay+=`<g role="button" tabindex="0" data-mark="${index}" aria-label="${escape(event.context.player_name+' '+key)}"><circle cx="${x}" cy="${y}" r="1" fill="transparent"/><circle cx="${x}" cy="${y}" r=".37" fill="${colors[key]}" pointer-events="none"/></g>`;
        rows.push({event_id:event.event_id,point:key,x_m:p.x_m,y_m:p.y_m,display_x_m:x,display_y_m:y});
      }
    }
    return {title,svg:pitchMarkup(pitch,{maxX:pitch.length/2,overlay,title}),marks:ids,rows,note:`座標あり ${located}/${events.length} · 欠損または表示範囲外 ${events.length-located} · 手動推定${split.size>1?' · 105×68mに正規化':''}`,legend:new Map(points.map(key=>[(mode==='overview'?{P1:'Supply',P4:'Contact'}:{P4:'Contact',P5:'Destination'})[key],colors[key]]))};
  }

  function renderOverview(events) {
    const root=document.querySelector('#overviewContent'), m=C.metrics(events);
    const keys=['deliveries','attempts','intervention','contact','catch'];
    const coverage=groupEvents(events,'match');
    root.innerHTML=`<section class="summary-band">${keys.map(key=>{
      const r=metricResult(key,events,'mean',m);
      return `<div><span>${METRICS[key].name}</span><strong>${displayValue(key,r.value)}</strong><small>${r.denominator===null?'記録対象':`${r.numerator}/${r.denominator} · 欠損 ${r.missing}`}</small></div>`;
    }).join('')}</section><div class="overview-grid"><section class="panel analytics-panel" id="overviewPitch"></section><div id="overviewTable"></div></div>`+
    panel('Coverage',`<p class="fineprint">記録のある試合 ${coverage.length}件。Hudlの抽出候補を記録しており、試合全体の網羅性は保証されません。</p><div>${[['spatial','Spatial'],['intervention','Intervention'],['outcomes','Outcomes']].map(([key,label])=>`<button data-go-tab="${key}">${label} を開く</button>`).join(' ')}</div>`+metricHelp(keys));
    comparisons(root.querySelector('#overviewTable'),events,()=>{},true);
    wireFigure(root.querySelector('#overviewPitch'),pitchFigure(events,'Supply and Contact Locations'));
  }

  function renderIntervention(events,version){
    const root=document.querySelector('#interventionContent'),m=C.metrics(events);
    const keys=['intervention','contact','supplyContact'];
    const steps=[['Recorded Deliveries',m.deliveries],['Attempt',m.attempts],['No attempt',m.non_interventions],['Unknown attempt',m.intervention_rate.missing],['Contact',m.contacts],['No contact',m.no_contacts],['Unknown contact',m.attempts-m.contacts-m.no_contacts]];
    root.innerHTML=panel('Intervention and Contact','<div class="paired-tables">'+table(['Stage','Count'],steps.map(([name,n])=>`<tr>${cell(name)}${cell(name==='No attempt'&&version==='0.1'?'—':n)}</tr>`).join(''))+
      table(['Metric','Estimate / 95% CI'],keys.map(key=>`<tr>${cell(METRICS[key].name)}${metricCell(key,metricResult(key,events,'mean',m),true)}</tr>`).join(''))+'</div>'+metricHelp(keys))+
      '<div class="overview-grid distribution-grid"><section class="panel analytics-panel" id="contactDistribution"></section><section class="panel analytics-panel" id="failureDistribution"></section></div>';
    for(const [id,key] of [['contactDistribution','contact_gap'],['failureDistribution','failed_gap']]){
      wireFigure(root.querySelector('#'+id),buildChart(events,{...explorerDefaults.intervention,chart:'box',unit:'event',color:'category',y:key}));
    }
    explorer('intervention',events,version);
  }

  function renderTechnique(events,version) {
    const root=document.querySelector('#techniqueContent');
    const subset=events.filter(event=>C.hasAttempt(event)&&(technique==='OTHER'?!actions.slice(0,3).includes(event.gk_action):event.gk_action===technique));
    const m=C.metrics(subset), catchMetric=metricResult('catch',subset,'mean',m);
    const points=technique==='PUNCH'||technique==='DEFLECTION';
    const distances=technique==='PUNCH'?['punch_distance','punchAngle']:['deflection_distance'];
    const key=technique==='CATCH'?'catch':'contact';
    const rows=technique==='CATCH'?[['Attempts',m.attempts],['Contact',m.contacts],['Secured',m.catches_secured],['Dropped',subset.filter(event=>event.catch_completion==='DROPPED').length],['No contact',m.no_contacts],['Unknown contact',m.attempts-m.contacts-m.no_contacts]]:[['Attempts',m.attempts],['Contact',m.contacts],['No contact',m.no_contacts],['Unknown contact',m.attempts-m.contacts-m.no_contacts]];
    const cuts=technique==='CATCH'?['height','side'].map(by=>`<h3>${groupLabels[by]}</h3>`+table(['Group','Attempts','Catch Secured Rate'],groupEvents(subset,by).map(group=>`<tr>${cell(group.label)}${cell(group.events.length)}${metricCell('catch',metricResult('catch',group.events),true)}</tr>`).join(''))).join(''):'';
    root.innerHTML=panel('Technique',`<div class="technique-tabs" aria-label="GK動作" role="group">${actions.map(action=>`<button data-technique="${action}" aria-pressed="${action===technique}">${actionNames[action]}</button>`).join('')}</div><p class="fineprint">このタブの動作条件：${actionNames[technique]}。供給条件や競合の差を調整していません。</p>`+table(['Action state','Count'],rows.map(([label,n])=>`<tr>${cell(label)}${cell(n)}</tr>`).join(''))+table(['Metric','Estimate'],`<tr>${cell(METRICS[key].name)}${metricCell(key,technique==='CATCH'?catchMetric:metricResult(key,subset),true)}</tr>`)+cuts+(technique==='OTHER'||technique==='DEFLECTION'?table(['Observed outcome','Count'],groupEvents(subset,'none').flatMap(group=>Object.entries(Object.groupBy(group.events,e=>P.primaryOutcome(e).key))).map(([outcome,entries])=>`<tr>${cell(P.OUTCOMES[outcome]??outcome)}${cell(entries.length)}</tr>`).join('')):''))
    +(points?`<div class="overview-grid"><section class="panel analytics-panel" id="techniqueMap"></section><section class="panel analytics-panel"><h2>GK Comparison</h2>${table(['GK',...distances.map(k=>METRICS[k].name)],groupEvents(subset,'player').map(group=>`<tr>${cell(group.label)}${distances.map(k=>metricCell(k,metricResult(k,group.events),true)).join('')}</tr>`).join(''))}</section></div>`:'');
    root.onclick=event=>{const action=event.target.closest('[data-technique]')?.dataset.technique;if(action){technique=action;renderTechnique(events,version);root.querySelector(`[data-technique="${action}"]`).focus();}};
    const slot=document.querySelector('[data-explorer-slot="technique"]');slot.hidden=!points;
    if(points){
      wireFigure(root.querySelector('#techniqueMap'),pitchFigure(subset,`${actionNames[technique]} Destinations`,'destination'));
      const desired=technique==='PUNCH'?'punch_distance':'deflection_distance';
      explorer('technique',subset,version,{y:distances.includes(explorers.technique.y)?explorers.technique.y:desired});
    }
  }

  function renderOutcomes(events,version) {
    const root=document.querySelector('#outcomesContent');
    if(version!==C.FINAL_VERSION){root.innerHTML=panel('Observed Outcomes','<p>最大2プレーのフローは、この記録定義では利用できません。従来方式の結果を下に表示します。</p>');return;}
    const flow=outcomeFlow(events), g=makeSankey(flow), keys=['shot','goal','attack'];
    const first=new Map();
    for(const event of events){
      const p=event.plays?.[0], label=p?[p.actor,p.action,p.shot_result].filter(Boolean).join(' / ')||p.kind:'Unknown';
      first.set(label,(first.get(label)??0)+1);
    }
    const playOne=table(['Actor / Action / Shot result','Count'],[...first].map(([label,n])=>
      `<tr>${cell(label)}${cell(n,`<span class="count-bar" style="width:${n/Math.max(1,events.length)*100}%"></span>`)}</tr>`).join(''));
    const observed=`<label><input id="outcomeCI" type="checkbox" ${outcomeCI?'checked':''}> 95% CI</label>`+
      table(['Metric','Estimate / 95% CI'],keys.map(key=>`<tr>${cell(METRICS[key].name)}${metricCell(key,metricResult(key,events),outcomeCI)}</tr>`).join(''))+
      '<p class="fineprint">Wilson score 95% CI。試合・選手内の独立性を調整していません。</p>'+metricHelp(keys);
    const paths=`<details><summary>経路の件数</summary>${table(['Intervention','Play 1','Play 2','Attack Status','Count'],flow.paths.map(({path,ids})=>`<tr>${path.map(value=>cell(value)).join('')}${cell(ids.length)}</tr>`).join(''))}</details>`;
    root.innerHTML='<div class="outcomes-grid">'+panel('Observed Outcomes (up to 2 plays)','<div id="outcomeFlow"></div>'+paths)+
      '<div>'+panel('Observed Rates',observed)+panel('Play 1',playOne)+'</div></div>';
    root.querySelector('#outcomeCI').onchange=event=>{outcomeCI=event.target.checked;renderOutcomes(events,version);root.querySelector('#outcomeCI').focus();};
    wireFigure(root.querySelector('#outcomeFlow'),{...g,title:'Outcome Flow',note:`1供給につき1経路 · N=${events.length} · リンク幅は件数に比例。終了には失点を含みます。`,
      rows:[...flow.paths.map(({path,ids})=>({type:'path',intervention:path[0],play_1:path[1],play_2:path[2],attack:path[3],n:ids.length,denominator:events.length})),...flow.edges.flatMap((links,level)=>[...links.values()].map(({from,to,ids})=>({type:'link',level,source:from,target:to,n:ids.length,denominator:events.length})))]});
  }

  function render(tab,events,version){
    if(tab==='overview')renderOverview(events);
    if(tab==='intervention')renderIntervention(events,version);
    if(tab==='technique')renderTechnique(events,version);
    if(tab==='outcomes')renderOutcomes(events,version);
    if(tab==='comparison'){
      const root=document.querySelector('#comparisonContent');
      const draw=()=>comparisons(root,events,draw);
      draw();explorer('comparison',events,version);
    }
  }
  return {render,wireFigure,exportFigure};
}

export function selectionMarkup(selection,events,time) {
  const byID=new Map(events.map(e=>[e.event_id,e])), selected=selection.ids.map(id=>byID.get(id)).filter(Boolean);
  const pages=Math.max(1,Math.ceil(selected.length/25)), page=Math.min(pages-1,selection.page);
  return `<div class="figure-toolbar"><h2>Selected Events</h2><button data-selection-clear>選択解除</button></div><p>${escape(selection.label)} · 選択 n=${selected.length} / フィルター対象 ${events.length}</p><p class="fineprint">共通フィルターを維持したまま、選択した記録を表示しています。</p>`+table(['Match / GK','Delivery / Height','Attempt / Contact','Action / Outcome','Video'],selected.slice(page*25,(page+1)*25).map(e=>`<tr>${cell(e.context.match_name,`<small>${escape(e.context.player_name)}</small>`)}${cell(C.label('delivery_type',e.delivery_type),`<small>${escape(C.optionsFor(e,'delivery_height')[e.delivery_height]??'—')}</small>`)}${cell(C.label('gk_participation',e.gk_participation),`<small>${escape(C.label('contact_status',e.contact_status))}</small>`)}${cell(C.label('gk_action',e.gk_action),`<small>${escape(P.OUTCOMES[P.primaryOutcome(e).key])}</small>`)}<td><button data-open="${escape(e.event_id)}" title="${escape(e.event_id)}">${escape(time(C.times(e).delivery??e.scene_start_ms))} を開く</button></td></tr>`).join(''))+`<div class="table-toolbar"><button data-selection-page="${page-1}" ${page===0?'disabled':''}>前</button><span>${page+1} / ${pages}</span><button data-selection-page="${page+1}" ${page===pages-1?'disabled':''}>次</button></div>`;
}
