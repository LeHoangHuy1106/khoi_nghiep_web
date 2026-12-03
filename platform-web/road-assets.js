'use strict';
/* Road tile URLs from the authenticated Railway R2 release manifest.
 * Canvas only loads immutable same-origin /cdn/objects URLs on Netlify.
 * Neither bearer tokens nor cross-site cookies are used for images.
 */
(function (root) {
  const STORAGE = 'kn_road_cdn_index_v1';
  const ROAD_PATH = /^Asset\/Sprites\/Roads\/Level_([1-5])\/([0-4][0-9]{2})\.png$/;
  const HASH = /^[a-f0-9]{64}$/;
  const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10];
  const SAMPLE = 'Asset/Sprites/Roads/Level_4/300.png';
  let current = null;

  function roadPath(path) {
    if (typeof path !== 'string') return null;
    const clean = path.replace(/^\/+/, '').split(/[?#]/, 1)[0];
    const match = ROAD_PATH.exec(clean);
    if (!match || Number(match[2][0]) !== Number(match[1]) - 1) return null;
    return clean;
  }
  function validate(doc) {
    if (!doc || doc.mode !== 'cdn' || !HASH.test(doc.version || '') ||
        !doc.files || typeof doc.files !== 'object' || Array.isArray(doc.files)) return null;
    const files = Object.create(null);
    for (const [path, key] of Object.entries(doc.files)) {
      if (!roadPath(path) || typeof key !== 'string') continue;
      const match = /^objects\/([a-f0-9]{64})\/(Asset\/Sprites\/Roads\/Level_[1-5]\/[0-4][0-9]{2}\.png)$/.exec(key);
      if (match && roadPath(match[2]) === path) files[path] = key;
    }
    return { mode: 'cdn', version: doc.version, files };
  }
  function build(catalog) {
    if (!catalog || catalog.mode !== 'cdn' || !HASH.test(catalog.version || ''))
      throw new Error('Railway chưa trả phiên bản phát hành Cloudflare R2 hợp lệ.');
    const files = Object.create(null);
    for (const [logical, entry] of Object.entries(catalog.files || {})) {
      if (!roadPath(logical) || !entry || !HASH.test(entry.sha256 || '')) continue;
      if (entry.key !== `objects/${entry.sha256}/${logical}`) continue;
      files[logical] = entry.key;
    }
    const doc = validate({ mode: 'cdn', version: catalog.version, files });
    if (!doc || !doc.files[SAMPLE]) {
      throw new Error(`Bản phát hành R2 ${catalog.version.slice(0, 12)} không có ${SAMPLE}. Hãy kiểm tra/publish lại Cloudflare Asset; không phải lỗi giao diện map.`);
    }
    return doc;
  }
  function persist(doc) {
    if (!doc) { clear(); return; }
    const valid = validate(doc);
    if (!valid) throw new Error('Invalid Cloudflare road index');
    try { root.sessionStorage.setItem(STORAGE, JSON.stringify(valid)); }
    catch { throw new Error('Không lưu được danh sách sprite trong phiên trình duyệt.'); }
    current = valid;
  }
  function clear() {
    current = null;
    try { root.sessionStorage.removeItem(STORAGE); } catch {}
  }
  function load() {
    try { return validate(JSON.parse(root.sessionStorage.getItem(STORAGE) || 'null')); }
    catch { return null; }
  }
  current = load();
  function resolve(path) {
    const logical = roadPath(path);
    if (!logical) return null;
    const key = current?.files[logical];
    return key ? '/cdn/' + key.split('/').map(encodeURIComponent).join('/') : null;
  }
  async function probe(fetcher = root.fetch?.bind(root)) {
    const url = resolve(SAMPLE);
    if (!url) throw new Error(`Thiếu ${SAMPLE} trong bản phát hành Cloudflare đang chọn.`);
    if (typeof fetcher !== 'function') throw new Error('Không có Fetch API để kiểm tra sprite Cloudflare.');
    let response;
    try { response = await fetcher(url, { method: 'GET', credentials: 'same-origin', redirect: 'error' }); }
    catch { throw new Error('Không kết nối được Netlify /cdn/objects tới Railway/Cloudflare. Kiểm tra Asset Edge Function.'); }
    if (!response.ok) {
      throw new Error(`Sprite đường Cloudflare trả HTTP ${response.status} tại Netlify ${url}. Kiểm tra Asset Edge Function, Railway /health/assets và KN_ASSET_RELEASE.`);
    }
    const type = (response.headers.get('content-type') || '').toLowerCase();
    if (!type.startsWith('image/png') && type !== 'application/octet-stream') {
      throw new Error(`URL Cloudflare trả ${type || 'Content-Type rỗng'} thay vì PNG (${url}). Kiểm tra rewrite/Asset proxy trên Netlify.`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < PNG_MAGIC.length || !PNG_MAGIC.every((b, i) => bytes[i] === b))
      throw new Error(`Cloudflare trả dữ liệu không phải PNG cho ${SAMPLE} (${url}).`);
    return { ok: true, path: SAMPLE, url, bytes: bytes.length };
  }
  root.KNRoadAssets = Object.freeze({ build, persist, resolve, clear, probe, sample: SAMPLE });
})(window);
