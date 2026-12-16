import {METRICS,metricResult,groupEvents,groupOf,groupLabels} from './analytics-model.js?v=20261216-all-records';
import {correlation,sharedBins,tukey} from './statistics.js?v=20261216-all-records';
import {describe} from './core.js?v=20261216-all-records';

export const escape = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const number = (value,precision=1) => Number.isFinite(value)?value.toFixed(precision):'—';
export const displayValue = (key,value) => {
  const metric=METRICS[key];
  return Number.isFinite(value)?number(metric.unit==='%'?value*100:value,metric.precision)+(metric.unit==='%'?'%':''):'—';
};
export const palette = ['#285f9b','#a56c24','#49744d','#8b547e','#597789','#9b452f','#575da0'];
export function groupColor(key) {
  const known={A:0,B1:1,B2:2,Contact:0,'No contact':1,'No attempt':4,Ended:2,Continued:0,Unknown:4};
  const index=known[key]??[...String(key)].reduce((n,c)=>n+c.codePointAt(0),0)%palette.length;
  return palette[index];
}

export function figure(title, body, height=350) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 ${height}" width="760" height="${height}" role="img" aria-label="${escape(title)}" font-family="system-ui, sans-serif" font-size="12" fill="#202833"><title>${escape(title)}</title><rect width="760" height="${height}" fill="#fff"/>${body}</svg>`;
}
export function interactive(index,label,body) {
  return `<g role="button" tabindex="0" data-mark="${index}" aria-label="${escape(label)}">${body}<title>${escape(label)}</title></g>`;
}
function axisText(x,y,text,attrs='') {
  return `<text x="${x}" y="${y}" ${attrs}>${escape(text)}</text>`;
}
function extent(values,metric,zero=false,fixed=false) {
  if(metric?.unit==='%'&&fixed) return [0,1];
  const xs=values.filter(Number.isFinite);
  if(!xs.length)return [0,1];
  const lo=zero?Math.min(0,...xs):Math.min(...xs), hi=Math.max(...xs);
  return lo===hi?[Math.min(0,lo-1),hi+1]:[lo,hi];
}
const scale=(value,[lo,hi],start,end)=>start+(value-lo)/(hi-lo)*(end-start);
const ticks=([lo,hi])=>Array.from({length:5},(_,i)=>lo+(hi-lo)*i/4);
const unit=(key)=>METRICS[key].unit==='n'?'n':METRICS[key].unit;
const short=(value,max=19)=>value.length>max?value.slice(0,max-1)+'…':value;
const plot={left:70,right:730,top:28,bottom:298};
function horizontalGrid(bounds,format,bottom=plot.bottom){
  return ticks(bounds).map(v=>{
    const y=scale(v,bounds,bottom,plot.top);
    return `<path d="M70 ${y}H730" stroke="#d9dee5"/>${axisText(62,y+4,format(v),'text-anchor="end"')}`;
  }).join('');
}
function verticalGrid(bounds,format,left=plot.left,bottom=plot.bottom){
  return ticks(bounds).map(v=>{
    const x=scale(v,bounds,left,plot.right);
    return `<path d="M${x} 28V${bottom}" stroke="#d9dee5"/>${axisText(x,bottom+18,format(v),'text-anchor="middle"')}`;
  }).join('');
}
function rowValues(events,config) {
  const levels=config.chart==='line'?groupEvents(events,'date').filter(group=>/^\d{4}-\d{2}-\d{2}$/.test(group.id)):groupEvents(events,config.unit);
  const grouped=config.chart==='line'&&config.color!=='none'?levels.flatMap(day=>
    groupEvents(day.events,config.color).map(series=>({...day,events:series.events})),
  ):levels;
  const keys=config.chart==='scatter'?[config.x,config.y]:[config.y];
  return grouped.map(({id,label,events:items})=>{
    const values=Object.fromEntries(keys.map(key=>{
      const metric=METRICS[key];
      if(config.unit!=='event'||config.chart==='line') return [key,metricResult(key,items,config.summary)];
      const eligible=metric.eligible(items[0]), value=eligible?metric.read(items[0]):null,n=Number.isFinite(value)?1:0;
      return [key,{value,n,denominator:n,missing:Number(eligible&&!n),ci:null}];
    }));
    const colors=new Set(items.map(event=>groupOf(event,config.color)[0]||'Unknown'));
    const color=colors.size===1?[...colors][0]:'Mixed';
    const ids=config.chart==='scatter'?items.filter(event=>config.unit!=='event'||keys.every(key=>Number.isFinite(values[key].value))).map(event=>event.event_id):items.map(event=>event.event_id);
    return {id,label,values,color,ids,eligible:items.length};
  });
}
const markDot=(x,y,color,r=4)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" fill-opacity=".85" stroke="#fff" stroke-width=".8"/>`;
const segment=(x1,y1,x2,y2,color='#202833')=>`<path d="M${x1} ${y1}L${x2} ${y2}" fill="none" stroke="${color}" stroke-width="1.4"/>`;
const svgRect=(x,y,width,height,color,opacity=1)=>`<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${color}" fill-opacity="${opacity}"/>`;

