const assert = require('assert');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 200)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const J = v => JSON.parse(JSON.stringify(v));

console.log('Stage 13: result calculation and grading');
t('needs a session', () => ['results.list', 'results.calculate', 'results.student'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));

// ---- pure engine ----
const bands = J(run('DEFAULT_GRADE_BANDS')), NONE = { passMarkPercent: null, subjectPassPercent: null };
const calc = (cols, marks, rules = NONE, b = bands) => J(run(`calcResult_(${JSON.stringify(cols)},${JSON.stringify(marks)},${JSON.stringify(b)},${JSON.stringify(rules)})`));
const TH = (id, n, f) => ({ subjectId: id, name: n, componentType: 'THEORY', fullTheory: f, fullPractical: 0 });
const PR = (id, n, f) => ({ subjectId: id, name: n, componentType: 'PRACTICAL', fullTheory: 0, fullPractical: f });
const BO = (id, n, ft, fp) => ({ subjectId: id, name: n, componentType: 'THEORY_PRACTICAL', fullTheory: ft, fullPractical: fp });
const mk = (t, p = '') => ({ theoryMarks: t, practicalMarks: p });
t('totals, full marks, percentage and grade for theory, practical and combined subjects', () => {
  const r = calc([TH('a', 'Bengali', 30), PR('b', 'Work', 30), BO('c', 'Health', 15, 15)], { a: mk(24), b: mk('', 27), c: mk(12, 9) });
  assert.deepStrictEqual([r.total, r.fullMarks, r.percentage, r.grade, r.status], [72, 90, 80, 'A', 'COMPLETE']);
  assert.deepStrictEqual([r.subjects[0].obtained, r.subjects[0].percentage, r.subjects[0].grade], [24, 80, 'A']); assert.deepStrictEqual([r.subjects[2].theory, r.subjects[2].practical, r.subjects[2].obtained, r.subjects[2].full, r.subjects[2].percentage], [12, 9, 21, 30, 70]);
});
t('grade boundaries: 90 is A+, 89.99 stays A (never rounded up), 24 is D, 25 is C, 100 is A+, 0 is D', () => {
  const g = (o, f) => { const r = calc([TH('a', 'X', f)], { a: mk(o) }); return [r.percentage, r.grade]; };
  assert.deepStrictEqual(g(90, 100), [90, 'A+']); assert.deepStrictEqual(g(89.99, 100), [89.99, 'A']); assert.deepStrictEqual(g(24, 100), [24, 'D']); assert.deepStrictEqual(g(25, 100), [25, 'C']); assert.deepStrictEqual(g(100, 100), [100, 'A+']); assert.deepStrictEqual(g(0, 100), [0, 'D']);
  assert.deepStrictEqual(g(26.99, 30), [89.96, 'A']);                 // 89.9666… truncates to 89.96, not 89.97 or 90
  assert.deepStrictEqual(g(27, 30), [90, 'A+']); assert.deepStrictEqual(g(0.29, 1), [29, 'C']); assert.deepStrictEqual(g(7, 9), [77.77, 'B+']);
});
t('decimal marks add exactly (no floating error)', () => { const r = calc([TH('a', 'A', 30), TH('b', 'B', 30)], { a: mk(27.1), b: mk(0.2) }); assert.strictEqual(r.total, 27.3); assert.strictEqual(r.percentage, 45.5); });
t('missing marks are NEVER zero: any missing component makes the student INCOMPLETE with no total/percentage/grade', () => {
  const r = calc([TH('a', 'Bengali', 30), BO('c', 'Health', 15, 15)], { a: mk(30), c: mk(12, '') });
  assert.deepStrictEqual([r.status, r.total, r.fullMarks, r.percentage, r.grade], ['INCOMPLETE', null, null, null, null]); assert.deepStrictEqual(r.missing, [{ subject: 'Health', components: ['Practical'] }]);
  assert.strictEqual(r.subjects[1].obtained, null); assert.strictEqual(r.subjects[0].obtained, 30); assert.strictEqual(r.enteredTotal, 42);
  const none = calc([TH('a', 'A', 30)], {}); assert.strictEqual(none.status, 'INCOMPLETE'); assert.deepStrictEqual(none.missing[0].components, ['Theory']);
  assert.strictEqual(calc([TH('a', 'A', 30)], { a: mk(0) }).status, 'COMPLETE');                  // an explicit 0 is a real zero
});
t('no subjects assigned: incomplete, not a fake 0%', () => assert.strictEqual(calc([], {}).status, 'INCOMPLETE'));
t('pass/fail only when the school sets a rule; both overall and subject rules work', () => {
  const cols = [TH('a', 'Bengali', 30), TH('b', 'Maths', 30)], m = { a: mk(30), b: mk(5) };    // overall 58.33
  assert.strictEqual(calc(cols, m).status, 'COMPLETE');
  assert.strictEqual(calc(cols, m, { passMarkPercent: 40, subjectPassPercent: null }).status, 'PASS'); assert.strictEqual(calc(cols, m, { passMarkPercent: 60, subjectPassPercent: null }).status, 'FAIL');
  const f = calc(cols, m, { passMarkPercent: 30, subjectPassPercent: 25 }); assert.strictEqual(f.status, 'FAIL'); assert.deepStrictEqual(f.failReasons, ['Maths below 25%']);
  assert.strictEqual(calc(cols, { a: mk(30), b: mk(7.5) }, { passMarkPercent: 30, subjectPassPercent: 25 }).status, 'PASS');      // exactly 25% passes
  assert.strictEqual(calc(cols, { a: mk(30), b: '' && mk('') }, { passMarkPercent: 30, subjectPassPercent: 25 }).status, 'INCOMPLETE');
});
t('grade bands come from Settings (custom bands change the grade)', () => {
  const custom = [{ grade: 'Distinction', min: 75, max: 100 }, { grade: 'Pass', min: 35, max: 74 }, { grade: 'Fail', min: 0, max: 34 }];
  assert.strictEqual(calc([TH('a', 'X', 100)], { a: mk(80) }, NONE, custom).grade, 'Distinction'); assert.strictEqual(calc([TH('a', 'X', 100)], { a: mk(34) }, NONE, custom).grade, 'Fail');
});

