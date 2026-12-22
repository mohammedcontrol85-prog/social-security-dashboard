
window.dash=(()=>{const calcs={},draws={},subs=[],store={},params={};
const data=n=>{if(n in store)return{status:'ok',data:store[n]};const c=calcs[n];if(!c)return{status:'loading'};
 const inp=c.inputs.map(data),bad=inp.find(i=>i.status!=='ok');if(bad)return bad;
 try{return{status:'ok',data:c.fn(...inp.map(i=>i.data))}}catch(e){console.error(e);return{status:'error'}}};
const draw=(n,fn)=>{if(fn)draws[n]=fn;const f=draws[n];if(!f)return;document.querySelectorAll('[data-draw="'+n+'"]').forEach(el=>{try{f(el);if(Object.keys(store).length)el.classList.remove('dash-skeleton')}catch(e){console.error(n,e)}})};
const all=()=>{Object.keys(draws).forEach(n=>draw(n));subs.forEach(f=>f())};
const start=async()=>{const db=await claude.use('db');if(!db){document.body.prepend('تعذر تحميل البيانات. سجّل الدخول وأعد فتح الصفحة.');return}
 for(const n of['employees','docs'])db.collection('data/hr/'+n).onSnapshot(s=>{store[n]=s.docs.map(d=>({...d.data(),id:d.id}));all()},e=>console.error(e));};
addEventListener('DOMContentLoaded',()=>{all();start()});
return{data,draw,calc:(n,d)=>{calcs[n]=d},onData:f=>{subs.push(f)},params:()=>({...params}),setParams:p=>{Object.assign(params,p);setTimeout(all)},
setLink:id=>{try{history.replaceState(null,'','#'+id)}catch(e){}},colors:['#c9643f','#3a7ca5','#6a9a4b','#8a67a8','#b08a2e']}})();

;

dash.calc('staff', {
  inputs: ['employees'],
  title: 'الموظفون: الراتب الحالي والحالة',
  description: 'لكل موظف: آخر راتب نافذ بعد الترقيات، مجموع الزيادات، مدة الخدمة من تاريخ الاحتساب لليوم أو لتاريخ الخروج، والحالة.',
  fn: (employees) => {
    // اليوم بتوقيت بغداد
    const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
    const n = (v) => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;
    return employees.map((r) => {
      const salary = n(r.salary), s1 = n(r.salary1), s2 = n(r.salary2);
      const steps = [[r.promo1_date, s1], [r.promo2_date, s2], ...(Array.isArray(r.promotions) ? r.promotions.map((p) => [p && p.date, n(p && p.salary)]) : [])]
        .filter(([d, s]) => d && s != null && d <= today).sort((a, b) => a[0] < b[0] ? -1 : 1);
      const cur = steps.length ? steps[steps.length - 1][1] : salary;
      const missing = [];
      if (!/^\d{8,}$/.test(String(r.ssn || '').trim())) missing.push('رقم الضمان');
      if (!r.start) missing.push('تاريخ الاحتساب');
      if (salary == null) missing.push('الراتب');
      // الحالة تنحسب من تاريخ الخروج: من يوم الخروج يصير «غادر»، وقبله «نشط»
      const left = /^\d{4}-\d{2}-\d{2}$/.test(String(r.left_date || '')) && r.left_date <= today;
      // إذا تاريخ الاحتساب بعده ما وصل: «سيتم الاحتساب قريباً» (ما يدخل بالعدد ولا بالرواتب الحالية لحد يومه)
      const soon = !left && /^\d{4}-\d{2}-\d{2}$/.test(String(r.start || '')) && r.start > today;
      const status = left ? 'غادر' : soon ? 'سيتم الاحتساب قريباً' : (missing.length ? 'بيانات ناقصة' : 'نشط');
      let service = null, service_months = null, service_days = null;
      const end = (left && r.left_date) ? r.left_date : today;
      if (r.start && r.start <= end) {
        const [y1, m1, d1] = r.start.split('-').map(Number), [y2, m2, d2] = end.split('-').map(Number);
        let months = (y2 - y1) * 12 + (m2 - m1); if (d2 < d1) months -= 1;
        months = Math.max(0, months);
        const ay = y1 + Math.floor((m1 - 1 + months) / 12), am = (m1 - 1 + months) % 12;
        const dim = new Date(Date.UTC(ay, am + 1, 0)).getUTCDate();
        const anchor = Date.UTC(ay, am, Math.min(d1, dim));
        const days = Math.max(0, Math.round((Date.UTC(y2, m2 - 1, d2) - anchor) / 86400000));
        service_months = months; service_days = days;
        service = Math.floor(months / 12) + ' سنة ' + (months % 12) + ' شهر ' + days + ' يوم';
      }
      return {
        id: r.id, name: r.name, entity: r.entity, start: r.start || null,
        salary_start: salary, current_salary: cur,
        raise: (cur != null && salary != null) ? cur - salary : null,
        service, service_months, service_days,
        status, left_date: r.left_date || null, missing: missing.length ? missing.join('، ') : null, note: r.note || null
      };
    });
  }
});

dash.calc('summary', {
  inputs: ['staff'],
  title: 'ملخص حسب الجهة',
  description: 'العدد الحالي وإجمالي ومتوسط الرواتب والتعيينات والمغادرون والسجلات الناقصة، لكل جهة وللجميع.',
  fn: (staff) => {
    const year = String(new Date().getFullYear());
    const agg = (rs, entity) => {
      const current = rs.filter((r) => r.status !== 'غادر' && r.status !== 'سيتم الاحتساب قريباً');
      const paid = current.filter((r) => r.current_salary != null);
      const payroll = paid.reduce((s, r) => s + r.current_salary, 0);
      return {
        entity,
        headcount: current.length,
        payroll,
        avg_salary: paid.length ? Math.round(payroll / paid.length) : null,
        new_this_year: rs.filter((r) => r.start && r.start.slice(0, 4) === year).length,
        left: rs.filter((r) => r.status === 'غادر').length,
        incomplete: rs.filter((r) => r.status === 'بيانات ناقصة').length
      };
    };
    const ents = [...new Set(staff.map((r) => r.entity))];
    return [agg(staff, 'الكل'), ...ents.map((e) => agg(staff.filter((r) => r.entity === e), e))];
  }
});

