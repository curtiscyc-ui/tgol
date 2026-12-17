const $=q=>document.querySelector(q), all=q=>[...document.querySelectorAll(q)];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const clamp=x=>Math.max(0,Math.min(1,x));
const intro=$('.intro'),hero=$('.hero'),project=$('#projects'),stage=$('.stage'),slides=all('article'),steps=all('.steps button'),study=$('.studyScene'),today=$('.today'),dawn=$('#today'),lesson=$('#study'),finale=$('#final');
function current(el,on){if(el.hasAttribute('aria-current')===on)return;if(on)el.setAttribute('aria-current','true');else el.removeAttribute('aria-current')}
const morning=$('.morning'),boardFrame=$('#board .print');
let pending=false;
const lastPaint=Object.create(null);
function changed(key,value){
 if(lastPaint[key]===value)return false;
 lastPaint[key]=value;
 return true;
}
function refresh(){
 for(const key of Object.keys(lastPaint))delete lastPaint[key];
 update();
}
let lastPointer, pointerFrame=0;
if(hero)document.documentElement.classList.add('kinetic');
function paint(){
 pending=false;
 const H=innerHeight, r=intro.getBoundingClientRect(),t=dawn.getBoundingClientRect().top,pr=project.getBoundingClientRect(),lessonY=lesson.getBoundingClientRect().top;
 const morningHeight=today.offsetHeight,h=stage.offsetHeight,range=Math.max(1,pr.height-h);
 // Map the longer flight onto its original choreography. Sticky positioning
 // follows actual document pixels, even on a resize or a fast reverse scroll.
 const flightSpan=Math.max(h,lessonY-pr.top-range);
 const s=lessonY>0?lessonY*2.25*h/flightSpan:lessonY;
 const studyHold=lesson.offsetHeight-study.offsetHeight;
 const section=dawn.offsetHeight,docHeight=document.documentElement.scrollHeight;
 const pct=clamp(scrollY/Math.max(1,docHeight-H));
 const end=finale.getBoundingClientRect().top;
 const p=reduced.matches?0:clamp(-r.top/Math.max(1,r.height-hero.offsetHeight));
 const slide=Math.min(2,Math.max(0,clamp(-pr.top/range)*2.6-.30));
 const ease=x=>x*x*(3-2*x);
 const motion=!reduced.matches;
 const inHero=motion&&t>-h*.1;
 const inDay=motion&&t<H+h*.25&&pr.top>-.12*h;
 const inStage=motion&&pr.top<section-morningHeight-h*.78&&s>1.45*h;
 const inFlight=motion&&s<2.5*h&&s>-.12*h;
 const inEnd=motion&&end<.3*h;
 // Once a surface is fully covered, release its compositor layers.
 if(changed('scene',[inHero,inDay,inStage,inFlight,inEnd,motion].join())){
  for(const [el,on] of [[hero,inHero],[today,inDay],[stage,inStage],[flightSurface,inFlight],[finale,inEnd]]){
   el.classList.toggle('dormant',motion&&!on);
  }
 }
 if(motion)handoff(pr.top,s,end,h,section,morningHeight,lessonY,studyHold);
 if(changed('hero',p)){
 hero.style.setProperty('--p',p);
 hero.style.setProperty('--fade',clamp(1-p*2.4));
 hero.classList.toggle('gone',p>.41);
 hero.classList.toggle('moving',p>0);

 const center=ease(clamp(p/.39));
 hero.style.setProperty('--center',center);
 hero.style.setProperty('--turn',-10*center+ease(clamp((p-.36)/.44))*60);
 hero.style.setProperty('--burst',ease(clamp((p-.36)/.43)));
 hero.style.setProperty('--open',ease(clamp((p-.30)/.43)));
 const mins=String(Math.round(20*ease(clamp((p-.53)/.37)))).padStart(2,'0');
 const time=$('.dial time');
 if(time.textContent!=='09:'+mins)time.textContent='09:'+mins;
 hero.style.setProperty('--ring',ease(clamp((p-.69)/.24)));
 }
 const advance=reduced.matches ? .58 : clamp((H-t-Math.max(0,section-morningHeight-h-pr.top))/(H+morningHeight));
 today.style.setProperty('--light',advance);
 today.style.setProperty('--lift',reduced.matches?1:ease(clamp((advance-.16)*3.3)));
 study.style.setProperty('--draw',reduced.matches?0:clamp(s/(H*.32)));
 study.style.setProperty('--tilt',reduced.matches?0:clamp(s/(H*.72)));
 today.style.setProperty('--read',reduced.matches?1:1-ease(clamp((advance-.48)*10))*clamp((morningHeight/H-1)*6));

 today.style.setProperty('--pick',reduced.matches?1:ease(clamp((advance-.345)/.12)));
 const meter=$('.meter');
 meter.style.setProperty('--pct',pct);
 const value=Math.round(pct*100);
 if(changed('progress',value))meter.setAttribute('aria-valuenow',value);
 meter.classList.toggle('running',pct>.003&&pct<.996);

 if(changed('project',clamp(-pr.top/range))){
  stage.style.setProperty('--spin',reduced.matches?0:clamp(-pr.top/range));
 stage.style.setProperty('--tone',reduced.matches?0:slide);


 slides.forEach((el,i)=>{
  let d=Math.max(-1,Math.min(1,i-slide));
  d=Math.sign(d)*ease(clamp((Math.abs(d)-.218)/.564));
  const pos=-pr.top/range*2.6-.30;
  const reveal=reduced.matches?1:ease(clamp((pos-i+.335)/.36));
  el.style.setProperty('--cue',reveal);
  el.style.setProperty('--ink-line',reduced.matches?1:ease(clamp((pos-i+.16)/.29)));
  el.style.setProperty('--move',reduced.matches?0:Math.max(-1,Math.min(1,(pos-i)*3)));
  el.style.setProperty('--delta',reduced.matches?0:d);
  el.classList.toggle('active',Math.abs(d)<1);

  current(steps[i],i===Math.round(slide));
 });
 }
  syncStory(p,slide,pr.top,s,end,h);
}
function update(){if(!pending){pending=true;requestAnimationFrame(paint)}}
if(hero){
 document.fonts.ready.then(refresh);addEventListener('load',refresh);
 paint();addEventListener('scroll',update,{passive:true});addEventListener('resize',refresh);reduced.addEventListener('change',refresh);
 steps.forEach((el,i)=>el.onclick=()=>scrollTo({top:project.getBoundingClientRect().top+scrollY+(project.offsetHeight-stage.offsetHeight)*(i+.3)/2.6,behavior:'smooth'}));
 $('.begin').onclick=e=>{
  if(reduced.matches)return;
  e.preventDefault();
  scrollTo({top:intro.offsetHeight-hero.offsetHeight,behavior:'smooth'});
 };
 $('.toggle').onclick=e=>{
  const folded=hero.classList.toggle('folded');
  e.currentTarget.setAttribute('aria-pressed',folded);
  e.currentTarget.querySelector('span').textContent=folded?'Spread layers':'Stack layers';
 };
 addEventListener('pointermove',e=>{
  if(reduced.matches||e.pointerType!=='mouse'||scrollY>innerHeight)return;
  lastPointer=e;
  if(!pointerFrame)pointerFrame=requestAnimationFrame(()=>{
   pointerFrame=0;
   hero.style.setProperty('--mx',(lastPointer.clientX/innerWidth-.5)*20+'px');
   hero.style.setProperty('--my',(lastPointer.clientY/innerHeight-.5)*9+'px');
  });
 });
 const viewer=$('dialog'),zoom=$('.zoom');
 all('.shot').forEach(el=>el.onclick=e=>{
  if(e.ctrlKey||e.metaKey)return;
  e.preventDefault();
  $('dialog img').src=el.href;
  $('dialog img').alt=el.querySelector('img').alt;
  viewer.classList.remove('zoomed');zoom.textContent='Zoom in';viewer.showModal();
 });
 $('.close').onclick=()=>viewer.close();
 zoom.onclick=()=>{zoom.textContent=viewer.classList.toggle('zoomed')?'Zoom out':'Zoom in'};
 $('dialog img').onclick=zoom.onclick;
 viewer.onclick=e=>{if(e.target.matches('section'))viewer.close()};
}

