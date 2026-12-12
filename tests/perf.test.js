// Performance check on a mid-sized school: 1,000 students, 5 classes, ~8 subjects, 2 evaluations (~16,000 mark rows).
// The mock has no network latency, so we measure (a) wall time of OUR code and (b) the number of spreadsheet calls, which is what costs time on real Google Sheets.
const assert = require('assert');
const { populated } = require('./fixture');
let passed = 0; const report = [];
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n   ')); process.exitCode = 1; } }
const F = populated({ students: 1, publish: false }), { env, A, y } = F, run = env.run;
const STUDENTS = Number(process.env.PERF_STUDENTS || 1000);
function measure(label, fn, budget) {
  const c0 = env.store.calls.read + env.store.calls.write, t0 = process.hrtime.bigint(), r = fn(), ms = Number(process.hrtime.bigint() - t0) / 1e6, calls = env.store.calls.read + env.store.calls.write - c0;
  report.push({ label, ms: Math.round(ms), calls }); if (budget) { assert.ok(calls <= budget.calls, label + ': ' + calls + ' sheet calls, budget ' + budget.calls); assert.ok(ms <= budget.ms, label + ': ' + Math.round(ms) + ' ms, budget ' + budget.ms); } return r;
}
console.log('Performance (' + STUDENTS + ' students)');
const classes = A('classes.list', { academicYearId: y }).data.classes, E1 = F.E1, E2 = F.evs[1];
t('seed ' + STUDENTS + ' students and their marks in bulk', () => {
  const per = Math.floor(STUDENTS / classes.length), stu = [], marks = [];
  classes.forEach((c, ci) => { const m = A('marks.matrix', { evaluationId: E1.id, classId: c.id }).data;
    for (let i = 1; i <= per; i++) { const id = 'P' + c.name + '_' + i; stu.push({ StudentId: id, academicYearId: y, fullName: 'Pupil ' + c.name + '-' + i, classId: c.id, sectionId: c.sections[0].id, rollNo: i + 1, dob: '2012-01-' + String(1 + i % 27).padStart(2, '0'), fatherName: 'F', motherName: 'M', address: '', contact: '', photoFileId: '', status: 'ACTIVE', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      [E1, E2].forEach(ev => m.columns.forEach(col => marks.push({ studentId: id, evaluationId: ev.id, subjectId: col.subjectId, theoryMarks: col.componentType === 'PRACTICAL' ? '' : Math.round(col.fullTheory * (0.4 + ((i * 7 + ci) % 60) / 100)), practicalMarks: col.componentType === 'THEORY' ? '' : Math.round(col.fullPractical * 0.8), state: 'DRAFT', updatedAt: new Date().toISOString(), updatedBy: 'seed' }))); } });
  env.sandbox.__stu = stu; env.sandbox.__marks = marks; run('dbInsertMany_("Students", __stu, "stu"); dbInsertMany_("Marks", __marks, "mrk");'); console.log('     rows: students=' + run('dbAll_("Students").length') + ' marks=' + run('dbAll_("Marks").length'));
  assert.ok(run('dbAll_("Students").length') >= STUDENTS);
});
const C = classes[0];
t('marks matrix for a class of ~200', () => { const r = measure('marks.matrix (1 class)', () => A('marks.matrix', { evaluationId: E1.id, classId: C.id }), { calls: 40, ms: 3000 }); assert.ok(r.data.students.length >= Math.floor(STUDENTS / 5)); });
t('saving a full page of marks (50 students x subjects)', () => { const m = A('marks.matrix', { evaluationId: E2.id, classId: C.id }).data, cells = []; m.students.slice(0, 50).forEach(s => m.columns.forEach(col => { const cur = s.cells[col.subjectId]; cells.push({ studentId: s.studentId, subjectId: col.subjectId, theory: col.componentType === 'PRACTICAL' ? '' : Math.round(col.fullTheory * .5), practical: col.componentType === 'THEORY' ? '' : Math.round(col.fullPractical * .5), baseVersion: cur ? cur.v : '' }); }));
  const r = measure('marks.save (' + cells.length + ' cells)', () => A('marks.save', { evaluationId: E2.id, classId: C.id, cells }), { calls: 60, ms: 5000 }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); });
t('results calculation and ranking for one class', () => { const a = measure('results.calculate (1 class)', () => A('results.list', { evaluationId: E1.id, classId: C.id }), { calls: 60, ms: 6000 }); assert.ok(a.ok); const r = measure('ranking.list (1 class)', () => A('ranking.list', { evaluationId: E1.id, classId: C.id }), { calls: 80, ms: 6000 }); assert.ok(r.ok); });
t('health check for the whole evaluation', () => { const r = measure('health.run (all classes)', () => A('health.run', { evaluationId: E1.id }), { calls: 200, ms: 15000 }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); });
t('publish all ' + STUDENTS + ' results (snapshot + QR tokens)', () => { env.reauth(); if (process.env.DBG) console.log(JSON.stringify(A('health.run', { evaluationId: E1.id }).data.issues.filter(i => i.severity === 'CRITICAL')).slice(0, 700)); const st = measure('publish.status (pending diff)', () => A('publish.status', { evaluationId: E1.id }), { calls: 300, ms: 20000 }); assert.ok(st.ok); const r = measure('publish.run (' + STUDENTS + ' students)', () => A('publish.run', { evaluationId: E1.id, confirm: 'PUBLISH', acknowledgeWarnings: true }), { calls: 400, ms: 30000 }); assert.ok(r.ok, JSON.stringify(r).slice(0, 300)); assert.ok(r.data.snapshots >= STUDENTS); });
t('public result lookup stays fast with every result published', () => {
  const crypto = require('crypto'); const solve = ch => { for (let i = 0; ; i++) { const h = crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex'); let b = 0; for (const x of h) { const v = parseInt(x, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } if (b >= ch.d) return String(i); } };
  const sid = 'P' + C.name + '_7', dob = run('dbAll_("Students").filter(function(s){return s.StudentId=="' + sid + '"})[0].dob'); const ch = env.call({ action: 'public.challenge' }).data, pow = solve(ch);
  const r = measure('public.checkResult', () => env.call({ action: 'public.checkResult', studentId: sid, dob, classId: C.name, evaluation: '1', challenge: ch, pow }), { calls: 25, ms: 3000 }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); });
t('result PDFs: one class (~200 pages) within the page cap', () => { const r = measure('publish.pdf (1 class)', () => A('publish.pdf', { evaluationId: E1.id, classId: C.id }), { calls: 60, ms: 60000 }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); assert.ok(r.data.pages >= 190 && r.data.pages <= 300); report.push({ label: '  (PDF size)', ms: 0, calls: Math.round(r.data.base64.length * 0.75 / 1024) + ' KB' }); });
t('analytics, attendance-free dashboards stay bounded', () => { const r = measure('analytics.overview (1 class)', () => A('analytics.overview', { evaluationId: E1.id, classId: C.id }), { calls: 120, ms: 10000 }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); });
t('backup, verify and restore at this size', () => {
  const b = measure('backup.create', () => A('backup.create', {}), { calls: 120, ms: 20000 }); assert.ok(b.ok); const mb = (run('dbAll_("Backup_Log")')[0] && JSON.parse(run('dbAll_("Backup_Log")')[0].details).sizeBytes / 1048576).toFixed(1); report.push({ label: '  (backup file size)', ms: 0, calls: mb + ' MB' });
  const v = measure('backup.verify', () => A('backup.verify', { backupId: b.data.backup.id }), { calls: 12, ms: 10000 }); assert.ok(v.ok && v.data.ok);
  env.reauth(); const r = measure('backup.restore (incl. safety backup)', () => A('backup.restore', { backupId: b.data.backup.id, confirm: 'RESTORE' }), { calls: 400, ms: 60000 }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); });
console.log('\n  Operation'.padEnd(46) + 'time(ms)'.padStart(10) + 'sheet calls'.padStart(14)); report.forEach(r => console.log('  ' + r.label.padEnd(44) + String(r.ms).padStart(10) + String(r.calls).padStart(14)));
console.log('\n' + passed + ' checks passed');
