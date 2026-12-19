import {outcome} from './final-plays.js?v=recording-1';

const finite=Number.isFinite;
const valid=p=>p && !p.missing_reason && finite(p.x_m)&&finite(p.y_m)
  && p.x_m>=0 && p.x_m<=52.5 && p.y_m>=0 && p.y_m<=68;
const point=(x_m,y_m)=>({x_m,y_m});
const G=point(0,34), L=point(0,30.34), R=point(0,37.66);
const vector=(a,b)=>a&&b?[b.x_m-a.x_m,b.y_m-a.y_m]:null;
const dist=(a,b)=>a&&b?Math.hypot(...vector(a,b)):null;
const seconds=(a,b)=>finite(a)&&finite(b)&&b>=a?(b-a)/1000:null;
const speed=(d,t)=>finite(d)&&t>0?d/t:null;
const wrap=a=>((a+180)%360+360)%360-180;
const angle=(a,b)=>dist(a,b)>0?wrap(Math.atan2(a.y_m-b.y_m,b.x_m-a.x_m)*180/Math.PI):null;
export const directionBin=a=>finite(a)?wrap(15*Math.floor((wrap(a)+7.5)/15)):null;
const cross=(a,b,p)=>(b.x_m-a.x_m)*(p.y_m-a.y_m)-(b.y_m-a.y_m)*(p.x_m-a.x_m);
const index=(v,bounds)=>bounds.filter(b=>v>=b).length;
const label=(id,n)=>id+String(n).padStart(2,'0');

export function zone(p,supply=false){
  if(!valid(p))return null;
  const {x_m:x,y_m:y}=p;
  const side=y<=13.84?'L':y>=54.16?'R':null;
  if(!supply){
    if(x<=5.5&&y>=24.84&&y<=43.16)
      return label('GA',1+4*index(x,[2.75])+index(y,[30.34,34,37.66]));
    if(x<=16.5&&y>=13.84&&y<=54.16)
      return label('PA',1+5*index(x,[5.5,11])+index(y,[21.904,29.968,38.032,46.096]));
    if(!side)return 'OUTSIDE_PA_CENTRAL';
  }
  return side?side+(1+index(x,[16.5,28.5,40.5])):null;
}

export function derive(e){
  const coords=e.coordinates;
  const t=i=>coords['P'+i]?.video_timestamp_ms;
  const attempt=e.gk_participation==='ATTEMPT';
  const contact=e.contact_status==='CONTACT', miss=attempt&&e.contact_status==='NO_CONTACT';
  const post=contact&&e.catch_completion!=='SECURED';
  const [a,b,c,d,f,h]=[true,true,miss,contact,post,true].map((use,i)=>{
    const p=coords['P'+(i+1)];
    return use&&valid(p)?p:null;
  });
  const s=zone(a,true);
  const delta=p=>a&&p&&dist(a,p)>0?wrap(angle(a,p)-angle(a,G)):null;
  const alpha=delta(b), denom=Math.abs(delta(alpha>0?R:L));
  const triangle=a&&b&&a.x_m>0;
  const edges=triangle?[cross(a,L,b),cross(L,R,b),cross(R,a,b)]:[];
  const dt=seconds(t(1),t(6)), t3=miss?seconds(t(1),t(3)):null,t4=contact?seconds(t(1),t(4)):null;
  const t5=post?seconds(t(4),t(5)):null;
  const punch=attempt&&e.gk_action==='PUNCH',deflect=attempt&&e.gk_action==='DEFLECTION';
  const incoming=angle(a,d),outgoing=angle(d,f);
  return {
    DS01:s?s[0]==='L'?'Left':'Right':null, DS02:a?.x_m??null,DS03:a?a.y_m-34:null,DS04:dist(a,G),
    DS05:dist(a,L)&&dist(a,R)?Math.abs(wrap(angle(a,L)-angle(a,R))):null,
    DS06:s,DS07:zone(h),DS08:dist(a,h),DS09:angle(a,h),DS10:dt,DS11:speed(dist(a,h),dt),
    DP01:b?.x_m??null,DP02:b?b.y_m-34:null,DP03:dist(b,G),DP04:dist(b,a),DP05:dist(b,h),
    DP06:s&&b?Math.sign(a.y_m-34)*(b.y_m-34)||0:null,DP07:alpha,
    DP08:triangle&&finite(alpha)&&denom?100*alpha/denom:null,
    DP09:a&&b?Math.abs(cross(a,G,b))/dist(a,G):null,
    DP10:triangle?edges.every(v=>v>=-1e-10)||edges.every(v=>v<=1e-10):null,
    DI01:dist(b,c),DI02:dist(b,d),DI03:angle(b,c),DI04:angle(b,d),DI05:vector(b,c),DI06:vector(b,d),
    DI07:t3,DI08:t4,DI09:speed(dist(b,c),t3),DI10:speed(dist(b,d),t4),DI11:d?.x_m??null,
    DI12:d?d.y_m-34:null,DI13:dist(d,G),DI14:zone(c??d),
    DB01:punch?dist(d,f):null,DB02:punch?outgoing:null,DB03:deflect?dist(d,f):null,DB04:deflect?outgoing:null,
    DB05:e.trajectory_modified==='NO'&&finite(incoming)&&finite(outgoing)?wrap(outgoing-incoming):null,
    DB06:d&&f?dist(f,G)-dist(d,G):null,DB07:vector(d,f),DB08:t5,DB09:speed(dist(d,f),t5),
    DB10:zone(f),DB11:d&&f?[zone(d),zone(f)]:null,...outcome(e)
  };
}

export function analysis(events){
  const unique=new Map();
  for(const e of events)if(e.coding_status==='COMPLETE'&&e.supply_scope==='CENTRAL_ENTRY')
    unique.set(e.event_id,e);
  return Array.from(unique.values(),({event_id,...recorded})=>({event_id,recorded,derived:derive(recorded)}));
}
export function rates(rows){
  const sets={AR:[],SCR:[],CR:[],CSR:[],AER:[],OSR:[],GCR:[]};
  for(const {event_id:id,recorded:e,derived:d} of rows){
    const attempt=e.gk_participation==='ATTEMPT', none=e.gk_participation==='NONE';
    const contact=e.contact_status==='CONTACT',known=contact||e.contact_status==='NO_CONTACT';
    if(attempt||none) sets.AR.push([id,attempt]);
    if(none||attempt&&known) sets.SCR.push([id,attempt&&contact]);
    if(attempt&&known) sets.CR.push([id,contact]);
    if(['SECURED','DROPPED','MISSED'].includes(d.DO07))sets.CSR.push([id,d.DO07==='SECURED']);
    if(['ENDED','CONTINUED'].includes(e.attack_status))sets.AER.push([id,e.attack_status==='ENDED']);
    for(const [name,v] of [['OSR',d.DO01],['GCR',d.DO02]])if(['YES','NO'].includes(v))sets[name].push([id,v==='YES']);
  }
  return Object.fromEntries(Object.entries(sets).map(([key,list])=>{
    const numerator=list.filter(([,yes])=>yes).length, denominator=list.length;
    return [key,{numerator,denominator,value:denominator?numerator/denominator:null,event_ids:list.map(([id])=>id)}];
  }));
}
