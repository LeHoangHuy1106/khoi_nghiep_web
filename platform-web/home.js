'use strict';
const byId = (id) => document.getElementById(id);
let signingUp = false;

async function request(endpoint, method = 'GET', body) {
 const response = await fetch('/api/' + endpoint, {
  method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined
 });
 if (response.status === 204) return null;
 const data = await response.json();
 if (!response.ok) throw Object.assign(Error(data.error), { status: response.status });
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
 try { await action(); } catch (cause) { status(cause.message, true); }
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
  const data = Object.fromEntries(new FormData(event.target));
  const { user } = await request(signingUp ? 'register' : 'login', 'POST', data);
  event.target.elements.password.value = '';
  toggle(user);
  const next = new URLSearchParams(location.search).get('next');
  location.assign('/game');
 });
};
byId('logout').onclick = () => perform(byId('logout'), async () => { await request('logout', 'POST'); toggle(); });
request('me').then(toggle).catch((error) => { if (error.status !== 401) status(error.message, true); });
