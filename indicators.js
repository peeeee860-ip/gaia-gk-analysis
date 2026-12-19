import {analysis,rates,directionBin} from './measures.js?v=recording-1';
import {describe,isPoint} from './core.js?v=recording-1';
import {isInterrupted,automaticAttackStatus} from './final-plays.js?v=recording-1';

// One line per family in 02. Spaces separate IDs, commas independent outputs.
// @ groups by a known field, + pairs values within the same event.
const families={
 A:'S01 P1,DS01,DS06 P6,DS07,P6@S10 P1+P6 S05 S06 P1@S06 DS08,DS09 DS10 DS11 DS08+DS10 DS02,DS03,DS04,DS05 S07',
 B:'P2 DP01 DP02 DP03 P2@DS06,P1+P2 P2@S01 DP04 DP05 DP06 DS05+DP01,DS05+DP02,DS05+P2 DP07,DP08 DP09 DP10 DP01,DP02,P2',
 C:'attempt none AR SCR AR@DS06 AR@DS07 AR@S01 AR@S05 AR@S06 DS10+G02 DS11+G02 P2@G02 DP05@G02 DP07@G02,DP08@G02',
 D:'P4 P3 DI02 DI01 P2+P4,DI04,DI06 P2+P3,DI03,DI05 DI11,DI12 DI13 DI14@G03 DI08 DI07 DI10 DI09 DI02+DI08 DI01+DI07 P4@S01,P4@S05,P4@S06',
 E:'G08 G08 CR CR@G08 CSR DO07 P4@G08 G08@S05 G08@S06 G08@S01 G09 G08@G09 CR@G09 CSR@G09',
 F:'DB01 DB02 DB03 DB04 P5,DB10 P4+P5,DB07 DB05 DB06 DB08 DB09 DI11+DB01,DI12+DB01,P4+DB01 DB01@S05,DB01@S06,DS11+DB01 DB01@G09 DB11 F15',
 G:'actor action actor2,action2,action2@actor2 AER OSR GCR shots restarts origins outcomes@G02 outcomes@G03 outcomes@G08 P5@actor,F15 AER@DB10,OSR@DB10 DB01@actor,DB01@action,DB01@result,DB01@restart,DB01@status DO03'
};
export const plans=Object.fromEntries(Object.entries(families).flatMap(([letter,line])=>
  line.split(' ').map((items,i)=>[letter+'-'+String(i+1).padStart(2,'0'),items.split(',')])));
