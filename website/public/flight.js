// Transfer the nine Timeline spans to a quadratic rail in screen coordinates.
const flightSurface = document.querySelector('.flight');
const graph = flightSurface.querySelector('.graphpaper');
const rail = Array.from(flightSurface.querySelectorAll('.track i'));
const letters = Array.from(flightSurface.querySelectorAll('.word span'));
const sphere = flightSurface.querySelector('.marble');
const trail=Array.from({length:11},()=>{
 const bead=document.createElement('i');
 bead.className='trace';
 flightSurface.insertBefore(bead,sphere);
 return bead;
});
const point = document.querySelector('.landing');
const gantt = document.querySelector('#timeline .print');
const startBars = [[292,442,94],[364,336,93],[389,362,118],[387,389,94],[435,229,96],[471,256,70],[517,283,71],[541,150,70],[565,176,70]];
const mix=(a,b,t)=>a+(b-a)*t;
const sat=t=>Math.min(1,Math.max(0,t));
const smooth=t=>sat(t)**2*(3-2*sat(t));
const step=(a,b,t)=>smooth((t-a)/(b-a));
const px=v=>v.toFixed(3)+'px';
function playFlight(y,h,w,exit){
 const t=sat(1-y/(h*2.25));
 const leave=step(0,.272,t);
 const set=(el,k,v)=>el.style.setProperty('--'+k,v);
 const active=t>0&&t<1;
 flightSurface.style.visibility=active?'visible':'hidden';
 set(stage,'leave',leave);
 set(stage,'lens',1-step(.005,.09,t));
 set(stage,'presence',1-step(.1,.25,t));
 set(study,'dotted',t>=.977?1:0);
 study.style.visibility=y>=h?'hidden':'';
 if(!active)return;
 // Once the bars are on the track, the outgoing Timeline can be culled.
 const launching=t<.33;
 const gw=launching?gantt.offsetWidth:0,gh=launching?gantt.offsetHeight:0;
 const sx=launching?gantt.offsetLeft:0,sy=launching?gantt.offsetTop:0;
 const factor=Math.max(gw/1000,gh/456);
 const x0=sx-(1000*factor-gw)*.36;
 const y0=sy-(456*factor-gh)*.73;
 const mobile=(w<=800&&h>=w)||w<=620;
 const v=Math.min(w,h);
 const radius=Math.min(.069*w,.104*h)*(mobile?1.5:1);
 const half=w*(mobile?.445:.416);
 const bottom=h*(mobile?.722:.798);
 const depth=Math.min(h*.441,w*.485);
 const size=Math.min(v*.038,w*.043);
 const curve=u=>bottom-depth*u*u;
 const angle=u=>Math.atan2(-2*depth*u,half);
 
 const progress=sat((t-.252)/.424);
 // The ball accelerates down the slope, then decelerates on the return.
 const u=-Math.cos(Math.PI*progress);
 const pitch=angle(u);
 const ax=w*.5+u*half+Math.sin(pitch)*(radius+size*.5);
 const cushion=Math.exp(-(((u-Math.round(u*4)/4)*6)**2))*v*.009;
 const ay=curve(u)-Math.cos(pitch)*(radius+size*.48)+cushion;
 const end=t>.675?point.getBoundingClientRect():{width:0,height:0,top:0,left:0};
 const dotSize=end.width;
 const launch=step(.01,.252,t);
 const release=step(.676,.977,t);
 const x=mix(mix(sx+gw*(mobile?.61:.39),ax,launch),end.left+end.width*.5,release);
 const z=mix(mix(sy+gh*(mobile?.73:.67),ay,launch)-Math.sin(Math.PI*launch)*h*.2,end.top+end.height*.5,release)-Math.sin(Math.PI*release)*Math.min(h*.31,w*.29);
 set(flightSurface,'lift-y',px(exit*h));
 graph.style.opacity=step(.075,.246,t)*(1-step(.641,.82,t));
 set(graph,'angle',(1-step(.07,.425,t))*-21+step(.55,.77,t)*13+'deg');
 set(graph,'zoom',1+.75*Math.sin(Math.PI*leave)+.17*step(.47,.78,t));
 set(graph,'orangeIn',step(.527,.739,t));
 letters.forEach((el,i)=>{
  const intro=step(.205+.016*i,.332+.016*i,t);
  const out=step(.491+.016*i,.627+.016*i,t);
  const hop=Math.exp(-Math.pow((t-.416-.024*i)/.051,2));
  el.style.opacity=sat(intro*1.6)*(1-out);
  el.style.transform='translateY('+px(-(1-intro)*h*.41-out*h*.7-hop*v*.065)+') rotate('+((1-intro)*(i-2)*18+out*(i-2)*-14)+'deg)';
 });
 rail.forEach((el,i)=>{
  const [bx,by,bw]=startBars[i];
  const k=(i-4)/4;
  const phase=step(.018+i*.008,.257+i*.009,t);
  const out=step(.53+.016*i,.685+.016*i,t);
  const hit=Math.exp(-(((u-k)*6)**2))*step(.21,.252,t)*(1-step(.676,.706,t));
  const ang=angle(k);
  const baseWidth=Math.hypot(half,2*depth*k)*.234;
  const width=mix(bw*factor,baseWidth,phase);
  const height=mix(17*factor,size,phase);
  const tx=mix(x0+bx*factor,w/2+k*half,phase)+Math.sin(Math.PI*phase)*w*k*.11+out*w*k*.27;
  const ty=mix(y0+by*factor,curve(k),phase)-Math.sin(Math.PI*phase)*h*(.17+.045*Math.sin(i))+out*h*.77+hit*v*.009;
  el.style.width=px(baseWidth);el.style.height=px(size);
  el.style.opacity=step(.012+i*.006,.084+i*.006,t)*(1-out);
  el.style.transform='translate3d('+px(tx-baseWidth/2)+','+px(ty-size/2)+',0) rotate('+(phase*ang+out*k*2.6+Math.sin(Math.PI*phase)*.72*k)+'rad) scale('+(width/baseWidth)+','+(height/size)+')';
  set(el,'strike',hit);
 });
 // Echo the free flight in evenly spaced time samples.
 trail.forEach((bead,j)=>{
  const f=(j+1)/trail.length;
  const q=step(.676,.977,t-.094*f);
  const bx=mix(ax,end.left+end.width*.5,q);
  const by=mix(ay,end.top+end.height*.5,q)-Math.sin(Math.PI*q)*Math.min(h*.31,w*.29);
  const dia=radius*.145*(1-.85*f);
  bead.style.width=bead.style.height=px(dia);
  bead.style.transform='translate3d('+px(bx-dia/2)+','+px(by-dia/2)+',0)';
  bead.style.opacity=step(.697,.795,t)*(1-step(.901,.976,t))*(1-f*.58);
 });
 const diameter=mix(mix(gw*(mobile?.55:.31),2*radius,launch),dotSize,release);
 const baseSize=Math.max(radius*2,Math.min(w*.45,h*.5));
 set(sphere,'size',px(baseSize));
 set(sphere,'roll',(progress*397+launch*32+release*180)+'deg');
 set(sphere,'inked',step(.88,.958,t));
 set(sphere,'slope',pitch+'rad');
 set(sphere,'contact',launch*(1-release));
 sphere.style.opacity=step(0,.07,t)*(1-step(.978,.999,t));
 sphere.style.transform='translate3d('+px(x-baseSize/2)+','+px(z-baseSize/2)+',0) scale('+(diameter/baseSize)+')';
}