dash.calc('period_staff', {
  inputs: ['employees'],
  title: 'رواتب الفترة لكل موظف',
  description: 'لكل موظف: عدد أيام عمله ضمن الفترة المختارة ومجموع راتبه عنها. كل يوم يُحسب بالراتب الشهري النافذ فيه مقسوماً على عدد أيام ذلك الشهر.',
  fn: (employees) => {
    const p = dash.params();
    const isD = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
    let from = String(p.from || ''), to = String(p.to || '');
    if (!isD(from) || !isD(to)) return [];
    if (from > to) [from, to] = [to, from];
    const DAY = 86400000;
    const t = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
    const n = (v) => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;
    const t0 = t(from), t1 = Math.min(t(to), t0 + 366 * 30 * DAY);
    return employees.filter((r) => isD(r.start) && n(r.salary) != null).map((r) => {
      const steps = [[r.start, n(r.salary)], [r.promo1_date, n(r.salary1)], [r.promo2_date, n(r.salary2)],
        ...(Array.isArray(r.promotions) ? r.promotions.map((p) => [p && p.date, n(p && p.salary)]) : [])]
        .filter(([d, s]) => isD(d) && s != null).sort((a, b) => a[0] < b[0] ? -1 : 1);
      const lo = Math.max(t0, t(r.start));
      const leftEnd = isD(r.left_date) ? t(r.left_date) - DAY : Infinity;
      const hi = Math.min(t1, leftEnd);
      let days = 0, total = 0;
      for (let d = lo; d <= hi; d += DAY) {
        const ds = iso(d);
        let sal = null; for (const [sd, s] of steps) if (sd <= ds) sal = s;
        if (sal == null) continue;
        const dt = new Date(d);
        const dim = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
        days += 1; total += sal / dim;
      }
      let service = null;
      if (days > 0) {
        const a = iso(lo), b = iso(hi + DAY);
        const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
        let months = (y2 - y1) * 12 + (m2 - m1); if (d2 < d1) months -= 1; months = Math.max(0, months);
        const ay = y1 + Math.floor((m1 - 1 + months) / 12), am = (m1 - 1 + months) % 12;
        const dimA = new Date(Date.UTC(ay, am + 1, 0)).getUTCDate();
        const rest = Math.max(0, Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(ay, am, Math.min(d1, dimA))) / DAY));
        service = Math.floor(months / 12) + ' سنة ' + (months % 12) + ' شهر ' + rest + ' يوم';
      }
      return {name: r.name, entity: r.entity, days, service, total: Math.round(total)};
    }).filter((r) => r.days > 0);
  }
});

dash.calc('period_sum', {
  inputs: ['period_staff'],
  title: 'إجمالي رواتب الفترة',
  description: 'مجموع رواتب الفترة المختارة لكل جهة وللجميع، وعدد أيام الفترة.',
  fn: (period_staff) => {
    const p = dash.params();
    const isD = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
    let from = String(p.from || ''), to = String(p.to || '');
    if (from > to) [from, to] = [to, from];
    const t = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    const days = (isD(from) && isD(to)) ? Math.round((t(to) - t(from)) / 86400000) + 1 : 0;
    const sum = (rs) => rs.reduce((s, r) => s + r.total, 0);
    return [{entity: 'الكل', total: sum(period_staff), days},
      ...['شركة', 'منظمة'].map((e) => ({entity: e, total: sum(period_staff.filter((r) => r.entity === e)), days}))];
  }
});

;

