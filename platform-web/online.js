'use strict';
/* One request queue; the server is the only owner of economic state and time. */
(() => {
 if (!window.KN_ONLINE_GAME) return;
 const INTERVAL = 15000;
 const listeners = new Set();
 let state = null, tail = Promise.resolve(), timer = null, paused = document.hidden;
 let expired = false, pendingAction = null, backHandler = null, status = 'loading', detail = '';
 let statusNode = null, mounted = false, elapsedReference = 0, serverReference = 0;
 let retryCount = 0, mapReloadScheduled = false;
 let resolveInitialState;
 const initialState = new Promise(resolve => {resolveInitialState = resolve;});
 const monotonicNow = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
 const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
 const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
 const allowedParentOrigins = new Set([location.origin]);
 for (const origin of Array.isArray(window.KN_PARENT_ORIGINS) ? window.KN_PARENT_ORIGINS : []) {
  try {if (typeof origin === 'string' && /^https?:$/.test(new URL(origin).protocol) && new URL(origin).origin === origin) allowedParentOrigins.add(origin);} catch {}
 }
 let trustedParentOrigin = null;
 if (window.parent !== window && document.referrer) {
  try {const origin = new URL(document.referrer).origin; if (allowedParentOrigins.has(origin)) trustedParentOrigin = origin;} catch {}
 }

 function post(type, payload = {}) {
  const message = {source: 'khoi-nghiep-game', version: 1, type, payload};
  if (window.ReactNativeWebView?.postMessage) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  else if (window.parent !== window && trustedParentOrigin) {
   try { window.parent.postMessage(message, trustedParentOrigin); } catch {}
  }
 }
 function postReady() {post('ready', {revision:state?.revision, clock:state?.clock, summary:state?.summary});}

 function paintStatus() {
  if (!document.body) return;
  if (!statusNode) {
   statusNode = document.createElement('aside');
   statusNode.className = 'kn-online-status';
   statusNode.setAttribute('role', 'status');
   const text = document.createElement('span'); text.dataset.onlineStatusText = '';
   const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Thử lại';
   retry.onclick = () => api.retry().catch(() => {});
   statusNode.append(text, retry); document.body.append(statusNode);
  }
  statusNode.dataset.status = status;
  const labels = {loading:'Đang tải tiến trình từ máy chủ…', syncing:'Đang cập nhật dữ liệu…', ready:'Đã đồng bộ', catchingUp:'Máy chủ đang tính các phase đã trôi qua…', mapPending:'Map mới thay đổi cấu trúc ô đất; admin cần chuyển đổi tiến trình trước khi áp dụng.', offline:'Chưa kết nối được máy chủ.', uncertain:'Đang xác nhận thao tác với máy chủ.', expired:'Phiên đăng nhập đã hết hạn.', error:'Không tải được tiến trình.'};
  statusNode.querySelector('[data-online-status-text]').textContent = detail || labels[status] || status;
  statusNode.querySelector('button').hidden = !['offline','uncertain','error'].includes(status);
  statusNode.hidden = status === 'ready' || status === 'syncing';
 }

 function setStatus(next, message = '') {
  status = next; detail = message; paintStatus();
  document.documentElement.dataset.knOnlineStatus = next;
  post('data-status', {status: next, message, revision: state?.revision ?? null, pendingPhases: state?.clock?.pendingPhases ?? 0});
 }

 function validState(value) {
  return isRecord(value) && isRecord(value.checkpoint) && value.checkpoint.format === 'kn-game-checkpoint-v1'
   && Number.isSafeInteger(value.revision) && value.revision >= 0 && isRecord(value.clock)
   && Number.isSafeInteger(value.clock.processedPhases) && value.clock.processedPhases >= 0
   && Number(value.clock.phaseIntervalMs) === INTERVAL && Number.isFinite(Date.parse(value.clock.serverTime));
 }

 function accept(value, reason) {
  if (!validState(value)) throw new Error('Máy chủ trả tiến trình chưa đúng định dạng.');
  if (state && value.revision < state.revision) return state;
  state = value;
  resolveInitialState(value);
  serverReference = Date.parse(value.clock.serverTime); elapsedReference = monotonicNow();
  setStatus(value.catchingUp || value.clock.pendingPhases > 0 ? 'catchingUp' :
    value.mapUpdateBlocked ? 'mapPending' : 'ready');
  for (const listener of listeners) listener(value, reason);
  if (mounted) post('state-updated', {revision: value.revision, summary: value.summary, clock: value.clock});
  // Map JSON is read when the renderer boots. A published compatible map must
  // reload the document, otherwise the Canvas keeps the old in-memory tiles.
  // Do not interrupt a paid action or phase catch-up in progress.
  if (!mapReloadScheduled && !pendingAction && reason !== 'action' &&
      !value.catchingUp && !value.clock.pendingPhases && !value.mapUpdateBlocked &&
      typeof value.mapWorld === 'string' && typeof window.KN_RENDER_MAP_WORLD === 'string' &&
      value.mapWorld !== window.KN_RENDER_MAP_WORLD && typeof location.reload === 'function') {
    mapReloadScheduled = true;
    setStatus('syncing', 'Đang nạp bản đồ mới đã phát hành…');
    stopTimer();
    setTimeout(() => location.replace('/game'), 200);
  }
  return value;
 }

 function stopTimer() { if (timer !== null) clearTimeout(timer); timer = null; }
 function schedule(delay = INTERVAL) {
  stopTimer();
  if (paused || document.hidden || expired || pendingAction || mapReloadScheduled) return;
  timer = setTimeout(() => {timer = null; api.sync().catch(() => {});}, delay);
 }

 function enqueue(task) {
  stopTimer();
  const next = tail.then(task, task);
  tail = next.catch(() => {});
  return next;
 }

 async function request(path, body) {
  if (expired) throw Object.assign(new Error('Phiên đăng nhập đã hết hạn.'), {status:401});
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  let response;
  try {
   response = await window.KNApi.fetch(path, {method:body === undefined ? 'GET' : 'POST', cache:'no-store', signal:controller.signal,
    headers:{Accept:'application/json', ...(body === undefined ? {} : {'Content-Type':'application/json'})},
    ...(body === undefined ? {} : {body:JSON.stringify(body)})});
  } catch { throw Object.assign(new Error('Chưa kết nối được máy chủ. Tiến trình trên máy chủ được giữ nguyên.'), {network:true}); }
  finally { clearTimeout(timeout); }
  const value = await response.json().catch(() => null);
  if (response.status === 401) {
   window.KNApi.clearSession();
   expired = true; stopTimer(); setStatus('expired'); post('session-expired');
  }
  if (!response.ok) {
   const error = Object.assign(new Error(typeof value?.error === 'string' ? value.error : `Máy chủ trả lỗi ${response.status}.`), {status:response.status, code:value?.code, details:value?.details});
   throw error;
  }
  return value;
 }

 async function readState(reason = 'poll') {
  if (expired) throw Object.assign(new Error('Phiên đăng nhập đã hết hạn.'), {status:401});
  if (pendingAction) throw new Error('Cần xác nhận xong thao tác đang chờ trước khi tải tiếp.');
  if (!state) setStatus('loading');
  else if (status !== 'catchingUp') setStatus('syncing');
  try {
   const value = accept(await request('/api/game/state'), reason);
   retryCount = 0;
   schedule(value.catchingUp || value.clock.pendingPhases > 0 ? 250 : INTERVAL);
   return value;
  } catch (error) {
   if (!expired) {setStatus(error.network ? 'offline' : 'error', error.message); schedule(INTERVAL);}
   throw error;
  }
 }

 function id() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const bytes = new Uint8Array(16); window.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('');
 }

 async function sendAction(command) {
  setStatus('syncing');
  try {
   const value = accept(await request('/api/game/actions', command), 'action');
   if (value.action?.pending) {
    // The server has not applied the action. Catch up through data calls first.
    pendingAction = null;
    schedule(250);
    return {ok:false, pending:true, reason:value.action.reason || 'Máy chủ đang cập nhật. Đợi hoàn tất rồi xác nhận thao tác lại.'};
   }
   pendingAction = null; retryCount = 0; schedule(INTERVAL);
   return value.action || {ok:false, reason:'Máy chủ chưa xác nhận kết quả thao tác.'};
  } catch (error) {
   if (error.network || error.status >= 500) {
    pendingAction = command;
    setStatus('uncertain', 'Chưa xác nhận được kết quả. Đang hỏi lại cùng mã thao tác để tránh ghi trùng.');
    if (++retryCount <= 2 && !paused && !document.hidden) {await wait(1000); return sendAction(command);}
    setStatus('uncertain', 'Chưa xác nhận được thao tác. Bấm Thử lại; tiến trình chưa được sửa trên thiết bị.');
   } else {
    pendingAction = null; retryCount = 0;
    if (error.status === 409) {
     // A stale quote must be reviewed; never turn it into a new paid action automatically.
     try {await readState('conflict');} catch {}
    } else if (!expired) {setStatus('error', error.message); schedule(INTERVAL);}
   }
   throw error;
  }
 }

 const api = {
  get state() {return state;},
  get status() {return status;},
  get busy() {return Boolean(pendingAction) || ['loading','syncing','catchingUp','expired'].includes(status);},
  get ready() {return Boolean(state) && !state.catchingUp && !state.clock.pendingPhases && !expired && !pendingAction;},
  serverNow() {return serverReference ? serverReference + Math.max(0, monotonicNow() - elapsedReference) : 0;},
  subscribe(listener) {listeners.add(listener); return () => listeners.delete(listener);},
  sync() {return enqueue(() => readState('poll'));},
  action(type, args = []) {
   if (typeof type !== 'string' || !Array.isArray(args)) return Promise.reject(new Error('Thao tác không hợp lệ.'));
   return enqueue(async () => {
    if (pendingAction) throw new Error('Thao tác trước chưa được máy chủ xác nhận. Bấm Thử lại trước khi thực hiện tiếp.');
    if (!api.ready) throw new Error('Đợi dữ liệu máy chủ cập nhật xong rồi thực hiện thao tác.');
    const command = {requestId:id(), expectedRevision:state.revision, type, args};
    pendingAction = command; retryCount = 0;
    return sendAction(command);
   });
  },
  retry() {return enqueue(() => pendingAction ? (retryCount=0, sendAction(pendingAction)) : readState('retry'));},
  pause() {paused = true; stopTimer(); post('paused');},
  resume() {
   paused = false;
   if (expired) {post('session-expired'); return Promise.reject(Object.assign(new Error('Phiên đăng nhập đã hết hạn.'), {status:401}));}
   if (mounted) postReady();
   return api.retry();
  },
  setBackHandler(handler) {backHandler = typeof handler === 'function' ? handler : null;},
  markReady() {mounted = true; postReady();},
 };
 window.KNOnlineGame = api;

 function message(event) {
  const embedded = window.parent !== window;
  const fromParent = embedded && event.source === window.parent;
  if (fromParent) {
   if (!allowedParentOrigins.has(event.origin)) return;
  } else {
   if (event.source && event.source !== window) return;
   if (event.origin && event.origin !== 'null' && event.origin !== location.origin) return;
   if (embedded && event.source !== window && !window.ReactNativeWebView?.postMessage) return;
  }
  let value = event.data;
  if (typeof value === 'string') {if (value.length > 4096) return; try {value=JSON.parse(value);} catch {return;}}
  if (!isRecord(value) || value.source !== 'khoi-nghiep-app' || value.version !== 1) return;
  if (!['hello','pause','resume','refresh','back'].includes(value.type)) return;
  // A one-use launch redirects with no-referrer. Learn the parent's exact origin
  // only from this versioned, allowlisted handshake, never from a query string.
  if (fromParent) trustedParentOrigin = event.origin;
  if (value.type === 'hello') {
   if (expired) post('session-expired');
   else if (mounted) postReady();
   else post('data-status', {status, message:detail, revision:state?.revision ?? null, pendingPhases:state?.clock?.pendingPhases ?? 0});
  }
  else if (value.type === 'pause') api.pause();
  else if (value.type === 'resume' || value.type === 'refresh') api.resume().catch(() => {});
  else if (value.type === 'back') post('back-result', {requestId:value.requestId, handled:backHandler ? Boolean(backHandler()) : false});
 }
 window.addEventListener('message', message);
 document.addEventListener('message', message);
 document.addEventListener('visibilitychange', () => document.hidden ? api.pause() : api.resume().catch(() => {}));
 window.addEventListener('online', () => {if (!paused) api.retry().catch(() => {});});
 window.addEventListener('pagehide', () => api.pause());
 document.addEventListener('DOMContentLoaded', paintStatus, {once:true});
 // Keep the game loader waiting through a temporary first-load connection error.
 // The retry button or a later poll resolves this same promise on the first valid state.
 window.wmCloudProgressReady = initialState;
 api.sync().catch(() => {});
})();
