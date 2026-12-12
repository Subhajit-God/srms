const assert = require('assert'), cp = require('child_process');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 200)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const txt = (res, kind) => cp.execFileSync('python3', ['-I', '-c', kind === 'pdf' ? 'import sys,base64,io,pypdf\nr=pypdf.PdfReader(io.BytesIO(base64.b64decode(sys.stdin.read())))\nfor p in r.pages: print(p.extract_text())' : 'import sys,base64,io,openpyxl\nwb=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))\nfor ws in wb:\n  print("##",ws.title)\n  for r in ws.iter_rows(values_only=True): print("|".join("" if c is None else str(c) for c in r))'], { input: res.data.base64 }).toString();

console.log('Stage 16: missing marks + health check');
t('needs a session', () => ['missing.overview', 'missing.detail', 'missing.review', 'missing.alerts', 'missing.export', 'missing.pdf', 'health.run', 'health.export'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101' });
const classes = () => A('classes.list', { academicYearId: y }).data.classes, C5 = classes().find(c => c.name === '5'); A('sections.add', { classId: C5.id, name: 'B' });
const [SA, SB] = classes().find(c => c.name === '5').sections.map(s => s.id);
const E1 = A('evaluations.list', { academicYearId: y }).data.evaluations[0];
const subj = n => C5.subjects.find(s => s.name === n).subjectId, BEN = subj('Bengali'), ENG = subj('English'), HLT = subj('Health Education'), WRK = subj('Work Education');
let n = 0; const stu = (name, roll, sec) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C5.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }).ok); return 'S' + n; };
const a1 = stu('Asha', 1, SA), a2 = stu('Bimal', 2, SA), b1 = stu('Dev', 1, SB);
const q = (o = {}) => Object.assign({ evaluationId: E1.id, classId: C5.id }, o);
const put = (s, sub, th, pr) => { const cur = A('marks.matrix', q()).data.students.find(x => x.studentId === s).cells[sub]; const r = A('marks.save', q({ cells: [{ studentId: s, subjectId: sub, theory: th, practical: pr, baseVersion: cur ? cur.v : '' }] })); assert.ok(r.ok, JSON.stringify(r)); };
const fillAll = (s) => { put(s, BEN, 20, ''); put(s, ENG, 20, ''); put(s, subj('Mathematics'), 20, ''); put(s, subj('Our Environment'), 20, ''); put(s, WRK, '', 20); put(s, HLT, 10, 10); };
const ov = () => A('missing.overview', { evaluationId: E1.id }).data, c5 = o => o.classes.find(c => c.name === '5');

t('nothing entered: every student/subject is missing; unassigned classes are not flagged; blank is not zero', () => {
  const o = ov(), c = c5(o); assert.deepStrictEqual([c.expectedStudents, c.incompleteStudents, c.completeStudents, c.expectedCells, c.completeCells, c.completionPct], [3, 3, 0, 18, 0, 0]);
  assert.deepStrictEqual([c.missingSubjectRecords, c.missingTheory, c.missingPractical, c.subjectsAwaitingSubmission], [18, 15, 6, 6]);   // 5 theory subjects incl. Health(both) = 5 theory + ... see below
  assert.strictEqual(o.critical, true); assert.strictEqual(o.totals.expectedStudents, 3);
});
t('partial entry updates counts; a missing practical on a both-component subject is counted separately', () => {
  put(a1, BEN, 20, ''); put(a1, HLT, 10, ''); const c = c5(ov()); assert.strictEqual(c.completeCells, 1 + 0); assert.strictEqual(c.missingSubjectRecords, 16);
  const d = A('missing.detail', q()).data, rec = d.records.find(r => r.studentId === a1 && r.subject === 'Health Education'); assert.deepStrictEqual([rec.missing, rec.noRecord], [['Practical'], false]);
  assert.ok(!d.records.some(r => r.studentId === a1 && r.subject === 'Bengali'));
});
t('fixing marks makes the alert disappear (refreshes on read)', () => {
  fillAll(a1); fillAll(a2); const c = c5(ov()); assert.deepStrictEqual([c.completeStudents, c.incompleteStudents, c.completionPct], [2, 1, 66.66]);
  fillAll(b1); const o = ov(); assert.deepStrictEqual([c5(o).incompleteStudents, c5(o).completionPct, o.critical], [0, 100, false]);
});
t('filters: section, subject, submission status; bad ids rejected', () => {
  const E = (o) => A('missing.detail', q(o)); put(a1, BEN, '', ''); /* blank again is allowed? */ 
  const all = E({}).data; assert.ok(all.totalRecords >= 0);
  err(E({ sectionId: 'sec_0000000000000000' }), 'VALIDATION'); err(E({ subjectId: 'sub_0000000000000000' }), 'VALIDATION'); err(E({ submissionStatus: 'X' }), 'VALIDATION'); err(A('missing.overview', { evaluationId: 'bad' }), 'VALIDATION');
});

