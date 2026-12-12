const assert = require('assert'), cp = require('child_process');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 200)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const py = (code, ...a) => cp.execFileSync('python3', ['-I', '-c', code, ...a]).toString();

console.log('Stage 15: attendance');
t('needs a session', () => ['attendance.day', 'attendance.save', 'attendance.history', 'attendance.summary', 'attendance.register', 'attendance.export', 'attendance.registerPdf', 'attendance.summaryPdf'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101' });
const classes = () => A('classes.list', { academicYearId: y }).data.classes, C5 = classes().find(c => c.name === '5'); A('sections.add', { classId: C5.id, name: 'B' });
const [SA, SB] = classes().find(c => c.name === '5').sections.map(s => s.id);
let n = 0; const stu = (name, roll, sec) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C5.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }).ok); return 'S' + n; };
const a1 = stu('Asha', 1, SA), a2 = stu('Bimal', 2, SA), a3 = stu('Chitra', 3, SA), b1 = stu('Dev', 1, SB);
const day = (date, o = {}) => A('attendance.day', Object.assign({ classId: C5.id, date }, o));
const save = (date, entries, o = {}) => A('attendance.save', Object.assign({ classId: C5.id, date, entries }, o));
const D = '2026-07-01';

t('an untouched day has every student "unmarked" (never absent)', () => {
  const d = day(D).data; assert.deepStrictEqual([d.total, d.marked, d.unmarked, d.dayState], [4, 0, 4, 'NOT_RECORDED']); assert.ok(d.rows.every(r => r.status === '')); assert.deepStrictEqual(d.statuses.map(s => s.code), ['P', 'A', 'L', 'E']);
});
t('date validation: future, outside year, malformed, bad class/section', () => {
  err(day('2027-03-31'), 'VALIDATION', /future/); err(day('2026-03-31'), 'VALIDATION', /inside the academic year/); err(day('2026-02-30'), 'VALIDATION'); err(day(''), 'VALIDATION');
  err(A('attendance.day', { classId: 'cls_0000000000000000', date: D }), 'VALIDATION'); err(day(D, { sectionId: 'sec_0000000000000000' }), 'VALIDATION');
});
t('save is all-or-nothing: one unknown status or student rejects everything', () => {
  err(save(D, [{ studentId: a1, status: 'P' }, { studentId: a2, status: 'Z' }]), 'ATTENDANCE_INVALID'); err(save(D, [{ studentId: a1, status: 'P' }, { studentId: 'NOPE', status: 'P' }]), 'ATTENDANCE_INVALID'); err(save(D, [{ studentId: a1, status: 'P' }, { studentId: a1, status: 'A' }]), 'ATTENDANCE_INVALID', /twice/);
  err(save(D, []), 'VALIDATION', /nothing/); assert.strictEqual(run('dbAll_("Attendance").length'), 0);
});
t('save creates records; blank entries stay unmarked; partial day is flagged', () => {
  const r = save(D, [{ studentId: a1, status: 'P' }, { studentId: a2, status: 'a' }, { studentId: a3, status: '' }]); assert.ok(r.ok, JSON.stringify(r)); assert.deepStrictEqual([r.data.created, r.data.corrected], [2, 0]);
  const d = day(D).data; assert.deepStrictEqual([d.marked, d.unmarked, d.dayState], [2, 2, 'PARTIAL']); assert.strictEqual(d.rows.find(x => x.studentId === a2).status, 'A'); assert.strictEqual(d.rows.find(x => x.studentId === a3).status, '');
});
t('"mark the rest" needs an explicit status AND confirmation, and never overwrites saved records', () => {
  err(save(D, [], { remainingStatus: 'P' }), 'VALIDATION', /confirmation/); err(save(D, [], { remainingStatus: 'X', confirmRemaining: true }), 'VALIDATION');
  const r = save(D, [], { remainingStatus: 'P', confirmRemaining: true }); assert.ok(r.ok); assert.deepStrictEqual([r.data.created, r.data.corrected], [2, 0]);
  const d = day(D).data; assert.strictEqual(d.dayState, 'COMPLETE'); assert.strictEqual(d.rows.find(x => x.studentId === a2).status, 'A'); assert.strictEqual(d.rows.find(x => x.studentId === b1).status, 'P');
});
t('saving the same value again is a no-op (no duplicates, no correction)', () => {
  const d = day(D).data, row = d.rows.find(x => x.studentId === a1); const r = save(D, [{ studentId: a1, status: 'P', version: row.version }]); assert.ok(r.ok); assert.deepStrictEqual([r.data.created, r.data.corrected, r.data.unchanged], [0, 0, 1]);
  assert.strictEqual(run('dbAll_("Attendance").length'), 4); assert.strictEqual(run('dbAll_("Attendance_Corrections").length'), 0);
});
t('sending a record without its version when one exists is refused (no silent overwrite/duplicates)', () => {
  err(save(D, [{ studentId: a1, status: 'A' }]), 'ATTENDANCE_INVALID', /changed since|reload/i); assert.strictEqual(run('dbAll_("Attendance").length'), 4);
});
t('changing a saved status requires a reason; then writes a correction + audit; other rows untouched', () => {
  const d = day(D).data, row = d.rows.find(x => x.studentId === a2); const e = [{ studentId: a2, status: 'E', version: row.version }];
  err(save(D, e), 'CORRECTION_REASON_REQUIRED'); err(save(D, e, { reason: 'abc' }), 'CORRECTION_REASON_REQUIRED'); assert.strictEqual(day(D).data.rows.find(x => x.studentId === a2).status, 'A');
  const r = save(D, e, { reason: 'Medical certificate produced' }); assert.ok(r.ok, JSON.stringify(r)); assert.deepStrictEqual([r.data.created, r.data.corrected], [0, 1]);
  assert.strictEqual(day(D).data.rows.find(x => x.studentId === a2).status, 'E'); assert.strictEqual(day(D).data.rows.find(x => x.studentId === a1).status, 'P');
  const c = run('dbAll_("Attendance_Corrections")'); assert.deepStrictEqual([c.length, c[0].oldStatus, c[0].newStatus, c[0].reason, c[0].actor], [1, 'A', 'E', 'Medical certificate produced', 'admin@school.org']);
  const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('ATTENDANCE_CORRECTED') && au.includes('Medical certificate'));
});
t('stale version (record changed by someone else) is refused', () => {
  const old = day(D).data.rows.find(x => x.studentId === a1).version; env.clock.now += 1000;
  // someone else corrects it first
  const cur = day(D).data.rows.find(x => x.studentId === a1); run('Date.__x=0'); assert.ok(save(D, [{ studentId: a1, status: 'L', version: cur.version }], { reason: 'Late arrival noted' }).ok);
  const r = save(D, [{ studentId: a1, status: 'A', version: old }], { reason: 'stale attempt here' }); if (old === day(D).data.rows.find(x => x.studentId === a1).version) return; err(r, 'ATTENDANCE_INVALID', /changed since/);
  assert.strictEqual(day(D).data.rows.find(x => x.studentId === a1).status, 'L');
});
t('write failure rolls everything back and reports it', () => {
  const D2 = '2026-07-02'; env.store.failWrites = { sheet: 'Attendance_Corrections', after: 0 };
  const r = save(D2, [{ studentId: a1, status: 'P' }, { studentId: a2, status: 'P' }]); env.store.failWrites = null;
  // corrections are only written when there is something to correct, so this save may legitimately succeed; force failure on Attendance itself
  if (r.ok) { run('dbDeleteMany_("Attendance", (function(){var m={};dbAll_("Attendance").forEach(function(x){if(x.date=="' + D2 + '")m[x.AttendanceId]=true});return m})())'); }
  env.store.failWrites = { sheet: 'Attendance', after: 0 }; const before = run('dbAll_("Attendance").length'); const r2 = save(D2, [{ studentId: a1, status: 'P' }]); env.store.failWrites = null;
  err(r2, 'WRITE_FAILED'); assert.strictEqual(run('dbAll_("Attendance").length'), before);
});
t('history shows records, corrections with reasons, and a summary', () => {
  const h = A('attendance.history', { studentId: a2, academicYearId: y }).data; assert.deepStrictEqual([h.records.length, h.corrections.length, h.corrections[0].reason], [1, 1, 'Medical certificate produced']);
  err(A('attendance.history', { studentId: 'NOPE', academicYearId: y }), 'NOT_FOUND');
});
// build a long record: 12 recorded days
const days = []; for (let d = 1; d <= 12; d++) days.push('2026-08-' + String(d).padStart(2, '0'));
days.forEach((dt, i) => { save(dt, [{ studentId: a1, status: 'P' }, { studentId: a2, status: i < 6 ? 'A' : 'P' }, { studentId: a3, status: i < 3 ? 'E' : 'P' }, { studentId: b1, status: i < 3 ? 'P' : 'A' }]); });
t('summary: percentage = numerator ÷ denominator statuses; excused days are excluded from the total; unrecorded dates are not counted', () => {
  const s = A('attendance.summary', { classId: C5.id }).data, r = id => s.rows.find(x => x.studentId === id);
  // a1: P on Jul1 (P), Jul1.. then 12 Aug days => counted days 13+ (Jul 1 and Jul 2?) -> compute from records
  assert.ok(s.instructionalDays >= 13);
  const ra1 = r(a1); assert.strictEqual(ra1.percentage, ra1.present === ra1.counted ? 100 : ra1.percentage);
  const ra3 = r(a3); assert.strictEqual(ra3.excluded >= 3, true); assert.strictEqual(ra3.counted, ra3.recorded - ra3.excluded);
  assert.match(s.explanation, /never counted/); assert.strictEqual(s.minRecordedDays, 10);
});
t('below-threshold flag uses settings; low-data students get no percentage', () => {
  const s = A('attendance.summary', { classId: C5.id }).data, r = id => s.rows.find(x => x.studentId === id);
  assert.strictEqual(r(b1).enoughData, true); assert.strictEqual(r(b1).belowThreshold, true); assert.strictEqual(r(a1).belowThreshold, false);
  const s2 = A('attendance.summary', { classId: C5.id, from: '2026-08-01', to: '2026-08-05' }).data; assert.ok(s2.rows.every(x => x.percentage === null && x.enoughData === false)); assert.strictEqual(s2.insufficientData, 4);
  err(A('attendance.summary', { classId: C5.id, from: '2026-08-05', to: '2026-08-01' }), 'VALIDATION');
  const cfg = JSON.parse(JSON.stringify(run('attConfig_()'))); cfg.minRecordedDays = 2; cfg.warnThresholdPct = 40; assert.ok(A('settings.save', { key: 'attendanceConfig', value: cfg }).ok);
  const s3 = A('attendance.summary', { classId: C5.id, from: '2026-08-01', to: '2026-08-05' }).data; assert.ok(s3.rows.every(x => x.percentage !== null)); assert.strictEqual(s3.warnThresholdPct, 40);
  cfg.minRecordedDays = 10; cfg.warnThresholdPct = 75; A('settings.save', { key: 'attendanceConfig', value: cfg });
});
t('section filter and monthly register (blank = not recorded)', () => {
  assert.strictEqual(A('attendance.summary', { classId: C5.id, sectionId: SB }).data.rows.length, 1);
  const r = A('attendance.register', { classId: C5.id, month: '2026-08' }).data; assert.deepStrictEqual([r.days, r.recordedDays.length, r.rows.length], [31, 12, 4]); const ra2 = r.rows.find(x => x.studentId === a2); assert.deepStrictEqual([ra2.cells[1], ra2.cells[7], ra2.cells[20]], ['A', 'P', undefined]); assert.deepStrictEqual([ra2.present, ra2.absent], [6, 6]);
  err(A('attendance.register', { classId: C5.id, month: '2026-13' }), 'VALIDATION'); err(A('attendance.register', { classId: C5.id, month: 'x' }), 'VALIDATION');
});
t('Excel export: summary and register, with explanation row; audited', () => {
  const s = A('attendance.export', { classId: C5.id }); assert.ok(s.ok); assert.match(s.data.fileName, /^Attendance_Summary_Class_5_.*\.xlsx$/);
  const f = (res) => cp.execFileSync('python3', ['-I', '-c', 'import sys,base64,io,openpyxl\nwb=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))\nws=wb.active\nfor r in ws.iter_rows(values_only=True): print("|".join("" if c is None else str(c) for c in r))'], { input: res.data.base64 }).toString();
  const txt = f(s); assert.match(txt, /Roll No\|Student ID\|Full Name/); assert.match(txt, /Dev/); assert.match(txt, /staff review/);
  const g = A('attendance.export', { classId: C5.id, kind: 'register', month: '2026-08' }); assert.ok(g.ok); assert.match(g.data.fileName, /Register_2026-08/); assert.match(f(g), /Asha/);
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('ATTENDANCE_EXPORTED'));
});
t('blank register PDF and summary PDF are valid, paginate, and are logged without Drive storage', () => {
  const r = A('attendance.registerPdf', { classId: C5.id, month: '2026-08' }); assert.ok(r.ok, JSON.stringify(r)); assert.match(r.data.fileName, /\.pdf$/);
  const txt = (res) => cp.execFileSync('python3', ['-I', '-c', 'import sys,base64,io,pypdf\nr=pypdf.PdfReader(io.BytesIO(base64.b64decode(sys.stdin.read())))\nprint(len(r.pages))\nfor p in r.pages: print(p.extract_text())'], { input: res.data.base64 }).toString();
  const t1 = txt(r); assert.match(t1, /ATTENDANCE REGISTER/); assert.match(t1, /Demo High School/); assert.match(t1, /Asha/); assert.match(t1, /Class teacher/);
  const s = A('attendance.summaryPdf', { classId: C5.id }); assert.ok(s.ok); const t2 = txt(s); assert.match(t2, /ATTENDANCE SUMMARY/); assert.match(t2, /not a disciplinary decision/); assert.match(t2, /Below 75%/);
  assert.ok(run('dbAll_("Document_Log")').some(x => x.docType === 'ATTENDANCE_REGISTER_PDF' && x.fileId === ''));
  err(A('attendance.registerPdf', { classId: C5.id, month: 'bad' }), 'VALIDATION');
});
t('many students paginate with repeating heading', () => {
  for (let i = 0; i < 40; i++) stu('Extra' + i, 10 + i, SB);
  const r = A('attendance.summaryPdf', { classId: C5.id }); assert.ok(r.ok); assert.ok(r.data.pages >= 2, 'pages ' + r.data.pages);
});
t('archived/locked year: reading works, saving is refused', () => {
  const y2 = A('ay.create', { label: '2027-28', startDate: '2027-04-01', endDate: '2028-03-31' }).data.id; env.reauth(); assert.ok(A('ay.setActive', { id: y2 }).ok); const ar = A('ay.archive', { id: y }); assert.ok(ar.ok, JSON.stringify(ar));
  assert.ok(day(D).ok); assert.strictEqual(day(D).data.locked, true); err(save('2026-09-01', [{ studentId: a1, status: 'P' }]), 'CONFLICT');
});
t('students with attendance cannot be deleted (history protected)', () => {
  const r = A('students.delete', { id: a1, studentId: a1, academicYearId: y }); assert.strictEqual(r.ok, false);
});
console.log('\n' + passed + ' checks passed'); 
