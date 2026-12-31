/**
 * إدارة الموظفين (الضمان، الرواتب، الترقيات) — واجهة بيانات فوق Google Sheet + ملفات المستمسكات بالدرايف.
 * التبويبات: employees و promotions (راتب الضمان) و raises (الترقيات الفعلية) و docs و folders (الصف الأول عناوين الأعمدة).
 * الرمز السري يتخزن في Script Properties باسم KEY.
 */
// «الضمان الاجتماعي - بيانات الموقع»
const SHEET_ID = '1vVOw0-wYGD5yYaLu0OXR0v08dNDNtnUV1wpyjtFEMv8';
// الفولدر الرئيسي: فيه فولدر لكل موظف
const ROOT_ID = '10niJucy0tYZImWl4zc6ncw37aVvdtz37';
const UPLOADS_NAME = 'مرفقات الموقع';
// شيت التقارير القديم (تبويبات الشركة، المنظمة، الملخص) — السكربت يكتب بيه بس هالتبويبات
const REPORT_SHEET_ID = '1MX1QOYGzLbMUx-fwELC1dwUajpBNrKhTJrrcQbpAsX0';
const REPORT_TABS = ['الشركة', 'المنظمة', 'الملخص'];

// نسخة السكربت: الموقع يتأكد منها قبل ما يحفظ الرواتب
const VERSION = 2;
const COLS = {
  employees: ['id', 'name', 'entity', 'status', 'ssn', 'start', 'salary', 'left_date', 'note', 'photo_asset', 'payroll', 'hire_date', 'pay_salary'],
  promotions: ['id', 'emp_id', 'date', 'salary', 'note'],
  raises: ['id', 'emp_id', 'date', 'from_salary', 'salary', 'note'],
  docs: ['id', 'emp_id', 'kind', 'title', 'file_name', 'content_type', 'size', 'drive_id', 'uploaded_at'],
  folders: ['id', 'drive_id'],
};
const NUM = { salary: 1, size: 1, from_salary: 1, pay_salary: 1 };
// قوائم الموظف المحفوظة بتبويبات منفصلة
const LISTS = ['promotions', 'raises'];

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function checkKey_(key) {
  const real = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!real || key !== real) throw new Error('bad_key');
}
function sheet_(name) {
  if (!COLS[name]) throw new Error('bad_collection');
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, COLS[name].length).setValues([COLS[name]]);
  }
  return sh;
}
function readAll_(name) {
  const sh = sheet_(name), cols = COLS[name];
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, cols.length).getDisplayValues()
    .filter(r => r[0] !== '')
    .map(r => {
      const o = {};
      cols.forEach((c, i) => {
        let v = r[i];
        if (v === '') v = null;
        else if (NUM[c]) v = Number(v);
        o[c] = v;
      });
      o.id = String(o.id);
      return o;
    });
}
function findRow_(sh, id) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  const ids = sh.getRange(2, 1, n, 1).getDisplayValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return -1;
}
function toRow_(name, id, data) {
  return COLS[name].map(c => {
    if (c === 'id') return id;
    const v = data[c];
    return v === undefined || v === null ? '' : String(v);
  });
}
function writeRow_(name, id, data) {
  const sh = sheet_(name), row = findRow_(sh, id), vals = [toRow_(name, id, data)];
  const target = row < 0 ? sh.getRange(sh.getLastRow() + 1, 1, 1, COLS[name].length) : sh.getRange(row, 1, 1, COLS[name].length);
  target.setNumberFormat('@').setValues(vals);
}
function deleteRow_(name, id) {
  const sh = sheet_(name), row = findRow_(sh, id);
  if (row > 0) sh.deleteRow(row);
}
function newId_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 20); }

// ---------- الموظفين مع الترقيات ----------
function employees_() {
  const lists = {};
  LISTS.forEach(t => { lists[t] = readAll_(t); });
  return readAll_('employees').map(e => {
    LISTS.forEach(t => {
      e[t] = lists[t].filter(p => p.emp_id === e.id)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map(p => { const o = Object.assign({}, p); delete o.id; delete o.emp_id; return o; });
    });
    return e;
  });
}
function setList_(tab, empId, list) {
  const sh = sheet_(tab);
  const n = sh.getLastRow() - 1;
  if (n > 0) {
    const ids = sh.getRange(2, 2, n, 1).getDisplayValues();
    for (let i = ids.length - 1; i >= 0; i--) if (ids[i][0] === empId) sh.deleteRow(i + 2);
  }
  (list || []).forEach(p => writeRow_(tab, newId_(), Object.assign({}, p, { emp_id: empId })));
}
function saveEmployee_(id, data) {
  // صفحة قديمة مفتوحة عند أحد ما تعرف حقول الرواتب، فنحافظ على الموجود بدل ما نفرّغه
  const cur = readAll_('employees').find(x => x.id === id) || {};
  const row = Object.assign({}, data);
  ['payroll', 'hire_date', 'pay_salary'].forEach(c => { if (row[c] === undefined) row[c] = cur[c]; });
  writeRow_('employees', id, row);
  LISTS.forEach(t => { if (data[t] !== undefined) setList_(t, id, data[t]); });
}

