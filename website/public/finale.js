// The period, the checkmark and the final icon share a single set of coordinates.
const playFinale=(()=>{
 const root=document.querySelector('.end');
 const get=q=>root.querySelector(q);
 const icon=get('.outro'), layers=[...icon.querySelectorAll('.layer')];
 const title=[...get('h2').children], line=get('p'),cta=get('.cta'),button=get('.celebrate');
 const back=get('.dialfield').getContext('2d'),front=get('.finish').getContext('2d');
 const bead=document.querySelector('.marble img');
 const tau=2*Math.PI, sin=Math.sin, cos=Math.cos;
 const color=(el,key,n)=>el.style.setProperty('--'+key,n);
 const lift=t=>1-Math.pow(1-t,3);
 let seed=945;
 const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
 const pieces=Array.from({length:124},(_,i)=>({a:tau*(i+rand())/124,r:rand(),s:rand(),o:rand(),b:rand(),k:i%5}));
 const palette=['#ff5312','#365bff','#ffad49','#a28ad9','#fffef4'];
 let last='',frame=0,geometry=null;
 function resize(ctx,w,h){
  const d=Math.min(devicePixelRatio||1,2,Math.sqrt((ctx===front?1650000:930000)/(w*h)));
  const cw=Math.round(d*w),ch=Math.round(d*h);
  if(ctx.canvas.width!==cw||ctx.canvas.height!==ch){ctx.canvas.width=cw;ctx.canvas.height=ch}
  ctx.setTransform(cw/w,0,0,ch/h,0,0);
  ctx.clearRect(0,0,w,h);
 }
 function shine(ctx,x,y,r,angle=0){
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();
  ctx.moveTo(0,-r);ctx.quadraticCurveTo(0,0,r*.72,0);ctx.quadraticCurveTo(0,0,0,r);
  ctx.quadraticCurveTo(0,0,-r*.72,0);ctx.quadraticCurveTo(0,0,0,-r);ctx.fill();ctx.restore();
 }
 function halo(ctx,x,y,r,stops){
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  for(const [q,c] of stops)g.addColorStop(q,c);
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
 }
 function dial(ctx,t,w,h,v){
  const enter=step(.006,.182,t),launch=step(.458,.702,t);
  if(!enter||launch===1)return;
  ctx.save();ctx.globalAlpha=enter*(1-launch);
  const c=ctx.createLinearGradient(0,0,0,h);
  c.addColorStop(0,'#050b35');c.addColorStop(.6,'#1229a2');c.addColorStop(1,'#514bdc');
  ctx.fillStyle=c;ctx.fillRect(0,0,w,h);
  ctx.globalAlpha=enter*(1-launch);
  const cx=w*.5,cy=h*.5;
  halo(ctx,cx,cy,Math.max(w,h)*.71,[[0,'#5669ff'],[.39,'#1639dd'],[.8,'#07116780'],[1,'#09166a00']]);
  ctx.translate(cx,cy);
  const build=step(.035,.27,t);
  const span=v*(.45+.22*(1-build)+.76*launch);
  ctx.globalAlpha=build*(1-launch);
  for(let j=0;j<3;j++){
   ctx.beginPath();ctx.arc(0,0,span*(.91+j*.14),0,tau);
   ctx.lineWidth=.8;ctx.strokeStyle=['#a5d9ff55','#9eafff8a','#fff2'][j];ctx.stroke();
  }
  for(const f of pieces){
   const a=f.a+.35*t,off=v*(.22+f.r*1.1)*(1+launch);
   ctx.fillStyle=f.k===1?'#ffa574':'#fff';
   ctx.globalAlpha=build*(1-launch)*(.35+.6*sin(t*20+f.a*12)**2);
   shine(ctx,cos(a)*off,sin(a)*off,v*(.0016+f.s**4*.009),f.o+t);
  }
  for(let i=0;i<60;i++){
   let a=i*tau/60,arrival=step(.025+i*.0015,.21+i*.0015,t);
   const r=span*(1+.6*(1-arrival)+launch*(.18+.1*sin(i*34)));
   a+=.33*(1-build)+.72*(1-arrival)+.06*sin(t*12)+.56*launch;
   const major=i%5===0;
   ctx.save();ctx.rotate(a);ctx.translate(0,-r);ctx.rotate((1-arrival)*1.8+.5*launch);
   const len=v*(major?.066:.028)*(1+2.9*(1-arrival)+3*launch),thick=v*(major?.008:.0033);
   ctx.globalAlpha=arrival*(1-launch);
   ctx.lineCap='round';ctx.lineWidth=thick;
   ctx.strokeStyle=major?'#fffbef':'#b4cdffce';
   ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,len);ctx.stroke();
   if(major){
    ctx.fillStyle='#ffac74';ctx.beginPath();ctx.arc(0,-v*.017,v*.003,0,tau);ctx.fill();
   }
   ctx.restore();
  }
  ctx.restore();
 }
 function scatter(ctx,q,x,y,w,h,n=1){
  if(q<=0||q>=1)return;
  const v=Math.min(w,h),fade=1-step(.53,1,q);
  ctx.save();
  for(const f of pieces){
   const z=sat((q-f.o*.105)/.895),s=lift(z);
   const a=f.a+.48*s;
   const r=(v*(.18+f.s*.25)+s*(.28+f.r*.71)*Math.max(w,h)*n);
   const tx=x+cos(a)*r,ty=y+sin(a)*r*.78+v*(z*z*.89-.27*z);
   const size=v*(.003+f.b*f.b*.012)*(1+.4*s);
   ctx.globalAlpha=step(0,.105,z)*fade;ctx.fillStyle=palette[f.k];
   if(f.s<.35)shine(ctx,tx,ty,size*1.68,f.a+z*3);
   else{
    ctx.save();ctx.translate(tx,ty);ctx.rotate(a+z*(3+5*f.r));
    ctx.scale(.22+.78*Math.abs(cos(z*12+f.a)),1);
    ctx.beginPath();ctx.roundRect(-size*.56,-size*1.12,size*1.12,size*2.24,size*.35);ctx.fill();ctx.restore();
   }
  }
  ctx.restore();
 }
 function check(ctx,t,v,w,h,place,source){
  // Last frame is the exact projection used by media/glass.svg.
  const draw=step(.194,.461,t),fold=step(.496,.814,t),settle=step(.74,.807,t);
  if(t<=0||settle===1)return;
  const sw=place.size,zoom=mix(v/466,sw/800,fold);
  const x=mix(w*.5,place.x,fold),y=mix(h*.5,place.y,fold)-v*.065*sin(Math.PI*fold);
  const a=mix(-.163,0,fold)-.245*sin(Math.PI*fold);
  const stretch=mix(1.47,1,fold);
  const P=(u,vv)=>{
   const dx=(u-400)*zoom,dy=(vv-206)*zoom*stretch;
   return [x+dx*cos(a)-dy*sin(a),y+dx*sin(a)+dy*cos(a)];
  };
  const A=P(270,213),B=P(365,267),C=P(547,145);
  const at=d=>{
   const [p1,p2,g]=d<.343?[A,B,d/.343]:[B,C,(d-.343)/.657];
   return [mix(p1[0],p2[0],g),mix(p1[1],p2[1],g)];
  };
  const line=(d,dy=0)=>{
   ctx.beginPath();ctx.moveTo(A[0],A[1]+dy);
   if(d>.343)ctx.lineTo(B[0],B[1]+dy);
   const pt=at(d);ctx.lineTo(pt[0],pt[1]+dy);
  };
  const [bx,by]=at(draw);
  const travel=step(.005,.194,t);
  const ox=mix(source.x,bx,travel)-v*.073*sin(travel*Math.PI);
  const oy=mix(source.y,by,travel)-v*.27*sin(travel*Math.PI);
  const ink=zoom*65;
  ctx.save();
  ctx.globalAlpha=1-settle;ctx.lineJoin='round';ctx.lineCap='round';
  if(draw>0){
   const ripple=step(.40,.61,t);
   for(let k=10;k>=1;k--){
    const d=sat(draw-k*.023);
    if(!d)continue;
    const expansion=1+k*(.069+.31*ripple);
    ctx.save();ctx.translate(x,y);ctx.scale(expansion,expansion);ctx.translate(-x,-y);
    ctx.globalAlpha=(1-ripple)*(.64-.048*k);ctx.strokeStyle=k%3===1?'#ffbd70':'#a6caff';
    ctx.lineWidth=1.3;line(d);ctx.stroke();ctx.restore();
   }
   ctx.save();ctx.globalAlpha=.27*(1-settle);
   ctx.shadowColor='#000734';ctx.shadowBlur=Math.min(24,ink*.38);ctx.strokeStyle='#140a46';ctx.lineWidth=ink;
   line(draw,zoom*22);ctx.stroke();ctx.restore();
   const side=ctx.createLinearGradient(A[0],0,C[0],0);
   ['#c93b03','#fd5500','#bc2000','#ff5d00','#e83600'].forEach((c,i)=>side.addColorStop(i/4,c));
   ctx.lineWidth=ink;ctx.strokeStyle=side;
   for(let j=0;j<18;j+=2){line(draw,-zoom*j);ctx.stroke()}
   ctx.strokeStyle='#ffcb82';line(draw,-zoom*20);ctx.stroke();
   const orange=ctx.createLinearGradient(C[0],C[1]-ink*.5,C[0],B[1]);
   orange.addColorStop(0,'#ffae54');orange.addColorStop(.34,'#ff7015');orange.addColorStop(1,'#ff3e00');
   ctx.strokeStyle=orange;line(draw,-18*zoom);ctx.stroke();
  }
  const radius=mix(source.r,ink*.59,travel);
  const my=oy-18*zoom*travel;
  if(t<.482){
   ctx.globalAlpha=step(0,.022,t)*(1-step(.423,.482,t));
   halo(ctx,ox,my,3.5*radius,[[0,'#fff6b8ae'],[.36,'#ff803776'],[1,'#ff6a0000']]);
   if(bead.complete&&bead.naturalWidth){
    ctx.translate(ox,my);ctx.rotate(t*10);ctx.drawImage(bead,-radius,-radius,radius*2,radius*2);
   }
  }else if(t<.63){
   const k=sin(Math.PI*(t-.482)/.148);
   ctx.fillStyle='#fffce0';shine(ctx,C[0]+ink*.22,C[1]-ink*.47,k*v*.12,t*3);
  }
  ctx.restore();
 }

 const rays=[...root.querySelectorAll('.ray')];
 // Each pair springs from the tick, with the outermost panels closest to camera.
 // Move the nearer panels a little further than the two in the distance.
 const reel=get('.fanout');
 function pan(x=0,y=0){
  color(reel,'pan-x',x);
  color(reel,'pan-y',y);
 }
 window.addEventListener('pointermove',event=>{
  if(event.pointerType!=='mouse'||reduced.matches||!root.classList.contains('ready'))return;
  pan(2*event.clientX/innerWidth-1,2*event.clientY/innerHeight-1);
 },{passive:true});
 document.documentElement.addEventListener('pointerleave',()=>pan());


 function fan(t){
  rays.forEach((ray,i)=>{
   const side=i%2?1:-1;
   const p=sat((t-.683-[.008,0,.036,.049,.083,.071][i])/.198);
   const arc=sin(p*Math.PI);
   const spread=1-(1-p)**3+arc*.104;
   color(ray,'spread',spread);
   color(ray,'rise',arc*(i<2?3.7:2.4));
   color(ray,'spin',side*(1-p)**2*38+'deg');
   color(ray,'twist',-side*(1-p)*37+'deg');
   color(ray,'zoom',.16+.84*spread+arc*.055);
   ray.style.opacity=step(.01,.26,p);
  });
 }
 function render(top,h,w){
  const t=sat(-top/Math.max(1,finale.offsetHeight-h));
  const tag=[w,h,t].join(',');
  if(last===tag)return;
  last=tag;
  const v=Math.min(w,h);
  const src=t<=.2?point.getBoundingClientRect():{left:0,top:0,width:0,height:0};
  const source={x:src.left+src.width*.5,y:src.top+src.height*.5,r:src.width*.5};
  const sw=icon.offsetWidth,box=icon.getBoundingClientRect();
  const place={x:w*.5,y:box.top-root.getBoundingClientRect().top+sw*(.15+206/800),size:sw};
  geometry={w,h,place};
    const show=t>.002;

  const ready=t>.91;
  root.style.visibility=show?'visible':'hidden';
  if(!ready&&root.classList.contains('ready'))pan();
  root.classList.toggle('ready',ready);
  button.disabled=!ready;cta.inert=!ready;
  if(ready)cta.setAttribute('href','downloads.html');else cta.removeAttribute('href');
  color(study,'origin',1-step(.002,.024,t));
  color(study,'escape',step(.012,.17,t));
  if(frame){cancelAnimationFrame(frame);frame=0}
  if(!show)return;
  const daylight=step(.192,.275,t);
  color(root,'daylight',daylight);
  color(root,'glints',step(.70,.895,t));
  color(root,'seal',step(.74,.807,t));
  color(root,'land',step(.66,.83,t));
  color(root,'offline',step(.851,.942,t));
  color(root,'shimmer',100*(1-step(.921,.995,t))+'%');
  resize(back,w,h);
  // The foreground check is fully replaced by the SVG after the landing.
  if(t<.81)resize(front,w,h);
  front.canvas.hidden=t>=.81;
  dial(back,t,w,h,v);
  if(t>.435&&t<.74){
   const q=step(.435,.74,t);
   back.save();back.globalAlpha=sin(q*Math.PI);
   halo(back,w/2,h/2,v*(.12+q*1.34),[[0,'#fffefe'],[.42,'#fff4dc'],[.64,'#ffb779bf'],[.81,'#ec8ecb55'],[1,'#b4acfe00']]);
   back.restore();
  }
  scatter(back,(t-.499)/.48,w*.5,h*.46,w,h);
  layers.forEach((el,i)=>{
   const k=sat((t-.501-i*.034)/.173),f=1-lift(k);
   const angle=i*1.63+1.2+f*1.15;
   const x=cos(angle)*f*w*.69;
   const y=(1.5-i)*sw*.04+sin(angle)*f*h*.64+f*h*.38;
   const bounce=sin(k*Math.PI*2)*sw*.052*(1-k);
   el.style.opacity=step(0,.24,k);
   el.style.transform='perspective('+px(w*1.2)+') translate3d('+px(x)+','+px(y+bounce)+',0) rotateZ('+(f*(i%2?98:-108))+'deg) rotateX('+(-63*f)+'deg) scale('+(1+f*1.35)+')';
  });
  if(t>.68||rays[0].style.opacity!=='0')fan(t);
  check(front,t,v,w,h,place,source);
  title.forEach((el,i)=>{
   const k=sat((t-.698-i*.0125)/.122);
   const a=(1-k)**3;
   el.style.transform='translateY('+((a*93)-(sin(Math.PI*k)*9))+'%) rotate('+(a*(i-4)*6)+'deg)';
   el.style.opacity=smooth(k*2);
  });
  [line,cta].forEach((el,i)=>{
   const k=step(.814+i*.04,.926+i*.038,t);
   el.style.translate='0 '+px((1-k)*h*.055);
   el.style.opacity=k;
  });
 }
 // An optional encore, scoped to the icon and cleared on scroll.
 button.addEventListener('click',()=>{
  if(reduced.matches||!geometry||!root.classList.contains('ready'))return;
  if(frame)cancelAnimationFrame(frame);
  const {w,h,place}=geometry;
  const start=performance.now();
  rays.forEach((ray,i)=>{
   const side=i%2?1:-1;
   const mount=ray.firstElementChild;
   mount.getAnimations().forEach(a=>a.cancel());
   mount.animate([
    {transform:'none'},
    {transform:'translateX('+side*7+'%) scale(1.11) rotate('+side*4+'deg)',offset:.32},
    {transform:'translateX('+-side*1.4+'%) scale(.98)',offset:.68},
    {transform:'none'}
   ],{duration:720,delay:Math.floor(i/2)*44,easing:'ease-in-out'});
  });
  for(const [i,el] of layers.entries()){
   el.getAnimations().forEach(a=>a.cancel());
   el.animate([{translate:'0 0'},{translate:'0 '+px(-place.size*(.075+i*.044)),rotate:(i-1.5)*5+'deg',offset:.36},{translate:'0 0',rotate:'0deg'}],{duration:620+i*53,easing:'cubic-bezier(.2,.6,.25,1)'});
  }
  function loop(now){
   const q=sat((now-start)/1320);
   back.clearRect(0,0,w,h);
   scatter(back,q,place.x,place.y,w,h,.64);
   frame=q<1?requestAnimationFrame(loop):0;
  }
  frame=requestAnimationFrame(loop);
 });
 matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>{
  rays.forEach(ray=>{ray.removeAttribute('style');ray.firstElementChild.getAnimations().forEach(a=>a.cancel())});
  last='';root.style.visibility='';cta.inert=false;cta.setAttribute('href','downloads.html');
  if(frame)cancelAnimationFrame(frame);
 });
 return render;
})();






