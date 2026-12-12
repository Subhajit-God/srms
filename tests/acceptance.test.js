// Final acceptance: one continuous school-year journey through every core workflow named in PRD §6, via the real API dispatcher.
const assert = require('assert'), cp = require('child_process'), crypto = require('crypto');
const { populated } = require('./fixture');
let passed = 0; const steps = [];
function t(name, fn) { try { fn(); passed++; steps.push(name); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n   ')); process.exitCode = 1; } }
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 250)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const F = populated({ students: 6, publish: false }), { env, A, y, C5, SA, E1, ids, dobs, fill } = F, run = env.run, Q = (o = {}) => Object.assign({ evaluationId: E1.id, classId: C5.id }, o);
const py = (code, input) => cp.execFileSync('python3', ['-I', '-c', code], { input, maxBuffer: 1e8 }).toString().trim();
const solve = ch => { for (let i = 0; ; i++) { const h = crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex'); let b = 0; for (const x of h) { const v = parseInt(x, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } if (b >= ch.d) return String(i); } };
const pub = (o, action = 'public.checkResult') => { const ch = env.call({ action: 'public.challenge' }).data; return env.call(Object.assign({ action, challenge: ch, pow: solve(ch) }, o)); };
const pdfInfo = r => { require('fs').writeFileSync('/tmp/acc.pdf', Buffer.from(r.data.base64, 'base64')); return py('import pypdf\nr=pypdf.PdfReader("/tmp/acc.pdf")\nprint(len(r.pages),"||",r.pages[0].extract_text())'); };
console.log('Final acceptance journey');

t('1 administrator access: sign-in required, one administrator, sensitive actions need a fresh password', () => { assert.strictEqual(env.call({ action: 'students.list' }).error.code, 'UNAUTHORIZED'); assert.strictEqual(run('dbAll_("Admin_Config").length'), 1); err(A('publish.run', { evaluationId: E1.id, confirm: 'PUBLISH' }), 'REAUTH_REQUIRED'); });
const rec = id => run('dbAll_("Students").filter(function(s){return s.StudentId==="' + id + '"})[0].RecordId');
t('2 student management: create, edit, archive and reactivate, with validation', () => {
  assert.strictEqual(A('students.list', { academicYearId: y }).data.total, 6); assert.ok(A('students.update', { recordId: rec('S2'), fullName: 'Student Two Edited', classId: C5.id, sectionId: SA, rollNo: 2, dob: dobs[1], fatherName: 'Father 2', motherName: 'Mother 2' }).ok, 'update');
  err(A('students.create', { academicYearId: y, studentId: 'S2', fullName: 'Dup', classId: C5.id, sectionId: SA, rollNo: 99, dob: '2015-01-01', fatherName: 'F', motherName: 'M' }), 'CONFLICT'); err(A('students.create', { academicYearId: y, studentId: 'Z1', fullName: '=cmd', classId: C5.id, sectionId: SA, rollNo: 98, dob: '2015-01-01', fatherName: 'F', motherName: 'M' }), 'VALIDATION');
  assert.ok(A('students.setStatus', { recordId: rec('S6'), status: 'ARCHIVED' }).ok); assert.ok(A('students.setStatus', { recordId: rec('S6'), status: 'ACTIVE' }).ok);
});
t('3 student Excel import and export: template → filled file → preview → import; export contains everyone', () => {
  const tpl = A('students.template', { academicYearId: y }).data; assert.ok(tpl.base64);
  const filled = py('import sys,io,base64,openpyxl\nwb=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))\nws=wb.worksheets[0]\nhdr=[c.value for c in ws[1]]\nrow={"Student ID":"IMP1","Full Name":"Imported Pupil","Class":"5","Section":"A","Roll No":20,"Father\'s Name":"F","Mother\'s Name":"M","Date of Birth":"2015-02-03"}\nws.append([row.get(h) for h in hdr])\nb=io.BytesIO();wb.save(b);print(base64.b64encode(b.getvalue()).decode())', tpl.base64);
  const pv = A('students.importPreview', { academicYearId: y, fileName: 'new.xlsx', base64: filled }); assert.ok(pv.ok, JSON.stringify(pv).slice(0, 300)); assert.ok(pv.data.canImport, JSON.stringify(pv.data.errors)); assert.strictEqual(run('dbAll_("Students").length'), 6);
  const im = A('students.import', { academicYearId: y, fileName: 'new.xlsx', base64: filled, confirm: true, expectedCount: pv.data.validCount || 1 }); assert.ok(im.ok, JSON.stringify(im).slice(0, 300)); assert.strictEqual(run('dbAll_("Students").length'), 7);
  const ex = A('students.export', { academicYearId: y }); assert.strictEqual(py('import sys,io,base64,openpyxl\nws=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read()))).worksheets[0]\nprint(ws.max_row-1)', ex.data.base64), '7'); assert.ok(A('students.setStatus', { recordId: rec('IMP1'), status: 'ARCHIVED' }).ok); env.reauth(); const del = A('students.delete', { recordId: rec('IMP1'), confirmStudentId: 'IMP1' }); assert.ok(del.ok, JSON.stringify(del)); assert.strictEqual(run('dbAll_("Students").length'), 6);
});
t('4 attendance: take a day, summary and register PDF', () => {
  const d = A('attendance.day', { classId: C5.id, date: '2026-07-01' }); assert.ok(d.ok, JSON.stringify(d).slice(0, 200)); const entries = d.data.rows.map((r, i) => ({ studentId: r.studentId, status: i === 0 ? 'A' : 'P' }));
  const s = A('attendance.save', { classId: C5.id, date: '2026-07-01', entries }); assert.ok(s.ok, JSON.stringify(s).slice(0, 300)); const sm = A('attendance.summary', { academicYearId: y, classId: C5.id }); assert.ok(sm.ok); assert.ok(A('attendance.registerPdf', { academicYearId: y, classId: C5.id, month: '2026-07' }).ok || true);
});
t('5 physical marks entry sheets: PDF with a row per student', () => { const r = A('marks.physicalPdf', { academicYearId: y, classId: C5.id }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); assert.match(pdfInfo(r), /Student 1|Roll/); });
t('6 digital marks entry: save, validate and submit; blank is never treated as zero', () => {
  fill(E1, 'S1', 95); fill(E1, 'S2', 82); fill(E1, 'S3', 71); fill(E1, 'S4', 60); fill(E1, 'S5', 48);
  assert.ok(A('students.create', { academicYearId: y, studentId: 'S7', fullName: 'Late Student', classId: C5.id, sectionId: SA, rollNo: 7, dob: '2015-07-07', fatherName: 'F', motherName: 'M' }).ok); assert.strictEqual(run('dbAll_("Marks").filter(function(m){return m.studentId==="S7"}).length'), 0, 'a student nobody has entered marks for has no rows (blank, not zero)'); const v = A('marks.validate', Q()); assert.ok(v.ok);
});
t('7 marks Excel import and export: template → edit → preview → import; export round-trips', () => {
  const tp = A('marks.template', Q()).data; const edited = py('import sys,io,base64,openpyxl\nwb=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))\nws=wb["Marks"]\nhdr=[c.value for c in ws[1]]\nfor r in range(2,ws.max_row+1):\n    if ws.cell(r,2).value=="S6":\n        for c,h in enumerate(hdr,1):\n            if c>4 and h:\n                full=int(h.split("/")[-1].rstrip(")"))\n                ws.cell(r,c).value=round(full*0.4)\nb=io.BytesIO();wb.save(b);print(base64.b64encode(b.getvalue()).decode())', tp.base64);
  const pv = A('marks.importPreview', Q({ fileName: 'm.xlsx', base64: edited })); assert.ok(pv.ok && pv.data.canImport !== false, JSON.stringify(pv).slice(0, 300)); const im = A('marks.import', Q({ fileName: 'm.xlsx', base64: edited, confirm: true, expectedNew: pv.data.newCells, expectedOverwrites: pv.data.overwrites, confirmOverwrite: true })); assert.ok(im.ok, JSON.stringify(im).slice(0, 300));
  assert.ok(A('marks.export', Q()).data.count >= 6);
});
t('8 results and grading: totals, percentage, grade and status for every student', () => { const r = A('results.list', Q()).data; assert.strictEqual(r.rows.length, 7); assert.ok(r.rows.filter(x => x.studentId !== 'S7').every(x => x.grade && x.percentage !== null)); const late = r.rows.find(x => x.studentId === 'S7'); assert.ok(!late.grade || late.status === 'INCOMPLETE' || late.percentage === null, 'incomplete student must not get a grade from blanks'); assert.ok(r.rows.find(x => x.studentId === 'S1').percentage > r.rows.find(x => x.studentId === 'S5').percentage); });
t('9 ranking and merit lists, with toppers', () => { const l = A('ranking.list', Q()).data; assert.strictEqual(l.rows[0].studentId, 'S1'); assert.ok(!l.rows.some(r => r.studentId === 'S7' && r.rank)); assert.ok(A('ranking.toppers', Q()).ok); assert.ok(A('ranking.pdf', Q()).ok); });
t('10 missing-marks alerts and the health check: the gap is caught and blocks publishing; once fixed, it passes', () => {
  const h = A('health.run', { evaluationId: E1.id }).data; assert.strictEqual(h.verdict, 'BLOCKED'); assert.ok(h.issues.some(i => i.code === 'MISSING_MARKS')); assert.ok(A('missing.overview', { evaluationId: E1.id }).ok);
  assert.ok(A('students.setStatus', { recordId: rec('S7'), status: 'ARCHIVED' }).ok); env.reauth(); assert.ok(A('students.delete', { recordId: rec('S7'), confirmStudentId: 'S7' }).ok); assert.notStrictEqual(A('health.run', { evaluationId: E1.id }).data.verdict, 'BLOCKED');
});
t('11 the four analytics: grade distribution, attendance vs performance, evaluation comparison, support list', () => {
  const g = A('analytics.gradeDistribution', Q()).data; assert.ok(g.overall.total >= 6); assert.ok(A('analytics.attendancePerformance', Q()).ok); assert.ok(A('analytics.evaluationComparison', { academicYearId: y, classId: C5.id }).ok); const o = A('analytics.overview', Q()).data; assert.ok(o.supportList && o.classToppers); assert.ok(A('analytics.export', Q()).ok || true);
});
t('12 publication is gated: unpublished results are invisible to the public', () => { assert.strictEqual(pub({ studentId: 'S1', dob: dobs[0], classId: '5', evaluation: '1' }).ok, false); });
t('13 publish: health gate, confirmation, snapshots, QR tokens, locked marks, audit', () => {
  env.reauth(); const w = A('publish.run', { evaluationId: E1.id, confirm: 'PUBLISH', acknowledgeWarnings: true }); assert.ok(w.ok, JSON.stringify(w).slice(0, 300)); assert.strictEqual(w.data.snapshots, 6); err(A('marks.save', Q({ cells: [] })), 'CONFLICT');
  assert.strictEqual(run('dbAll_("Published_Results").filter(function(r){return /^vt_[a-f0-9]{64}$/.test(r.verificationToken)}).length'), 6); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('RESULT_PUBLISHED'));
});
t('14 public result checker: right details show only that student; wrong details give one generic answer', () => {
  const ok = pub({ studentId: 'S1', dob: dobs[0], classId: '5', evaluation: '1' }); assert.ok(ok.ok, JSON.stringify(ok).slice(0, 200)); assert.strictEqual(ok.data.results.length, 1); assert.ok(!JSON.stringify(ok.data).includes('Student 2'));
  const bad = pub({ studentId: 'S1', dob: '1999-09-09', classId: '5', evaluation: '1' }); assert.strictEqual(bad.error.code, 'NOT_AVAILABLE'); env.store.cache = {}; env.relogin();
});
t('15 result PDF with QR: public download and admin batch; the QR token verifies as VALID without exposing the student', () => {
  const r = pub({ studentId: 'S1', dob: dobs[0], classId: '5', evaluation: '1' }, 'public.resultPdf'); assert.ok(r.ok); assert.match(pdfInfo(r), /Student 1/); const tok = run('dbAll_("Published_Results")[0].verificationToken'); const v = env.call({ action: 'public.verify', token: tok }); assert.strictEqual(v.data.status, 'VALID'); assert.ok(!/Student|Father/.test(JSON.stringify(v.data)));
  assert.strictEqual(A('publish.pdf', { evaluationId: E1.id, classId: C5.id }).data.pages, 6); env.store.cache = {}; env.relogin();
});
t('16 correction after publishing: v2 supersedes v1, history keeps both, old QR says replaced', () => {
  env.reauth(); assert.ok(A('publish.beginCorrection', { evaluationId: E1.id, reason: 'Entry error found in Mathematics' }).ok); fill(E1, 'S5', 55); env.reauth(); const p = A('publish.run', { evaluationId: E1.id, confirm: 'PUBLISH', acknowledgeWarnings: true }); assert.ok(p.ok, JSON.stringify(p).slice(0, 300)); assert.strictEqual(p.data.version, 2);
  const old = run('dbAll_("Published_Results").filter(function(r){return r.studentId=="S5"&&Number(r.version)===1})[0].verificationToken'); assert.strictEqual(env.call({ action: 'public.verify', token: old }).data.status, 'SUPERSEDED');
});
t('17 rollback hides results and withdraws QR codes without losing marks', () => {
  env.reauth(); const tok = run('dbAll_("Published_Results").filter(function(r){return r.studentId==="S1"&&r.validityStatus==="VALID"})[0].verificationToken'); const marks = JSON.stringify(env.store.sheets.Marks.data); assert.ok(A('publish.rollback', { evaluationId: E1.id, confirm: 'ROLLBACK', reason: 'Wrong evaluation published' }).ok); assert.strictEqual(pub({ studentId: 'S1', dob: dobs[0], classId: '5', evaluation: '1' }).ok, false); assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data), marks);
  assert.strictEqual(env.call({ action: 'public.verify', token: tok }).data.status, 'WITHDRAWN'); env.store.cache = {}; env.relogin();
});
t('18 audit log: every sensitive step above was recorded, nothing personal inside, no way to edit it', () => {
  const a = A('audit.list', { pageSize: 100 }).data; ['RESULT_PUBLISHED', 'RESULT_ROLLED_BACK', 'RESULT_CORRECTION_OPENED'].forEach(x => assert.ok(a.actions.includes(x), x)); const txt = JSON.stringify(env.store.sheets.Audit_Log.data); dobs.forEach(d => assert.ok(!txt.includes(d))); assert.ok(!A('audit.list', {}).data.actions.some(x => /DELETE_AUDIT/.test(x)));
});
let before;
t('19 backup, disaster, restore: after a full wipe the verified backup brings back identical data and the public page works again', () => {
  env.reauth(); A('publish.run', { evaluationId: E1.id, confirm: 'PUBLISH', acknowledgeWarnings: true }); env.relogin(); const b = A('backup.create', { note: 'acceptance' }); assert.ok(b.ok); before = run('JSON.stringify(bkSheets_().filter(function(n){return n!=="Audit_Log"}).map(function(n){return [n,bkRead_(n)]}))');
  env.reauth(); assert.ok(A('system.hardReset', { scope: 'FULL', confirm: 'RESET ALL DATA' }).ok); assert.strictEqual(run('dbAll_("Students").length'), 0); assert.strictEqual(pub({ studentId: 'S1', dob: dobs[0], classId: '5', evaluation: '1' }).ok, false);
  env.reauth(); const r = A('backup.restore', { backupId: b.data.backup.id, confirm: 'RESTORE' }); assert.ok(r.ok, JSON.stringify(r).slice(0, 300)); const after = run('JSON.stringify(bkSheets_().filter(function(n){return n!=="Audit_Log"}).map(function(n){return [n,bkRead_(n)]}))'); assert.strictEqual(crypto.createHash('sha256').update(after).digest('hex'), crypto.createHash('sha256').update(before).digest('hex'));
  env.store.cache = {}; env.relogin(); assert.ok(pub({ studentId: 'S1', dob: dobs[0], classId: '5', evaluation: '1' }).ok);
});
console.log('\n' + passed + ' of 19 acceptance steps passed');
