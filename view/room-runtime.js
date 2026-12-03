'use strict';
/* General interior renderer. Reads Map_setup.rooms and Asset_setup from the same
   versioned world as the town, and asks BE before entering/exiting. */
(() => {
 const isOnline=Boolean(window.KN_ONLINE_GAME);
 const game=()=>window.KNOnlineGame;
 const rooms=()=>typeof WM29==='object'?WM29.rooms||{}:{};
 let overlay=null,scene=null,player=null,activeId='',busy=false;
 // Same URL resolution and Sprite Registry as the outdoor Map Builder. The
 // old Room-only path regexp rejected real PNG filenames containing spaces.
 function assetPath(path){
  if(typeof path!=='string'||!path)return '';
  if(path.startsWith('data:image/'))return path;
  const r2=window.KNRoadAssets?.resolve(path);
  if(r2)return new URL(r2,location.origin).href;
  const normalized=path.replace(/^\//,'');
  if(!normalized.startsWith('Asset/Sprites/')&&!normalized.startsWith('cdn/'))return '';
  if(normalized.split('/').some(part=>part==='..'||part==='.'||!part))return '';
  return new URL('/'+normalized,location.origin).href;
 }
 function assetUrl(assetId){
  const a=typeof WM29==='object'?WM29.asset?.assets?.[assetId]:null;
  return assetPath(a?.path||a?.frames?.[0]?.path||'');
 }
 const images=new Map();
 function sprite(src,redraw){
  if(!src)return null;
  let img=images.get(src);
  if(!img){
   img=new Image();images.set(src,img);
   img.onload=redraw;img.onerror=()=>{console.warn('Room asset chưa có:',src);redraw();};
   img.src=src;
  }
  return img.complete&&img.naturalWidth>0?img:null;
 }
 function paintEditorRoom(room,canvas){
  const editor=room.editorMap;if(!editor)return;
  const level=String(room.editorLevel||4),layer=editor.levels?.[level];
  if(!layer)return;
  const width=room.width,height=room.height,size=120;
  canvas.width=width;canvas.height=height;
  const g=canvas.getContext('2d');
  // Renderer shares road sprites + the canonical Deco frame resolver with map.
  let queued=false;
  const schedule=()=>{
   if(queued)return;queued=true;
   requestAnimationFrame(()=>{queued=false;draw();});
  };
  const draw=()=>{
   if(!canvas.isConnected)return;
   g.clearRect(0,0,width,height);
   g.fillStyle='#000000';g.fillRect(0,0,width,height);
   for(const tile of layer.tiles||[]){
    const path=tile.assetPath||(typeof TILE_SOURCES==='object'?TILE_SOURCES[tile.artCode]||TILE_SOURCES[tile.code]:'');
    const src=path?.startsWith('data:')?path:assetPath(path);
    if(tile.code==='RM_BLANK')continue;const img=sprite(src,schedule);if(!img)continue;
    const x=tile.x*size+width/2,y=tile.y*size+height/2;
    const angle=(tile.rotation||0)*Math.PI/180;
    g.save();g.translate(x+size/2,y+size/2);g.rotate(angle);
    g.drawImage(img,-size/2,-size/2,size,size);g.restore();
   }
   const deco=[...(layer.decorations||[])].sort((a,b)=>(a.tileY*size+a.y)-(b.tileY*size+b.y));
   for(const item of deco){
    const frame=typeof decoFrameForItem==='function'?decoFrameForItem(item):null;
    const shared=WM29.asset?.assets?.[item.assetId];
    const path=(['RoomMaterial','RoomGate','RoomDeco'].includes(item.group))?(item.variantPath||''):(frame?.path||item.variantPath||shared?.path||shared?.frames?.[0]?.path||'');
    const src=assetPath(path);const img=sprite(src,schedule);if(!img)continue;
    const x=(item.tileX+.5)*size+item.x+width/2;
    const y=(item.tileY+.5)*size+item.y+height/2;
    g.save();g.translate(x,y);g.rotate((item.rotation||0)*Math.PI/180);
    if(item.group==='RoomMaterial'&&/^RMW_[a-f0-9]{16}$/i.test(String(item.assetId||'')))
      g.drawImage(img,-size/2,-size/2,size,size);
    else g.drawImage(img,-item.width/2,-item.height,item.width,item.height);g.restore();
   }
  };
  draw();
 }
 function pos(node,x,y,room){node.style.left=(x/room.width*100)+'%';node.style.top=(y/room.height*100)+'%';}
 function z(item){return item.layer==='back'?5:item.layer==='front'?4000:100+Math.round(item.y);}
 function createShell(){
  if(overlay)return;
  overlay=document.createElement('section');overlay.className='kn-room-screen';overlay.hidden=true;
  overlay.innerHTML='<header><strong id="kn-room-name">Room</strong><span>Không gian công trình</span><button type="button" id="kn-room-exit">← Ra ngoài</button></header><div class="kn-room-outer"><div id="kn-room-scene" class="kn-room-scene"></div></div><div class="kn-room-bottom" id="kn-room-hint">Chạm vị trí để di chuyển · Chạm đồ vật để tương tác</div>';
  document.body.append(overlay);scene=overlay.querySelector('#kn-room-scene');
  overlay.querySelector('#kn-room-exit').onclick=()=>exit().catch(error=>showHint(error.message));
  scene.addEventListener('pointerdown',event=>{
   if(event.button!==0||busy||!activeId)return;
   const target=event.target.closest('[data-room-object]');const room=rooms()[activeId];
   if(target){
    const object=room.objects.find(x=>x.id===target.dataset.roomObject);
    if(object){void interact(object);return;}
   }
   const box=scene.getBoundingClientRect();const x=Math.max(0,Math.min(room.width,Math.round((event.clientX-box.left)/box.width*room.width)));
   const y=Math.max(0,Math.min(room.height,Math.round((event.clientY-box.top)/box.height*room.height)));
   if(room.objects.some(object=>object.solid&&x>=object.x-object.width/2&&x<=object.x+object.width/2&&y<=object.y&&y>=object.y-object.height)){
    showHint('Có vật cản, chọn vị trí khác.');return;
   }
   if(isOnline){
    busy=true;showHint('Đang di chuyển…');
    game().action('moveRoom',[x,y]).then(result=>{
      if(!result?.ok)throw new Error(result?.reason||'BE từ chối vị trí này.');
      showHint('Đã cập nhật vị trí trên máy chủ.');
    }).catch(error=>showHint(error.message)).finally(()=>{busy=false;});
   } else pos(player,x,y,room);
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!overlay.hidden){event.stopImmediatePropagation();void exit().catch(e=>showHint(e.message));}},true);
 }
 function showHint(value){const n=overlay?.querySelector('#kn-room-hint');if(n)n.textContent=value;}
 function render(id){
  const room=rooms()[id];if(!room)return false;
  createShell();activeId=id;overlay.hidden=false;
  overlay.querySelector('#kn-room-name').textContent=room.name;
  scene.style.background='#000000';scene.replaceChildren();
  if(room.editorMap){
   const canvas=document.createElement('canvas');canvas.className='kn-room-map';
   scene.append(canvas);paintEditorRoom(room,canvas);
  }
  // Backward compatibility for old Room scenes. New Room scenes draw through
  // the real Map Builder's tile/deco data; never duplicate sprites as objects.
  for(const object of (room.editorMap?[]:[...(room.objects||[])]).sort((a,b)=>z(a)-z(b))){
   const node=document.createElement('button');node.type='button';node.className='kn-room-object';node.dataset.roomObject=object.id;
   node.style.width=object.width/room.width*100+'%';node.style.height=object.height/room.height*100+'%';
   pos(node,object.x,object.y,room);node.style.zIndex=z(object);
   node.style.transform=`translate(-50%,-100%) rotate(${object.rotation||0}deg)`;
   const src=assetUrl(object.assetId);
   if(src){const img=new Image();img.src=src;img.alt=object.label||object.assetId;img.draggable=false;node.append(img);}
   else node.textContent=object.label||'Ảnh chưa có';
   node.title=object.label||object.assetId;scene.append(node);
  }
  player=document.createElement('div');player.className='kn-room-player';player.textContent='🚶';player.setAttribute('aria-label','Nhân vật');const last=game()?.state?.location;pos(player,last?.roomId===id&&Number.isFinite(last.x)?last.x:room.spawn.x,last?.roomId===id&&Number.isFinite(last.y)?last.y:room.spawn.y,room);scene.append(player);
  showHint('Chạm vị trí để di chuyển · Chạm đồ vật để tương tác');return true;
 }
 function hide(){activeId='';if(overlay)overlay.hidden=true;}
 async function enterFromBuilding(building){
  const id=building?.roomId;
  if(!id||!rooms()[id])throw new Error('Room chưa có trong bản Map đang hiển thị.');
  if(busy)return;
  busy=true;
  try{
   if(isOnline){if(!game()?.ready)throw new Error('Đợi BE cập nhật tiến trình trước khi vào Room.');
    const result=await game().action('enterRoom',[id,building.x,building.y]);
    if(!result?.ok)throw new Error(result?.reason||'BE chưa xác nhận vào Room.');}
   render(id);
  }finally{busy=false;}
 }
 async function exit(){
  if(!activeId||busy)return;
  busy=true;
  try{
   if(isOnline){const result=await game().action('exitRoom',[]);if(!result?.ok)throw new Error(result?.reason||'BE chưa xác nhận thoát Room.');}
   hide();
  }finally{busy=false;}
 }
 async function interact(object){
  if(object.action==='exit')return exit().catch(e=>showHint(e.message));
  if(['bank','business','market','government','assets','profile'].includes(object.action)){
   if(typeof window.KN_OPEN_GAME_PAGE==='function')window.KN_OPEN_GAME_PAGE(object.action);
   else showHint('Dịch vụ chưa sẵn sàng.');
   return;
  }
  const room=rooms()[activeId],x=Math.round(object.x),y=Math.min(room.height,Math.round(object.y+20));
  if(isOnline){
   if(busy)return;busy=true;showHint('Đang gửi yêu cầu di chuyển…');
   try{const result=await game().action('moveRoom',[x,y]);if(!result?.ok)throw new Error(result?.reason||'BE từ chối vị trí.');showHint(object.label||'Đã chọn vật thể');}
   catch(error){showHint(error.message);}finally{busy=false;}
  }else{pos(player,x,y,room);showHint(object.label||'Đã chọn vật thể');}
 }
 const runtime={enterFromBuilding,show:render,exit,get roomId(){return activeId;}};
 window.KNRoomRuntime=runtime;
 if(isOnline){
  const restore=state=>{
   const target=state?.location?.roomId;
   if(target&&rooms()[target]){
    if(activeId!==target)render(target);
    else if(player){const room=rooms()[target];pos(player,Number.isFinite(state.location.x)?state.location.x:room.spawn.x,Number.isFinite(state.location.y)?state.location.y:room.spawn.y,room);}
   }
   if(!target&&activeId&&!busy)hide();
  };
  Promise.resolve(window.wm45Ready).then(()=>{
   if(game()?.state)restore(game().state);
   game()?.subscribe(restore);
  }).catch(()=>{});
 }
})();
