'use strict';
/* Direct browser -> Railway API. No Netlify API proxy and no third-party cookies.
 * Session-scoped bearer token. Never attach it to Cloudflare/asset URLs.
 */
(() => {
  const API_ORIGIN = 'https://khoinghiep-server-production-c075f89e.up.railway.app';
  const SESSION_KEY = 'kn_direct_railway_session_v1';
  const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
  const VALID_PATH = /^\/api\/|^\/Data\/[^/]+\.json$|^\/asset_manifest\.js$|^\/view\/economy-v64\/config\.js$|^\/health\/live$/;
  const nativeFetch = window.fetch.bind(window);

  function clearSession() {
    try { sessionStorage.removeItem(SESSION_KEY); sessionStorage.removeItem('kn_view_world'); sessionStorage.removeItem('kn_road_cdn_index_v1'); } catch {}
    document.cookie = 'kn_asset_release=; Path=/; Max-Age=0; SameSite=Lax; Secure';
  }
  function readSession() {
    let value;
    try { value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
    if (!value || !TOKEN_FORMAT.test(value.token || '') ||
        !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now()) {
      if (value) clearSession();
      return null;
    }
    return value;
  }
  function setSession(secret, expiresAt) {
    const expires = Date.parse(expiresAt);
    if (!TOKEN_FORMAT.test(secret || '') || !Number.isFinite(expires) || expires <= Date.now()) {
      throw new Error('Railway did not return a valid web bearer session. Deploy the backend patch first.');
    }
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: secret, expiresAt: expires })); }
    catch { throw new Error('Browser session storage is disabled. Enable storage to sign in.'); }
  }
  function apiURL(input) {
    if (typeof input !== 'string' && !(input instanceof URL)) throw new TypeError('API path must be a URL or string');
    const parsed = new URL(String(input), window.location.origin);
    if (parsed.origin !== window.location.origin && parsed.origin !== API_ORIGIN) {
      throw new Error('Refusing to send credentials to an untrusted API host.');
    }
    if (!VALID_PATH.test(parsed.pathname)) throw new Error('Not a permitted Railway API path: ' + parsed.pathname);
    return new URL(parsed.pathname + parsed.search, API_ORIGIN);
  }
  async function apiFetch(input, init = {}) {
    const url = apiURL(input);
    const headers = new Headers(init.headers || {});
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    const session = readSession();
    if (session) headers.set('Authorization', 'Bearer ' + session.token);
    else headers.delete('Authorization');
    const response = await nativeFetch(url.href, {
      ...init, headers, credentials: 'omit', mode: 'cors', cache: 'no-store', redirect: 'error',
    });
    if (response.status === 401 && !/\/api\/(?:auth\/)?(?:login|register)$/.test(url.pathname)) clearSession();
    return response;
  }
  async function json(path, init = {}) {
    const response = await apiFetch(path, init);
    if (response.status === 204) return null;
    const raw = await response.text();
    let data = null;
    try { if (raw.trim()) data = JSON.parse(raw); }
    catch { throw Object.assign(new Error('Railway returned non-JSON (HTTP ' + response.status + ').'), { status: response.status }); }
    if (!response.ok) {
      throw Object.assign(new Error(data?.error || 'Railway API error HTTP ' + response.status),
        { status: response.status, code: data?.code });
    }
    if (!data || typeof data !== 'object') throw new Error('Railway API returned an empty JSON response.');
    return data;
  }
  function parseAssetManifestScript(source) {
    // The existing Railway route emits a single JSON assignment, not arbitrary JS.
    if (typeof source !== 'string' || source.length > 5_000_000 ||
        !/^\s*window\.__ASSET_MANIFEST__\s*=\s*/.test(source)) {
      throw new Error('Railway returned an invalid asset registry.');
    }
    const jsonText = source.replace(/^\s*window\.__ASSET_MANIFEST__\s*=\s*/, '').replace(/;\s*$/, '');
    let registry;
    try { registry = JSON.parse(jsonText); } catch { throw new Error('Railway asset registry is not JSON.'); }
    if (!registry || typeof registry !== 'object' || !registry.vehicles || !registry.decoGroups) {
      throw new Error('Railway asset registry is incomplete.');
    }
    return registry;
  }
  async function downloadExport() {
    const response = await apiFetch('/api/game/export');
    if (!response.ok) {
      let data = null;
      try { data = await response.json(); } catch {}
      throw new Error(data?.error || 'Cannot export game state (HTTP ' + response.status + ').');
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = 'khoi-nghiep-online-gameplay.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally { setTimeout(() => URL.revokeObjectURL(objectUrl), 1000); }
  }
  window.KNApi = Object.freeze({ origin: API_ORIGIN, fetch: apiFetch, json,
    setSession, clearSession, hasSession: () => Boolean(readSession()), downloadExport, parseAssetManifestScript });
})();
