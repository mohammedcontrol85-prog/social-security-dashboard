// طبقة الربط ويا Google: تسجيل الدخول، ملف البيانات بالدرايف، رفع الملفات، والشيت.
// توفر نفس الواجهة اللي تستخدمها الصفحة: claude.use('db' | 'assets' | 'mcp').
(() => {
  const C = window.APP_CONFIG;
  const SCOPES = 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/spreadsheets';
  const API = 'https://www.googleapis.com';
  let token = null, tokenClient = null, pendingToken = null;
  let resolveReady; const ready = new Promise(r => { resolveReady = r; });

  // ---------- تسجيل الدخول ----------
  function requestToken(prompt) {
    if (pendingToken) return pendingToken;
    pendingToken = new Promise((ok, fail) => {
      tokenClient.callback = r => { pendingToken = null; if (r.error) return fail(r); token = r.access_token; ok(token); };
      tokenClient.error_callback = e => { pendingToken = null; fail(e); };
      tokenClient.requestAccessToken({ prompt });
    });
    return pendingToken;
  }
  async function gfetch(url, opts = {}, retry = true) {
    if (!token) await requestToken('');
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
    if (res.status === 401 && retry) { token = null; await requestToken(''); return gfetch(url, opts, false); }
    if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error('Google ' + res.status + ': ' + t.slice(0, 200)); }
    return res;
  }
  const gjson = async (u, o) => (await gfetch(u, o)).json();

  // ---------- الدرايف ----------
  const q = s => encodeURIComponent(s);
  async function findChild(parent, name, mime) {
    let qs = `'${parent}' in parents and name = '${name.replace(/'/g, "\\'")}' and trashed = false`;
    if (mime) qs += ` and mimeType = '${mime}'`;
    const r = await gjson(`${API}/drive/v3/files?q=${q(qs)}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`);
    return r.files && r.files[0] ? r.files[0].id : null;
  }
  async function createFolder(name, parent) {
    const r = await gjson(`${API}/drive/v3/files?fields=id&supportsAllDrives=true`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] })
    });
    return r.id;
  }
  async function uploadFile(blob, name, parent, type) {
    const meta = { name, parents: [parent] };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    form.append('file', blob, name);
    const r = await gjson(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id,size,mimeType&supportsAllDrives=true`, { method: 'POST', body: form });
    return { id: r.id, sizeBytes: Number(r.size) || blob.size, contentType: r.mimeType || type || blob.type };
  }
  async function moveFile(id, newParent, newName) {
    const f = await gjson(`${API}/drive/v3/files/${id}?fields=parents&supportsAllDrives=true`);
    const rm = (f.parents || []).join(',');
    await gjson(`${API}/drive/v3/files/${id}?addParents=${newParent}&removeParents=${rm}&fields=id&supportsAllDrives=true`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(newName ? { name: newName } : {})
    });
    return id;
  }
  const blobCache = new Map();
  function driveBlob(id) {
    if (!blobCache.has(id)) blobCache.set(id, gfetch(`${API}/drive/v3/files/${id}?alt=media&supportsAllDrives=true`).then(r => r.blob()));
    return blobCache.get(id);
  }

  // ---------- قاعدة البيانات: ملف JSON واحد بالدرايف ----------
  // الشكل: { "data/hr/employees": {id: {...}}, "data/hr/docs": {...}, ... }
  let dataFileId = null, state = {}, writeChain = Promise.resolve();
  const listeners = new Map(); // collection -> Set(cb)
  async function loadData() {
    dataFileId = await findChild(C.ROOT_FOLDER_ID, C.DATA_FILE_NAME);
    if (dataFileId) {
      const r = await gfetch(`${API}/drive/v3/files/${dataFileId}?alt=media&supportsAllDrives=true`);
      state = await r.json();
    } else state = {};
  }
  function save() {
    const body = JSON.stringify(state, null, 1);
    writeChain = writeChain.then(async () => {
      if (!dataFileId) {
        const r = await uploadFile(new Blob([body], { type: 'application/json' }), C.DATA_FILE_NAME, C.ROOT_FOLDER_ID, 'application/json');
        dataFileId = r.id;
      } else {
        await gfetch(`${API}/upload/drive/v3/files/${dataFileId}?uploadType=media&supportsAllDrives=true`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body
        });
      }
    });
    return writeChain;
  }
  const split = p => { const i = p.lastIndexOf('/'); return [p.slice(0, i), p.slice(i + 1)]; };
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const snapOf = (id, v) => ({ id, exists: v !== undefined, data: () => clone(v) });
  function notify(col) {
    const set = listeners.get(col); if (!set) return;
    const rows = state[col] || {};
    const s = { docs: Object.keys(rows).map(id => snapOf(id, rows[id])), metadata: { fromCache: false } };
    set.forEach(cb => { try { cb(s); } catch (e) { console.error(e); } });
  }
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
  const db = {
    doc(path) {
      const [col, id] = split(path);
      return {
        id,
        async get() { return snapOf(id, (state[col] || {})[id]); },
        async set(v) { (state[col] ||= {})[id] = clone(v); notify(col); await save(); },
        async update(v) {
          const cur = (state[col] || {})[id]; if (cur === undefined) throw new Error('not-found');
          for (const [k, x] of Object.entries(v)) { if (x && x.__delete__) delete cur[k]; else cur[k] = clone(x); }
          notify(col); await save();
        },
        async delete() { if (state[col]) delete state[col][id]; notify(col); await save(); }
      };
    },
    collection(col) {
      return {
        onSnapshot(cb) {
          if (!listeners.has(col)) listeners.set(col, new Set());
          listeners.get(col).add(cb);
          setTimeout(() => notify(col));
          return () => listeners.get(col).delete(cb);
        },
        async get() { const rows = state[col] || {}; return { docs: Object.keys(rows).map(id => snapOf(id, rows[id])) }; },
        async add(v) { const id = newId(); (state[col] ||= {})[id] = clone(v); notify(col); await save(); return { id }; }
      };
    }
  };

  // ---------- المرفقات ----------
  let uploadsFolder = null;
  const assets = {
    async upload(blob) {
      uploadsFolder ||= (await findChild(C.ROOT_FOLDER_ID, C.UPLOADS_FOLDER_NAME, 'application/vnd.google-apps.folder')) || (await createFolder(C.UPLOADS_FOLDER_NAME, C.ROOT_FOLDER_ID));
      const r = await uploadFile(blob, blob.name || ('file-' + Date.now()), uploadsFolder, blob.type);
      return { ...r, url: '/_blob/' + r.id };
    },
    async delete(id) {
      await gfetch(`${API}/drive/v3/files/${id}?supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    },
    async list() { return { assets: [], usage: {} }; }
  };

  // ---------- أدوات Drive و Sheets ----------
  const mcp = {
    async listTools() { return { fileArgs: true }; },
    async callTool(server, tool, a) {
      if (server === 'Google Sheets' && tool === 'update_values') {
        await gjson(`${API}/v4/spreadsheets/${a.spreadsheetId}/values/${q(a.range)}?valueInputOption=RAW`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ range: a.range, values: a.values })
        });
        return { payload: {} };
      }
      if (server === 'Google Drive' && tool === 'create_file') {
        if (a.contentMimeType === 'application/vnd.google-apps.folder') return { payload: { id: await createFolder(a.title, a.parentId) } };
        const f = a.base64Content && a.base64Content.$file;
        const blob = f ? f.data : await (await fetch('data:' + a.contentMimeType + ';base64,' + a.base64Content)).blob();
        const r = await uploadFile(blob, a.title, a.parentId, a.contentMimeType);
        return { payload: { id: r.id } };
      }
      throw new Error('أداة غير مدعومة: ' + server + ' / ' + tool);
    },
    // الملف موجود أصلاً بالدرايف: ننقله لفولدر الموظف بدل ما نرفعه مرة ثانية
    moveToFolder: moveFile
  };

  // الصفحة تطلب '/_blob/<id>': نجيبه من الدرايف بالتوكن
  const realFetch = window.fetch.bind(window);
  window.fetch = (u, o) => {
    const s = typeof u === 'string' ? u : (u && u.url) || '';
    const m = s.match(/\/_blob\/([A-Za-z0-9_-]+)$/);
    if (m) return driveBlob(m[1]).then(b => new Response(b, { status: 200 }));
    return realFetch(u, o);
  };
  function fixBlobs(root) {
    root.querySelectorAll('img[src*="/_blob/"],a[href*="/_blob/"]').forEach(el => {
      const attr = el.tagName === 'IMG' ? 'src' : 'href';
      const m = el.getAttribute(attr).match(/\/_blob\/([A-Za-z0-9_-]+)$/); if (!m) return;
      el.setAttribute(attr, el.tagName === 'IMG' ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' : '#');
      driveBlob(m[1]).then(b => {
        const url = URL.createObjectURL(b);
        el.setAttribute(attr, url);
        if (el.tagName === 'A') el.addEventListener('click', ev => { ev.preventDefault(); window.open(url, '_blank'); });
      }).catch(console.error);
    });
  }
  new MutationObserver(ms => ms.forEach(m => { if (m.target.nodeType === 1) fixBlobs(m.target.parentNode || m.target); })).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'href'] });

  window.claude = { use: async n => { await ready; return ({ db, assets, mcp })[n] || null; } };

  // ---------- شاشة الدخول ----------
  function gate() {
    const box = document.createElement('div');
    box.id = 'g-gate';
    box.innerHTML = '<div class="g-card"><h2>الضمان الاجتماعي</h2><p>سجّل الدخول بحساب Google اللي بيه فولدر الموظفين والشيت.</p><button id="g-login" type="button">تسجيل الدخول بحساب Google</button><p id="g-msg"></p></div>';
    document.body.appendChild(box);
    const msg = box.querySelector('#g-msg');
    if (!C.GOOGLE_CLIENT_ID || C.GOOGLE_CLIENT_ID.startsWith('PUT_')) { msg.textContent = 'لازم تحط GOOGLE_CLIENT_ID بملف config.js أولاً.'; return; }
    box.querySelector('#g-login').addEventListener('click', async () => {
      msg.textContent = 'جاري الدخول…';
      try {
        await requestToken('consent');
        msg.textContent = 'جاري تحميل البيانات من الدرايف…';
        await loadData();
        box.remove(); resolveReady();
      } catch (e) { console.error(e); msg.textContent = 'تعذّر الدخول: ' + (e.message || e.error || e.type || e); }
    });
  }
  function initGis() {
    if (!window.google || !google.accounts || !google.accounts.oauth2) return setTimeout(initGis, 100);
    tokenClient = google.accounts.oauth2.initTokenClient({ client_id: C.GOOGLE_CLIENT_ID, scope: SCOPES, callback: () => {} });
  }
  addEventListener('DOMContentLoaded', () => { gate(); initGis(); });
})();
