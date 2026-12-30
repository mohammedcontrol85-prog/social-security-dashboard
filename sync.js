// يحدّث شيت التقارير بعد كل تغيير (عن طريق السكربت).
(async () => {
  const msg = document.getElementById('sync-msg'), btn = document.getElementById('sync-now'), say = (t) => { msg.textContent = t; };
  const db = await claude.use('db'), mcp = await claude.use('mcp');
  let busy = false, again = false, timer, failed = false;
  async function run(force) {
    if (busy) { again = true; return; }
    if (!hr.employees() || !hr.employees().length) return;
    busy = true;
    try {
      const sheets = hr.reportSheets(), hash = JSON.stringify(sheets), ref = db.doc('data/hr/sync/state'), st = await ref.get();
      if (force || !st.exists || st.data().hash !== hash) { say('جاري تحديث شيت التقارير…'); await mcp.report(sheets); await ref.set({ hash }); }
      failed = false; say('✓ البيانات محفوظة بالشيت والدرايف، ' + new Date().toLocaleTimeString('ar-IQ'));
    } catch (e) { failed = true; again = false; console.error(e); say('ما كمل تحديث الشيت: ' + (e.message || e.code) + '. اضغط «مزامنة الآن».'); }
    busy = false; if (again) { again = false; schedule(); }
  }
  function schedule() { if (failed) return; clearTimeout(timer); timer = setTimeout(() => run(false), 1500); }
  hr.onData(schedule); btn.onclick = () => { failed = false; run(true); }; schedule();
})();
