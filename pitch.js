// IFAB Law 1 geometry, in metres. UI/export share one source of pitch geometry.
// Display strokes are enlarged for legibility; all geometric dimensions retain metre ratios.
export const FIELD={goalWidth:7.32,goalAreaDepth:5.5,goalAreaWidth:18.32,penaltyDepth:16.5,penaltyWidth:40.32,penaltySpot:11,circleRadius:9.15,cornerRadius:1};
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let pitchSerial=0;
export function pitchProjection(pitch,{minX=0,maxX=pitch.length/2}={}) {const span=maxX-minX;return {width:pitch.width,height:span,matrix:minX>0?[0,-1,1,0,0,maxX]:[0,1,-1,0,pitch.width,-minX]};}
export function pitchMarkup(pitch,{minX=0,maxX=pitch.length/2,lanes=true,title='自陣ゴールを上に表示',overlay='',footer='',height=0}={}) {
 const span=maxX-minX;const L=pitch.length,W=pitch.width,B=(W-FIELD.penaltyWidth)/2,G=(W-FIELD.goalAreaWidth)/2;
 const R=FIELD.circleRadius, arcY=Math.sqrt(R*R-(FIELD.penaltyDepth-FIELD.penaltySpot)**2),m=8,prefix='pitch'+(++pitchSerial);
 const projection=pitchProjection(pitch,{minX,maxX}),matrix=projection.matrix.join(' ');
 overlay=overlay.replaceAll('url(#vectorHead)',`url(#${prefix}vectorHead)`);
 const lines=`<g fill="none" stroke="#111111" stroke-width=".2" stroke-linejoin="miter">
<rect data-geometry="boundary" x="0" y="0" width="${L}" height="${W}"/>
<path data-geometry="halfway" d="M${L/2} 0V${W}"/>
<circle data-geometry="centre-circle" cx="${L/2}" cy="${W/2}" r="${R}"/>
<rect data-geometry="penalty-left" x="0" y="${B}" width="${FIELD.penaltyDepth}" height="${FIELD.penaltyWidth}"/>
<rect data-geometry="penalty-right" x="${L-FIELD.penaltyDepth}" y="${B}" width="${FIELD.penaltyDepth}" height="${FIELD.penaltyWidth}"/>
<rect data-geometry="goal-area-left" x="0" y="${G}" width="${FIELD.goalAreaDepth}" height="${FIELD.goalAreaWidth}"/>
<rect data-geometry="goal-area-right" x="${L-FIELD.goalAreaDepth}" y="${G}" width="${FIELD.goalAreaDepth}" height="${FIELD.goalAreaWidth}"/>
<path data-geometry="penalty-arcs" d="M16.5 ${W/2-arcY}A${R} ${R} 0 0 1 16.5 ${W/2+arcY} M${L-16.5} ${W/2-arcY}A${R} ${R} 0 0 0 ${L-16.5} ${W/2+arcY}"/>
<path data-geometry="corners" d="M1 0A1 1 0 0 1 0 1 M${L-1} 0A1 1 0 0 0 ${L} 1 M0 ${W-1}A1 1 0 0 1 1 ${W} M${L-1} ${W}A1 1 0 0 1 ${L} ${W-1}"/>
</g><g fill="#111111"><circle cx="11" cy="${W/2}" r=".19"/><circle cx="${L-11}" cy="${W/2}" r=".19"/><circle cx="${L/2}" cy="${W/2}" r=".19"/></g>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${W+2*m} ${span+2*m+height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>
<defs><clipPath id="${prefix}clip"><rect x="${minX-.2}" y="-.2" width="${span+.4}" height="${W+.4}"/></clipPath><marker id="${prefix}vectorHead" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto"><path d="M0,0 L4,2 L0,4" fill="#222222"/></marker></defs>
<rect x="${-m}" y="${-m}" width="${W+2*m}" height="${span+2*m+height}" rx="1" fill="#ffffff"/>
<g data-pitch-plane="true" transform="matrix(${matrix})"><g clip-path="url(#${prefix}clip)"><rect width="${L}" height="${W}" fill="white"/>${lanes?`<g fill="#f2f2f2"><rect width="${L}" height="${B}"/><rect y="${W-B}" width="${L}" height="${B}"/></g><path d="M0 ${B}H${L} M0 ${W-B}H${L}" fill="none" stroke="#777777" stroke-width=".15" stroke-dasharray=".8 1"/>`:''}${lines}${overlay}</g>
<g data-geometry="goals" fill="none" stroke="#111111" stroke-width=".25">${minX===0?`<path d="M0 ${(W-FIELD.goalWidth)/2}H-2V${(W+FIELD.goalWidth)/2}H0"/>`:''}${maxX===L?`<path d="M${L} ${(W-FIELD.goalWidth)/2}h2V${(W+FIELD.goalWidth)/2}H${L}"/>`:''}</g></g>
<g font-family="system-ui,sans-serif" fill="#222222" font-size="1.8"><text x="0" y="-4.5">${esc(title)}</text><text x="0" y="${span+4}">自陣ゴール：上</text><text x="${W}" y="${span+4}" text-anchor="end">横 ${W}m × 縦 ${span}m</text><text transform="translate(-4 ${span/2}) rotate(-90)" text-anchor="middle">${span}m</text></g>${footer}</svg>`;
}
// Visible marks stay small; interaction targets are separate transparent shapes.
export const MARKERS={coding:.35,active:.5,analysis:.3,secondary:.23,hit:1.5};
// Signed midpoint offset as a proportion of the chord. Same value survives rotation and rescaling.
export const curveBend=value=>Number.isFinite(value)?Math.max(-.5,Math.min(.5,value)):0;
export function deliveryCurve(a,b,value=0){
 const bend=curveBend(value),dx=b.x-a.x,dy=b.y-a.y;
 const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
 const control={x:mid.x-2*bend*dy,y:mid.y+2*bend*dx};
 const handle={x:mid.x-bend*dy,y:mid.y+bend*dx};
 return {d:`M${a.x} ${a.y} Q${control.x} ${control.y} ${b.x} ${b.y}`,handle};
}
export function bendAt(a,b,p){const dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy;return l2?curveBend((-(p.x-(a.x+b.x)/2)*dy+(p.y-(a.y+b.y)/2)*dx)/l2):0;}
export function codingConnections(event){
 const p=event.coordinates??{},valid=x=>x&&!x.missing_reason&&Number.isFinite(x.x_m)&&Number.isFinite(x.y_m);
 const pairs=[['P1',['0.2','0.3','0.4','1.0'].includes(event.codebook_version)?'P6':'P4','delivery'],['P2',event.contact_status==='CONTACT'?'P4':'P3','displacement'],['P4','P5','post_intervention']];
 return pairs.filter(([a,b])=>valid(p[a])&&valid(p[b])).map(([from,to,kind])=>({from,to,kind}));
}