// ---------- الملفات ----------
function uploadsFolder_() {
  const root = DriveApp.getFolderById(ROOT_ID), it = root.getFoldersByName(UPLOADS_NAME);
  return it.hasNext() ? it.next() : root.createFolder(UPLOADS_NAME);
}
function empFolder_(empId) {
  const f = readAll_('folders').find(x => x.id === empId);
  if (f && f.drive_id) { try { return DriveApp.getFolderById(f.drive_id); } catch (e) {} }
  const emp = readAll_('employees').find(x => x.id === empId);
  const folder = DriveApp.getFolderById(ROOT_ID).createFolder((emp && emp.name) || empId);
  writeRow_('folders', empId, { drive_id: folder.getId() });
  return folder;
}
function extOf_(type) {
  return ({ 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[type] || 'bin';
}

// ---------- تقارير الشيت القديم ----------
function writeReport_(tabs) {
  const ss = SpreadsheetApp.openById(REPORT_SHEET_ID);
  Object.keys(tabs).forEach(name => {
    if (REPORT_TABS.indexOf(name) < 0) return;
    const rows = tabs[name];
    if (!rows || !rows.length) return;
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows.map(r => r.map(v => v === null || v === undefined ? '' : v)));
  });
}

function doGet(e) {
  try {
    checkKey_(e.parameter.key);
    return out_({ ok: true, v: VERSION, employees: employees_(), docs: readAll_('docs') });
  } catch (err) {
    return out_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const b = JSON.parse(e.postData.contents);
    checkKey_(b.key);
    // الملفات ما تحتاج قفل الشيت
    if (b.op === 'upload') {
      const blob = Utilities.newBlob(Utilities.base64Decode(b.b64), b.type || 'application/octet-stream', b.name || 'file');
      const f = uploadsFolder_().createFile(blob);
      return out_({ ok: true, id: f.getId(), size: f.getSize(), type: blob.getContentType() });
    }
    if (b.op === 'file') {
      const ok = readAll_('docs').some(d => d.drive_id === b.id) || readAll_('employees').some(x => x.photo_asset === b.id);
      if (!ok) throw new Error('not_found');
      const blob = DriveApp.getFileById(b.id).getBlob();
      return out_({ ok: true, type: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) });
    }
    lock.waitLock(20000);
    if (b.op === 'report') { writeReport_(b.tabs || {}); return out_({ ok: true }); }
    const col = b.col;
    let id = b.id ? String(b.id) : '';
    if (b.op === 'add') {
      id = newId_();
      const data = Object.assign({}, b.data);
      if (col === 'docs' && data.drive_id && data.emp_id) {
        // ننقل الملف من «مرفقات الموقع» لفولدر الموظف
        const file = DriveApp.getFileById(data.drive_id);
        file.moveTo(empFolder_(data.emp_id));
        file.setName([data.kind, data.title].filter(Boolean).join(' - ') + '.' + extOf_(data.content_type));
      }
      if (col === 'employees') saveEmployee_(id, data); else writeRow_(col, id, data);
    } else if (b.op === 'set' || b.op === 'update') {
      let data = b.data;
      if (b.op === 'update') {
        const cur = (col === 'employees' ? employees_() : readAll_(col)).find(x => x.id === id);
        if (!cur) throw new Error('not_found');
        data = Object.assign(cur, b.data);
      }
      if (col === 'employees') saveEmployee_(id, data); else writeRow_(col, id, data);
    } else if (b.op === 'delete') {
      if (col === 'docs') {
        const d = readAll_('docs').find(x => x.id === id);
        if (d && d.drive_id) { try { DriveApp.getFileById(d.drive_id).setTrashed(true); } catch (x) {} }
      }
      if (col === 'employees') LISTS.forEach(t => setList_(t, id, []));
      deleteRow_(col, id);
    } else {
      throw new Error('bad_op');
    }
    return out_({ ok: true, id: id });
  } catch (err) {
    return out_({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}