(function () {
  const fmt = (v) => v == null ? '—' : d3.format(',')(v);
  const ENT_COLOR = {'شركة': 0, 'منظمة': 1};
  const colorOf = (e) => dash.colors[(ENT_COLOR[e] ?? 2) % dash.colors.length];
  const entOf = (el) => { const p = el.closest('[data-entity]'); return p ? p.getAttribute('data-entity') : 'الكل'; };
  const inEnt = (ent) => (r) => ent === 'الكل' || r.entity === ent;

  document.querySelectorAll('.ssd [data-sw]').forEach((el) => { el.style.background = dash.colors[+el.getAttribute('data-sw')]; });

  // Tabs
  const PANELS = ['overview', 'company', 'org'];
  const show = (id) => {
    document.querySelectorAll('.ssd-tabs [data-tab]').forEach((b) => {
      const on = b.getAttribute('data-tab') === id;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.ssd .ssd-panel').forEach((s) => { s.hidden = s.id !== id; });
  };
  document.querySelectorAll('.ssd-tabs [data-tab]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-tab'); show(id); dash.setLink(id);
  }));
  const h = (location.hash || '').slice(1);
  if (PANELS.includes(h)) show(h);
  let printShown = null;
  window.addEventListener('beforeprint', () => {
    if (printShown) return;
    printShown = [...document.querySelectorAll('.ssd .ssd-panel')].filter((s) => !s.hidden).map((s) => s.id);
    document.querySelectorAll('.ssd .ssd-panel').forEach((s) => { s.hidden = false; });
  });
  window.addEventListener('afterprint', () => { if (printShown) { show(printShown[0] || 'overview'); printShown = null; } });


  // Add / edit form
  const PATH = 'data/hr/employees';
  const FIELDS = ['entity', 'name', 'ssn', 'start', 'salary', 'left_date', 'note'];
  const NUMS = ['salary'];
  let editingId = null;
  const forms = () => [...document.querySelectorAll('.ssd #emp-form')];
  const setHidden = (form, sel, v) => form.querySelectorAll(sel).forEach((e) => { e.hidden = v; });
  const docQueue = [];
  dash.draw('queued-docs', (ul) => {
    if (!docQueue.length) { ul.replaceChildren(); return; }
    ul.replaceChildren(...docQueue.map((d, i) => {
      const li = document.createElement('li');
      const ic = document.createElement('span'); ic.textContent = /pdf/.test(d.f.type || '') ? '📄' : '🖼️';
      const t = document.createElement('b'); t.textContent = d.kind;
      const m = document.createElement('span'); m.className = 'ssd-msg'; m.textContent = [d.title, d.f.name].filter(Boolean).join(' · ');
      const x = document.createElement('button'); x.type = 'button'; x.className = 'ssd-btn small danger'; x.setAttribute('data-queue-del', String(i)); x.textContent = 'إزالة';
      li.append(ic, t, m, x); return li;
    }));
  });
  document.querySelectorAll('.ssd').forEach((root) => root.addEventListener('click', (ev) => {
    const add = ev.target.closest('[data-act="queue-add"]');
    if (add) {
      const form = add.closest('form'); if (!form) return;
      const file = form.elements['q_file'].files[0];
      form.querySelectorAll('[data-q]').forEach((m) => { m.hidden = true; });
      if (!file || file.size > 20 * 1024 * 1024) { form.querySelectorAll('[data-q="nofile"]').forEach((m) => { m.hidden = false; }); return; }
      docQueue.push({f: file, kind: form.elements['q_kind'].value || 'أخرى', title: (form.elements['q_title'].value || '').trim() || null});
      form.elements['q_file'].value = ''; form.elements['q_title'].value = '';
      dash.draw('queued-docs'); return;
    }
    const del = ev.target.closest('[data-queue-del]');
    if (del) { docQueue.splice(+del.getAttribute('data-queue-del'), 1); dash.draw('queued-docs'); }
  }));

  const openForm = (row, ent) => {
    editingId = row ? row.id : null;
    forms().forEach((form) => {
      FIELDS.forEach((f) => {
        const el = form.elements['f_' + f]; if (!el) return;
        let v = row ? row[f] : null;
        if (f === 'entity' && !row) v = (ent && ent !== 'الكل') ? ent : 'شركة';
        el.value = v == null ? '' : String(v);
      });
      setHidden(form, '.ssd-form-title-add', !!row); setHidden(form, '.ssd-form-title-edit', !row);
      setHidden(form, '[data-act="delete"]', !row); setHidden(form, '[data-act="confirm-delete"]', true);
      setHidden(form, '.ssd-form-err', true); setHidden(form, '.ssd-form-need', true);
      setHidden(form, '.ssd-edit-only', !row); setHidden(form, '[data-fu]', true);
      const ph = form.elements['f_photo']; if (ph) ph.value = '';
      docQueue.length = 0; dash.draw('queued-docs');
      ['q_title', 'q_file'].forEach((k) => { const el = form.elements[k]; if (el) el.value = ''; });
      setHidden(form, '[data-q]', true);
      form.hidden = false;
      dash.draw('queued-docs');
      form.scrollIntoView({behavior: 'smooth', block: 'start'});
      const n = form.elements['f_name']; if (n) n.focus({preventScroll: true});
    });
  };
  const closeForm = () => { editingId = null; forms().forEach((f) => { f.hidden = true; }); };
  const readForm = (form) => {
    const row = {};
    FIELDS.forEach((f) => {
      const el = form.elements['f_' + f]; const v = el ? el.value.trim() : '';
      if (NUMS.includes(f)) row[f] = v === '' || isNaN(+v) ? null : +v;
      else if (/date|start/.test(f)) row[f] = (v && el.validity.valid) ? v : null;
      else row[f] = v === '' ? null : v;
    });
    return row;
  };
  const getDb = async () => { const db = await claude.use('db'); if (!db) throw new Error('no db'); return db; };

  document.querySelectorAll('.ssd').forEach((root) => root.addEventListener('click', (ev) => {
    const add = ev.target.closest('[data-act="add"]');
    if (add) { openForm(null, add.getAttribute('data-ent')); return; }
    const ed = ev.target.closest('[data-edit]');
    if (ed) {
      const id = ed.getAttribute('data-edit');
      const src = dash.data('employees');
      const row = (src.status === 'ok' && Array.isArray(src.data)) ? src.data.find((r) => r.id === id) : null;
      if (row) openForm(row);
    }
  }));

  forms().forEach((form) => {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const row = readForm(form);
      if (!row.name) { setHidden(form, '.ssd-form-need', false); return; }
      setHidden(form, '.ssd-form-need', true);
      const photo = form.elements['f_photo'] && form.elements['f_photo'].files[0];
      const docs = docQueue.slice();
      const pendingFile = form.elements['q_file'] && form.elements['q_file'].files[0];
      if (pendingFile) docs.push({f: pendingFile, kind: form.elements['q_kind'].value || 'أخرى', title: (form.elements['q_title'].value || '').trim() || null});
      const MAX = 20 * 1024 * 1024;
      let failed = 0;
      setHidden(form, '[data-fu]', true);
      if (photo || docs.length) setHidden(form, '[data-fu="busy"]', false);
      try {
        const db = await getDb();
        const assets = (photo || docs.length) ? await claude.use('assets') : null;
        const id = editingId || ('e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
        if (editingId) {
          const prev = empRow(editingId) || {};
          if (Array.isArray(prev.promotions)) row.promotions = prev.promotions;
          if (prev.photo_asset) row.photo_asset = prev.photo_asset;
        } else {
          row.left_date = null;
        }
        if (photo) {
          if (assets && photo.size <= MAX) { try { const up = await assets.upload(photo); row.photo_asset = up.id; } catch (e) { failed++; } }
          else failed++;
        }
        await db.doc(PATH + '/' + id).set(row);
        for (const {f, kind, title} of docs) {
          if (!assets || f.size > MAX) { failed++; continue; }
          try {
            const up = await assets.upload(f);
            await db.collection('data/hr/docs').add({emp_id: id, kind, title: title || null, file_name: f.name || null, content_type: up.contentType || f.type || null, size: up.sizeBytes || f.size || null, asset_id: up.id, uploaded_at: new Date().toISOString()});
          } catch (e) { failed++; }
        }
        setHidden(form, '.ssd-form-err', true); setHidden(form, '[data-fu]', true);
        docQueue.length = 0; dash.draw('queued-docs');
        if (failed) { setHidden(form, '[data-fu="partial"]', false); editingId = id; return; }
        closeForm();
      } catch (e) { setHidden(form, '[data-fu]', true); setHidden(form, '.ssd-form-err', false); }
    });
    form.querySelectorAll('[data-act="cancel"]').forEach((b) => b.addEventListener('click', closeForm));
    form.querySelectorAll('[data-act="delete"]').forEach((b) => b.addEventListener('click', () => { setHidden(form, '[data-act="confirm-delete"]', false); }));
    form.querySelectorAll('[data-act="confirm-delete"]').forEach((b) => b.addEventListener('click', async () => {
      if (!editingId) return;
      try { const db = await getDb(); await db.doc(PATH + '/' + editingId).delete(); closeForm(); }
      catch (e) { setHidden(form, '.ssd-form-err', false); }
    }));
  });

  // Period filter
  (function () {
    const pad = (x) => String(x).padStart(2, '0');
    const iso = (y, m, d) => { const dt = new Date(Date.UTC(y, m, d)); return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate()); };
    const now = new Date(); const Y = now.getFullYear(), M = now.getMonth(), D = now.getDate();
    const today = iso(Y, M, D);
    const isD = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
    const presets = {
      'this-month': () => [iso(Y, M, 1), iso(Y, M + 1, 0)],
      'last-month': () => [iso(Y, M - 1, 1), iso(Y, M, 0)],
      'last-3': () => [iso(Y, M - 2, 1), iso(Y, M + 1, 0)],
      'last-6': () => [iso(Y, M - 5, 1), iso(Y, M + 1, 0)],
      'this-year': () => [iso(Y, 0, 1), iso(Y, 11, 31)],
      'last-year': () => [iso(Y - 1, 0, 1), iso(Y - 1, 11, 31)],
      'all': () => {
        const src = dash.data('employees');
        const starts = (src.status === 'ok' && Array.isArray(src.data) ? src.data : []).map((r) => r.start).filter(isD).sort();
        return [starts[0] || iso(Y, 0, 1), today];
      }
    };
    const p = dash.params();
    if (!isD(p.from) || !isD(p.to)) dash.setParams({from: iso(Y, 0, 1), to: iso(Y, 11, 31)});
    const sync = () => {
      const q = dash.params();
      document.querySelectorAll('.ssd [data-period]').forEach((el) => {
        if (document.activeElement === el) return;
        el.value = String(q[el.getAttribute('data-period')] || '');
      });
      document.querySelectorAll('.ssd [data-preset]').forEach((b) => {
        const k = b.getAttribute('data-preset'); if (k === 'all') { b.classList.remove('on'); return; }
        const [f, t] = presets[k](); b.classList.toggle('on', q.from === f && q.to === t);
      });
    };
    sync();
    dash.onData(sync);
    document.querySelectorAll('.ssd [data-period]').forEach((el) => {
      el.addEventListener('change', () => {
        if (el.value && el.validity.valid) dash.setParams({[el.getAttribute('data-period')]: el.value});
      });
      el.addEventListener('blur', sync);
    });
    document.querySelectorAll('.ssd [data-preset]').forEach((b) => b.addEventListener('click', () => {
      const [from, to] = presets[b.getAttribute('data-preset')]();
      dash.setParams({from, to});
      sync();
    }));
  })();

  dash.draw('p-total', (el) => {
    const s = dash.data('period_sum');
    if (s.status === 'loading') { el.textContent = '—'; return; }
    el.classList.remove('dash-skeleton');
    const r = s.status === 'ok' && Array.isArray(s.data) ? s.data.find((d) => d.entity === el.getAttribute('data-ent')) : null;
    el.textContent = r ? fmt(r.total) : '—';
  });
  dash.draw('p-months', (el) => {
    const s = dash.data('period_sum');
    const r = s.status === 'ok' && Array.isArray(s.data) ? s.data.find((d) => d.entity === 'الكل') : null;
    el.textContent = r ? fmt(r.days) : '—';
  });
  dash.draw('period-rows', (tbody) => {
    const s = dash.data('period_staff');
    if (s.status === 'loading') { tbody.replaceChildren(); return; }
    tbody.classList.remove('dash-skeleton');
    if (s.status !== 'ok' || !Array.isArray(s.data)) { failRow(tbody, 4, s.status === 'error' ? 'تعذّر تحميل البيانات.' : '—'); return; }
    if (!s.data.length) { failRow(tbody, 4, 'لا توجد رواتب في هذه الفترة.'); return; }
    const rows = s.data.slice().sort((a, b) => b.total - a.total);
    const st = dash.data('staff');
    const svc = new Map((st.status === 'ok' && Array.isArray(st.data) ? st.data : []).map((x) => [x.name, x.service]));
    tbody.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      [r.name, r.entity, svc.get(r.name) || '—', fmt(r.total)].forEach((v) => { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); });
      return tr;
    }));
  });

  // KPI cards open a list
  const detailKind = {};
  const DETAIL_FILTERS = {
    current: (r) => r.status !== 'غادر' && r.status !== 'سيتم الاحتساب قريباً',
    new: (r) => r.start && r.start.slice(0, 4) === String(new Date().getFullYear()),
    left: (r) => r.status === 'غادر',
    missing: (r) => r.status === 'بيانات ناقصة'
  };
  const openDetail = (panel, kind) => {
    const same = detailKind[panel.id] === kind;
    detailKind[panel.id] = same ? null : kind;
    const k = detailKind[panel.id];
    panel.querySelectorAll('[data-detail]').forEach((c) => { const on = !!k && c.getAttribute('data-detail') === k; c.classList.toggle('sel', on); c.setAttribute('aria-expanded', on ? 'true' : 'false'); });
    panel.querySelectorAll('[data-detail-box]').forEach((b) => { b.hidden = !k; });
    panel.querySelectorAll('[data-detail-title]').forEach((h) => { h.hidden = h.getAttribute('data-detail-title') !== k; });
    if (k) { dash.draw('detail-rows'); panel.querySelectorAll('[data-detail-box]').forEach((b) => b.scrollIntoView({behavior: 'smooth', block: 'nearest'})); }
  };
  document.querySelectorAll('.ssd').forEach((root) => {
    root.addEventListener('click', (ev) => {
      const close = ev.target.closest('[data-detail-close]');
      const panel = ev.target.closest('.ssd-panel'); if (!panel) return;
      if (close) { if (detailKind[panel.id]) openDetail(panel, detailKind[panel.id]); return; }
      const card = ev.target.closest('[data-detail]');
      if (card) openDetail(panel, card.getAttribute('data-detail'));
    });
    root.addEventListener('keydown', (ev) => {
      const card = ev.target.closest && ev.target.closest('[data-detail]');
      if (card && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); const panel = card.closest('.ssd-panel'); if (panel) openDetail(panel, card.getAttribute('data-detail')); }
    });
  });
  dash.draw('detail-rows', (tbody) => {
    const panel = tbody.closest('.ssd-panel');
    const kind = panel ? detailKind[panel.id] : null;
    const s = dash.data('staff');
    if (!kind) { tbody.replaceChildren(); return; }
    if (s.status === 'loading') { tbody.replaceChildren(); return; }
    if (s.status !== 'ok' || !Array.isArray(s.data)) { failRow(tbody, 8, s.status === 'error' ? 'تعذّر تحميل البيانات.' : '—'); return; }
    const rows = s.data.filter(inEnt(entOf(tbody))).filter(DETAIL_FILTERS[kind]).sort((a, b) => (b.start || '').localeCompare(a.start || '') || a.name.localeCompare(b.name, 'ar'));
    if (!rows.length) { failRow(tbody, 8, 'لا يوجد أحد.'); return; }
    tbody.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      const add = (v, cls) => { const td = document.createElement('td'); if (cls) td.className = cls; if (v instanceof Node) td.appendChild(v); else td.textContent = v; tr.appendChild(td); };
      add(nameBtn(r)); add(r.entity); add(r.start || '—'); add(fmt(r.current_salary)); add(r.service || '—');
      const pill = document.createElement('span');
      pill.className = 'ssd-pill ' + (r.status === 'نشط' ? 'ok' : r.status === 'غادر' ? 'left' : r.status === 'سيتم الاحتساب قريباً' ? 'soon' : 'miss');
      pill.textContent = r.status; add(pill);
      const info = r.status === 'غادر' ? ('تاريخ الخروج: ' + (r.left_date || '—')) : r.status === 'سيتم الاحتساب قريباً' ? ('يبدأ الاحتساب: ' + r.start) : r.left_date ? ('يغادر بتاريخ: ' + r.left_date) : r.missing ? ('ينقصه: ' + r.missing) : (r.note || '');
      add(info, 'ssd-note');
      add(editBtn(r.id));
      return tr;
    }));
  });

  // Employee profile
  let profileId = null;
  let pendingPromoDel = null;
  const pendingDocDel = new Set();
  const profiles = () => [...document.querySelectorAll('.ssd #emp-profile')];
  const openProfile = (id) => {
    profileId = id; pendingDocDel.clear(); pendingPromoDel = null;
    document.querySelectorAll('.ssd form[data-promo]').forEach((f) => { f.reset(); f.querySelectorAll('[data-pr]').forEach((m) => { m.hidden = true; }); });
    document.querySelectorAll('.ssd [data-promo-modal]').forEach((m) => { m.hidden = true; });
    document.querySelectorAll('.ssd [data-pr-done]').forEach((m) => { m.hidden = true; });
    document.querySelectorAll('.ssd [data-upload-modal], .ssd [data-up-done]').forEach((m) => { m.hidden = true; });
    profiles().forEach((p) => {
      p.hidden = false;
      p.querySelectorAll('[data-up]').forEach((m) => { m.hidden = true; });
      p.querySelectorAll('form[data-upload]').forEach((f) => f.reset());
      ['profile-photo', 'profile-head', 'profile-info', 'profile-history', 'profile-docs'].forEach((n) => dash.draw(n));
      p.scrollIntoView({behavior: 'smooth', block: 'start'});
    });
  };
  const closeProfile = () => { profileId = null; profiles().forEach((p) => { p.hidden = true; }); };
  const empRow = (id) => { const s = dash.data('employees'); return (s.status === 'ok' && Array.isArray(s.data)) ? s.data.find((r) => r.id === id) : null; };
  const staffRow = (id) => { const s = dash.data('staff'); return (s.status === 'ok' && Array.isArray(s.data)) ? s.data.find((r) => r.id === id) : null; };

  document.querySelectorAll('.ssd').forEach((root) => root.addEventListener('click', async (ev) => {
    const nb = ev.target.closest('[data-profile]');
    if (nb) { openProfile(nb.getAttribute('data-profile')); return; }
    if (ev.target.closest('[data-act="profile-close"]')) { closeProfile(); return; }
    if (ev.target.closest('[data-act="profile-edit"]')) { const r = empRow(profileId); if (r) openForm(r); return; }
    if (ev.target.closest('[data-act="promo-open"]')) {
      document.querySelectorAll('.ssd [data-pr-done]').forEach((m) => { m.hidden = true; });
      document.querySelectorAll('.ssd [data-promo-modal]').forEach((m) => {
        m.hidden = false;
        m.querySelectorAll('form').forEach((f) => { f.reset(); f.querySelectorAll('[data-pr]').forEach((x) => { x.hidden = true; }); const d = f.elements['pr_date']; if (d) d.focus({preventScroll: true}); });
        const p = m.closest('.ssd-profile'); if (p) p.scrollIntoView({behavior: 'smooth', block: 'start'});
      });
      return;
    }
    if (ev.target.closest('[data-act="promo-cancel"]') || (ev.target.matches && ev.target.matches('[data-promo-modal]'))) {
      document.querySelectorAll('.ssd [data-promo-modal]').forEach((m) => { m.hidden = true; }); return;
    }
    if (ev.target.closest('[data-act="upload-open"]')) {
      document.querySelectorAll('.ssd [data-up-done]').forEach((m) => { m.hidden = true; });
      document.querySelectorAll('.ssd [data-upload-modal]').forEach((m) => {
        m.hidden = false;
        m.querySelectorAll('form').forEach((f) => { f.reset(); f.querySelectorAll('[data-up]').forEach((x) => { x.hidden = true; }); });
        const p = m.closest('.ssd-profile'); if (p) p.scrollIntoView({behavior: 'smooth', block: 'start'});
      });
      return;
    }
    if (ev.target.closest('[data-act="upload-cancel"]') || (ev.target.matches && ev.target.matches('[data-upload-modal]'))) {
      document.querySelectorAll('.ssd [data-upload-modal]').forEach((m) => { m.hidden = true; }); return;
    }
    const pdel = ev.target.closest('[data-promo-del]');
    if (pdel) { pendingPromoDel = +pdel.getAttribute('data-promo-del'); dash.draw('profile-history'); return; }
    const pconf = ev.target.closest('[data-promo-confirm]');
    if (pconf) {
      const idx = +pconf.getAttribute('data-promo-confirm');
      const e = empRow(profileId);
      if (e && Array.isArray(e.promotions)) {
        const promotions = e.promotions.filter((_, i) => i !== idx);
        try { const db = await getDb(); const {id, ...rest} = e; await db.doc(PATH + '/' + profileId).set({...rest, promotions}); } catch (err) {}
      }
      pendingPromoDel = null; dash.draw('profile-history'); return;
    }
    const del = ev.target.closest('[data-doc-del]');
    if (del) { pendingDocDel.add(del.getAttribute('data-doc-del')); dash.draw('profile-docs'); return; }
    const cancel = ev.target.closest('[data-doc-cancel]');
    if (cancel) { pendingDocDel.delete(cancel.getAttribute('data-doc-cancel')); dash.draw('profile-docs'); return; }
    const conf = ev.target.closest('[data-doc-confirm]');
    if (conf) {
      const docId = conf.getAttribute('data-doc-confirm');
      const s = dash.data('docs');
      const d = (s.status === 'ok' && Array.isArray(s.data)) ? s.data.find((x) => x.id === docId) : null;
      try {
        const db = await getDb();
        await db.doc('data/hr/docs/' + docId).delete();
        if (d && d.asset_id) { const assets = await claude.use('assets'); if (assets) { try { await assets.delete(d.asset_id); } catch (e) {} } }
        pendingDocDel.delete(docId);
      } catch (e) {
        profiles().forEach((p) => p.querySelectorAll('[data-up="err"]').forEach((m) => { m.hidden = false; }));
      }
      dash.draw('profile-docs');
    }
  }));

  document.querySelectorAll('.ssd form[data-promo]').forEach((form) => form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const show = (k) => form.querySelectorAll('[data-pr]').forEach((m) => { m.hidden = m.getAttribute('data-pr') !== k; });
    const dEl = form.elements['pr_date'], sEl = form.elements['pr_salary'];
    const date = dEl.value && dEl.validity.valid ? dEl.value : null;
    const salary = sEl.value !== '' && !isNaN(+sEl.value) ? +sEl.value : null;
    if (!profileId || !date || salary == null) { show('need'); return; }
    const e = empRow(profileId); if (!e) { show('err'); return; }
    const note = (form.elements['pr_note'].value || '').trim() || null;
    const promotions = [...(Array.isArray(e.promotions) ? e.promotions : []), {date, salary, note}].sort((a, b) => a.date < b.date ? -1 : 1);
    try {
      const db = await getDb(); const {id, ...rest} = e;
      await db.doc(PATH + '/' + profileId).set({...rest, promotions});
      form.reset(); show(null);
      document.querySelectorAll('.ssd [data-promo-modal]').forEach((m) => { m.hidden = true; });
      document.querySelectorAll('.ssd [data-pr-done]').forEach((m) => { m.hidden = false; });
    } catch (err) { show('err'); }
  }));
  document.querySelectorAll('.ssd').forEach((root) => root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') document.querySelectorAll('.ssd [data-promo-modal], .ssd [data-upload-modal]').forEach((m) => { m.hidden = true; });
  }));

  document.querySelectorAll('.ssd form[data-upload]').forEach((form) => form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const show = (k) => form.querySelectorAll('[data-up]').forEach((m) => { m.hidden = m.getAttribute('data-up') !== k; });
    const file = form.elements['u_file'] && form.elements['u_file'].files && form.elements['u_file'].files[0];
    if (!profileId) return;
    if (!file) { show('nofile'); return; }
    if (file.size > 20 * 1024 * 1024) { show('nofile'); return; }
    show('busy');
    try {
      const assets = await claude.use('assets');
      if (!assets) { show('noassets'); return; }
      const up = await assets.upload(file);
      const db = await getDb();
      await db.collection('data/hr/docs').add({
        emp_id: profileId,
        kind: form.elements['u_kind'].value || 'أخرى',
        title: (form.elements['u_title'].value || '').trim() || null,
        file_name: file.name || null,
        content_type: up.contentType || file.type || null,
        size: up.sizeBytes || file.size || null,
        asset_id: up.id,
        uploaded_at: new Date().toISOString()
      });
      if (form.elements['u_kind'].value === 'صورة شخصية' && /^image\//.test(up.contentType || file.type || '')) {
        const e = empRow(profileId);
        if (e) { const {id, ...rest} = e; await db.doc('data/hr/employees/' + profileId).set({...rest, photo_asset: up.id}); }
      }
      form.reset(); show(null);
      document.querySelectorAll('.ssd [data-upload-modal]').forEach((m) => { m.hidden = true; });
      document.querySelectorAll('.ssd [data-up-done]').forEach((m) => { m.hidden = false; });
    } catch (e) { show('err'); }
  }));

  dash.draw('profile-photo', (el) => {
    const e = profileId ? empRow(profileId) : null;
    const id = e && /^[A-Za-z0-9_-]+$/.test(String(e.photo_asset || '')) ? e.photo_asset : null;
    if (id) { const img = document.createElement('img'); img.src = '/_blob/' + id; img.alt = ''; el.replaceChildren(img); }
    else el.replaceChildren(document.createTextNode('👤'));
  });

  dash.draw('profile-head', (el) => {
    const r = profileId ? staffRow(profileId) : null;
    if (!r) { el.textContent = '—'; return; }
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = r.name;
    const sub = document.createElement('div'); sub.className = 'sub';
    const ent = document.createElement('span'); ent.textContent = r.entity || '—';
    const pill = document.createElement('span'); pill.className = 'ssd-pill ' + (r.status === 'نشط' ? 'ok' : r.status === 'غادر' ? 'left' : r.status === 'سيتم الاحتساب قريباً' ? 'soon' : 'miss'); pill.textContent = r.status;
    sub.append(ent, pill); el.replaceChildren(nm, sub);
  });

  dash.draw('profile-info', (el) => {
    const r = profileId ? staffRow(profileId) : null; const e = profileId ? empRow(profileId) : null;
    if (!r || !e) { el.replaceChildren(); return; }
    const items = [
      ['رقم الضمان', e.ssn || '—'], ['الجهة', r.entity || '—'], ['تاريخ الاحتساب', r.start || '—'], ['مدة الخدمة', r.service || '—'],
      ['الراتب عند البدء', r.salary_start != null ? fmt(r.salary_start) + ' د.ع' : '—'], ['الراتب الحالي', r.current_salary != null ? fmt(r.current_salary) + ' د.ع' : '—'],
      ['مجموع الزيادات', r.raise ? '+' + fmt(r.raise) + ' د.ع' : '—'], ['الحالة', r.status]
    ];
    if (r.left_date || r.status === 'غادر') items.push(['تاريخ الخروج', r.left_date || '—']);
    if (r.missing) items.push(['ينقصه', r.missing]);
    if (r.note) items.push(['ملاحظة', r.note]);
    el.replaceChildren(...items.map(([k, v]) => { const d = document.createElement('div'); d.className = 'it'; const a = document.createElement('div'); a.className = 'k'; a.textContent = k; const b = document.createElement('div'); b.className = 'v'; b.textContent = v; d.append(a, b); return d; }));
  });

  dash.draw('profile-history', (el) => {
    const e = profileId ? empRow(profileId) : null;
    if (!e) { el.replaceChildren(); return; }
    const n = (v) => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;
    const ev = [];
    if (e.start) ev.push([e.start, 'بداية الاحتساب', n(e.salary)]);
    if (e.promo1_date && n(e.salary1) != null) ev.push([e.promo1_date, 'ترقية', n(e.salary1)]);
    if (e.promo2_date && n(e.salary2) != null) ev.push([e.promo2_date, 'ترقية', n(e.salary2)]);
    (Array.isArray(e.promotions) ? e.promotions : []).forEach((p, i) => { if (p && p.date) ev.push([p.date, 'ترقية', n(p.salary), i, p.note]); });
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(e.left_date || ''))) ev.push([e.left_date, 'خروج من التعيين', null]);
    ev.sort((a, b) => (a[0] || '9') < (b[0] || '9') ? -1 : 1);
    if (!ev.length) { const li = document.createElement('li'); li.className = 'ssd-msg'; li.textContent = 'لا توجد تواريخ مسجلة بعد.'; el.replaceChildren(li); return; }
    el.replaceChildren(...ev.map(([d, what, sal, idx, note]) => {
      const li = document.createElement('li');
      const dd = document.createElement('div'); dd.className = 'd'; dd.textContent = d || '—';
      const w = document.createElement('div'); w.textContent = what + (sal != null ? ': ' + fmt(sal) + ' د.ع' : '') + (note ? ' (' + note + ')' : '');
      li.append(dd, w);
      return li;
    }));
  });

  dash.draw('profile-docs', (el) => {
    if (!profileId) { el.replaceChildren(); return; }
    const s = dash.data('docs');
    const msg = (t) => { const li = document.createElement('li'); li.className = 'ssd-msg'; li.style.border = '0'; li.textContent = t; el.replaceChildren(li); };
    if (s.status === 'loading') { msg('جاري التحميل…'); return; }
    if (s.status !== 'ok' || !Array.isArray(s.data)) { msg(s.status === 'error' ? 'تعذّر تحميل المستمسكات.' : '—'); return; }
    const docs = s.data.filter((d) => d.emp_id === profileId).sort((a, b) => String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || '')));
    if (!docs.length) { msg('لا توجد مستمسكات بعد. ارفعي أول مستمسك من زر «+ رفع مستمسك» بالأعلى.'); return; }
    el.replaceChildren(...docs.map((d) => {
      const li = document.createElement('li');
      const url = /^[A-Za-z0-9_-]+$/.test(String(d.asset_id || '')) ? '/_blob/' + d.asset_id : null;
      const isImg = /^image\//.test(String(d.content_type || ''));
      const th = document.createElement('div'); th.className = 'thumb';
      if (url && isImg) { const img = document.createElement('img'); img.src = url; img.alt = d.kind || ''; img.loading = 'lazy'; th.appendChild(img); }
      else th.textContent = /pdf/.test(String(d.content_type || '')) ? '📄' : '📎';
      const t = document.createElement('div'); t.className = 't'; t.textContent = d.kind || 'مستمسك';
      const m = document.createElement('div'); m.className = 'm';
      const size = d.size ? (d.size > 1048576 ? (d.size / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(d.size / 1024)) + ' ك.ب') : '';
      m.textContent = [d.title, String(d.uploaded_at || '').slice(0, 10), size].filter(Boolean).join(' · ');
      const acts = document.createElement('div'); acts.className = 'acts';
      if (url) { const a = document.createElement('a'); a.className = 'ssd-btn small'; a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'فتح'; acts.appendChild(a); }
      const mk = (txt, attr, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ssd-btn small' + (cls ? ' ' + cls : ''); b.setAttribute(attr, d.id); b.textContent = txt; return b; };
      if (pendingDocDel.has(d.id)) acts.append(mk('تأكيد الحذف', 'data-doc-confirm', 'danger'), mk('تراجع', 'data-doc-cancel'));
      else acts.append(mk('حذف', 'data-doc-del', 'danger'));
      li.append(th, t, m, acts); return li;
    }));
  });

  const kpi = (name, field) => dash.draw(name, (el) => {
    const s = dash.data('summary');
    if (s.status === 'loading') { el.textContent = '—'; return; }
    el.classList.remove('dash-skeleton');
    const ent = entOf(el);
    const r = s.status === 'ok' && Array.isArray(s.data) ? s.data.find((d) => d.entity === ent) : null;
    el.textContent = r ? fmt(r[field]) : '—';
  });
  // الموظفون الحاليون: كم بالشركة وكم بالمنظمة، مع شريط نسبة صغير
  dash.draw('k-head-split', (el) => {
    const s = dash.data('summary');
    if (s.status !== 'ok' || !Array.isArray(s.data)) { el.replaceChildren(); return; }
    const get = (e) => { const r = s.data.find((d) => d.entity === e); return r ? (r.headcount || 0) : 0; };
    const parts = [['الشركة', get('شركة'), 'co'], ['المنظمة', get('منظمة'), 'org']];
    const total = parts[0][1] + parts[1][1];
    const bar = document.createElement('div'); bar.className = 'bar';
    parts.forEach(([, n, cls]) => { const seg = document.createElement('span'); seg.className = cls; seg.style.width = (total ? (n / total) * 100 : 50) + '%'; bar.appendChild(seg); });
    const row = document.createElement('div'); row.className = 'row';
    parts.forEach(([label, n, cls]) => {
      const chip = document.createElement('span'); chip.className = 'chip ' + cls;
      const dot = document.createElement('i'); dot.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span'); t.textContent = label;
      const b = document.createElement('b'); b.textContent = fmt(n);
      chip.append(dot, t, b); row.appendChild(chip);
    });
    el.replaceChildren(bar, row);
  });
  kpi('k-head', 'headcount'); kpi('k-pay', 'payroll'); kpi('k-avg', 'avg_salary'); kpi('k-new', 'new_this_year'); kpi('k-left', 'left'); kpi('k-miss', 'incomplete');

  const nameBtn = (r) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ssd-namebtn'; b.setAttribute('data-profile', r.id); b.textContent = r.name; return b; };
  const editBtn = (id) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ssd-btn small'; b.setAttribute('data-edit', id); b.textContent = 'تعديل'; return b; };

  const failRow = (tbody, cols, msg) => {
    const tr = document.createElement('tr'); const td = document.createElement('td');
    td.colSpan = cols; td.className = 'ssd-msg'; td.textContent = msg; tr.appendChild(td); tbody.replaceChildren(tr);
  };

  dash.draw('entity-rows', (tbody) => {
    const s = dash.data('summary');
    if (s.status === 'loading') { tbody.replaceChildren(); return; }
    tbody.classList.remove('dash-skeleton');
    if (s.status !== 'ok' || !Array.isArray(s.data)) { failRow(tbody, 7, s.status === 'error' ? 'تعذّر تحميل البيانات.' : '—'); return; }
    const ORDER = {'شركة': 0, 'منظمة': 1, 'الكل': 2};
    tbody.replaceChildren(...s.data.slice().sort((a, b) => (ORDER[a.entity] ?? 1.5) - (ORDER[b.entity] ?? 1.5)).map((r) => {
      const tr = document.createElement('tr');
      [r.entity, fmt(r.headcount), fmt(r.payroll), fmt(r.avg_salary), fmt(r.new_this_year), fmt(r.left), fmt(r.incomplete)].forEach((v) => {
        const td = document.createElement('td'); td.textContent = v;
        if (r.entity === 'الكل') td.style.fontWeight = 'var(--cds-font-weight-medium)';
        tr.appendChild(td);
      });
      return tr;
    }));
  });

  dash.draw('staff-rows', (tbody) => {
    const s = dash.data('staff');
    if (s.status === 'loading') { tbody.replaceChildren(); return; }
    tbody.classList.remove('dash-skeleton');
    if (s.status !== 'ok' || !Array.isArray(s.data)) { failRow(tbody, 9, s.status === 'error' ? 'تعذّر تحميل البيانات.' : '—'); return; }
    const order = {'نشط': 0, 'بيانات ناقصة': 1, 'سيتم الاحتساب قريباً': 2, 'غادر': 3};
    const rows = s.data.filter(inEnt(entOf(tbody))).sort((a, b) => (b.start || '').localeCompare(a.start || '') || a.name.localeCompare(b.name, 'ar'));
    if (!rows.length) { failRow(tbody, 9, 'لا يوجد موظفون بعد. اضغطي «إضافة موظف» لإضافة أول موظف.'); return; }
    tbody.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      const add = (v, cls) => { const td = document.createElement('td'); if (cls) td.className = cls; if (v instanceof Node) td.appendChild(v); else td.textContent = v; tr.appendChild(td); };
      add(nameBtn(r)); add(r.start || '—'); add(fmt(r.salary_start)); add(fmt(r.current_salary));
      add(r.raise ? '+' + fmt(r.raise) : (r.raise === 0 ? '0' : '—'));
      add(r.service || '—');
      const pill = document.createElement('span');
      pill.className = 'ssd-pill ' + (r.status === 'نشط' ? 'ok' : r.status === 'غادر' ? 'left' : r.status === 'سيتم الاحتساب قريباً' ? 'soon' : 'miss');
      pill.textContent = r.status; add(pill);
      add(r.note || '', 'ssd-note');
      add(editBtn(r.id));
      tr.setAttribute('data-key', r.name);
      return tr;
    }));
  });

  dash.draw('missing', (ul) => {
    const s = dash.data('staff');
    if (s.status === 'loading') { ul.replaceChildren(); return; }
    if (s.status !== 'ok' || !Array.isArray(s.data)) { const li = document.createElement('li'); li.className = 'ssd-msg'; li.textContent = s.status === 'error' ? 'تعذّر تحميل البيانات.' : '—'; ul.replaceChildren(li); return; }
    const ent = entOf(ul);
    const rows = s.data.filter(inEnt(ent)).filter((r) => r.missing && r.status !== 'غادر');
    if (!rows.length) { const li = document.createElement('li'); li.className = 'ssd-msg'; li.textContent = 'كل السجلات مكتملة.'; ul.replaceChildren(li); return; }
    ul.replaceChildren(...rows.map((r) => {
      const li = document.createElement('li');
      const b = nameBtn(r);
      const w = document.createElement('span'); w.className = 'ssd-what'; w.textContent = (ent === 'الكل' ? ' (' + r.entity + ')' : '') + ': ينقصه ' + r.missing;
      li.append(b, w, editBtn(r.id)); return li;
    }));
  });

})();

