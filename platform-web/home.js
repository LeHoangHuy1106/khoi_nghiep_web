'use strict';
const byId = (id) => document.getElementById(id);
let signingUp = false;

// Authentication must use the API routes and return structured errors. Never
// blindly call response.json(): a Netlify/Railway proxy error can have no body.
async function request(endpoint, method = 'GET', body) {
 const path = '/api/auth/' + endpoint;
 let response;
 try {
  response = await fetch(path, {
   method,
   credentials: 'same-origin',
   cache: 'no-store',
   headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
   body: body ? JSON.stringify(body) : undefined,
  });
 } catch (_cause) {
  throw Object.assign(Error('Không thể kết nối API qua Netlify. Kiểm tra trạng thái Railway và Netlify Edge Functions.'),
   { code: 'API_NETWORK_ERROR', path });
 }
 if (response.status === 204) return null;
 let raw;
 try { raw = await response.text(); }
 catch {
  throw Object.assign(Error(`Không đọc được phản hồi ${path} (HTTP ${response.status}).`),
   { status: response.status, code: 'API_RESPONSE_UNREADABLE' });
 }
 let data = null;
 if (raw.trim()) {
  try { data = JSON.parse(raw); }
  catch {
   throw Object.assign(Error(`Phản hồi ${path} không phải JSON hợp lệ (HTTP ${response.status}). Kiểm tra proxy Netlify.`),
    { status: response.status, code: 'API_INVALID_JSON' });
  }
 }
 if (!response.ok) {
  const message = data && typeof data.error === 'string' ? data.error
   : `API ${path} trả HTTP ${response.status}${raw.trim() ? ' với nội dung không nhận dạng được' : ' nhưng không có nội dung'}.`;
  throw Object.assign(Error(message), { status: response.status, code: data?.code || 'API_HTTP_ERROR' });
 }
 if (!data || typeof data !== 'object') {
  throw Object.assign(Error(`API ${path} trả HTTP ${response.status} nhưng không có JSON. Kiểm tra /api/__bridge-health và Edge Functions.`),
   { status: response.status, code: 'API_EMPTY_RESPONSE' });
 }
 return data;
}
function status(message = '', error = false) {
 byId('status').textContent = message;
 byId('status').classList.toggle('error', error);
}
function toggle(user) {
 byId('auth').hidden = Boolean(user);
 byId('account').hidden = !user;
 byId('title').textContent = user ? 'Chào ' + user.username : signingUp ? 'Tạo tài khoản' : 'Đăng nhập';
 document.querySelectorAll('[data-admin]').forEach((node) => { node.hidden = user?.role !== 'admin'; });
}
async function perform(button, action) {
 button.disabled = true;
 status();
 try { await action(); } catch (cause) { status(cause?.message || 'Đã có lỗi không xác định.', true); }
 finally { button.disabled = false; }
}

byId('toggle').onclick = () => {
 signingUp = !signingUp;
 byId('submit').textContent = signingUp ? 'Đăng ký' : 'Đăng nhập';
 byId('toggle').textContent = signingUp ? 'Tôi đã có tài khoản' : 'Tạo tài khoản mới';
 byId('auth').elements.password.autocomplete = signingUp ? 'new-password' : 'current-password';
 byId('auth').elements.password.minLength = signingUp ? 10 : 8;
 status();
 toggle();
};
byId('auth').onsubmit = (event) => {
 event.preventDefault();
 perform(byId('submit'), async () => {
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  const result = await request(signingUp ? 'register' : 'login', 'POST', data);
  if (!result?.user) throw Error('Đăng nhập thành công nhưng máy chủ không trả thông tin tài khoản.');
  form.elements.password.value = '';
  toggle(result.user);
  location.assign('/game');
 });
};
byId('logout').onclick = () => perform(byId('logout'), async () => { await request('logout', 'POST'); toggle(); });
request('me').then(toggle).catch((error) => { if (error.status !== 401) status(error.message, true); });
