// إدارة الموظفين: سجل واحد لكل موظف يطلع بتبويبات الضمان والرواتب والترقيات، واللي غادر ينتقل للمغادرون داخل الضمان.
// حقول الموظف:
//   الضمان:  entity (فارغة = ما مسجل بالضمان)، ssn، start، salary، promotions[{date, salary, note}]
//   الرواتب: payroll ('نعم')، hire_date، pay_salary، raises[{date, from_salary, salary, note}]
//   مشترك:   name، left_date، note، photo_asset
window.hr = (() => {
  'use strict';
  const EMP = 'data/hr/employees', DOCS = 'data/hr/docs', YEARS = 2, MAX = 20 * 1024 * 1024;
  const KINDS = ['البطاقة الوطنية', 'هوية الأحوال المدنية', 'شهادة الجنسية', 'بطاقة السكن', 'جواز السفر', 'الشهادة الدراسية', 'عقد العمل', 'صورة شخصية', 'أخرى'];
  const LEFT = 'غادر', SOON = 'سيتم الاحتساب قريباً', MISS = 'بيانات ناقصة', ACTIVE = 'نشط';
  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const k in props || {}) k in e && k !== 'list' ? e[k] = props[k] : e.setAttribute(k, props[k]);
    e.append(...kids.flat().filter((x) => x != null && x !== false)); return e;
  };

  // ---------- أرقام وتواريخ ----------
  const num = (v) => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;
  const fmt = (v) => v == null ? '—' : Number(v).toLocaleString('en-US');
  const isD = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const show = (s) => isD(s) ? `${+s.slice(8)}/${+s.slice(5, 7)}/${s.slice(0, 4)}` : '—';
  const pad = (x) => String(x).padStart(2, '0');
  const iso = (y, m, d) => { const t = new Date(Date.UTC(y, m, d)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
  const ms = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const DAY = 86400000;
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const addYears = (s, n) => { const y = +s.slice(0, 4) + n, m = +s.slice(5, 7); return `${y}-${pad(m)}-${pad(Math.min(+s.slice(8), new Date(Date.UTC(y, m, 0)).getUTCDate()))}`; };
  const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  function span(from, to) {
    if (!isD(from) || from > to) return null;
    const [y1, m1, d1] = from.split('-').map(Number), [y2, m2, d2] = to.split('-').map(Number);
    let months = (y2 - y1) * 12 + (m2 - m1); if (d2 < d1) months -= 1; months = Math.max(0, months);
    const ay = y1 + Math.floor((m1 - 1 + months) / 12), am = (m1 - 1 + months) % 12;
    const anchor = Date.UTC(ay, am, Math.min(d1, new Date(Date.UTC(ay, am + 1, 0)).getUTCDate()));
    return `${Math.floor(months / 12)} سنة ${months % 12} شهر ${Math.max(0, Math.round((ms(to) - anchor) / DAY))} يوم`;
  }

  // ---------- الحساب لكل موظف ----------
  function view(e, now = today()) {
    const left = isD(e.left_date) && e.left_date <= now, end = left ? e.left_date : now;
    const v = { id: e.id, name: e.name || '—', entity: e.entity || null, photo: e.photo_asset || null, note: e.note || null, left, left_date: e.left_date || null, reg: e.entity === 'شركة' || e.entity === 'منظمة', pay: e.payroll === 'نعم' };
    if (v.reg) {
      const steps = (e.promotions || []).map((p) => ({ date: p.date, salary: num(p.salary) })).filter((p) => isD(p.date) && p.salary != null && p.date <= now).sort(byDate);
      v.ssn = e.ssn || null; v.start = e.start || null; v.salary_start = num(e.salary);
      v.current_salary = steps.length ? steps[steps.length - 1].salary : v.salary_start;
      const miss = [];
      if (!/^\d{8,}$/.test(String(e.ssn || '').trim())) miss.push('رقم الضمان');
      if (!e.start) miss.push('تاريخ الاحتساب');
      if (v.salary_start == null) miss.push('الراتب');
      v.missing = miss.join('، ') || null;
      v.status = left ? LEFT : isD(e.start) && e.start > now ? SOON : miss.length ? MISS : ACTIVE;
      v.current = v.status === ACTIVE || v.status === MISS;
      v.service = span(e.start, end);
    }
    if (v.pay) {
      const all = (e.raises || []).map((r) => ({ ...r, salary: num(r.salary), from_salary: num(r.from_salary) })).filter((r) => isD(r.date) && r.salary != null).sort(byDate);
      const done = all.filter((r) => r.date <= now), last = done[done.length - 1];
      v.raises = all; v.count = done.length; v.last = last || null; v.hire_date = e.hire_date || null;
      v.actual = last ? last.salary : num(e.pay_salary);
      // إذا المبلغ السابق ما مكتوب بالترقية، ناخذه من الترقية اللي قبلها أو من راتبه الأول
      v.before = last ? last.from_salary ?? (done.length > 1 ? done[done.length - 2].salary : num(e.pay_salary)) : null;
      v.waiting = isD(e.hire_date) && e.hire_date > now;
      v.worked = span(e.hire_date, end);
      v.next = all.find((r) => r.date > now) || null; // ترقية مسجلة بتاريخ جاي
      v.base = last ? last.date : isD(e.hire_date) ? e.hire_date : null;
      v.due = v.base ? addYears(v.base, YEARS) : null;
      v.is_due = !left && !v.next && !!v.due && v.due <= now;
      v.progress = v.due ? Math.max(0, Math.min(1, (ms(now) - ms(v.base)) / (ms(v.due) - ms(v.base)))) : 0;
    }
    return v;
  }

  // ---------- الحالة العامة ----------
  const store = { employees: null, docs: null }, subs = [];
  const emp = (id) => (store.employees || []).find((e) => e.id === id) || null;
  const staff = () => (store.employees || []).map((e) => view(e));
  let tab = 'social', filter = null, profileId = null, asked = null, notice = '';

  const pill = (text, cls) => el('span', { className: 'pill ' + (cls || '') }, text);
  const statusCls = { [ACTIVE]: 'ok', [MISS]: 'warn', [SOON]: 'info', [LEFT]: '' };
  const statusTxt = (s) => s === SOON ? 'قريباً' : s === MISS ? 'ناقص' : s;
  const countTxt = (n) => n === 0 ? 'بلا ترقيات' : n === 1 ? 'ترقية وحدة' : n === 2 ? 'ترقيتين' : n <= 10 ? `${n} ترقيات` : `${n} ترقية`;
  const change = (from, to) => [from != null && el('bdi', {}, fmt(from)), from != null && ' ← ', el('bdi', {}, fmt(to))];
  const byName = (a, b) => a.name.localeCompare(b.name, 'ar');
  const blobUrl = (id) => /^[A-Za-z0-9_-]+$/.test(String(id || '')) ? '/_blob/' + id : null;
  const face = (v) => el('div', { className: 'face', 'aria-hidden': 'true' }, blobUrl(v.photo) ? el('img', { src: blobUrl(v.photo), alt: '' }) : v.name.trim()[0] || '؟');

  // ---------- التبويبات: الأرقام والفلاتر والبطاقات ----------
  const order = { [ACTIVE]: 0, [MISS]: 1, [SOON]: 2, [LEFT]: 3 };
  const TABS = {
    social: {
      rows: (s) => s.filter((v) => v.reg && !v.left).sort((a, b) => order[a.status] - order[b.status] || byName(a, b)),
      big: { key: 'current', label: 'الموظفين الحاليين', value: (r) => fmt(r.length) },
      stats: ['co', 'org', 'soon'], chips: ['all', 'missing'],
      filters: {
        all: ['الكل', () => true], current: ['الموظفين الحاليين', (v) => v.current],
        co: ['شركة', (v) => v.current && v.entity === 'شركة'], org: ['منظمة', (v) => v.current && v.entity === 'منظمة'],
        soon: ['قريباً', (v) => v.status === SOON], missing: ['ناقص بيانات', (v) => !!v.missing],
      },
      card: (v) => ({
        cls: statusCls[v.status], amount: fmt(v.current_salary), pill: pill(statusTxt(v.status), statusCls[v.status]),
        sub: `${v.entity}، ` + (v.left_date ? `يخرج ${show(v.left_date)}` : v.start ? `من ${show(v.start)}` : 'بلا تاريخ'),
        extra: v.missing ? `ينقصه: ${v.missing}` : null,
      }),
    },
    salaries: {
      rows: (s) => s.filter((v) => !v.left && (v.pay || v.reg)).sort((a, b) => (b.actual ?? -1) - (a.actual ?? -1) || byName(a, b)),
      big: { key: 'all', label: 'مجموع الرواتب الشهري', value: (r) => fmt(r.filter((v) => !v.waiting).reduce((t, v) => t + (v.actual || 0), 0)) + ' د.ع' },
      stats: ['all', 'missing'], chips: ['waiting', 'only'], hideEmpty: true,
      filters: {
        all: ['موظف', (v) => v.pay], missing: ['ناقص راتب', (v) => v.pay && v.actual == null],
        waiting: ['بعدهم ما بدوا', (v) => v.pay && v.waiting], only: ['بالضمان بس، بلا راتب فعلي', (v) => !v.pay],
      },
      card: (v) => v.pay ? {
        cls: v.actual == null ? 'warn' : 'ok', amount: v.actual == null ? '؟' : fmt(v.actual),
        sub: v.waiting ? `يبدأ ${show(v.hire_date)}` : v.hire_date ? `تعيين ${show(v.hire_date)}` : 'بلا تاريخ تعيين',
        pill: v.actual == null ? pill('ناقص راتب', 'warn') : pill(v.worked ? v.worked.replace(/ \d+ يوم$/, '') : 'بلا مدة'),
      } : { cls: '', amount: '—', sub: 'بالضمان بس', pill: pill('بلا راتب فعلي') },
    },
    promotions: {
      rows: (s) => s.filter((v) => v.pay && !v.left).sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || byName(a, b)),
      big: { key: 'due', label: 'مستحقين ترقية هسه', value: (r) => fmt(r.length) },
      stats: ['year', 'nodate'], chips: ['all', 'next'], hideEmpty: true,
      filters: {
        all: ['الكل', () => true], due: ['مستحقين ترقية هسه', (v) => v.is_due],
        year: ['خلال 12 شهر', (v) => !v.next && v.due && !v.is_due && v.due <= addYears(today(), 1)],
        nodate: ['ناقص تاريخ', (v) => !v.due], next: ['ترقيتهم مسجلة', (v) => !!v.next],
      },
      card: (v) => ({
        cls: v.is_due ? 'bad' : v.due || v.next ? 'ok' : 'warn', amount: v.actual == null ? '؟' : fmt(v.actual),
        sub: v.before != null ? `جان ${fmt(v.before)}` : v.actual == null ? 'ناقص راتب' : 'الراتب هسه',
        pill: v.next ? pill(`مسجلة ${show(v.next.date)}`, 'info') : !v.due ? pill('ناقص تاريخ التعيين', 'warn') : v.is_due ? pill(`مستحقة ${show(v.due)}`, 'bad') : pill(`تستحق ${show(v.due)}`, 'ok'),
        bar: v.due && !v.next, raise: v.is_due,
      }),
    },
    // اللي وصل تاريخ خروجه: تبقى تفاصيله هنا وما ينحسب بباقي التبويبات
    left: {
      rows: (s) => s.filter((v) => v.left || isD(v.left_date)).sort((a, b) => b.left_date.localeCompare(a.left_date) || byName(a, b)),
      big: { key: 'all', label: 'الموظفين المغادرين', value: (r) => fmt(r.length) },
      stats: ['co', 'org'], chips: ['none', 'coming'],
      filters: {
        all: ['المغادرون', (v) => v.left], co: ['شركة', (v) => v.left && v.entity === 'شركة'], org: ['منظمة', (v) => v.left && v.entity === 'منظمة'],
        none: ['بدون ضمان', (v) => v.left && !v.reg], coming: ['راح يغادرون', (v) => !v.left],
      },
      card: (v) => ({
        cls: v.left ? '' : 'info', amount: show(v.left_date), pill: v.left ? pill(LEFT) : pill('بعده يشتغل', 'info'),
        sub: [v.entity, (v.worked || v.service || '').replace(/ \d+ يوم$/, '')].filter(Boolean).join('، ') || 'بلا مدة',
      }),
    },
  };
  const barOf = (v) => { const i = el('i'); i.style.width = (v.progress * 100).toFixed(1) + '%'; return el('div', { className: 'bar' + (v.is_due ? ' full' : ''), role: 'img', 'aria-label': `${Math.round(v.progress * 100)}% من مدة الترقية` }, i); };

  function render() {
    const T = TABS[tab]; $('hr').dataset.tab = tab;
    document.querySelectorAll('[data-go]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.go === tab || (tab === 'left' && !b.closest('#sub') && b.dataset.go === 'social'))));
    $('sub').hidden = tab !== 'social' && tab !== 'left';
    $('social-extra').hidden = tab !== 'social'; $('add-btn').hidden = tab === 'left';
    $('big-label').textContent = T.big.label;
    if (!store.employees) return;
    $('left-n').textContent = fmt(staff().filter((v) => v.left).length);
    const rows = T.rows(staff()), pick = (k) => rows.filter(T.filters[k][1]);
    $('big-num').textContent = T.big.value(pick(T.big.key));
    const active = filter || 'all';
    const stat = (k) => { const b = el('button', { type: 'button' }, el('b', {}, fmt(pick(k).length)), el('span', {}, T.filters[k][0])); b.dataset.filter = k; b.setAttribute('aria-pressed', String(filter === k)); return b; };
    const chip = (k) => { const n = pick(k).length; if (k !== 'all' && !n && filter !== k) return null; const b = el('button', { type: 'button' }, T.filters[k][0], el('b', {}, fmt(n))); b.dataset.filter = k; b.setAttribute('aria-pressed', String(active === k)); return b; };
    $('stats').replaceChildren(...T.stats.map(stat));
    $('chips').replaceChildren(...T.chips.map(chip).filter(Boolean));
    const list = pick(active);
    $('list-title').textContent = active === 'all' && tab !== 'left' ? 'كل الموظفين' : `${T.filters[active][0]} (${list.length})`;
    $('cards').replaceChildren(...(list.length ? list.map((v) => {
      const c = T.card(v), name = el('button', { type: 'button', className: 'name' }, v.name); name.dataset.open = v.id;
      const card = el('article', { className: 'card ' + c.cls }, face(v), el('div', {}, name, el('div', { className: 'sub' }, c.sub), c.extra && el('div', { className: 'sub' }, c.extra)), el('div', { className: 'end' }, el('b', {}, c.amount), c.pill));
      if (tab === 'promotions') { const f = el('div', { className: 'foot' }, el('span', { className: 'sub' }, countTxt(v.count)), c.bar && barOf(v)); if (c.raise) { const b = el('button', { type: 'button', className: 'btn main' }, '+ تسجيل ترقية'); b.dataset.raise = v.id; f.append(b); } card.append(f); }
      return card;
    }) : [el('p', { className: 'empty' }, 'ماكو أحد هنا.')]));
    if (tab === 'social') renderExtra(staff().filter((v) => v.reg));
    if (profileId) renderProfile();
  }

  // ---------- المقارنة ورواتب الفترة (الضمان) ----------
  const period = { ent: '' }; // ent فارغة = كلاهما
  function periodRows(from, to) {
    if (!isD(from) || !isD(to)) return [];
    if (from > to) [from, to] = [to, from];
    const t1 = Math.min(ms(to), ms(from) + 366 * 30 * DAY);
    return (store.employees || []).filter((e) => e.entity && isD(e.start) && num(e.salary) != null).map((e) => {
      const steps = [{ date: e.start, salary: num(e.salary) }, ...(e.promotions || []).map((p) => ({ date: p.date, salary: num(p.salary) }))].filter((s) => isD(s.date) && s.salary != null).sort(byDate);
      const hi = Math.min(t1, isD(e.left_date) ? ms(e.left_date) - DAY : Infinity);
      let days = 0, total = 0;
      for (let d = Math.max(ms(from), ms(e.start)); d <= hi; d += DAY) {
        const t = new Date(d), ds = t.toISOString().slice(0, 10); let sal = null;
        for (const s of steps) if (s.date <= ds) sal = s.salary;
        if (sal == null) continue;
        days += 1; total += sal / new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
      }
      return { name: e.name, entity: e.entity, days, total: Math.round(total) };
    }).filter((r) => r.days > 0).sort((a, b) => b.total - a.total);
  }
  const tr = (cells) => el('tr', {}, cells.map((c) => el('td', {}, c)));
  const info = (pairs) => el('div', { className: 'grid' }, pairs.filter(Boolean).map(([k, v]) => el('div', {}, el('span', {}, k), el('b', {}, v))));
  function renderExtra(rows) {
    const year = today().slice(0, 4);
    $('compare-rows').replaceChildren(...['شركة', 'منظمة', 'المجموع'].map((n) => {
      const rs = n === 'المجموع' ? rows : rows.filter((v) => v.entity === n), cur = rs.filter((v) => v.current), sum = cur.reduce((t, v) => t + (v.current_salary || 0), 0);
      return tr([n, fmt(cur.length), fmt(sum), fmt(rs.filter((v) => String(v.start || '').slice(0, 4) === year).length), fmt(rs.filter((v) => v.left).length)]);
    }));
    const list = periodRows(period.from, period.to).filter((r) => !period.ent || r.entity === period.ent), sum = (n) => fmt(list.filter((r) => !n || r.entity === n).reduce((t, r) => t + r.total, 0));
    $('p-sums').replaceChildren(...info(period.ent ? [[`مجموع ال${period.ent} (دينار)`, sum()]] : [['المجموع (دينار)', sum()], ['الشركة', sum('شركة')], ['المنظمة', sum('منظمة')]]).children);
    $('p-rows').replaceChildren(...(list.length ? list.map((r) => tr([r.name, r.entity, fmt(r.days), fmt(r.total)])) : [tr(['ماكو رواتب بهاي الفترة.', '', '', ''])]));
    for (const k of ['from', 'to']) if (document.activeElement !== $('p-' + k)) $('p-' + k).value = period[k];
    document.querySelectorAll('[data-ent]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ent === period.ent)));
    document.querySelectorAll('[data-preset]').forEach((b) => { const [f, t] = preset(b.dataset.preset); b.setAttribute('aria-pressed', String(f === period.from && t === period.to)); });
  }
  function preset(k) {
    const n = today(), Y = +n.slice(0, 4), M = +n.slice(5, 7) - 1;
    return ({ 'this-month': () => [iso(Y, M, 1), iso(Y, M + 1, 0)], 'last-month': () => [iso(Y, M - 1, 1), iso(Y, M, 0)], 'last-3': () => [iso(Y, M - 2, 1), iso(Y, M + 1, 0)], 'last-6': () => [iso(Y, M - 5, 1), iso(Y, M + 1, 0)],
      'this-year': () => [iso(Y, 0, 1), iso(Y, 11, 31)], 'last-year': () => [iso(Y - 1, 0, 1), iso(Y - 1, 11, 31)],
      all: () => [(store.employees || []).map((e) => e.start).filter(isD).sort()[0] || iso(Y, 0, 1), n] })[k]();
  }

  // ---------- ملف الموظف ----------
  const act = (name, text, cls, val) => { const b = el('button', { type: 'button', className: 'btn ' + (cls || '') }, text); b.dataset.act = name; if (val != null) b.dataset.val = val; return b; };
  const logRow = (kind, i, date, text, note) => { const b = el('button', { type: 'button' }, el('span', { className: 'd' }, show(date)), el('span', {}, text), note && el('span', { className: 'd' }, note), el('span', { className: 'edit' }, 'تعديل')); b.dataset.act = 'log'; b.dataset.kind = kind; b.dataset.val = i; return el('li', {}, b); };
  const newest = (a, b) => a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0; // الأحدث بالأعلى
  const plain = (date, text) => el('li', {}, el('span', { className: 'd' }, show(date)), el('span', {}, text));
  // تسلسل الأحداث، الأحدث بالأعلى: المغادرة، بعدها الترقيات، والدخول آخر شي
  function story(e, v, all) {
    const list = [], add = (rank, cls, date, title, text, log) => list.push({ rank, cls, date: isD(date) ? date : '', title, text, log });
    if (all && v.pay) add(0, 'start', v.hire_date, 'التعيين', num(e.pay_salary) != null && ['الراتب الفعلي ', fmt(e.pay_salary)]);
    if (v.reg) {
      add(1, 'in', v.start, 'دخول الضمان', [v.entity, v.salary_start != null && '، راتب ' + fmt(v.salary_start)]);
      let prev = v.salary_start;
      (e.promotions || []).map((p, i) => ({ ...p, i })).sort(byDate).forEach((p) => { add(2, 'up', p.date, 'ترقية براتب الضمان', change(prev, num(p.salary)), ['promotions', p.i]); prev = num(p.salary); });
    }
    if (all && v.pay) v.raises.forEach((r, i) => add(2, 'up', r.date, 'ترقية', change(r.from_salary, r.salary), ['raises', i]));
    if (v.left_date) add(3, 'out', v.left_date, v.left ? 'المغادرة' : 'راح يغادر', v.note);
    list.sort((a, b) => (a.rank === 3) - (b.rank === 3) || a.date.localeCompare(b.date) || a.rank - b.rank).reverse();
    return el('ol', { className: 'story' }, list.map((x) => {
      const kids = [el('b', {}, x.title), el('span', { className: 'd' }, x.date ? show(x.date) : 'بلا تاريخ'), x.text && el('span', { className: 't' }, x.text)];
      if (!x.log) return el('li', { className: x.cls }, el('div', {}, kids));
      const b = el('button', { type: 'button' }, kids, el('span', { className: 'edit' }, 'تعديل')); b.dataset.act = 'log'; b.dataset.kind = x.log[0]; b.dataset.val = x.log[1];
      return el('li', { className: x.cls }, b);
    }));
  }
  function renderProfile() {
    const e = emp(profileId); if (!e) { $('profile').close(); return; }
    const v = view(e), out = [];
    const x = el('button', { type: 'button', className: 'x', 'aria-label': 'إغلاق' }, '✕'); x.dataset.close = '';
    out.push(el('div', { className: 'sheet-head' }, face(v), el('h2', {}, v.name), act('edit', 'تعديل'), x));
    if (notice) out.push(el('p', { className: 'msg good', role: 'status' }, notice));
    if (v.note || v.left_date) out.push(info([v.left_date && ['تاريخ الخروج', show(v.left_date)], v.note && ['ملاحظة', v.note]]));

    // كل تبويبة تعرض تفاصيلها بس: الضمان لحاله، والراتب الفعلي لحاله. والمغادرون تعرض كل المسجل
    const gone = tab === 'left';
    if (gone ? v.pay : tab !== 'social') if (v.pay) {
      const hist = v.raises.map((r, i) => [r.date, logRow('raises', i, r.date, ['ترقية: ', ...change(r.from_salary, r.salary)], r.note)]).reverse().sort(newest).map((x) => x[1]);
      if (v.hire_date) hist.push(plain(v.hire_date, 'التعيين' + (num(e.pay_salary) != null ? ': ' + fmt(e.pay_salary) : '')));
      out.push(el('section', { className: 'sec' }, el('div', { className: 'sec-head' }, el('h3', {}, 'الراتب والترقيات'), act('raise', '+ تسجيل ترقية', 'main')),
        info([['الراتب الفعلي', v.actual == null ? 'ناقص' : fmt(v.actual) + ' د.ع'], ['تاريخ التعيين', v.hire_date ? show(v.hire_date) : 'ناقص'], ['مدة العمل', v.worked || '—'], ['الترقيات المسجلة', fmt(v.count)],
          !v.left && ['الترقية الجاية', v.next ? `مسجلة ${show(v.next.date)}` : !v.due ? 'ناقص التاريخ' : v.is_due ? `مستحقة من ${show(v.due)}` : show(v.due)]]),
        !v.left && v.due && !v.next && el('div', { style: 'margin-top:12px;display:flex' }, barOf(v)),
        !gone && el('ul', { className: 'log' }, hist.length ? hist : el('li', {}, 'بعد ماكو ترقيات مسجلة.'))));
    } else out.push(el('section', { className: 'sec' }, el('div', { className: 'sec-head' }, el('h3', {}, 'الراتب والترقيات'), act('edit-pay', '+ راتبه الفعلي')), el('p', { className: 'empty' }, 'ما عنده راتب فعلي مسجل، فما يطلع بالرواتب والترقيات.')));

    if (gone ? v.reg : tab === 'social') if (v.reg) {
      out.push(el('section', { className: 'sec' }, el('div', { className: 'sec-head' }, el('h3', {}, 'الضمان'), act('ssd-raise', '+ تغيير راتب الضمان')),
        info([['الحالة', v.status], ['الجهة', v.entity], ['رقم الضمان', v.ssn || 'ناقص'], ['راتب الضمان', v.current_salary == null ? 'ناقص' : fmt(v.current_salary) + ' د.ع'], ['تاريخ الاحتساب', v.start ? show(v.start) : 'ناقص'], ['مدة الخدمة', v.service || '—'],
          v.current_salary != null && v.current_salary !== v.salary_start && v.salary_start != null && ['مجموع الزيادات', fmt(v.current_salary - v.salary_start) + ' د.ع']])));
    } else out.push(el('section', { className: 'sec' }, el('div', { className: 'sec-head' }, el('h3', {}, 'الضمان'), act('edit-reg', '+ تسجيله بالضمان')), el('p', { className: 'empty' }, 'ما مسجل بالضمان.')));

    if (gone || (tab === 'social' && v.reg)) out.push(el('section', { className: 'sec' }, el('div', { className: 'sec-head' }, el('h3', {}, 'تسلسل الأحداث')), story(e, v, gone)));

    const docs = (store.docs || []).filter((d) => d.emp_id === e.id).sort((a, b) => String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || '')));
    out.push(el('section', { className: 'sec' }, el('div', { className: 'sec-head' }, el('h3', {}, 'المستمسكات'), act('upload', '+ رفع مستمسك', 'main')),
      docs.length ? el('div', { className: 'docs' }, docs.map((d) => {
        const url = blobUrl(d.asset_id), img = /^image\//.test(d.content_type || '');
        const inner = url && img ? el('img', { src: url, alt: '', loading: 'lazy' }) : /pdf/.test(d.content_type || '') ? 'PDF' : 'ملف';
        const del = act('doc-del', asked === d.id ? 'تأكيد الحذف' : 'حذف', '', d.id); del.className = '';
        return el('div', { className: 'doc' }, url ? el('a', { className: 'thumb', href: url, target: '_blank', rel: 'noopener', 'aria-label': 'فتح ' + (d.kind || 'المستمسك') }, inner) : el('div', { className: 'thumb' }, inner),
          el('p', {}, d.kind || 'مستمسك', el('br'), el('small', {}, [d.title, show(String(d.uploaded_at || '').slice(0, 10))].filter(Boolean).join('، '))), del);
      })) : el('p', { className: 'empty' }, 'بعد ماكو مستمسكات.')));
    out.push(el('section', { className: 'sec acts' }, v.left_date ? act('back', asked === 'back' ? 'تأكيد: يرجع ويه الموظفين' : v.left ? 'رجّعه للموظفين' : 'إلغاء المغادرة') : act('leave', 'تسجيل مغادرة', 'bad')));
    $('profile-body').replaceChildren(...out);
  }
  function openProfile(id) { profileId = id; asked = null; notice = ''; renderProfile(); if (!$('profile').open) $('profile').showModal(); $('profile').scrollTop = 0; }

  // ---------- الحفظ ----------
  const getDb = async () => { const db = await claude.use('db'); if (!db) throw new Error('no db'); return db; };
  const save = async (id, patch) => { const { id: _, ...rest } = emp(id) || {}; const row = { ...rest, ...patch }; await (await getDb()).doc(EMP + '/' + id).set(row); };
  const say = (id, text, cls) => { $(id).textContent = text; $(id).className = 'msg ' + (cls || ''); };
  const why = (e) => { console.error(e); return e && e.code === 'old_script' ? 'السكربت بعده قديم، لازم يتحدّث قبل ما تحفظ الرواتب.' : 'ما انحفظ. تأكد من النت وحاول مرة ثانية.'; };
  const locked = async (form, fn) => { const b = form.querySelector('[type=submit]'); if (b.disabled) return; form.querySelectorAll('.acts button').forEach((x) => { x.disabled = true; }); try { await fn(); } finally { form.querySelectorAll('.acts button').forEach((x) => { x.disabled = false; }); } };
  async function addDoc(empId, { file, kind, title }) {
    const assets = await claude.use('assets'); if (!assets) throw new Error('no assets');
    const up = await assets.upload(file), type = up.contentType || file.type || null;
    await (await getDb()).collection(DOCS).add({ emp_id: empId, kind, title: title || null, file_name: file.name || null, content_type: type, size: up.sizeBytes || file.size || null, asset_id: up.id, uploaded_at: new Date().toISOString() });
    return { id: up.id, type: type || '' };
  }

  // ---------- فورمة الموظف ----------
  const F = ['name', 'entity', 'ssn', 'start', 'salary', 'hire_date', 'pay_salary', 'left_date', 'note'], NUMS = ['salary', 'pay_salary'], DATES = ['start', 'hire_date', 'left_date'];
  let editing = null, queue = [], delAsked = false;
  const toggles = () => { $('reg-fields').hidden = !$('f_reg').checked; $('pay-fields').hidden = !$('f_payroll').checked; };
  const drawQueue = () => $('queue').replaceChildren(...queue.map((q, i) => { const b = el('button', { type: 'button', className: 'btn bad' }, 'إزالة'); b.dataset.unqueue = i; return el('li', {}, [q.kind, q.title, q.file.name].filter(Boolean).join('، '), b); }));
  function openForm(id, tick) {
    const e = id ? emp(id) : null; editing = e ? id : null; queue = []; delAsked = false;
    $('emp-form').reset(); drawQueue(); say('emp-msg', '');
    $('emp-title').textContent = e ? 'تعديل بيانات الموظف' : 'إضافة موظف';
    for (const f of F) $('f_' + f).value = e && e[f] != null ? e[f] : f === 'entity' ? 'شركة' : '';
    $('f_reg').checked = e ? !!e.entity || tick === 'reg' : tab === 'social';
    $('f_payroll').checked = e ? e.payroll === 'نعم' || tick === 'pay' : tab !== 'social';
    $('pay-hint').textContent = e && (e.raises || []).length ? 'راتبه قبل أول ترقية. الراتب الحالي يتغير من سجل الترقيات.' : 'راتبه هسه. الزيادات الجاية تنسجل كترقية.';
    $('left-field').hidden = !e; $('emp-del').hidden = !e; $('emp-del').textContent = 'حذف الموظف';
    // بالتعديل: نخفي قسم التبويبة الثانية إذا الموظف مسجل بيها أصلاً
    const both = e && $('f_reg').checked && $('f_payroll').checked && !tick;
    $('f_reg').closest('fieldset').hidden = both && (tab === 'salaries' || tab === 'promotions'); $('f_payroll').closest('fieldset').hidden = both && tab === 'social';
    toggles(); $('emp-dlg').showModal(); $('emp-dlg').scrollTop = 0;
  }
  const takeFile = (msg) => {
    const file = $('q_file').files[0]; if (!file) return false;
    if (file.size > MAX) { say(msg, 'الملف أكبر من 20 ميغابايت.', 'err'); return null; }
    queue.push({ file, kind: $('q_kind').value, title: $('q_title').value.trim() }); $('q_file').value = ''; $('q_title').value = ''; drawQueue(); return true;
  };
  async function submitEmp() {
    const row = {};
    for (const f of F) { const v = $('f_' + f).value.trim(); row[f] = v === '' ? null : NUMS.includes(f) ? num(v) : v; }
    const bad = (t, f) => { say('emp-msg', t, 'err'); if (f) $(f).focus(); };
    if (!row.name) return bad('اكتب اسم الموظف.', 'f_name');
    if (!$('f_reg').checked && !$('f_payroll').checked) return bad('أشّر وحدة على الأقل: الضمان، أو الرواتب والترقيات.');
    for (const f of [...DATES, ...NUMS]) if (!$('f_' + f).validity.valid) return bad('أكو تاريخ أو رقم مو صحيح.', 'f_' + f);
    if (!$('f_reg').checked) row.entity = null;
    row.payroll = $('f_payroll').checked ? 'نعم' : null;
    const photo = $('f_photo').files[0];
    if (photo && photo.size > MAX) return bad('الصورة أكبر من 20 ميغابايت.');
    if (takeFile('emp-msg') === null) return;
    const id = editing || 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), isNew = !editing;
    say('emp-msg', photo || queue.length ? 'جاري الحفظ ورفع الملفات…' : 'جاري الحفظ…');
    try { if (isNew) { row.promotions = []; row.raises = []; } await save(id, row); } catch (e) { return bad(why(e)); }
    editing = id; // إذا فشل رفع ملف وانضغط حفظ مرة ثانية ما يتكرر الموظف
    let failed = 0;
    if (photo) try { const a = await claude.use('assets'); await save(id, { photo_asset: (await a.upload(photo)).id }); $('f_photo').value = ''; } catch (e) { console.error(e); failed++; }
    const rest = []; for (const q of queue) try { await addDoc(id, q); } catch (e) { console.error(e); rest.push(q); failed++; }
    queue = rest; drawQueue();
    if (failed) return bad('انحفظ الموظف، بس أكو ملف ما انرفع. اضغط حفظ حتى يحاول مرة ثانية.');
    $('emp-dlg').close(); openProfile(id); notice = '✓ انحفظ.'; renderProfile();
  }

  // ---------- فورمة الترقية (الفعلية أو راتب الضمان) ----------
  let raise = null;
  function openRaise(empId, kind, idx) {
    const e = emp(empId); if (!e) return; const v = view(e), cur = idx != null ? (kind === 'raises' ? v.raises : e.promotions)[idx] : null;
    raise = { empId, kind, cur, asked: false }; const real = kind === 'raises';
    $('raise-form').reset(); say('raise-msg', '');
    $('raise-title').textContent = (cur ? 'تعديل ' : real ? 'تسجيل ' : 'تغيير ') + (real ? 'ترقية' : 'راتب الضمان') + `: ${v.name}`;
    $('r-from-field').hidden = !real;
    $('r_date').value = cur ? cur.date : today(); $('r_from').value = (cur ? cur.from_salary : real ? v.actual : null) ?? ''; $('r_salary').value = cur ? cur.salary : ''; $('r_note').value = cur && cur.note || '';
    $('raise-del').hidden = !cur; $('raise-del').textContent = 'حذف';
    $('raise-dlg').showModal(); if (!cur) $('r_salary').focus();
  }
  const same = (a, b) => a.date === b.date && num(a.salary) === num(b.salary) && (a.note || null) === (b.note || null);
  // نبني القائمة من آخر نسخة وقت الحفظ، ونشيل منها السطر اللي ديتعدل
  const without = () => { const list = [...(emp(raise.empId)[raise.kind] || [])]; if (raise.cur) { const i = list.findIndex((x) => same(x, raise.cur)); if (i >= 0) list.splice(i, 1); } return list; };
  async function saveRaise(list, done) {
    say('raise-msg', 'جاري الحفظ…');
    try { await save(raise.empId, { [raise.kind]: list.sort(byDate) }); } catch (e) { return say('raise-msg', why(e), 'err'); }
    $('raise-dlg').close(); openProfile(raise.empId); notice = done; renderProfile();
  }
  async function submitRaise() {
    const date = $('r_date').value, salary = num($('r_salary').value), from_salary = num($('r_from').value);
    if (!isD(date) || !$('r_date').validity.valid || !salary || salary < 0 || !$('r_from').validity.valid) return say('raise-msg', 'اكتب التاريخ والراتب الجديد.', 'err');
    const item = { date, salary, note: $('r_note').value.trim() || null }; if (raise.kind === 'raises') item.from_salary = from_salary;
    await saveRaise([...without(), item], '✓ انحفظت.');
  }

  // ---------- تسجيل المغادرة ----------
  let leaving = null;
  function openLeave(id) {
    const e = emp(id); if (!e) return; leaving = id; $('leave-form').reset(); say('leave-msg', '');
    $('leave-title').textContent = `تسجيل مغادرة: ${e.name}`; $('l_date').value = today(); $('l_note').value = e.note || ''; $('leave-dlg').showModal();
  }
  async function submitLeave() {
    const left_date = $('l_date').value;
    if (!isD(left_date) || !$('l_date').validity.valid) return say('leave-msg', 'اكتب تاريخ الخروج.', 'err');
    say('leave-msg', 'جاري الحفظ…');
    try { await save(leaving, { left_date, note: $('l_note').value.trim() || null }); } catch (e) { return say('leave-msg', why(e), 'err'); }
    $('leave-dlg').close(); openProfile(leaving); notice = left_date <= today() ? '✓ انتقل للمغادرون، تلگاه بتبويبة الضمان.' : `✓ انحفظ. ينتقل للمغادرين يوم ${show(left_date)}.`; renderProfile();
  }

  // ---------- الأحداث ----------
  const setTab = (t, link) => { if (!TABS[t]) return; if (t !== tab) filter = null; tab = t; render(); if (link) try { history.replaceState(null, '', '#' + t); } catch (e) {} };
  function wire() {
    document.querySelectorAll('[data-kinds]').forEach((s) => s.append(...KINDS.map((k) => el('option', {}, k))));
    [period.from, period.to] = preset('this-year');
    $('hr').addEventListener('click', async (ev) => {
      const t = ev.target, b = t.closest('button');
      if (t.tagName === 'DIALOG' && t.id === 'profile') { t.close(); return; } // ضغطة برا ملف الموظف تسده
      if (!b) return; const d = b.dataset;
      if (d.go) setTab(d.go, true);
      else if (d.filter) { filter = filter === d.filter || d.filter === 'all' ? null : d.filter; render(); }
      else if (b.id === 'big') { const k = TABS[tab].big.key; filter = filter === k || k === 'all' ? null : k; render(); }
      else if (b.id === 'add-btn') openForm(null);
      else if (d.open) openProfile(d.open);
      else if (d.raise) openRaise(d.raise, 'raises');
      else if ('close' in d) b.closest('dialog').close();
      else if (d.preset) { [period.from, period.to] = preset(d.preset); render(); }
      else if ('ent' in d) { period.ent = d.ent; render(); }
      else if (d.unqueue) { queue.splice(+d.unqueue, 1); drawQueue(); }
      else if (b.id === 'q_add') { say('emp-msg', ''); if (takeFile('emp-msg') === false) say('emp-msg', 'اختار الملف أول.', 'err'); }
      else if (b.id === 'emp-del') {
        if (!delAsked) { delAsked = true; b.textContent = 'تأكيد: ينحذف من كل التبويبات'; return; }
        locked($('emp-form'), async () => { try { await (await getDb()).doc(EMP + '/' + editing).delete(); profileId = null; $('emp-dlg').close(); if ($('profile').open) $('profile').close(); } catch (e) { say('emp-msg', why(e), 'err'); } });
      } else if (b.id === 'raise-del') {
        if (!raise.asked) { raise.asked = true; b.textContent = 'تأكيد الحذف'; return; }
        locked($('raise-form'), () => saveRaise(without(), '✓ انحذفت.'));
      } else if (d.act === 'edit') openForm(profileId);
      else if (d.act === 'edit-pay') openForm(profileId, 'pay');
      else if (d.act === 'edit-reg') openForm(profileId, 'reg');
      else if (d.act === 'raise') openRaise(profileId, 'raises');
      else if (d.act === 'ssd-raise') openRaise(profileId, 'promotions');
      else if (d.act === 'log') openRaise(profileId, d.kind, +d.val);
      else if (d.act === 'leave') openLeave(profileId);
      else if (d.act === 'back') {
        if (asked !== 'back') { asked = 'back'; renderProfile(); return; }
        b.disabled = true; try { await save(profileId, { left_date: null }); notice = '✓ رجع ويه الموظفين الحاليين.'; } catch (e) { notice = why(e); }
        asked = null; if (profileId) renderProfile();
      }
      else if (d.act === 'upload') { $('up-form').reset(); say('up-msg', ''); $('up-dlg').showModal(); }
      else if (d.act === 'doc-del') {
        if (asked !== d.val) { asked = d.val; renderProfile(); return; }
        b.disabled = true; const doc = store.docs.find((x) => x.id === d.val);
        try { await (await getDb()).doc(DOCS + '/' + d.val).delete(); const a = await claude.use('assets'); if (a && doc && doc.asset_id) await a.delete(doc.asset_id).catch(() => {}); notice = '✓ انحذف المستمسك.'; } catch (e) { console.error(e); notice = 'ما انحذف المستمسك. حاول مرة ثانية.'; }
        asked = null; if (profileId) renderProfile();
      }
    });
    $('profile').addEventListener('close', () => { profileId = null; });
    $('f_reg').onchange = $('f_payroll').onchange = toggles;
    for (const k of ['from', 'to']) $('p-' + k).onchange = (ev) => { if (isD(ev.target.value) && ev.target.validity.valid) { period[k] = ev.target.value; render(); } };
    const onSubmit = (id, fn) => $(id).addEventListener('submit', (ev) => { ev.preventDefault(); locked(ev.target, fn); });
    onSubmit('emp-form', submitEmp); onSubmit('raise-form', submitRaise); onSubmit('leave-form', submitLeave);
    onSubmit('up-form', async () => {
      const file = $('u_file').files[0], id = profileId, kind = $('u_kind').value;
      if (!file || file.size > MAX) return say('up-msg', 'اختار صورة أو PDF أقل من 20 ميغابايت.', 'err');
      say('up-msg', 'جاري الرفع…');
      try { const up = await addDoc(id, { file, kind, title: $('u_title').value.trim() }); if (kind === 'صورة شخصية' && /^image\//.test(up.type)) await save(id, { photo_asset: up.id }); } catch (e) { console.error(e); return say('up-msg', 'ما انرفع الملف. حاول مرة ثانية.', 'err'); }
      $('up-dlg').close(); notice = '✓ انرفع المستمسك.'; if (profileId) renderProfile();
    });
    addEventListener('hashchange', () => setTab(location.hash.slice(1)));
    setTab(location.hash.slice(1)); render();
  }

  // إذا نزلت نسخة جديدة والفورمة مفتوحة (داخل Claude) نرجّع اللي انكتب، ما عدا رقم الضمان
  let saved = null;
  const FORMV = ['f_reg', 'f_payroll', ...F.filter((f) => f !== 'ssn').map((f) => 'f_' + f)], RV = ['r_date', 'r_from', 'r_salary', 'r_note'];
  const grab = (ids) => Object.fromEntries(ids.map((i) => [i, $(i).type === 'checkbox' ? $(i).checked : $(i).value]));
  const put = (vals) => { for (const i in vals) if ($(i)) $(i).type === 'checkbox' ? $(i).checked = vals[i] : $(i).value = vals[i]; };
  const hot = window.claude && claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ tab, filter, profileId, form: $('emp-dlg').open ? { id: editing, v: grab(FORMV) } : null, raise: $('raise-dlg').open && !raise.cur ? { id: raise.empId, kind: raise.kind, v: grab(RV) } : null }));
  if (hot && hot.ready) hot.ready((d) => { saved = d && d.tab ? d : null; restore(); });
  function restore() {
    if (!saved || !store.employees) return; const s = saved; saved = null;
    tab = TABS[s.tab] ? s.tab : tab; filter = s.filter in TABS[tab].filters ? s.filter : null; render();
    if (s.profileId && emp(s.profileId)) openProfile(s.profileId);
    if (s.form && (!s.form.id || emp(s.form.id))) { openForm(s.form.id); put(s.form.v); toggles(); }
    if (s.raise && emp(s.raise.id)) { openRaise(s.raise.id, s.raise.kind); put(s.raise.v); }
  }

  async function start() {
    wire();
    const db = await claude.use('db');
    if (!db) { $('cards').replaceChildren(el('p', { className: 'empty' }, 'ما انفتحت البيانات. سجّل دخول وافتح الصفحة من جديد.')); return; }
    for (const [n, path] of [['employees', EMP], ['docs', DOCS]]) db.collection(path).onSnapshot((s) => { store[n] = s.docs.map((d) => ({ ...d.data(), id: d.id })); render(); if (n === 'employees') restore(); subs.forEach((f) => f()); }, (e) => console.error(e));
  }
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();

  // تبويبات شيت التقارير (الشركة، المنظمة، الملخص): بيانات الضمان بس
  function reportSheets() {
    const HEAD = ['الاسم', 'رقم الضمان', 'تاريخ الاحتساب', 'الراتب عند التعيين', 'الراتب الحالي', 'الترقيات', 'الحالة', 'تاريخ الخروج', 'ملاحظة'];
    const all = staff(), byId = new Map(all.map((v) => [v.id, v]));
    const page = (ent) => {
      const rows = [HEAD, ...store.employees.filter((e) => e.entity === ent).sort((a, b) => String(a.id).localeCompare(String(b.id))).map((e) => { const v = byId.get(e.id); return [e.name || '', e.ssn || '', e.start || '', e.salary ?? '', v.current_salary ?? '', (e.promotions || []).map((p) => p.date + ': ' + p.salary).join(' | '), v.status, e.left_date || '', e.note || '']; })];
      while (rows.length < 100) rows.push(Array(9).fill('')); return rows;
    };
    const sum = ['شركة', 'منظمة'].map((n) => { const r = all.filter((v) => v.entity === n && v.current); return [n, r.length, r.reduce((t, v) => t + (v.current_salary || 0), 0)]; });
    return { 'الشركة': page('شركة'), 'المنظمة': page('منظمة'), 'الملخص': [['الجهة', 'الموظفون الحاليون', 'إجمالي الرواتب الشهرية'], ...sum] };
  }
  return { onData: (f) => subs.push(f), employees: () => store.employees, docs: () => store.docs, reportSheets, view };
})();
