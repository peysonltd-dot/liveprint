import {polygon,validItem,clampPosition,orientations,validateDesign} from './geometry.js';
const $=id=>document.getElementById(id);
const standby=$('standby'), board=$('board'), next=$('next'), back=$('back');
const stage=$('stage');
const ns='http://www.w3.org/2000/svg';
const numberText=n=>String(n).padStart(3,'0');
const orderOrigin=document.querySelector('meta[name="order-origin"]')?.content || location.origin;
let lastWake=-Infinity;
function wakeOrderService() {
 if(orderOrigin===location.origin || performance.now()-lastWake<240000)return;
 lastWake=performance.now();
 fetch(new URL('/healthz',orderOrigin),{credentials:'omit'}).catch(()=>{lastWake=-Infinity});
}
function standbyStatus(message='') {
 const label=$('standby-status');
 label.textContent=message;label.hidden=!message;
}
const station=new URLSearchParams(location.search).get('station') ?? '01';
const sessionKey='nike-ho26-bandana'+(station==='01'?'':'-'+station);
let catalog,assets,design,page=0,selected=-1,key,pending=false,busy=false,orderNumber=0,worker,noticeTimer;
let ticketStatus='not_requested';
const fits=new Map(), pointers=new Map();
let gesture, placementTimer;
let latestCatalog;
function useCatalog(c) {
 catalog=c;assets=new Map(c.assets.map(a=>[a.id,a]));fits.clear();delete $('tiles').dataset.side;
}
async function readCatalog(url) {
 const res=await fetch(url);if(!res.ok)throw Error('catalog unavailable');return res.json();
}
async function init() {
 if(!['01','02'].includes(station)){standbyStatus('機台網址無效，請洽工作人員');return}
 try {
  latestCatalog=await readCatalog('catalog.json?v=ho26-art-v5');
  useCatalog(latestCatalog);
  reset();
  let draft;
  try {draft=JSON.parse(sessionStorage.getItem(sessionKey))}catch{}
  if(draft && [1,2,3,4].includes(draft.page)) {
    const revision=draft.design?.revision;
    const archived=new Map([['ho26-20pct-v1','catalog-v1.json'],['ho26-art-v2','catalog-v2.json'],['ho26-art-v3','catalog-v3.json'],['ho26-art-v4','catalog-v4.json']]);
    if(archived.has(revision))useCatalog(await readCatalog(archived.get(revision)));
    if(draft.design?.revision===catalog.revision && Array.isArray(draft.design.A) && Array.isArray(draft.design.B) &&
       (draft.design.A.length+draft.design.B.length===0 || validateDesign(draft.design,catalog,assets) ||
        (catalog.minimumScale===1 && validateDesign(draft.design,{...catalog,minimumScale:0.2},assets)))){
      ({page,design,key,pending,orderNumber,ticketStatus='not_requested'}=draft);
    }else{useCatalog(latestCatalog);reset()}
  }
  standbyStatus();
  render();
  if(page>0 && page<4 && !pending)focusUndersized();
 } catch {
  catalog=null;standbyStatus('載入失敗，點此重試');
 }
}
function reset() {
 design={revision:catalog.revision,A:[],B:[]};key=crypto.randomUUID();page=0;pending=false;busy=false;selected=-1;orderNumber=0;ticketStatus='not_requested';
}
function save() {
 try {sessionStorage.setItem(sessionKey,JSON.stringify({page,design,key,pending,orderNumber,ticketStatus}))} catch{}
}
function home(){useCatalog(latestCatalog);reset();delete $('tiles').dataset.side;save();render()}
function announce(msg='') {
 clearTimeout(noticeTimer);$('notice').textContent=msg;
 if(msg) noticeTimer=setTimeout(()=>{$('notice').textContent=''},5500);
}
function side(){return page===2?'B':'A'}
function itemList(){return design[side()]}
function zone(){return catalog.zones[side()]}
function others(index){return itemList().flatMap((it,i)=>i===index?[]:[polygon(assets.get(it.id),it)])}
function element(tag,attrs) {
 const node=document.createElementNS(ns,tag);
 for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
 return node;
}
function transform(it) {
 return 'translate('+it.x+' '+it.y+') rotate('+it.angle+') scale('+it.scale+')';
}
function itemNode(it,index,editor) {
 const a=assets.get(it.id);
 const g=element('g',{transform:transform(it)});
 g.append(element('image',{href:'thumbs/'+it.id+'.webp',x:-a.w/2,y:-a.h/2,width:a.w,height:a.h,'pointer-events':'none'}));
 if(editor) {
   const hit=element('polygon',{points:a.hull.map(v=>v.join(',')).join(' '),fill:'transparent','data-index':index});
   g.append(hit);
 }
 return g;
}
function layoutSelection() {
 if($('selection').hidden || page<1 || page>2) return;
 const it=itemList()[selected];
 if(!it)return;
 const asset=assets.get(it.id), rect=board.getBoundingClientRect(), stageRect=stage.getBoundingClientRect();
 const unit=rect.width/zone().w;
 const x=rect.left-stageRect.left-stage.clientLeft+it.x*unit;
 const y=rect.top-stageRect.top-stage.clientTop+it.y*unit;
 const w=Math.max(30,asset.w*it.scale*unit+6), h=Math.max(30,asset.h*it.scale*unit+6);
 const rad=it.angle*Math.PI/180, c=Math.cos(rad), s=Math.sin(rad);
 Object.assign($('outline').style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',
   transform:'translate(-50%,-50%) rotate('+it.angle+'deg)'});
 for(const [id,dir] of [['rotate-handle',-1],['scale-handle',1]]) {
   const handle=$(id), dx=dir*(w/2+10), dy=dir*(h/2+10);
   const r=handle.offsetWidth/2;
   handle.style.left=Math.max(r,Math.min(stage.clientWidth-r,x+dx*c-dy*s))+'px';
   handle.style.top=Math.max(r,Math.min(stage.clientHeight-r,y+dx*s+dy*c))+'px';
 }
 const readout=$('angle-readout');
 readout.hidden=!['rotate','pinch'].includes(gesture?.mode);
 if(!readout.hidden) {
   const angle=(Math.round(it.angle*10)/10+360)%360;
   readout.value=Number(angle.toFixed(1))+'°';
   readout.dataset.snap=String(Math.abs(it.angle/45-Math.round(it.angle/45))<.0001);
   readout.style.left=Math.max(33,Math.min(stage.clientWidth-33,x))+'px';
   readout.style.top=Math.max(19,Math.min(stage.clientHeight-19,y-h/2-20))+'px';
 }
}
function refreshSelection() {
 const it=itemList()[selected];
 $('item-actions').hidden=!it;
 $('selection').hidden=!it || busy;
 $('remove').disabled=busy;
 layoutSelection();
}
function redraw() {
 board.replaceChildren(...itemList().map((it,i)=>itemNode(it,i,true)));
 $('empty').hidden=Boolean(itemList().length);
 refreshSelection();
}
const sizeObserver=new ResizeObserver(layoutSelection);
sizeObserver.observe(stage);
sizeObserver.observe(board);
function showPreview() {
 const nodes=[element('image',{href:'thumbs/frame.webp',width:500,height:500})];
 for(const id of ['A','B']) {
   const z=catalog.zones[id], g=element('g',{transform:'translate('+z.x+' '+z.y+')'});
   g.append(...design[id].map((it,i)=>itemNode(it,i,false)));nodes.push(g);
 }
 $('completeDesign').replaceChildren(...nodes);
}
function choices(asset) {
 const k=side()+asset.id;
 if(!fits.has(k)) fits.set(k,orientations(asset,zone(),catalog.minimumScale));
 return fits.get(k);
}
function palette() {
 const tiles=$('tiles');
 if(tiles.dataset.side!==side()) {
   galleryObserver.disconnect();
   tiles.replaceChildren();
   for(const asset of catalog.assets) {
     if(!choices(asset).length)continue;
     const b=document.createElement('button'),img=document.createElement('img');
     b.className='tile';b.setAttribute('aria-label','加入 '+asset.name);b.title=asset.name;
     img.dataset.src='thumbs/'+asset.id+'.webp';img.alt=asset.name;img.draggable=false;img.decoding='async';
     b.append(img);b.onclick=()=>add(asset);tiles.append(b);galleryObserver.observe(img);
   }
   tiles.dataset.side=side();tiles.scrollTop=0;
 }
 for(const button of tiles.children)button.disabled=busy;
}
const gallery=$('tiles');
const galleryObserver=new IntersectionObserver(entries=>{
 for(const entry of entries) {
   if(!entry.isIntersecting)continue;
   const img=entry.target;img.src=img.dataset.src;galleryObserver.unobserve(img);
 }
},{root:gallery,rootMargin:'0px 0px 64px'});
let galleryDrag,skipTileClick=false;
gallery.onpointerdown=e=>{
 if(!e.isPrimary || e.button!==0)return;
 skipTileClick=false;
 if(e.clientX>=gallery.getBoundingClientRect().left+gallery.clientWidth)return;
 galleryDrag={id:e.pointerId,x:e.clientX,y:e.clientY,top:gallery.scrollTop};
};
gallery.onpointermove=e=>{
 if(galleryDrag?.id!==e.pointerId || !(e.buttons&1))return;
 const dy=e.clientY-galleryDrag.y;
 if(!skipTileClick) {
   if(Math.hypot(e.clientX-galleryDrag.x,dy)<8)return;
   skipTileClick=true;
   gallery.setPointerCapture(e.pointerId);
 }
 e.preventDefault();
 gallery.scrollTop=galleryDrag.top-dy;
};
gallery.onpointerup=gallery.onpointercancel=e=>{if(galleryDrag?.id===e.pointerId)galleryDrag=null};
gallery.addEventListener('wheel',e=>{
 if(e.ctrlKey || !e.deltaY)return;
 const unit=e.deltaMode===1?16:e.deltaMode===2?gallery.clientHeight:1;
 const top=gallery.scrollTop, target=top+e.deltaY*unit;
 if(e.cancelable) {
   e.preventDefault();
   gallery.scrollTop=target;
 } else {
   requestAnimationFrame(()=>{if(gallery.scrollTop===top)gallery.scrollTop=target});
 }
},{passive:false});
gallery.addEventListener('click',e=>{
 if(skipTileClick && e.detail!==0){e.preventDefault();e.stopPropagation()}
},true);
// Some touchscreens suppress the compatibility click immediately after a drag.
// Activate a stationary touch on release and cancel its synthetic mouse click.
let buttonTap;
const studio=$('studio');
studio.addEventListener('touchstart',e=>{
 const button=e.target.closest('.tile,#item-actions button,footer button');
 buttonTap=e.touches.length===1 && button && !button.disabled ? {button,start:e.touches[0]} : null;
},{passive:true});
studio.addEventListener('touchmove',e=>{
 if(!buttonTap)return;
 const touch=e.touches[0],start=buttonTap.start;
 if(Math.hypot(touch.clientX-start.clientX,touch.clientY-start.clientY)>8)buttonTap=null;
},{passive:true});
studio.addEventListener('touchcancel',()=>{buttonTap=null},{passive:true});
studio.addEventListener('touchend',e=>{
 const tap=buttonTap;
 buttonTap=null;
 if(!tap || !e.cancelable || e.touches.length || tap.button.disabled)return;
 const touch=e.changedTouches[0];
 if(!tap.button.contains(document.elementFromPoint(touch.clientX,touch.clientY)))return;
 e.preventDefault();
 tap.button.click();
},{passive:false});
function render() {
 announce();standby.hidden=page!==0;$('studio').hidden=page===0;if(page===0)return;
 const editing=page<=2;document.body.dataset.page=page;
 $('step').textContent=String(page).padStart(2,'0')+' / 04';
 $('heading').textContent=['','左側設計區','右側設計區','預覽完整方巾','設計已送出'][page];
 document.querySelectorAll('.progress i').forEach((n,i)=>n.classList.toggle('on',i<page));
 $('map').hidden=!editing;$('map').className=side();$('editor').hidden=!editing;
 if(!editing){$('item-actions').hidden=true;$('selection').hidden=true}
 $('preview').hidden=page!==3;$('receipt').hidden=page!==4;
 back.hidden=page===4;back.disabled=busy||pending;back.textContent=page===1?'回首頁':'上一步';
 next.disabled=busy;next.textContent=page===4?'下一位開始':page===3?(busy?'送出中…':pending?'重試送單':'確認送出'):page===2?'預覽方巾':'下一步';
 if(editing) {
  const z=zone();board.setAttribute('viewBox','0 0 '+z.w+' '+z.h);
  board.style.setProperty('--ratio',z.w/z.h);board.style.setProperty('--guide',page===1?'var(--yellow)':'var(--orange)');
  palette();redraw();
 } else if(page===3) {showPreview();if(pending && !busy) announce('請重試送單以取得原號碼。')}
 else {
   $('number').textContent=numberText(orderNumber);
   if(ticketStatus==='accepted')$('notice').textContent='領取時請出示號碼牌。';
   else if(ticketStatus!=='not_requested')$('notice').textContent='請記下取件號碼，並請工作人員確認出票。';
 }
}
function add(asset){
 if(busy || pointers.size)return;
 busy=true;next.disabled=back.disabled=true;palette();redraw();
 worker=new Worker('placement-worker.js',{type:'module'});
 const finish=()=>{
   clearTimeout(placementTimer);worker.terminate();worker=null;busy=false;next.disabled=back.disabled=false;back.textContent=page===1?'回首頁':'上一步';palette();redraw();
 };
 placementTimer=setTimeout(()=>{
   announce('正在尋找空白位置…');back.disabled=false;back.textContent='取消加入';
 },450);
 worker.onmessage=({data})=>{
   if(data) {itemList().push(data);selected=itemList().length-1;save();announce()}
   else announce('目前空間不足，可移動或刪除其他素材。');
   finish();
 };
 worker.onerror=()=>{finish();announce('素材載入失敗，請再點一次。')};
 worker.postMessage({asset,zone:zone(),scale:catalog.minimumScale,occupied:others(-1),angles:choices(asset)});
}
const wrapAngle=degrees=>((degrees+180)%360+360)%360-180;
function change(proposed,continuous=false){
 if(selected<0 || busy)return false;
 const current=itemList()[selected],asset=assets.get(current.id),z=zone();
 const neighbors=gesture?.neighbors ?? others(selected);
 function legal(item) {
   const clamped=clampPosition(item,z,asset);
   return clamped && validItem(clamped,z,assets,catalog.minimumScale,neighbors) ? clamped : null;
 }
 let candidate=legal(proposed);
 if(!candidate && continuous) {
   // A fast finger can overshoot a boundary in a single event.
   let lo=0,hi=1;
   const turn=wrapAngle(proposed.angle-current.angle);
   for(let i=0;i<10;i++) {
     const t=(lo+hi)/2;
     const trial=legal({...current,x:current.x+(proposed.x-current.x)*t,y:current.y+(proposed.y-current.y)*t,
       scale:current.scale+(proposed.scale-current.scale)*t,angle:wrapAngle(current.angle+turn*t)});
     if(trial){candidate=trial;lo=t}else hi=t;
   }
 }
 if(!candidate)return false;
 itemList()[selected]=candidate;
 board.children[selected].setAttribute('transform',transform(candidate));
 refreshSelection();
 return true;
}
function movePage(n){pointers.clear();gesture=null;selected=-1;page=n;save();render()}
// A saved draft can predate the event's full-size artwork setting.
function focusUndersized() {
 for(const id of (page===1?['A']:['A','B'])) {
   const index=design[id].findIndex(item=>item.scale<catalog.minimumScale);
   if(index<0)continue;
   movePage(id==='A'?1:2);selected=index;refreshSelection();
   announce('請放大或移除已選取的「'+assets.get(design[id][index].id).name+'」。');
   return true;
 }
 return false;
}
standby.onclick=async()=>{
 if(!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(()=>{});
 if(!catalog){
   initializing ??= init().finally(()=>{initializing=null});
   await initializing;
 }
 if(!catalog || page!==0)return;
 wakeOrderService();movePage(1);
};
$('remove').onclick=()=>{if(selected>=0 && !busy && !pointers.size){itemList().splice(selected,1);selected=-1;save();redraw()}};
function point(e) {
 const r=board.getBoundingClientRect();
 return {x:(e.clientX-r.left)*zone().w/r.width,y:(e.clientY-r.top)*zone().h/r.height};
}
function nearbyItem(pt) {
 let closest=-1, distance=10*zone().w/board.getBoundingClientRect().width;
 itemList().forEach((it,index)=>{
   const poly=polygon(assets.get(it.id),it);
   const inside=poly.every(([x,y],j)=>{
     const [nx,ny]=poly[(j+1)%poly.length];
     return (nx-x)*(pt.y-y)-(ny-y)*(pt.x-x)>=-0.00001;
   });
   if(inside){closest=index;distance=0;return}
   for(let j=0;j<poly.length;j++) {
     const [ax,ay]=poly[j],[bx,by]=poly[(j+1)%poly.length];
     const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy;
     const t=len ? Math.max(0,Math.min(1,((pt.x-ax)*dx+(pt.y-ay)*dy)/len)) : 0;
     const d=Math.hypot(pt.x-ax-t*dx,pt.y-ay-t*dy);
     if(d<distance){closest=index;distance=d}
   }
 });
 return closest;
}
function measure(){
 const [a,b]=[...pointers.values()];
 return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,length:Math.hypot(b.x-a.x,b.y-a.y),angle:Math.atan2(b.y-a.y,b.x-a.x)}:{...a,length:0,angle:0};
}
function snapRotation(raw) {
 const angle=wrapAngle(raw),nearest=Math.round(angle/45)*45;
 if(gesture.snap!=null && Math.abs(wrapAngle(angle-gesture.snap))<=7)return gesture.snap;
 gesture.snap=Math.abs(angle-nearest)<=4?wrapAngle(nearest):null;
 return gesture.snap ?? angle;
}
function begin(mode){
 gesture={mode,base:{...itemList()[selected]},start:measure(),neighbors:others(selected),snap:null};
 layoutSelection();
}
stage.onpointerdown=e=>{
 if(busy || pointers.size>=2 || e.button!==0)return;
 const pt=point(e),handle=e.target.closest('[data-handle]');
 if(!pointers.size && !handle) {
   const hit=e.target.closest('[data-index]');
   selected=hit ? Number(hit.dataset.index) : e.pointerType==='touch' && board.contains(e.target) ? nearbyItem(pt) : -1;
   refreshSelection();
 }
 e.preventDefault();
 stage.setPointerCapture(e.pointerId);
 pointers.set(e.pointerId,pt);
 if(selected<0 && pointers.size===2) {
   selected=nearbyItem(measure());
   refreshSelection();
 }
 if(selected>=0)begin(pointers.size===2?'pinch':handle?.dataset.handle ?? 'move');
};
stage.onpointermove=e=>{
 if(!pointers.has(e.pointerId) || !gesture)return;
 pointers.set(e.pointerId,point(e));
 const now=measure(),{mode,base,start}=gesture;
 if(mode==='scale' || mode==='rotate') {
   const sx=start.x-base.x,sy=start.y-base.y,dx=now.x-base.x,dy=now.y-base.y;
   if(mode==='scale'){
     const ratio=Math.hypot(dx,dy)/Math.max(.001,Math.hypot(sx,sy));
     change({...base,scale:Math.max(catalog.minimumScale,base.scale*ratio)},true);
   } else {
     const delta=Math.atan2(dy,dx)-Math.atan2(sy,sx);
     change({...base,angle:snapRotation(base.angle+delta*180/Math.PI)},true);
   }
   return;
 }
 const ratio=start.length>0?now.length/start.length:1;
 const angle=mode==='pinch'?snapRotation(base.angle+(now.angle-start.angle)*180/Math.PI):base.angle;
 const a=(angle-base.angle)*Math.PI/180;
 const scale=Math.max(catalog.minimumScale,base.scale*ratio),s=scale/base.scale,dx=base.x-start.x,dy=base.y-start.y;
 change({...base,x:now.x+s*(Math.cos(a)*dx-Math.sin(a)*dy),y:now.y+s*(Math.sin(a)*dx+Math.cos(a)*dy),
   scale,angle},true);
};
function end(e){
 if(!pointers.delete(e.pointerId))return;
 save();
 if(pointers.size && selected>=0)begin('move');else {gesture=null;layoutSelection()}
}
stage.onpointerup=end;stage.onpointercancel=end;stage.onlostpointercapture=end;
for(const handle of document.querySelectorAll('[data-handle]')) {
 handle.onkeydown=e=>{
   const step={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[e.key];
   if(!step || busy || pointers.size || selected<0)return;
   e.preventDefault();
   const it=itemList()[selected];
   const update=handle.dataset.handle==='scale' ? {scale:Math.max(catalog.minimumScale,it.scale*1.05**step)} : {angle:wrapAngle(it.angle+step)};
   if(change({...it,...update},true))save();
 };
}
back.onclick=()=>{
 if(worker && busy){clearTimeout(placementTimer);worker.terminate();worker=null;busy=false;render();return}
 if(busy||pending)return;if(page>1)movePage(page-1);else if(design.A.length+design.B.length)$('exit').showModal();else home()};
$('stay').onclick=()=>$('exit').close();$('leave').onclick=()=>{$('exit').close();home()};
next.onclick=async()=>{
 if(busy)return;
 if(page===4){home();return}
 if(!pending && focusUndersized())return;
 if(page<3){if(page===2 && !design.A.length && !design.B.length){announce('請先加入一款素材。');return}movePage(page+1);return}
 pending=true;busy=true;save();render();
 try {
   const res=await fetch(new URL('/api/orders',orderOrigin),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,design,station}),signal:AbortSignal.timeout(35000)});
   if(!res.ok){
     const error=await res.json();
     if(error.code==='ORDER_RESET'){
       key=crypto.randomUUID();pending=false;busy=false;save();render();
       announce('這筆訂單已重置。若要重新取號，請再按一次確認送出。');return;
     }
     if(error.code==='PRINTER_SETUP'){pending=false;busy=false;save();render();announce(error.error);return}
     if(res.status===422){
       pending=false;busy=false;
       if(focusUndersized())return;
     }
     throw Error(error.error);
   }
   const result=await res.json();if(!Number.isInteger(result.number))throw Error();
   orderNumber=result.number;ticketStatus=result.ticketStatus || 'not_requested';pending=false;busy=false;movePage(4);
 } catch {
   busy=false;save();render();announce(pending?'連線未確認，請重試送單，系統會保留同一號碼。':'請返回檢查素材後再送出。');
 }
};
let initializing=init().finally(()=>{initializing=null});