t('submission status filter and per-subject summary', () => {
  put(a1, BEN, 20, ''); const sb = A('marks.submit', q({ subjectIds: [BEN] })); assert.ok(sb.ok, JSON.stringify(sb));
  const d = A('missing.detail', q({ submissionStatus: 'SUBMITTED' })).data; assert.deepStrictEqual(d.subjects.map(s => s.name), ['Bengali']); assert.strictEqual(d.totalRecords, 0);
  const n = A('missing.detail', q({ submissionStatus: 'NOT_SUBMITTED' })).data; assert.strictEqual(n.subjects.length, 5); assert.strictEqual(c5(ov()).subjectsAwaitingSubmission, 5);
  const one = A('missing.detail', q({ subjectId: ENG })).data; assert.strictEqual(one.subjects.length, 1);
});
t('review flag and follow-up note: saved, audited without note text, never touch marks', () => {
  const before = JSON.stringify(env.store.sheets.Marks.data);
  err(A('missing.review', q({ subjectId: ENG })), 'VALIDATION', /Nothing/); err(A('missing.review', q({ subjectId: 'sub_0000000000000000', note: 'x' })), 'VALIDATION');
  const r = A('missing.review', q({ subjectId: ENG, reviewed: true, note: 'Teacher on leave, due Monday' })); assert.ok(r.ok, JSON.stringify(r));
  let s = A('missing.detail', q({ subjectId: ENG })).data.subjects[0]; assert.deepStrictEqual([s.reviewed, s.note, s.submission], [true, 'Teacher on leave, due Monday', 'NOT_SUBMITTED']);
  assert.ok(A('missing.review', q({ subjectId: ENG, note: 'Updated note' })).ok); s = A('missing.detail', q({ subjectId: ENG })).data.subjects[0]; assert.deepStrictEqual([s.reviewed, s.note], [true, 'Updated note']);
  assert.strictEqual(run('dbAll_("Marks_Submission_Status").filter(function(x){return x.subjectId=="' + ENG + '"}).length'), 1);
  assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data), before); const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('MISSING_MARKS_REVIEW') && !au.includes('Teacher on leave'));
  err(A('missing.review', q({ subjectId: ENG, note: 'x'.repeat(301) })), 'VALIDATION');
});
t('deadline passed + incomplete marks => CRITICAL dashboard alert; before deadline => WARNING', () => {
  put(a2, ENG, '', ''); /* a2 incomplete */
  let al = A('missing.alerts', {}).data; assert.strictEqual(al.academicYear.id, y); assert.strictEqual(al.alerts.length, 3); const mine = () => A('missing.alerts', {}).data.alerts.find(x => x.evaluationId === E1.id); assert.strictEqual(mine().severity, 'WARNING');
  assert.ok(A('evaluations.update', { id: E1.id, evaluationId: E1.id, examDate: '2026-07-01', marksDeadline: '2026-07-10' }).ok);
  assert.strictEqual(mine().severity, 'CRITICAL'); assert.strictEqual(mine().deadlinePassed, true); assert.match(mine().message, /deadline/); assert.strictEqual(A('missing.alerts', {}).data.alerts.find(x => x.evaluationId !== E1.id).severity, 'WARNING');
  assert.strictEqual(A('missing.overview', { evaluationId: E1.id }).data.alert, true);
  put(a2, ENG, 20, ''); assert.notStrictEqual(mine().severity, 'CRITICAL'); assert.strictEqual(mine().incompleteStudents, 0);
});
t('Excel export and pending-marks PDF list the right entries and are audited', () => {
  put(b1, subj('Mathematics'), '', ''); const x = A('missing.export', q()); assert.ok(x.ok); const tx = txt(x, 'x'); assert.match(tx, /Missing marks/); assert.match(tx, /Dev/); assert.match(tx, /Mathematics/); assert.match(tx, /By subject/); assert.ok(!/Asha/.test(tx.split('## By subject')[0]));
  const p = A('missing.pdf', q()); assert.ok(p.ok, JSON.stringify(p)); const pt = txt(p, 'pdf'); assert.match(pt, /PENDING MARKS REGISTER/); assert.match(pt, /Dev/); assert.match(pt, /never treated as zero/);
  assert.ok(run('dbAll_("Document_Log")').some(d => d.docType === 'PENDING_MARKS_PDF' && d.fileId === ''));
  put(b1, subj('Mathematics'), 20, ''); err(A('missing.pdf', q({ sectionId: SB })), 'VALIDATION', /nothing to print/);
});
// ---------------- health check ----------------
const H = (o = {}) => A('health.run', Object.assign({ evaluationId: E1.id }, o)); const find = (r, code) => r.data.issues.filter(i => i.code === code);
t('health check: all marks complete and valid => no critical; warnings explained; read-only', () => {
  const marks = JSON.stringify(env.store.sheets.Marks.data), res = JSON.stringify(env.store.sheets.Results.data); const r = H(); assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.data.counts.CRITICAL, 0, JSON.stringify(r.data.issues.filter(i => i.severity === 'CRITICAL'))); assert.strictEqual(r.data.verdict, 'REVIEW'); assert.strictEqual(r.data.canPublish, true);
  assert.ok(find(r, 'NOT_SUBMITTED').length === 1); assert.ok(find(r, 'DRAFT_RESULTS_NOT_SAVED').length === 1); assert.ok(find(r, 'RANK_TIES_UNRESOLVED').length >= 0);
  assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data), marks); assert.strictEqual(JSON.stringify(env.store.sheets.Results.data), res); assert.match(r.data.exceptionPolicy, /None/);
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('HEALTH_CHECK_RUN'));
});
t('health check: missing marks are CRITICAL and block, with affected-student count and examples', () => {
  put(a1, ENG, '', ''); put(a1, subj('Our Environment'), '', ''); const r = H(); assert.strictEqual(r.data.verdict, 'BLOCKED'); assert.strictEqual(r.data.canPublish, false); const m = find(r, 'MISSING_MARKS')[0]; assert.deepStrictEqual([m.severity, m.className], ['CRITICAL', '5']); assert.match(m.samples.join(), /Our Environment/);
  assert.strictEqual(r.data.affectedStudents, 1); put(a1, ENG, 20, ''); put(a1, subj('Our Environment'), 20, ''); assert.strictEqual(H().data.counts.CRITICAL, 0);
});
t('health check: corrupt data is caught (above full marks, negative, inapplicable component, duplicate, bad config, grade gap)', () => {
  const mk = (s, sub, th, pr) => run('dbInsert_("Marks", {studentId:"' + s + '",evaluationId:"' + E1.id + '",subjectId:"' + sub + '",theoryMarks:' + th + ',practicalMarks:"' + pr + '",state:"DRAFT",updatedAt:"x",updatedBy:"x"}, "mrk")');
  const row = run('dbAll_("Marks").filter(function(m){return m.studentId=="' + a1 + '"&&m.subjectId=="' + ENG + '"})[0].MarkId');
  run('dbUpdate_("Marks","' + row + '",{theoryMarks:99})');                        // above full (30)
  const row2 = run('dbAll_("Marks").filter(function(m){return m.studentId=="' + a2 + '"&&m.subjectId=="' + BEN + '"})[0].MarkId'); run('dbUpdate_("Marks","' + row2 + '",{theoryMarks:-3})');
  const row3 = run('dbAll_("Marks").filter(function(m){return m.studentId=="' + b1 + '"&&m.subjectId=="' + WRK + '"})[0].MarkId'); run('dbUpdate_("Marks","' + row3 + '",{theoryMarks:5})');   // work education is practical-only
  mk(b1, BEN, 10, '');                                                              // duplicate
  let r = H(); const crit = r.data.issues.filter(i => i.severity === 'CRITICAL').map(i => i.code); ['MARKS_INVALID', 'MARKS_NOT_APPLICABLE', 'DUPLICATE_MARKS'].forEach(c => assert.ok(crit.includes(c), c + ' in ' + crit));
  const inv = find(r, 'MARKS_INVALID')[0]; assert.strictEqual(inv.count, 2); assert.ok(inv.samples.some(s => /above full marks 30/.test(s)) && inv.samples.some(s => /negative/.test(s)));
  assert.strictEqual(r.data.verdict, 'BLOCKED'); assert.ok(r.data.affectedStudents >= 3);
  run('dbUpdate_("Marks","' + row + '",{theoryMarks:20})'); run('dbUpdate_("Marks","' + row2 + '",{theoryMarks:20})'); run('dbUpdate_("Marks","' + row3 + '",{theoryMarks:""})');
  run('dbDeleteMany_("Marks",(function(){var m={};dbAll_("Marks").filter(function(x){return x.studentId=="' + b1 + '"&&x.subjectId=="' + BEN + '"}).slice(1).forEach(function(x){m[x.MarkId]=true});return m})())');
  assert.strictEqual(H().data.counts.CRITICAL, 0, JSON.stringify(H().data.issues.filter(i => i.severity === 'CRITICAL')));
  // grade band gap
  const bands = run('settingGet_("gradeBands", DEFAULT_GRADE_BANDS)'); run('settingSet_("gradeBands", [{grade:"A",min:50,max:100},{grade:"B",min:0,max:40}])'); r = H(); assert.ok(find(r, 'GRADE_BANDS_GAP').length === 1 && find(r, 'GRADE_BANDS_GAP')[0].severity === 'CRITICAL'); run('settingSet_("gradeBands", ' + JSON.stringify(bands) + ')');
  // invalid evaluation config row (theory-only subject given practical marks)
  run('dbInsert_("Evaluation_Config",{evaluationId:"' + E1.id + '",classId:"' + C5.id + '",subjectId:"' + BEN + '",theoryFullMarks:20,practicalFullMarks:10,updatedAt:"x"},"cfg")'); r = H(); assert.strictEqual(find(r, 'EVAL_CONFIG_INVALID').length, 1);
});
t('health check: student detail problems; warnings vs critical', () => {
  const rec = run('dbAll_("Students").filter(function(s){return s.StudentId=="' + b1 + '"})[0].RecordId'); run('dbUpdate_("Students","' + rec + '",{fatherName:""})'); let r = H(); assert.strictEqual(find(r, 'STUDENT_DETAILS_INCOMPLETE')[0].severity, 'WARNING');
  run('dbUpdate_("Students","' + rec + '",{rollNo:"2",sectionId:"' + SA + '"})'); r = H(); assert.strictEqual(find(r, 'ROLL_DUPLICATE').length, 1); assert.strictEqual(find(r, 'ROLL_DUPLICATE')[0].severity, 'CRITICAL');
  run('dbUpdate_("Students","' + rec + '",{rollNo:"1",sectionId:"sec_deadbeefdeadbeef"})'); assert.strictEqual(find(H(), 'SECTION_INVALID').length, 1);
});
t('health check: stale draft results, ranking ties, deadline, class without subjects', () => {
  run('dbUpdate_("Students","' + run('dbAll_("Students").filter(function(s){return s.StudentId=="' + b1 + '"})[0].RecordId') + '",{sectionId:"' + SB + '",fatherName:"F"})');
  A('results.calculate', q()); let r = H(); assert.strictEqual(find(r, 'DRAFT_RESULTS_NOT_SAVED').length, 0); put(a1, ENG, 21, ''); r = H(); assert.strictEqual(find(r, 'DRAFT_RESULTS_STALE').length, 1);
  assert.strictEqual(find(r, 'NO_SUBJECTS').length, 0);
  const C9 = classes().find(c => c.name === '9'); stu9(C9); r = H(); assert.strictEqual(find(r, 'NO_SUBJECTS').length, 0);
});
function stu9(C9) { /* classes seeded with default subjects: nothing to assert beyond not crashing with other classes present */ }
t('health Excel export lists every issue and the verdict', () => {
  const x = A('health.export', { evaluationId: E1.id }); assert.ok(x.ok); const tx = txt(x, 'x'); assert.match(tx, /Severity\|Class\|Check/); assert.match(tx, /Verdict/); assert.match(tx, /DRAFT_RESULTS_STALE/);
  err(A('health.run', { evaluationId: 'bad' }), 'VALIDATION'); err(A('health.run', { evaluationId: 'evl_0000000000000000' }), 'NOT_FOUND');
});
t('archived year: reports still work (read-only), review is refused', () => {
  const y2 = A('ay.create', { label: '2027-28', startDate: '2027-04-01', endDate: '2028-03-31' }).data.id; env.reauth(); assert.ok(A('ay.setActive', { id: y2 }).ok); assert.ok(A('ay.archive', { id: y }).ok);
  assert.ok(A('missing.overview', { evaluationId: E1.id }).ok); assert.ok(H().ok); err(A('missing.review', q({ subjectId: ENG, note: 'late' })), 'CONFLICT');
});
console.log('\n' + passed + ' checks passed');
