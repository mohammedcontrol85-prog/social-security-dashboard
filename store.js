// طبقة بيانات صغيرة تكلم Google Apps Script، وتعطي الداشبورد نفس الواجهة اللي كان يستخدمها داخل Claude:
// claude.use('db') و claude.use('assets') و claude.use('mcp').
(() => {
  const LS_API = "ssd_api", LS_KEY = "ssd_key";
  const cfg = () => ({ api: (window.SSD && window.SSD.api) || "", key: localStorage.getItem(LS_KEY) || "" });
  try { localStorage.removeItem(LS_API); } catch (e) {}
  let api = "", key = "";
  const fail = j => { const e = new Error(j.error || "error"); e.code = j.error; return e; };

  async function get() {
    const r = await fetch(api + (api.includes("?") ? "&" : "?") + "key=" + encodeURIComponent(key), { cache: "no-store" });
    const j = await r.json();
    if (!j.ok) throw fail(j);
    return j;
  }
  async function post(b) {
    const r = await fetch(api, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({}, b, { key })) });
    const j = await r.json();
    if (!j.ok) throw fail(j);
    return j;
  }

  // ---------- البيانات ----------
  const COL = { "data/hr/employees": "employees", "data/hr/docs": "docs" };
  let version = 1; // نسخة السكربت: 2 وفوق تحفظ الراتب الفعلي والترقيات
  const data = { employees: [], docs: [] }, subs = { employees: [], docs: [] };
  const clone = v => JSON.parse(JSON.stringify(v));
  const fromServer = (n, x) => n === "docs" ? Object.assign({}, x, { asset_id: x.drive_id }) : x;
  const toServer = (n, d) => {
    const o = Object.assign({}, d); delete o.id;
    if (n === "docs") { if (o.asset_id && !o.drive_id) o.drive_id = o.asset_id; delete o.asset_id; }
    return o;
  };
  const snapOf = x => ({ id: x.id, exists: !!x, data: () => clone(x) });
  const emit = n => { const s = { docs: data[n].map(snapOf), metadata: { fromCache: false } }; subs[n].forEach(f => { try { f.ok(s); } catch (e) { console.error(e); } }); };
  let pulling = null;
  function pull() {
    if (pulling) return pulling;
    pulling = get().then(j => {
      version = j.v || 1; data.employees = j.employees || []; data.docs = (j.docs || []).map(x => fromServer("docs", x));
      emit("employees"); emit("docs");
    }).catch(e => { for (const n in subs) subs[n].forEach(s => s.bad && s.bad(e)); throw e; }).finally(() => { pulling = null; });
    return pulling;
  }
  const split = p => { const i = p.lastIndexOf("/"); return [p.slice(0, i), p.slice(i + 1)]; };
  const local = {
    get: k => { try { const v = localStorage.getItem("ssd_doc:" + k); return v ? JSON.parse(v) : undefined; } catch (e) { return undefined; } },
    set: (k, v) => { try { localStorage.setItem("ssd_doc:" + k, JSON.stringify(v)); } catch (e) {} },
  };
  const db = {
    collection(path) {
      const n = COL[path];
      return {
        onSnapshot(ok, bad) { if (!n) return () => {}; subs[n].push({ ok, bad }); setTimeout(() => emit(n)); return () => {}; },
        async add(d) {
          const j = await post({ op: "add", col: n, data: toServer(n, d) });
          await pull().catch(() => {});
          return { id: j.id };
        },
      };
    },
    doc(path) {
      const [cp, id] = split(path), n = COL[cp];
      if (!n) return { // حالة محلية بسيطة (مثل آخر مزامنة)
        async get() { const v = local.get(path); return { id, exists: v !== undefined, data: () => v }; },
        async set(v) { local.set(path, v); }, async update(v) { local.set(path, Object.assign({}, local.get(path), v)); }, async delete() { local.set(path, undefined); },
      };
      return {
        id,
        async get() { const x = data[n].find(r => r.id === id); return { id, exists: !!x, data: () => x && clone(x) }; },
        async set(d) {
          // السكربت القديم يضيّع حقول الرواتب بصمت، فنوقف قبل ما نحفظ
          if (n === "employees" && version < 2 && (d.payroll || (d.raises || []).length)) { await pull().catch(() => {}); if (version < 2) throw fail({ error: "old_script" }); }
          await post({ op: "set", col: n, id, data: toServer(n, d) });
          data[n] = data[n].filter(x => x.id !== id).concat(fromServer(n, Object.assign(toServer(n, d), { id }))); emit(n);
        },
        async update(d) {
          await post({ op: "update", col: n, id, data: toServer(n, d) });
          data[n] = data[n].map(x => x.id === id ? fromServer(n, Object.assign({}, toServer(n, x), toServer(n, d), { id })) : x); emit(n);
        },
        async delete() { await post({ op: "delete", col: n, id }); data[n] = data[n].filter(x => x.id !== id); emit(n); },
      };
    },
  };

  // ---------- الملفات ----------
  const b64of = blob => new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1]); fr.onerror = bad; fr.readAsDataURL(blob); });
  const assets = {
    async upload(blob) {
      const j = await post({ op: "upload", name: blob.name || "file", type: blob.type, b64: await b64of(blob) });
      return { id: j.id, url: "/_blob/" + j.id, sizeBytes: j.size || blob.size, contentType: j.type || blob.type };
    },
    async delete() { /* السكربت يرمي الملف بسلة الدرايف لما ينمسح المستمسك */ },
    async list() { return { assets: [], usage: {} }; },
  };
  const cache = new Map();
  function fileBlob(id) {
    if (!cache.has(id)) cache.set(id, post({ op: "file", id }).then(j => {
      const bin = atob(j.b64), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return new Blob([u], { type: j.type });
    }));
    return cache.get(id);
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = (u, o) => {
    const s = typeof u === "string" ? u : (u && u.url) || "";
    const m = s.match(/\/_blob\/([A-Za-z0-9_-]+)$/);
    if (m) return fileBlob(m[1]).then(b => new Response(b, { status: 200 }));
    return realFetch(u, o);
  };
  const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
  function fixBlobs(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('img[src*="/_blob/"],a[href*="/_blob/"]').forEach(el => {
      const attr = el.tagName === "IMG" ? "src" : "href";
      const m = el.getAttribute(attr).match(/\/_blob\/([A-Za-z0-9_-]+)$/); if (!m) return;
      el.setAttribute(attr, el.tagName === "IMG" ? BLANK : "#");
      fileBlob(m[1]).then(b => {
        const url = URL.createObjectURL(b);
        el.setAttribute(attr, url);
        if (el.tagName === "A") el.addEventListener("click", ev => { ev.preventDefault(); window.open(url, "_blank"); });
      }).catch(console.error);
    });
  }
  new MutationObserver(ms => ms.forEach(m => fixBlobs(m.type === "attributes" ? m.target.parentNode : m.target)))
    .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "href"] });

  // ---------- تقارير الشيت ----------
  const mcp = { report: tabs => post({ op: "report", tabs }) };

  // ---------- الدخول ----------
  let resolveReady; const ready = new Promise(r => { resolveReady = r; });
  window.claude = { use: async n => { await ready; return ({ db, assets, mcp })[n] || null; } };

  function gate() {
    const c = cfg();
    const box = document.createElement("div");
    box.id = "ssd-gate";
    box.innerHTML = '<form dir="rtl"><h2>إدارة الموظفين</h2><p>اكتب الرمز السري حتى تفتح البيانات.</p>' +
      '<label>الرمز السري<input id="ssd-key" type="password" autocomplete="current-password" required></label>' +
      '<button type="submit">دخول</button><p id="ssd-msg" role="status"></p></form>';
    document.body.appendChild(box);
    const keyIn = box.querySelector("#ssd-key"), msg = box.querySelector("#ssd-msg");
    keyIn.value = c.key;
    box.querySelector("form").addEventListener("submit", async ev => {
      ev.preventDefault();
      api = cfg().api; key = keyIn.value;
      if (!api) { msg.textContent = "رابط السكربت ناقص بملف config.js."; return; }
      msg.textContent = "جاري الدخول…";
      try {
        await pull();
        localStorage.setItem(LS_KEY, key);
        box.remove(); resolveReady(); addLogout();
      } catch (e) {
        msg.textContent = e.code === "bad_key" ? "الرمز السري غلط." : "تعذّر الاتصال بالسكربت: " + (e.message || e);
      }
    });
    if (c.key) box.querySelector("form").requestSubmit();
  }
  function addLogout() {
    const b = document.createElement("button");
    b.type = "button"; b.id = "ssd-logout"; b.textContent = "خروج";
    b.addEventListener("click", () => { localStorage.removeItem(LS_KEY); location.reload(); });
    (document.querySelector("footer .chips") || document.body).appendChild(b);
    // تحديث تلقائي كل دقيقة وعند الرجوع للصفحة، حتى تبين تعديلات الأجهزة الثانية
    setInterval(() => { if (document.visibilityState === "visible") pull().catch(() => {}); }, 60000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pull().catch(() => {}); });
  }
  addEventListener("DOMContentLoaded", gate);
})();
