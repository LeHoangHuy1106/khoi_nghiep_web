'use strict';
/* Room v9: an editing MODE of the original World Map Builder, not a second editor.
 * It uses mapCanvas, TILE_SOURCES, road editing tools, Deco, undo/redo, zoom,
 * and the existing 3-file draft save. It cannot create land plots or houses.
 */
(() => {
  if (window.WM45_VIEW) return;
  const $ = id => document.getElementById(id);
  const copy = value => JSON.parse(JSON.stringify(value));
  const prefix = WM29_ROOM_PREFIX;
  const id = () => `room_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`;
  const host = document.querySelector('.wm30-context-row');
  const top = document.querySelector('.wm30-title-row');
  if (!host || !top) throw Error('Room mode cần Map Builder gốc.');
  const css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = 'room-builder.css?v=13'; document.head.append(css);

  // The regular editor remains mounted. No overlay or replacement asset picker.
  const modeButton = document.createElement('button');
  modeButton.id = 'wmRoomOpen'; modeButton.className = 'btn wm-room-toggle';
  modeButton.type = 'button'; modeButton.textContent = '▦ Thiết lập Room';
  top.append(modeButton);
  const bar = document.createElement('div'); bar.className = 'wm-room-context';bar.id='wmRoomContext';bar.hidden = true;
  bar.innerHTML = `<span class="wm-room-caption">THIẾT LẬP ROOM</span>
    <select id="wmRoomList" aria-label="Chọn Room"></select>
    <button type="button" id="wmRoomNew">+ Room</button>
    <button type="button" id="wmRoomRename">Đổi tên</button>
    <button type="button" id="wmRoomDelete">Xóa</button>
    <button type="button" id="wmRoomSpawn" title="Chọn điểm nhân vật xuất hiện trên chính canvas map">⌖ Điểm vào</button>
    <button type="button" id="wmRoomGamePreview" class="wm-room-preview" title="Mô phỏng Main Character đi bộ trên sàn Room; luôn ban ngày, giữ bóng đổ">🎮 Mô phỏng Game</button>
    <button type="button" id="wmRoomSave" class="wm-room-save">💾 Lưu BE</button>
    <button type="button" id="wmRoomBack">← Map chính</button>
    <span id="wmRoomMessage" role="status"></span>`;
  host.insertBefore(bar, document.querySelector('.wm30-context-spacer'));
  let pickingSpawn = false;
  let gridBeforeRoom = true;
  const active = () => WM29.roomContext?.roomId || null;
  const tell = (message) => {const node=$('wmRoomMessage');if(node)node.textContent=message;};
  function refreshList() {
    const select = $('wmRoomList');const old=select.value;
    select.replaceChildren();
    for (const room of Object.values(WM29.rooms)) select.add(new Option(room.name,room.id));
    select.value=active() || (WM29.rooms[old] ? old : Object.keys(WM29.rooms)[0] || '');
  }
  function ui(roomMode) {
    document.body.classList.toggle('wm-room-mode',roomMode);
    bar.hidden=!roomMode;
    modeButton.classList.toggle('active',roomMode);
    modeButton.textContent=roomMode?'▤ Map chính':'▦ Thiết lập Room';
    $('wm30CurrentHouse').textContent=roomMode?'Không có ô đất':'Thiết lập nhà';
    $('wmRoomSpawn').classList.toggle('active',pickingSpawn);
    const preview = $('wmRoomGamePreview');
    preview.classList.toggle('active',Boolean(window.wm46Game?.active));
    preview.textContent=window.wm46Game?.active?'■ Thoát mô phỏng':'🎮 Mô phỏng Game';
    if(roomMode){setLibraryView('materials');if(['farm','public','gate'].includes(activeGroup))activeGroup='road';
      if(['313','314'].includes(selectedCode))selectTile('300');renderPalette();}
    else if(['floor','wall','gate'].includes(activeGroup)){activeGroup='road';selectTile('300');renderPalette();}
    refreshList();
    requestDraw();
  }
  function saveCurrentScene() {
    if (!wm29RoomActive()) return;
    wm29Snap(false);
    const ctx=WM29.roomContext, room=WM29.rooms[ctx.roomId];
    if(!room)return;
    room.editorLevel=WM29.activeLevel;
    room.sceneVersion=2;
    wm29PersistRoomScene();
  }
  function leave() {
    if (!wm29RoomActive()) return;
    if(window.wm46Game?.active)wm46Stop();
    if(!$('gameCharacterModal').hidden)$('gameCharacterModal').hidden=true;
    saveCurrentScene();
    const {mainId,mainLevel,virtualId}=WM29.roomContext;
    WM29.roomContext=null;
    delete WM29.maps[virtualId];
    WM29.activeId=mainId;
    WM29.activeLevel=mainLevel;
    // Restore the *same* map, house set and Deco selections as before switching.
    wm29SelectMap(mainId,false);
    if(WM29.activeLevel!==mainLevel)wm29ShowLevel(mainLevel);
    pickingSpawn=false;showGrid=gridBeforeRoom;$('gridBtn').classList.toggle('active',showGrid);ui(false);
    wm29LocalSave();
  }
  function enter(roomId) {
    const room=WM29.rooms[roomId];if(!room)return;
    if(wm29RoomActive()) {
      if(active()===roomId)return;
      leave();
    }
    wm29Snap(false);wm29CaptureHouse(false);
    const mainId=WM29.activeId,mainLevel=WM29.activeLevel;
    gridBeforeRoom=showGrid;
    const virtualId=prefix+roomId;
    const scene=copy(room.editorMap || wm29EmptyMap(virtualId,room.name));
    scene.id=virtualId;scene.name=room.name;scene.format='tnvq-map-v29';
    scene.schemaVersion=5;scene.tileSize=120;
    scene.levels ||= Object.fromEntries(WM29_LEVELS.map(lev=>[String(lev),wm29EmptyLayer()]));
    for(const lev of WM29_LEVELS)scene.levels[lev] ||=wm29EmptyLayer();
    scene.topology ||= [];
    WM29.maps[virtualId]=scene;
    WM29.roomContext={roomId,virtualId,mainId,mainLevel};
    WM29.activeId=virtualId;
    WM29.activeLevel=Number(room.editorLevel)||4;
    showGrid=false; // Room opens with a completely black empty area; grid is opt-in.
    $('gridBtn').classList.remove('active');
    // No construction lots or prebuilt Bank image. Keep the legacy data in a
    // recovery field, not as Room scene objects that would show broken PNGs.
    if(!room.editorMap && Array.isArray(room.objects) && room.objects.length){
      room.legacyObjects=copy(room.objects);room.objects=[];
      tell('Room cũ đã được sao lưu trong legacyObjects; hãy bố trí lại bằng Map Builder.');
    } else tell('Room đang chỉnh trên canvas Map Builder gốc');
    wm29ShowLevel(WM29.activeLevel,true);
    constructionObjects.clear();
    setTool('paint');ui(true);fitMap();
    wm29LocalSave();
  }
  function create() {
    const name=prompt('Tên Room mới (ví dụ: Nhà thờ, Ngân hàng):','Room mới');
    if(name===null)return;
    const cleaned=name.trim();
    if(!cleaned||cleaned.length>90){alert('Tên Room phải có từ 1 đến 90 ký tự.');return;}
    const roomId=id();
    WM29.rooms[roomId]={id:roomId,name:cleaned,width:1600,height:900,
      background:'#000000',spawn:{x:800,y:700},objects:[],sceneVersion:2,editorLevel:4};
    if(wm29RoomActive())leave();
    enter(roomId);tell('Room mới. Chọn Vật liệu để vẽ Road, chọn Asset → Deco để trang trí.');
  }
  function rename() {
    const room=WM29.rooms[active()];if(!room)return;
    const value=prompt('Tên Room:',room.name);if(value===null)return;
    const name=value.trim();if(!name||name.length>90){alert('Tên Room phải có 1–90 ký tự.');return;}
    room.name=name;
    if(wm29RoomActive()){$('mapName').value=name;WM29.maps[WM29.activeId].name=name;}
    refreshList();saveSoon();
  }
  function remove() {
    const roomId=active();if(!roomId)return;
    const references=Object.values(WM29.houses).flatMap(g=>Object.values(g.versions||{}))
      .flatMap(v=>v.buildings||[]).filter(b=>b.roomId===roomId);
    if(references.length){alert(`Room đang liên kết với ${references.length} công trình. Gỡ liên kết trước khi xóa.`);return;}
    if(!confirm(`Xóa Room "${WM29.rooms[roomId].name}" khỏi bản nháp?`))return;
    leave();delete WM29.rooms[roomId];wm29LocalSave();saveSoon();
    refreshList();tell('Đã xóa Room trong bản nháp. Lưu BE rồi phát hành.');
  }
  modeButton.addEventListener('click',async()=>{
    try {await window.wm45Ready;}catch(error){alert('Chưa tải được Map Builder: '+error.message);return;}
    if(wm29RoomActive()){leave();return;}
    refreshList();const existing=$('wmRoomList').value;
    if(existing)enter(existing);else create();
  });
  $('wmRoomList').addEventListener('change',e=>enter(e.target.value));
  $('wmRoomNew').onclick=create;
  $('wmRoomRename').onclick=rename;
  $('wmRoomDelete').onclick=remove;
  $('wmRoomBack').onclick=leave;
  $('wmRoomSave').onclick=async()=>{
    saveCurrentScene();
    const button=$('wmRoomSave');button.disabled=true;tell('Đang lưu Map + Room + Asset lên BE…');
    try{const saved=await wm29SaveWorld();
      tell(saved?'✓ Đã lưu vào bản nháp BE. Phát hành trong Admin.':'Chưa lưu được BE, hãy giữ 3 JSON dự phòng.');}
    catch(error){tell('Lỗi lưu: '+error.message);}finally{button.disabled=false;}
  };
  $('wmRoomGamePreview').onclick=()=>{
    if(!wm29RoomActive())return;
    pickingSpawn=false;ui(true);
    if(typeof wm46ShowCharacters==='function')wm46ShowCharacters();
    else tell('Không tìm thấy engine mô phỏng Game. Tải lại Map Builder.');
  };
  $('wmRoomSpawn').onclick=()=>{
    if(!wm29RoomActive()||window.wm46Game?.active)return;
    pickingSpawn=!pickingSpawn;ui(true);
    if(pickingSpawn)tell('Click một vị trí trên canvas để đặt điểm vào Room.');
  };
  // Capture only when picking spawn. All normal clicks go to the original Map Builder handlers.
  $('mapCanvas').addEventListener('pointerdown',event=>{
    if(!wm29RoomActive()||!pickingSpawn||event.button!==0)return;
    event.preventDefault();event.stopImmediatePropagation();
    const p=position(event),room=WM29.rooms[active()];
    room.spawn={x:Math.max(0,Math.min(room.width,Math.round(cam.x+(p.x-vw/2)/zoom+room.width/2))),
      y:Math.max(0,Math.min(room.height,Math.round(cam.y+(p.y-vh/2)/zoom+room.height/2)))};
    pickingSpawn=false;wm29LocalSave();saveSoon();ui(true);
    tell(`Điểm vào: ${room.spawn.x}, ${room.spawn.y} · Lưu BE để áp dụng`);
  },true);
  // The original drawing engine is used; simply overlay the spawn marker.
  const originalDraw=draw;
  draw=function(...args){
    originalDraw(...args);
    if(!wm29RoomActive()||window.wm46Game?.active)return;
    const room=WM29.rooms[active()];if(!room)return;
    const p=toScreen(room.spawn.x-room.width/2,room.spawn.y-room.height/2);
    ctx.save();ctx.strokeStyle='#fcbe4a';ctx.fillStyle='#142538';ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(p.x,p.y,10,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.fillText('Vào',p.x+14,p.y+5);ctx.restore();
  };
  // No land lots in Room, even if an old keyboard shortcut remains active.
  document.addEventListener('keydown',event=>{
    if(!wm29RoomActive())return;
    if(event.key==='Escape'&&pickingSpawn){pickingSpawn=false;ui(true);tell('Hủy đặt điểm vào.');}
  },true);
  Promise.resolve(window.wm45Ready).then(()=>{
    refreshList();
    if(new URLSearchParams(location.search).get('room')==='1'){
      const roomId=new URLSearchParams(location.search).get('roomId');
      if(WM29.rooms[roomId])enter(roomId);
      else if(Object.keys(WM29.rooms).length)enter(Object.keys(WM29.rooms)[0]);
      else create();
    }
  }).catch(()=>{});
  window.wmRoomBuilder={open:enter,close:leave,create,refresh:refreshList,rooms:()=>WM29.rooms};
})();
