'use strict';
/* Editor-only main-character scale reference. Does NOT change Map JSON or gameplay. */
(() => {
  if (window.WM45_VIEW) return;
  const btn = document.createElement('button');
  btn.id = 'knRoomCharacterReference';
  btn.type = 'button';
  btn.textContent = '👤 Main mẫu';
  btn.title = 'Bật nhân vật Main mẫu để so kích thước Deco. Kéo ảnh tới vị trí bất kỳ; không lưu vào map.';
  const roomViewport = document.getElementById('viewport');
  if (!roomViewport) return;
  // Overlay at the top-right of the main canvas, never hidden by crowded Room controls.
  roomViewport.append(btn);

  const state = { visible:false, roomId:'', x:0, y:0, dragging:null, image:null, src:'', last:null };
  function roomMode(){ return typeof wm29RoomActive === 'function' && wm29RoomActive(); }
  function character(){
    const characters = Array.isArray(ASSET_MANIFEST?.mainCharacters) ? ASSET_MANIFEST.mainCharacters : [];
    const selected = WM29?.asset?.gamePreview?.selectedCharacterId;
    return characters.find(ch => ch.id === selected) || characters.find(ch => ch.id === 'main') || characters[0] || null;
  }
  function visual(){
    const ch=character();
    const settings=ch&&typeof wm48SettingsFor==='function'?wm48SettingsFor(ch):null;
    const candidate=settings?.idle?.down || ch?.idle?.down || settings?.frames?.down || ch?.frames?.down;
    const source=Array.isArray(candidate)?candidate.find(value=>typeof value==='string'&&value):candidate;
    const preview=WM29?.asset?.gamePreview?.characters?.[ch?.id];
    const rawHeight=Number(preview?.height??settings?.height??38);
    const height=Number.isFinite(rawHeight)&&rawHeight>0?Math.max(18,Math.min(90,rawHeight)):38;
    // If a character has not been configured, show a clearly marked scale silhouette.
    return {src:typeof source==='string'?source:'',height,name:ch?.name||ch?.id||'Main',isFallback:!source};
  }
  function current(){
    if(!state.visible||!roomMode())return null;
    const roomId=WM29.roomContext?.roomId;
    if(state.roomId!==roomId){state.roomId=roomId;state.x=cam.x;state.y=cam.y;}
    return visual();
  }
  function load(src){
    if(!src)return null;
    if(state.src!==src){
      state.src=src;const img=new Image();state.image=img;
      img.onload=()=>requestDraw();
      img.onerror=()=>{console.warn('Không tải được sprite Main mẫu:',src);state.image=null;requestDraw();};
      img.src=src;
    }
    return state.image?.naturalWidth?state.image:null;
  }
  function silhouette(c,x,y,w,h){
    // A neutral character-height ruler, not part of the game world.
    c.save();c.fillStyle='#d6ebf2';c.strokeStyle='#204960';c.lineWidth=Math.max(1,h*.025);
    c.beginPath();c.arc(x+w/2,y+h*.18,h*.115,0,Math.PI*2);c.fill();c.stroke();
    c.beginPath();c.moveTo(x+w*.32,y+h*.39);c.lineTo(x+w*.68,y+h*.39);c.lineTo(x+w*.66,y+h*.69);c.lineTo(x+w*.56,y+h*.69);c.lineTo(x+w*.56,y+h*.98);c.lineTo(x+w*.44,y+h*.98);c.lineTo(x+w*.44,y+h*.69);c.lineTo(x+w*.34,y+h*.69);c.closePath();c.fill();c.stroke();c.restore();
  }
  function renderCharacter(c,vis,x,y,w,h){
    const img=load(vis.src);
    if(img){c.drawImage(img,x,y,w,h);return true;}
    silhouette(c,x,y,w,h);return false;
  }
  window.knDrawRoomCharacterRef=function(c){
    const vis=current();if(!vis)return;
    const img=load(vis.src);
    const w=(img?vis.height*img.naturalWidth/img.naturalHeight:vis.height*.62)*zoom;
    const h=vis.height*zoom;
    const p=toScreen(state.x,state.y);
    state.last={x:p.x-w/2,y:p.y-h,w,h};
    c.save();
    c.globalAlpha=.95;c.imageSmoothingEnabled=true;
    renderCharacter(c,vis,p.x-w/2,p.y-h,w,h);
    c.setLineDash([4,3]);c.lineWidth=1.25;
    c.strokeStyle='#fff0aa';c.strokeRect(p.x-w/2,p.y-h,w,h);
    c.setLineDash([]);
    c.fillStyle='#183047dd';c.font='bold 11px Segoe UI,Arial';
    const label='MAIN '+vis.height+'px'+(img?'':' (mẫu)');
    const length=Math.ceil(c.measureText(label).width)+12;
    c.fillRect(p.x-length/2,p.y+3,length,19);
    c.fillStyle='#ffdfaa';c.fillText(label,p.x-length/2+6,p.y+16);
    c.restore();
  };
  window.knDrawRoomCharacterRefPreview=function(c, bounds){
    const vis=current();if(!vis)return;
    const img=load(vis.src);
    const scale=bounds.size/TS,h=vis.height*scale,w=(img?vis.height*img.naturalWidth/img.naturalHeight:vis.height*.62)*scale;
    const x=bounds.x+bounds.size*.82,y=bounds.y+bounds.size*.90;
    c.save();c.globalAlpha=.92;
    renderCharacter(c,vis,x-w/2,y-h,w,h);
    c.setLineDash([3,3]);c.strokeStyle='#e9b95a';c.lineWidth=1;c.strokeRect(x-w/2,y-h,w,h);c.setLineDash([]);
    c.fillStyle='#4a3219';c.font='bold 11px Arial';c.fillText('MAIN '+vis.height+'px',x-w/2,y+14);
    c.restore();
  };
  btn.onclick=()=>{ 
    if(!roomMode())return;
    if(!state.visible && visual().isFallback)notify('Chưa có Main sprite; đang dùng hình người tham chiếu 38px.');
    state.visible=!state.visible;
    if(state.visible){state.roomId=WM29.roomContext?.roomId;state.x=cam.x;state.y=cam.y;}
    else state.dragging=null;
    btn.classList.toggle('active',state.visible);
    btn.textContent=state.visible?'👤 Ẩn Main mẫu':'👤 Main mẫu';
    requestDraw();
  };
  function point(event){
    const p=position(event);
    return {x:cam.x+(p.x-vw/2)/zoom,y:cam.y+(p.y-vh/2)/zoom,p};
  }
  function pointerdown(e){
    if(e.button!==0||!current()||!state.last)return;
    const p=position(e),r=state.last;
    if(p.x<r.x-7||p.x>r.x+r.w+7||p.y<r.y-7||p.y>r.y+r.h+7)return;
    e.stopImmediatePropagation();e.preventDefault();
    const w=point(e);state.dragging={pointerId:e.pointerId,dx:state.x-w.x,dy:state.y-w.y};
    canvas.setPointerCapture(e.pointerId);
  }
  function pointermove(e){
    if(!state.dragging||e.pointerId!==state.dragging.pointerId)return;
    e.stopImmediatePropagation();e.preventDefault();
    const p=point(e);
    state.x=p.x+state.dragging.dx;state.y=p.y+state.dragging.dy;
    requestDraw();
  }
  function pointerend(e){
    if(!state.dragging||e.pointerId!==state.dragging.pointerId)return;
    e.stopImmediatePropagation();e.preventDefault();
    state.dragging=null;requestDraw();
  }
  canvas.addEventListener('pointerdown',pointerdown,true);
  canvas.addEventListener('pointermove',pointermove,true);
  canvas.addEventListener('pointerup',pointerend,true);
  canvas.addEventListener('pointercancel',pointerend,true);
})();