// ---- service ----
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
const C5 = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5'); A('sections.add', { classId: C5.id, name: 'B' });
const [SA, SB] = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5').sections.map(s => s.id);
const E1 = A('evaluations.list', { academicYearId: y }).data.evaluations[0];
const sid = n => C5.subjects.find(s => s.name === n).subjectId; const BEN = sid('Bengali'), ENG = sid('English'), MAT = sid('Mathematics'), ENV = sid('Our Environment'), WE = sid('Work Education'), HE = sid('Health Education');
let n = 0; const stu = (name, roll, sec) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C5.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }).ok); return 'S' + n; };
const a = stu('Asha', 1, SA), b = stu('Bimal', 2, SA), c = stu('Chitra', 1, SB);
const q = (o = {}) => Object.assign({ evaluationId: E1.id, classId: C5.id }, o);
const put = (s, subj, th, pr = '') => { const cur = A('marks.matrix', q()).data.students.find(x => x.studentId === s).cells[subj]; const r = A('marks.save', q({ cells: [{ studentId: s, subjectId: subj, theory: th, practical: pr, baseVersion: cur ? cur.v : '' }] })); assert.ok(r.ok, JSON.stringify(r)); };
const full = (s, vals) => { put(s, BEN, vals[0]); put(s, ENG, vals[1]); put(s, MAT, vals[2]); put(s, ENV, vals[3]); put(s, WE, '', vals[4]); put(s, HE, vals[5], vals[6]); };
full(a, [27, 24, 30, 21, 30, 15, 12]); put(b, BEN, 20); put(b, ENG, 10);                // Asha complete; Bimal incomplete; Chitra nothing
const list = (o = {}) => A('results.list', q(o)).data; const row = (d, s) => d.rows.find(r => r.studentId === s);

