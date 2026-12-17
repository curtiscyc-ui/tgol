// Post-layout positions are read from the live screenshots, including mobile crops.
const storyNodes=(()=>{
 const find=s=>document.querySelector(s);
 return {
  header:find('header a'),start:find('.begin'),stack:find('.toggle'),
  home:find('.dashboard'),study:find('.studyart a'),footer:find('footer'),nav:find('.steps'),
  views:[...document.querySelectorAll('.print .shot')],ticket:find('.ticket-flight'),
  face:find('.facsimile'),line:find('.dependency')
 };
})();
function syncStory(p,slide,projectY,studyY,endY,h){
 const n=storyNodes;
 lastPaint.stageHeight=h;
 const inert=(el,off)=>{if(el.inert!==off)el.inert=off};
 const still=reduced.matches;
 // Keep off-stage and partially obscured actions out of sequential navigation.
 const visible=(el)=>{
  const b=el.getBoundingClientRect();
  return b.bottom>Math.min(48,b.height*.7)&&b.top<innerHeight-Math.min(48,b.height*.7)&&b.right>20&&b.left<innerWidth-20;
 };
 inert(n.header,!still&&(p>.2||!visible(n.header)));
 inert(n.start,!still&&(p>.26||!visible(n.start)));
 inert(n.stack,!still&&(p>.26||!visible(n.stack)));
 inert(n.home,!still&&(p<1||today.classList.contains('transferred')||!visible(n.home)||Number(today.style.getPropertyValue('--settle'))>.22));
 const watching=!still&&!stage.matches('.waiting,.forming,.seam-hidden')&&studyY>=h*2.23&&projectY<=1;
 inert(n.nav,!still&&!watching);
 n.views.forEach((a,i)=>{
  // Reduced motion lays the three views out in normal document order.
  inert(a,!still&&(!watching||Math.abs(i-slide)>.18));
  inert(slides[i],!still&&i!==Math.round(slide));
 });
 inert(n.study,!still&&(studyY>h*.24||endY< -h*.02||!visible(n.study)));
 inert(n.footer,!still&&(!document.querySelector('.end').classList.contains('ready')||!visible(n.footer)));
 if(still){
  study.style.visibility='';
  stage.classList.remove('waiting','forming','seam-hidden');
  return;
 }
 if(changed('film',watching?slide:-1))filmJourney(slide,n,watching);
}
// Regions measured in the source screenshots, in a 1000-unit coordinate system.
const frames=[
 {h:400.15,x:501,y:113,w:215,height:69},
 {h:305.47,x:577,y:178,w:131,height:42},
 {h:455.62,x:316,y:327,w:95,height:18}
];
function imageMap(i){
 if(lastPaint['map'+i])return lastPaint['map'+i];
 const frame=frames[i],shot=storyNodes.views[i],box=shot.parentElement;
 const w=shot.clientWidth,h=shot.clientHeight;
 const scale=Math.max(w/1000,h/frame.h);
 const pos=getComputedStyle(shot.querySelector('img')).objectPosition.split(' ').map(parseFloat);
 const x=box.offsetLeft+shot.clientLeft+(w-1000*scale)*pos[0]/100;
 const y=box.offsetTop+shot.clientTop+(h-frame.h*scale)*pos[1]/100;
 return lastPaint['map'+i]={x,y,scale,cx:x+(frame.x+frame.w/2)*scale,cy:y+(frame.y+frame.height/2)*scale,w:frame.w*scale,h:frame.height*scale};
}
function filmJourney(slide,n,watching){
 const i=slide>=1?1:0;
 const t=slide-i;
 const trip=watching&&t>.103&&t<.897;
 const route=watching&&slide>1.83;
 n.line.style.display=route?'block':'none';
 n.ticket.style.display=trip?'block':'none';
 const lift=trip?step(.103,.37,t)*(1-step(.63,.897,t)):0;
 stage.style.setProperty('--soften',lift*lift);
 stage.style.setProperty('--uncover',watching?step(.015,.108,t)*(1-step(.89,.985,t)):0);
 stage.style.setProperty('--linked',route?step(1.83,1.9,slide):0);
 if(route){
  const b=imageMap(2),v=step(1.845,1.994,slide),path=n.line.firstElementChild;
  n.line.style.transform='translate('+px(b.x)+','+px(b.y)+') scale('+b.scale+')';
  path.style.strokeDashoffset=1-v;
  n.line.children[1].style.opacity=step(.85,1,v);
  n.line.children[2].style.opacity=step(.9,1,v);
 }
 if(!trip)return;
 const a=imageMap(i),b=imageMap(i+1);
 const j=step(.12,.88,t),z=Math.sin(j*Math.PI),flip=Math.sin(2*Math.PI*j);
 const el=n.ticket,face=n.face,copy=el.lastElementChild;
 const [w,h]=lastPaint.ticket||(lastPaint.ticket=[el.offsetWidth,copy.offsetHeight]);
 const cx=mix(a.cx,b.cx,j)+(innerWidth*.5-(a.cx+b.cx)/2)*z+flip*innerWidth*.042;
 const cy=mix(a.cy,b.cy,j)-lastPaint.stageHeight*(i?.112:.094)*z;
 const card=t<.5?a:b;
 const sx=mix(card.w/w,1,lift),sy=mix(card.h/h,1,lift);
 const src=t<.5?i:i+1,frame=frames[src];
 if(face.dataset.view!==String(src)){
  face.dataset.view=src;
  face.style.backgroundImage='url("'+n.views[src].querySelector('img').src+'")';
  face.style.backgroundSize=(100000/frame.w)+'% '+(100*frame.h/frame.height)+'%';
  face.style.backgroundPosition=(100*frame.x/(1000-frame.w))+'% '+(100*frame.y/(frame.h-frame.height))+'%';
 }
 el.style.transform='translate3d('+px(cx-w/2)+','+px(cy-h/2)+',0) perspective(950px) rotateY('+(flip*33)+'deg) rotateZ('+((i?7:-7)*z-8*flip)+'deg) scale('+sx+','+sy+')';
 el.style.opacity=step(.103,.132,t)*(1-step(.868,.897,t));
 copy.style.opacity=step(.19,.52,lift);
 el.style.setProperty('--legible',step(.48,.77,lift));
 face.style.opacity=1-step(.32,.51,lift);
 el.classList.toggle('to-line',i===1);
}