const known=v=>v!=null&&!['UNKNOWN','NOT_APPLICABLE','NOT_CODED','VIDEO_UNAVAILABLE'].includes(v);
function read({recorded:e,derived:d},k){
  if(k in d)return d[k];
  const [p={},q={}]=e.plays??[];
  if(/^P[1-6]$/.test(k))return isPoint(e.coordinates[k])?e.coordinates[k]:null;
  return {S01:e.delivery_type,S05:e.delivery_height,S06:e.delivery_type==='THROW_IN'?null:e.delivery_trajectory,
    S07:e.trajectory_modified,S10:e.supply_end_type,G02:e.gk_participation,G03:e.contact_status,
    G08:e.gk_action,G09:e.pressure_status,F15:e.destination_type,actor:p.actor,action:p.action,
    actor2:q.actor,action2:q.action,result:p.shot_result,restart:p.restart_team,status:p.attack_status??automaticAttackStatus(p)}[k];
}
function counts(pairs){
  const valid=pairs.filter(([,v])=>known(v)),count={};
  for(const [,v] of valid)count[v]=(count[v]??0)+1;
  return {n:valid.length,ids:valid.map(([id])=>id),count,unknown:pairs.filter(([,v])=>v==='UNKNOWN').length,
    share:Object.fromEntries(Object.entries(count).map(([k,n])=>[k,n/valid.length]))};
}
function summarize(rows,k){
  if(k==='outcomes'||['AR','SCR','CR','CSR','AER','OSR','GCR'].includes(k)){
    const r=rates(rows);
    return k==='outcomes'?{AER:r.AER,OSR:r.OSR,GCR:r.GCR}:r[k];
  }
  if(['attempt','none'].includes(k))return counts(rows.filter(r=>read(r,'G02')===k.toUpperCase()).map(r=>[r.event_id,k]));
  if(['shots','restarts','origins'].includes(k)){
    const plays=rows.flatMap(r=>r.recorded.plays.map((p,i)=>[[r.event_id,i+1],p]));
    if(k==='shots')return counts(plays.filter(([,p])=>p.actor==='OPPONENT'&&p.action==='SHOT').map(([id,p])=>[id,p.shot_result]));
    if(k==='origins')return counts(plays.filter(([,p])=>p.scoring_team==='OPPONENT').map(([id,p])=>[id,p.goal_origin]));
    const stopped=plays.filter(([,p])=>isInterrupted(p));
    return {n:stopped.length,method:counts(stopped.map(([id,p])=>[id,p.restart_type])),
      team:counts(stopped.map(([id,p])=>[id,p.restart_team])),
      byMethod:group(stopped,([,p])=>p.restart_type,list=>counts(list.map(([id,p])=>[id,p.restart_team])))};
  }
  const keys=k.split('+');
  const pairs=rows.map(r=>[r.event_id,keys.length===1?read(r,k):keys.map(key=>read(r,key))]);
  const valid=pairs.filter(([,v])=>Array.isArray(v)?v.every(known):known(v));
  const result={n:valid.length,values:valid};
  if(keys.length>1||/^P\d/.test(k))return result;
  if(k==='DB11')return group(valid,([,[a]])=>a,list=>counts(list.map(([id,[,b]])=>[id,b])));
  if(['DI05','DI06','DB07'].includes(k))return {...result,xy:[0,1].map(i=>describe(valid.map(([,v])=>v[i])))};
  if(['DS09','DP07','DI03','DI04','DB02','DB04','DB05'].includes(k))return {...result,bins:counts(valid.map(([id,v])=>[id,directionBin(v)]))};
  if(/^D/.test(k)&&!['DS01','DS06','DS07','DP10','DI14','DB10','DO07'].includes(k))
    return {...result,...describe(valid.map(([,v])=>v))};
  return counts(pairs);
}
function group(rows,key,fn){
  const groups=new Map();
  for(const row of rows){
    const v=key(row);
    if(!known(v))continue;
    if(!groups.has(v))groups.set(v,[]);
    groups.get(v).push(row);
  }
  return Object.fromEntries([...groups].map(([k,list])=>[k,fn(list)]));
}
export function calculate(id,events,{edges}={}){
  if(!Object.hasOwn(plans,id))throw Error('Unknown indicator '+id);
  let rows=analysis(events);
  if(/^[DE]-/.test(id)||['G-11','G-12'].includes(id))rows=rows.filter(r=>read(r,'G02')==='ATTEMPT');
  if(['G-13','G-15'].includes(id))rows=rows.filter(r=>r.recorded.plays[0]?.source==='P5');
  if(['C-10','C-11'].includes(id)&&edges){
    if(!Array.isArray(edges)||edges.length<2||edges.some((v,i)=>!Number.isFinite(v)||i&&v<=edges[i-1]))
      throw Error('区間は昇順の境界値で指定してください。');
    const key=id==='C-10'?'DS10':'DS11';
    return edges.slice(1).map((end,i)=>{
      const start=edges[i],includeEnd=i===edges.length-2;
      const subset=rows.filter(r=>{
        const v=read(r,key);
        return Number.isFinite(v)&&v>=start&&(v<end||includeEnd&&v===end);
      });
      return {start,end,includeEnd,...rates(subset).AR};
    });
  }
  return Object.fromEntries(plans[id].map(expr=>{
    const [k,by]=expr.split('@');
    return [expr,by?group(rows,r=>read(r,by),list=>summarize(list,k)):summarize(rows,k)];
  }));
}