;

const HEAD=['الاسم','رقم الضمان','تاريخ الاحتساب','الراتب عند التعيين','الراتب الحالي','الترقيات','الحالة','تاريخ الخروج','ملاحظة'];
function buildSheets(emps,staff){const byId={};staff.forEach(s=>byId[s.id]=s);
 const pad=(rows,w,n)=>{while(rows.length<n)rows.push(Array(w).fill(''));return rows};
 const tab=ent=>pad([HEAD,...emps.filter(e=>e.entity===ent).sort((a,b)=>String(a.id).localeCompare(String(b.id))).map(e=>{const s=byId[e.id]||{};
  return[e.name||'',e.ssn||'',e.start||'',e.salary??'',s.current_salary??'',(e.promotions||[]).map(p=>p.date+': '+p.salary).join(' | '),s.status||'',e.left_date||'',e.note||'']})],9,100);
 const sum=['شركة','منظمة'].map(n=>{const r=staff.filter(s=>s.entity===n&&s.status!=='غادر'&&s.status!=='سيتم الاحتساب قريباً');return[n,r.length,r.reduce((t,s)=>t+(s.current_salary||0),0)]});
 return{'الشركة':tab('شركة'),'المنظمة':tab('منظمة'),'الملخص':[['الجهة','الموظفون الحاليون','إجمالي الرواتب الشهرية'],...sum]}}