t('list: live results for every active student; complete student computed, others incomplete with what is missing', () => {
  const d = list(); assert.deepStrictEqual(d.rows.map(r => r.studentId), [a, b, c]);
  const ra = row(d, a); assert.deepStrictEqual([ra.total, ra.fullMarks, ra.percentage, ra.grade, ra.status], [159, 180, 88.33, 'A', 'COMPLETE']);
  const rb = row(d, b); assert.deepStrictEqual([rb.status, rb.total, rb.percentage, rb.grade], ['INCOMPLETE', null, null, null]); assert.strictEqual(rb.missing.length, 4); assert.strictEqual(row(d, c).missing.length, 6);
  assert.deepStrictEqual(J(d.counts), { total: 3, incomplete: 2, complete: 1, pass: 0, fail: 0, saved: 0, upToDate: 0 }); assert.strictEqual(d.averagePercentage, 88.33);
  assert.strictEqual(d.columns.find(x => x.name === 'Health Education').full, 30); assert.strictEqual(ra.subjects.find(s => s.subjectId === HE).obtained, 27);
});
t('section filter narrows rows but counts the same class rules', () => { assert.deepStrictEqual(list({ sectionId: SB }).rows.map(r => r.studentId), [c]); err(A('results.list', q({ sectionId: 'sec_0000000000000000' })), 'VALIDATION'); });
t('calculate saves DRAFT results; marks and published data are untouched; idempotent (no duplicate rows)', () => {
  const marksBefore = JSON.stringify(env.store.sheets.Marks.data); const r = A('results.calculate', q()); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.calculated, 3); assert.match(r.data.note, /Nothing is published/);
  assert.strictEqual(run('dbAll_("Results").length'), 3); A('results.calculate', q()); assert.strictEqual(run('dbAll_("Results").length'), 3);
  assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data), marksBefore); assert.strictEqual(run('dbAll_("Published_Results").length'), 0); assert.strictEqual(A('evaluations.list', { academicYearId: y }).data.evaluations[0].status, 'DRAFT');
  const rows = run('dbAll_("Results")'); const ra = rows.find(x => x.studentId === a), rb = rows.find(x => x.studentId === b);
  assert.deepStrictEqual([ra.total, ra.fullMarks, ra.percentage, ra.grade, ra.status], [159, 180, 88.33, 'A', 'COMPLETE']); assert.deepStrictEqual([rb.total, rb.fullMarks, rb.percentage, rb.grade, rb.status], ['', '', '', '', 'INCOMPLETE']);
  assert.strictEqual(typeof env.store.sheets.Results.data.slice(1).find(r => r[1] === a)[3], 'number');
  const d = list(); assert.deepStrictEqual([d.counts.saved, d.counts.upToDate], [3, 3]); assert.ok(row(d, a).savedAt);
});
t('saved results become "out of date" when marks, full marks or grade bands change, and recalculating fixes it', () => {
  put(b, MAT, 30); let d = list(); assert.strictEqual(row(d, b).upToDate, false); assert.strictEqual(row(d, a).upToDate, true);
  A('results.calculate', q()); assert.strictEqual(list().counts.upToDate, 3);
  assert.ok(A('settings.save', { key: 'gradeBands', value: [{ grade: 'A', min: 85, max: 100 }, { grade: 'B', min: 0, max: 84 }] }).ok); d = list(); assert.strictEqual(d.counts.upToDate, 0); assert.strictEqual(row(d, a).grade, 'A');
  A('settings.save', { key: 'gradeBands', value: bands }); A('results.calculate', q()); assert.strictEqual(list().counts.upToDate, 3);
  A('evalConfig.save', { evaluationId: E1.id, classId: C5.id, items: [{ subjectId: BEN, theoryFullMarks: 40, practicalFullMarks: 0 }] }); d = list(); assert.strictEqual(row(d, a).fullMarks, 190); assert.strictEqual(d.counts.upToDate, 0);
  A('evalConfig.reset', { evaluationId: E1.id, classId: C5.id });
});
t('pass mark rules in Settings are validated and change statuses', () => {
  err(A('settings.save', { key: 'resultRules', value: { passMarkPercent: 0 } }), 'VALIDATION'); err(A('settings.save', { key: 'resultRules', value: { passMarkPercent: 101 } }), 'VALIDATION'); err(A('settings.save', { key: 'resultRules', value: { passMarkPercent: 'x' } }), 'VALIDATION');
  assert.ok(A('settings.save', { key: 'resultRules', value: { passMarkPercent: 33, subjectPassPercent: 30 } }).ok); let d = list(); assert.strictEqual(row(d, a).status, 'PASS'); assert.strictEqual(row(d, b).status, 'INCOMPLETE'); assert.deepStrictEqual([d.counts.pass, d.counts.incomplete], [1, 2]);
  assert.ok(A('settings.save', { key: 'resultRules', value: { passMarkPercent: 95, subjectPassPercent: null } }).ok); assert.strictEqual(row(list(), a).status, 'FAIL'); assert.deepStrictEqual(row(list(), a).failReasons, ['Overall below 95%']);
  assert.ok(A('settings.save', { key: 'resultRules', value: { passMarkPercent: null, subjectPassPercent: null } }).ok); assert.strictEqual(row(list(), a).status, 'COMPLETE');
});
t('student breakdown shows subject-wise theory/practical, full marks, percentage, grade', () => {
  const r = A('results.student', q({ studentId: a })).data; assert.strictEqual(r.fullName, 'Asha'); const h = r.result.subjects.find(s => s.name === 'Health Education'); assert.deepStrictEqual([h.theory, h.practical, h.obtained, h.full, h.percentage, h.grade], [15, 12, 27, 30, 90, 'A+']);
  err(A('results.student', q({ studentId: 'NOPE' })), 'NOT_FOUND'); err(A('results.student', q({})), 'VALIDATION');
});
t('archived students are excluded; a student with all marks can move from incomplete to complete', () => {
  const rec = run(`dbAll_("Students").find(s=>s.StudentId==="${c}").RecordId`); A('students.setStatus', { recordId: rec, status: 'ARCHIVED' }); assert.ok(!list().rows.some(r => r.studentId === c));
  full(b, [20, 10, 30, 12, 20, 9, 9]); assert.strictEqual(row(list(), b).status, 'COMPLETE');
});
t('submitting marks does not change or publish results; published evaluation still computes drafts separately', () => {
  assert.strictEqual(run('dbAll_("Published_Results").length'), 0); run(`dbUpdate_("Evaluations","${E1.id}",{status:"PUBLISHED"})`); assert.ok(A('results.calculate', q()).ok); assert.strictEqual(run('dbAll_("Published_Results").length'), 0); run(`dbUpdate_("Evaluations","${E1.id}",{status:"DRAFT"})`);
});
t('bad input: unknown evaluation/class, empty class, archived year', () => {
  err(A('results.calculate', { evaluationId: 'evl_0000000000000000', classId: C5.id }), 'NOT_FOUND'); err(A('results.list', { evaluationId: E1.id, classId: 'cls_0000000000000000' }), 'VALIDATION');
  const C6 = A('classes.list', { academicYearId: y }).data.classes.find(x => x.name === '6'); err(A('results.calculate', { evaluationId: E1.id, classId: C6.id }), 'VALIDATION', /no active students/);
  const y2 = A('ay.create', { label: '2027-28', startDate: '2027-04-01', endDate: '2028-03-31' }).data.id; env.reauth(); assert.ok(A('ay.setActive', { id: y2 }).ok); const ar = A('ay.archive', { id: y }); assert.ok(ar.ok, JSON.stringify(ar)); err(A('results.calculate', q()), 'CONFLICT');
  assert.ok(A('results.list', q()).ok);                       // archived years remain viewable
});
t('audit log records calculations without student marks', () => { const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('RESULTS_CALCULATED')); assert.ok(!au.includes('detailJson')); });
console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