export function buildChart(events,config) {
  const yMetric=METRICS[config.y], title=config.chart==='scatter'
    ? `${METRICS[config.x].name} × ${yMetric.name}` : yMetric.name;
  const marks=[],rows=[],legend=new Map();
  const select=(ids,label,body)=>interactive(marks.push(ids)-1,label,body);
  const colorFor=key=>{const color=groupColor(key);legend.set(key,color);return color;};
  let body='', height=350, note='', correlationResult=null;
  if(['box','histogram'].includes(config.chart)){
    const eligible=events.filter(yMetric.eligible), observations=eligible.map(event=>({v:yMetric.read(event),id:event.event_id,group:groupOf(event,config.color)[1]||'Unknown'})).filter(item=>Number.isFinite(item.v));
    const groups=new Map();
    for(const item of observations){if(!groups.has(item.group))groups.set(item.group,[]);groups.get(item.group).push(item);}
    const visible=[...groups].filter(([,items])=>items.length>=config.min), xs=visible.flatMap(([,items])=>items.map(item=>item.v));
    const xBounds=extent(xs,yMetric), x=v=>scale(v,xBounds,plot.left,plot.right);
    note=`Event · 有効 n=${observations.length} / 対象 ${eligible.length} · 欠損 ${eligible.length-observations.length} · 最小nによる除外 ${groups.size-visible.length}群`;
    if(config.chart==='box'){
      const bottom=Math.max(120,46+visible.length*32);
      height=bottom+52;
      body=verticalGrid(xBounds,v=>number(v),plot.left,bottom);
      visible.forEach(([name,items],i)=>{
        const y=46+i*32, color=colorFor(name), stats=tukey(items.map(item=>item.v),describe);
        const mark=items.length<5?'':segment(x(stats.low),y,x(stats.high),y,color)
          + segment(x(stats.low),y-5,x(stats.low),y+5,color)+segment(x(stats.high),y-5,x(stats.high),y+5,color)
          +svgRect(x(stats.q1),y-10,Math.max(1,x(stats.q3)-x(stats.q1)),20,color,.35)+segment(x(stats.median),y-10,x(stats.median),y+10,color);
        body+=select(items.map(item=>item.id),`${name} n=${items.length}`,mark);
        for(const item of items.filter(item=>items.length<5||item.v<stats.low||item.v>stats.high)){
          body+=select([item.id],`${name} ${number(item.v)}`,markDot(x(item.v),y,color));
        }
        rows.push({group:name,n:stats.n,q1:stats.q1,median:stats.median,q3:stats.q3,whisker_low:stats.low,whisker_high:stats.high,outliers:stats.outliers.join('|')});
      });
      body+=axisText(400,bottom+43,unit(config.y),'text-anchor="middle"');
      note+=' · Tukey 1.5×IQR。少数群（n<5）は観測点を表示。';
    }else{
      const bins=sharedBins(xs,Math.max(1,Math.min(16,Math.ceil(Math.sqrt(xs.length)))));
      const rectangles=visible.flatMap(([name,items],i)=>bins.map(bin=>({name,i,bin,items:items.filter(item=>item.v>=bin.lo&&(item.v<bin.hi||bin.last&&item.v<=bin.hi))})));
      const max=Math.max(1,...rectangles.map(rect=>rect.items.length));
      const y=n=>scale(n,[0,max],plot.bottom,plot.top);
      body=horizontalGrid([0,max],v=>number(v,0))+verticalGrid(xBounds,v=>number(v));
      if(xs.length<5){
        visible.forEach(([name,items])=>items.forEach(item=>{
          body+=select([item.id],`${name} ${number(item.v)}`,markDot(x(item.v),plot.bottom-5,colorFor(name)));
        }));
        note+=' · 少数例（n<5）は観測点を表示。';
      }else{
        for(const {name,i,bin,items} of rectangles){
          const width=Math.max(10,x(bin.hi)-x(bin.lo))/visible.length;
          if(items.length)body+=select(items.map(item=>item.id),`${name} ${number(bin.lo)}–${number(bin.hi)} · n=${items.length}`,svgRect(x(bin.lo)+width*i,y(items.length),Math.max(.5,width-1),plot.bottom-y(items.length),colorFor(name),.85));
        }
      }
      for(const {name,bin,items} of rectangles)rows.push({group:name,bin_low:bin.lo,bin_high:bin.hi,upper_inclusive:bin.last,n:items.length});
      body+=axisText(400,342,unit(config.y),'text-anchor="middle"')+axisText(15,22,'Count');
    }
    if(!xs.length)body+=axisText(400,70,'表示できる有効値がありません','text-anchor="middle"');
  }else{
    const data=rowValues(events,config), vals=row=>row.values[config.y];
    const valid=data.filter(row=>Number.isFinite(vals(row).value));
    const minEligible=valid.filter(row=>vals(row).n>=config.min&&(config.chart!=='scatter'||Number.isFinite(row.values[config.x].value)&&row.values[config.x].n>=config.min));
    const unitLabel=groupLabels[config.chart==='line'?'date':config.unit];
    note=`${unitLabel} · 表示 ${minEligible.length} / ${data.length}群・件 · 有効値不足または最小n未満 ${data.length-minEligible.length}`;
    const intervalValues=config.ci?minEligible.flatMap(row=>vals(row).ci??[]):[];
    const bounds=extent([...minEligible.map(row=>vals(row).value),...intervalValues],yMetric,config.chart==='bar',true);
    const y=v=>scale(v,bounds,plot.bottom,plot.top);
    for(const row of data){
      const v=vals(row), x=row.values[config.x];
      rows.push({group:row.label,color:row.color,eligible:row.eligible,x:config.chart==='scatter'?x.value:null,x_n:config.chart==='scatter'?x.n:null,x_missing:config.chart==='scatter'?x.missing:null,x_ci_low:config.chart==='scatter'&&config.ci?x.ci?.[0]:null,x_ci_high:config.chart==='scatter'&&config.ci?x.ci?.[1]:null,value:v.value,n:v.n,numerator:v.numerator,denominator:v.denominator,missing:v.missing,ci_low:config.ci?v.ci?.[0]:null,ci_high:config.ci?v.ci?.[1]:null,visible:Number.isFinite(v.value)&&v.n>=config.min&&(config.chart!=='scatter'||Number.isFinite(x?.value)&&x.n>=config.min)});
    }
    if(config.chart==='scatter'){
      const xMetric=METRICS[config.x],xb=extent(minEligible.map(row=>row.values[config.x].value),xMetric,false,true), x=v=>scale(v,xb,plot.left,plot.right);
      const pairs=data.map(row=>[row.values[config.x].n>=config.min?row.values[config.x].value:null,vals(row).n>=config.min?vals(row).value:null]);
      const r=correlation(pairs,{method:config.method,sameMetric:config.x===config.y});
      correlationResult=r;
      note+=` · ${config.method==='pearson'?'Pearson r':'Spearman ρ'} ${number(r.value,3)} · ペア有効 ${r.n} / ${r.total} · 欠損・除外 ${r.missing}${r.exploratory?' · 少数例・探索的':''}。共有分母や試合・選手内の依存を調整していません。`;
      body=horizontalGrid(bounds,v=>displayValue(config.y,v))+verticalGrid(xb,v=>displayValue(config.x,v));
      for(const row of minEligible){
        const v=vals(row),u=row.values[config.x],px=x(u.value),py=y(v.value),color=colorFor(row.color);
        const h=config.ci&&u.ci?segment(x(u.ci[0]),py,x(u.ci[1]),py,color):'';
        const vert=config.ci&&v.ci?segment(px,y(v.ci[0]),px,y(v.ci[1]),color):'';
        body+=select(row.ids,`${row.label} · X ${displayValue(config.x,u.value)} (n=${u.n}) · Y ${displayValue(config.y,v.value)} (n=${v.n})`,h+vert+markDot(px,py,color));
      }
      body+=axisText(400,342,`${xMetric.name} (${unit(config.x)})`,'text-anchor="middle"')+axisText(70,16,`${yMetric.name} (${unit(config.y)})`);
    }else if(config.chart==='line'){
      const dates=[...new Set(data.map(row=>row.id))].sort(), toTime=id=>Date.parse(id+'T00:00:00Z');
      const timeBounds=extent(dates.map(toTime),null), x=id=>scale(toTime(id),timeBounds,plot.left,plot.right);
      body=horizontalGrid(bounds,v=>displayValue(config.y,v));
      if(dates.length===1){const time=toTime(dates[0]);timeBounds[0]=time-86400000;timeBounds[1]=time+86400000;}
      const series=new Map();
      for(const row of minEligible){
        if(!series.has(row.color))series.set(row.color,[]);
        series.get(row.color).push(row);
      }
      for(const [key,observations] of series){
        observations.sort((a,b)=>a.id.localeCompare(b.id));
        const color=colorFor(key);
        body+=`<polyline points="${observations.map(row=>`${x(row.id)},${y(vals(row).value)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="1.6"/>`;
        for(const row of observations){
          const v=vals(row),xPos=x(row.id);
          body+=select(row.ids,`${row.label} · ${key} · ${displayValue(config.y,v.value)} · n=${v.n}`,(config.ci&&v.ci?segment(xPos,y(v.ci[0]),xPos,y(v.ci[1]),color):'')+markDot(xPos,y(v.value),color));
        }
      }
      const step=Math.max(1,Math.ceil(dates.length/7));
      dates.filter((_,i)=>i%step===0).forEach(date=>{body+=axisText(x(date),plot.bottom+19,date,'text-anchor="middle"');});
      body+=axisText(400,342,'Match date','text-anchor="middle"')+axisText(70,16,`${yMetric.name} (${unit(config.y)})`);
    }else{
      const left=174,bottom=Math.max(115,50+minEligible.length*23),x=v=>scale(v,bounds,left,plot.right);
      height=bottom+53;
      body=verticalGrid(bounds,v=>displayValue(config.y,v),left,bottom);
      minEligible.forEach((row,i)=>{
        const y=49+i*23,v=vals(row),color=colorFor(row.color);
        const base=x(Math.max(0,bounds[0]));
        const glyph=config.chart==='bar'?svgRect(base,y-6,Math.max(1,x(v.value)-base),12,color,.75):markDot(x(v.value),y,color);
        const interval=config.ci&&v.ci?segment(x(v.ci[0]),y,x(v.ci[1]),y)+segment(x(v.ci[0]),y-4,x(v.ci[0]),y+4)+segment(x(v.ci[1]),y-4,x(v.ci[1]),y+4):'';
        body+=axisText(left-8,y+4,short(row.label),'text-anchor="end"');
        body+=select(row.ids,`${row.label} ${displayValue(config.y,v.value)} · n=${v.n} · 欠損 ${v.missing}`,glyph+interval);
      });
      body+=axisText(450,bottom+43,`${yMetric.name} (${unit(config.y)})`,'text-anchor="middle"');
    }
    if(!minEligible.length)body+=axisText(400,74,'表示できる有効値がありません','text-anchor="middle"');
    if(config.ci){
      const keys=config.chart==='scatter'?[config.x,config.y]:[config.y];
      const methods=keys.map(key=>METRICS[key]).filter(metric=>metric.ci&&(metric.kind==='rate'||config.summary==='mean')).map(metric=>metric.ci);
      if(methods.length)note+=` 95% CI (${[...new Set(methods)].join(' / ')})。独立性を調整していません。Student t区間の負の下限も表示します。`;
    }
  }
  const ciMethod=metric=>config.ci&&metric.ci&&!['box','histogram'].includes(config.chart)&&(metric.kind==='rate'||config.summary==='mean')?metric.ci:'';
  const metadata={metric_key:config.y,x_metric_key:config.chart==='scatter'?config.x:'',unit:yMetric.unit,
    analysis_unit:['box','histogram'].includes(config.chart)?'event':config.chart==='line'?'date':config.unit,confidence_level:ciMethod(yMetric)?0.95:'',
    ci_method:ciMethod(yMetric),x_ci_method:config.chart==='scatter'?ciMethod(METRICS[config.x]):'',summary:yMetric.kind==='continuous'?config.summary:yMetric.kind,
    correlation_method:correlationResult?.method,correlation:correlationResult?.value,pair_n:correlationResult?.n,pair_total:correlationResult?.total,pair_missing:correlationResult?.missing};
  return {svg:figure(title,body,height),title,note,rows,marks,legend,metadata,definition:(config.chart==='scatter'?METRICS[config.x].definition+' / ':'')+yMetric.definition};
}

export function makeSankey(flow) {
  const marks=[], total=flow.paths.reduce((n,path)=>n+path.ids.length,0);
  if(!total)return {svg:figure('Outcome flow',axisText(380,90,'最大2プレー方式の完了記録がありません','text-anchor="middle"'),160),marks};
  const width=14, gap=12, start=46, plotHeight=300, x=[16,203,390,577];
  const scale=(plotHeight-gap*(Math.max(...flow.stages.map(stage=>stage.size))-1))/total;
  const columns=flow.stages.map(stage=>{
    let y=start;
    return new Map([...stage].map(([name,node])=>{
      const height=node.ids.length*scale, result={...node,y,height,incoming:0,outgoing:0};
      y+=height+gap;
      return [name,result];
    }));
  });
  let body='';
  flow.edges.forEach((stage,i)=>{
    for(const {from,to,ids} of stage.values()){
      const a=columns[i].get(from), b=columns[i+1].get(to), h=ids.length*scale;
      const x1=x[i]+width,x2=x[i+1], m=(x1+x2)/2, y1=a.y+a.outgoing, y2=b.y+b.incoming;
      a.outgoing+=h;b.incoming+=h;
      const path=`M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}V${y2+h}C${m} ${y2+h} ${m} ${y1+h} ${x1} ${y1+h}Z`;
      body+=interactive(marks.push(ids)-1,`${from} → ${to} · ${ids.length}/${total}`,`<path d="${path}" fill="${groupColor(from)}" fill-opacity=".24"/>`);
    }
  });
  columns.forEach((column,i)=>{
    body+=axisText(x[i],23,['Intervention','Play 1','Play 2','Attack status'][i],'font-weight="600"');
    for(const {name,y,height,ids} of column.values()){
      body+=interactive(marks.push(ids)-1,`${name} · ${ids.length}/${total}`,svgRect(x[i],y,width,height,groupColor(name)));
      body+=axisText(x[i]+width+4,y+Math.max(6,Math.min(12,height/2+4)),`${name} · ${ids.length}`,'paint-order="stroke" stroke="white" stroke-width="3" pointer-events="none"');
    }
  });
  return {svg:figure('Outcome flow',body,365),marks};
}