(async()=>{
const bar=document.getElementById('sync-msg'),btn=document.getElementById('sync-now');
const say=t=>{bar.textContent=t};
const db=await claude.use('db'),mcp=await claude.use('mcp');
if(!db||!mcp){say('الربط غير متاح.');btn.hidden=true;return}
let busy=false,again=false,timer,failed=false;
async function run(force){
 if(busy){again=true;return}
 const E=dash.data('employees'),S=dash.data('staff');
 if(E.status!=='ok'||S.status!=='ok'||!E.data.length)return;
 busy=true;
 try{
  const sheets=buildSheets(E.data,S.data),hash=JSON.stringify(sheets);
  const stateRef=db.doc('data/hr/sync/state'),st=await stateRef.get();
  if(force||!st.exists||st.data().hash!==hash){
   say('جاري تحديث شيت التقارير…');
   await mcp.report(sheets);
   await stateRef.set({hash});
  }
  failed=false;say('✅ البيانات محفوظة بالشيت والدرايف — '+new Date().toLocaleTimeString('ar-IQ'));
 }catch(err){failed=true;again=false;console.error(err);say('⚠️ لم يكتمل تحديث الشيت: '+(err.message||err.code)+' — اضغط «مزامنة الآن»')}
 busy=false;if(again){again=false;schedule()}
}
function schedule(){if(failed)return;clearTimeout(timer);timer=setTimeout(()=>run(false),1500)}
dash.onData(schedule);btn.onclick=()=>{failed=false;run(true)};schedule();
})();