// Map the normal at each point of a rounded glass rim to a backdrop sampling offset.
function lens(el,index){
 const filterId='refract-'+index;
 const panel=el.matches('.panel');
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 canvas.width=0;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.style.cssText='position:absolute;pointer-events:none;width:0;height:0';
 svg.setAttribute('aria-hidden','true');
 document.body.append(svg);
 const draw=()=>{
  const w=el.offsetWidth,h=el.offsetHeight;
  if(canvas.width===w&&canvas.height===h)return;
  canvas.width=w;canvas.height=h;
  const r=Math.min(h/2,parseFloat(getComputedStyle(el).borderRadius));
  if(!w||!h)return;
  const pixels=ctx.createImageData(w,h);
  // Only the rounded rim bends light. Fill flat interior runs in one operation.
  const rgba=new Uint32Array(pixels.data.buffer);
  const flat=new Uint8Array([128,128,0,255]); 
  const neutral=new Uint32Array(flat.buffer)[0];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   if(x===Math.ceil(r)&&y>=r&&y<h-r&&w>2*r+2){
    const right=w-Math.ceil(r);
    rgba.fill(neutral,w*y+x,w*y+right);
    x=right-1;
    continue;
   }
   const dx=x+.5-Math.max(r,Math.min(w-r,x+.5)),dy=y+.5-Math.max(r,Math.min(h-r,y+.5));
   const dist=Math.hypot(dx,dy);
   const edge=clamp((r-dist)/(panel?24:11));
   const bend=dist?Math.pow(1-edge,1.65)*122/dist:0;
   const off=(w*y+x)*4;
   pixels.data[off]=128-dx*bend;
   pixels.data[off+1]=128-dy*bend;
   pixels.data[off+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  svg.innerHTML='<defs><filter id="'+filterId+'" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage href="'+canvas.toDataURL()+'" width="'+w+'" height="'+h+'" result="rim"/><feDisplacementMap in="SourceGraphic" in2="rim" scale="'+(panel?52:28)+'" xChannelSelector="R" yChannelSelector="G"/></filter></defs>';
  el.style.backdropFilter='url(#'+filterId+') blur('+(panel?15:3)+'px) saturate(1.55)';
 };
 new ResizeObserver(draw).observe(el);
}
if(window.ResizeObserver&&CSS.supports('backdrop-filter','url(#bend)')&&/Chrome\//.test(navigator.userAgent))all('.liquid').forEach(lens);



// Move the painted surfaces independently of the document's native anchors.
// Intersection distances work in either direction, including a fling or a hash jump.
function handoff(projectTop,lessonTop,finishTop,h,section,morningHeight,lessonY,studyHold){
 const W=innerWidth;
 const unit=y=>clamp(1-y/h);
 const ease=v=>v*v*(3-2*v);
 const distance=section-morningHeight-h;
 const progress=clamp(1-projectTop/Math.max(distance,1));
 const exit=unit(lessonY);
 today.style.setProperty('--pin',Math.min(0,h-morningHeight)+'px');
 stage.style.setProperty('--travel',exit*h+'px');
 stage.style.setProperty('--depart',ease(exit));
 stage.style.setProperty('--pupil','50% 59%');
 stage.style.setProperty('--enter','1');
 stage.style.setProperty('--edge','0');
 stage.classList.toggle('seam-hidden',progress===0);
 if(changed('prism',progress))prism(progress,h);
 const outgoing=unit(finishTop+h);
 study.style.setProperty('--travel',(-Math.max(0,lessonY)*(lessonTop<h?1:0)+outgoing*h+Math.min(studyHold,Math.max(0,-lessonY)))+'px');
 study.style.setProperty('--depart',ease(outgoing)*.4);
 study.style.setProperty('--enter',ease(clamp(1-lessonTop/(.79*h))));
 if(changed("flight",clamp(1-lessonTop/(h*2.25))))playFlight(lessonTop,h,W,exit);
 if(changed('finish',Math.min(0,finishTop)))playFinale(finishTop,h,W);
}
if(hero){
 // The lens follows a damped spring. Animate only until the pointer settles.
 const compact=matchMedia('(max-width:800px) and (orientation:portrait),(max-width:620px)');
 for(const frame of all('.print')){
  const lens=frame.querySelector('.loupe');
  let x=0,y=0,tx=0,ty=0,vx=0,vy=0,id=0,prev=0,inside=false;
  function tick(now){
   const dt=Math.min(1.8,(now-prev)/16.67||1);prev=now;
   vx=(vx+(tx-x)*.105*dt)*Math.pow(.58,dt);
   vy=(vy+(ty-y)*.105*dt)*Math.pow(.58,dt);
   x+=vx*dt;y+=vy*dt;
   lens.style.setProperty('--x',x+'%');lens.style.setProperty('--y',y+'%');
   lens.style.setProperty('--stretch',Math.min(.09,Math.hypot(vx,vy)*.009));
   lens.style.setProperty('--shine',(x-50)*.76+'deg');
   if(Math.hypot(tx-x,ty-y,vx,vy)>.035)id=requestAnimationFrame(tick);
   else {id=0;if(!inside)reset()}
  }
  function reset(){
   inside=false;cancelAnimationFrame(id);id=0;vx=vy=0;
   for(const prop of ['--x','--y','--stretch','--shine'])lens.style.removeProperty(prop);
   frame.classList.remove('tracking');
  }
  frame.addEventListener('pointermove',e=>{
   if(e.pointerType!=='mouse'||reduced.matches||compact.matches)return;
   if(!e.target.matches('.shot img'))return;
   const w=e.target.clientWidth,h=e.target.clientHeight;
   if(!inside){
    const st=getComputedStyle(frame);
    x=parseFloat(st.getPropertyValue('--focus'))+parseFloat(st.getPropertyValue('--move'))*3;
    y=parseFloat(st.getPropertyValue('--dy'))-parseFloat(st.getPropertyValue('--move'))*6;
    inside=true;frame.classList.add('tracking');
   }
   tx=Math.min(93,Math.max(7,100*e.offsetX/w));ty=Math.min(81,Math.max(19,100*e.offsetY/h));
   if(!id){prev=performance.now();id=requestAnimationFrame(tick)}
  });
  function relax(){
   if(!inside)return;
   inside=false;
   const st=getComputedStyle(frame);
   tx=parseFloat(st.getPropertyValue('--focus'))+parseFloat(st.getPropertyValue('--move'))*3;
   ty=parseFloat(st.getPropertyValue('--dy'))-parseFloat(st.getPropertyValue('--move'))*6;
   if(!id)id=requestAnimationFrame(tick);
  }
  frame.addEventListener('pointerleave',relax);
  addEventListener('scroll',relax,{passive:true});
  reduced.addEventListener('change',reset);
 }
}





// The dashboard and the Board share the screen while their sticky tracks overlap.
// Interpolate the actual media boxes, so the film starts and lands at native size.
function prism(p,h){
 const range=(a,b)=>clamp((p-a)/(b-a));
 const smooth=x=>x*x*x*(x*(6*x-15)+10);
 const phase=(a,b)=>smooth(range(a,b));
 const fold=phase(0,.25), travel=phase(.21,.94);
 const turn=Math.sin(Math.PI*smooth(range(.18,.90)));
 const on=p>.224, moving=on&&p<.999;
 today.style.setProperty('--settle',fold);
 today.style.setProperty('--dusk',phase(.08,.7));
 today.classList.toggle('transferred',on);
 stage.classList.toggle('forming',moving);
 stage.classList.toggle('waiting',!on);
 const set=(name,val)=>stage.style.setProperty('--'+name,val);
 set('sky',phase(.18,.81));
 set('trim',phase(.68,.988));
 set('curl',phase(.32,.9));
 set('headline',phase(.47,.886));
 set('birth',phase(.68,.974));
 if(!moving)return;
 if(!lastPaint.boxes){
  const sw=morning.offsetWidth,sh=morning.offsetHeight;
  const bw=boardFrame.offsetWidth,bh=boardFrame.offsetHeight;
  const start=morning.offsetTop+sh/2+h-today.offsetHeight;
  const land=boardFrame.offsetTop+bh/2;
  lastPaint.boxes={sw,sh,bw,bh,start,land};
 }
 const {sw,sh,bw,bh,start,land}=lastPaint.boxes;
 if(!bh||!bw)return;
 const lerp=(a,b,t)=>a+(b-a)*t;
 const w=lerp(sw,bw,travel)*(1-.09*turn);
 const height=lerp(sh,bh,travel)*(1-.1*turn);
 set('sx',w/bw);set('sy',height/bh);
 set('shift',(start-land)*(1-travel)-h*.06*turn+'px');
 set('turn',turn);
 set('skew',Math.sin(2*Math.PI*smooth(range(.22,.945))));
 set('backHeight',Math.max(1,w*9/16/height));set('backWidth',Math.max(1,height*16/9/w));
 set('frontWidth',Math.max(1,height*1352/541/w));
 set('beamAngle',-Math.atan(.2*bw/bh)+'rad');set('glow',Math.sin(Math.PI*range(.31,.76)));
 set('beam',-31+162*phase(.30,.765)+'%');
}





// Direct links to a project view land on its settled frame.
if(hero){
 function focusView(){
  const i=slides.findIndex(view=>'#'+view.id===location.hash);
  if(i<0||reduced.matches)return;
  const start=project.getBoundingClientRect().top+scrollY;
  scrollTo({top:start+(project.offsetHeight-stage.offsetHeight)*(i+.3)/2.6,behavior:'instant'});
  paint();
 }
 addEventListener('pageshow',e=>{if(!e.persisted)requestAnimationFrame(focusView)});
 addEventListener('hashchange',focusView);
}



