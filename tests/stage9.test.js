const assert = require('assert');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure'); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };

console.log('Stage 9: evaluation configuration');
t('needs a session', () => ['evaluations.list', 'evaluations.update', 'evalConfig.get', 'evalConfig.save', 'evalConfig.reset', 'evalConfig.copy'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
const y1 = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id;
A('classes.seedDefaults', { academicYearId: y1 });
const evs = () => A('evaluations.list', { academicYearId: y1 }).data.evaluations;
const E1 = evs()[0], E2 = evs()[1], E3 = evs()[2];
const cfg = (e) => A('evalConfig.get', { evaluationId: e.id }).data;
const cls = (e, n) => cfg(e).classes.find(c => c.name === n);
const row = (e, c, s) => cls(e, c).subjects.find(x => x.name === s);

t('exactly three evaluations with default totals 30/50/70 and draft status', () => {
  assert.deepStrictEqual(evs().map(e => [e.name, e.defaultTotal, e.status]), [['1st Summative Evaluation', 30, 'DRAFT'], ['2nd Summative Evaluation', 50, 'DRAFT'], ['3rd Summative Evaluation', 70, 'DRAFT']]);
});
t('defaults follow the component: theory, practical, and theory+practical split in half', () => {
  assert.deepStrictEqual([row(E1, '5', 'Bengali').theory, row(E1, '5', 'Bengali').practical], [30, 0]);
  assert.deepStrictEqual([row(E1, '5', 'Work Education').theory, row(E1, '5', 'Work Education').practical], [0, 30]);
  assert.deepStrictEqual([row(E2, '5', 'Health Education').theory, row(E2, '5', 'Health Education').practical], [25, 25]);
  assert.deepStrictEqual([row(E3, '5', 'Health Education').theory, row(E3, '5', 'Health Education').practical], [35, 35]);
  assert.ok(row(E1, '5', 'Bengali').isDefault); assert.strictEqual(cls(E1, '5').totalFullMarks, 6 * 30);
});
t('exam date and deadline: validated against the year and each other', () => {
  err(A('evaluations.update', { evaluationId: E1.id, examDate: '2025-01-01' }), 'VALIDATION', /inside the academic year/);
  err(A('evaluations.update', { evaluationId: E1.id, examDate: '2026-09-10', marksDeadline: '2026-09-01' }), 'VALIDATION', /before the exam date/);
  err(A('evaluations.update', { evaluationId: E1.id, examDate: '2026-02-30' }), 'VALIDATION');
  assert.ok(A('evaluations.update', { evaluationId: E1.id, examDate: '2026-09-10', marksDeadline: '2026-09-20' }).ok);
  assert.strictEqual(evs()[0].examDate, '2026-09-10'); assert.strictEqual(evs()[0].marksDeadline, '2026-09-20');
  assert.ok(A('evaluations.update', { evaluationId: E1.id, examDate: '', marksDeadline: '' }).ok); assert.strictEqual(evs()[0].examDate, '');
});
const item = (s, t, p) => ({ subjectId: s, theoryFullMarks: t, practicalFullMarks: p });
const sid = (e, c, n) => row(e, c, n).subjectId;
t('save custom full marks; effective values change; others stay default', () => {
  const r = A('evalConfig.save', { evaluationId: E1.id, classId: cls(E1, '5').id, items: [item(sid(E1, '5', 'Bengali'), 40, 0), item(sid(E1, '5', 'Health Education'), 20, 10)] });
  assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.saved, 2);
  const b = row(E1, '5', 'Bengali'); assert.deepStrictEqual([b.theory, b.total, b.isDefault], [40, 40, false]);
  const h = row(E1, '5', 'Health Education'); assert.deepStrictEqual([h.theory, h.practical], [20, 10]);
  assert.ok(row(E1, '5', 'English').isDefault); assert.strictEqual(cls(E1, '5').totalFullMarks, 40 + 30 + 30 + 30 + 30 + 30);
});
t('config is per evaluation and per class (others unaffected)', () => { assert.ok(row(E2, '5', 'Bengali').isDefault); assert.ok(row(E1, '6', 'Bengali').isDefault); });
t('saving again updates, no duplicate rows', () => {
  A('evalConfig.save', { evaluationId: E1.id, classId: cls(E1, '5').id, items: [item(sid(E1, '5', 'Bengali'), 35, 0)] });
  assert.strictEqual(run('dbAll_("Evaluation_Config").filter(c=>c.subjectId==="' + sid(E1, '5', 'Bengali') + '"&&c.evaluationId==="' + E1.id + '").length'), 1); assert.strictEqual(row(E1, '5', 'Bengali').theory, 35);
});
t('component rules enforced; all-or-nothing', () => {
  const c5 = cls(E1, '5').id, before = run('dbAll_("Evaluation_Config").length');
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(sid(E1, '5', 'English'), 30, 5)] }), 'VALIDATION', /Theory only/);
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(sid(E1, '5', 'Work Education'), 10, 20)] }), 'VALIDATION', /Practical only/);
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(sid(E1, '5', 'Health Education'), 30, 0)] }), 'VALIDATION', /Theory \+ Practical/);
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(sid(E1, '5', 'English'), 50, 0), item(sid(E1, '5', 'Mathematics'), 0, 0)] }), 'VALIDATION');
  assert.strictEqual(run('dbAll_("Evaluation_Config").length'), before); assert.strictEqual(row(E1, '5', 'English').theory, 30);
});
t('input validation: non-numbers, negatives, huge, duplicates, foreign subject/class', () => {
  const c5 = cls(E1, '5').id, eng = sid(E1, '5', 'English');
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(eng, 'abc', 0)] }), 'VALIDATION', /whole number/);
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(eng, -1, 0)] }), 'VALIDATION');
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(eng, 501, 0)] }), 'VALIDATION', /between/);
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(eng, 30.5, 0)] }), 'VALIDATION');
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(eng, 30, 0), item(eng, 31, 0)] }), 'VALIDATION', /twice/);
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [item(sid(E1, '9', 'Life Science'), 30, 0)] }), 'VALIDATION', /not assigned/);   // class 9 subject not in class 5
  err(A('evalConfig.save', { evaluationId: E1.id, classId: c5, items: [] }), 'VALIDATION');
  err(A('evalConfig.save', { evaluationId: E1.id, classId: 'cls_0000000000000000', items: [item(eng, 30, 0)] }), 'VALIDATION');
  err(A('evalConfig.save', { evaluationId: 'evl_0000000000000000', classId: c5, items: [item(eng, 30, 0)] }), 'NOT_FOUND');
});
t('cannot lower full marks below marks already entered (this class only)', () => {
  const rid = A('students.create', { academicYearId: y1, studentId: 'S1', fullName: 'A B', classId: cls(E1, '5').id, sectionId: A('classes.list', { academicYearId: y1 }).data.classes.find(c => c.name === '5').sections[0].id, rollNo: 1, dob: '2015-01-01', fatherName: 'F', motherName: 'M' });
  assert.ok(rid.ok, JSON.stringify(rid));
  run(`dbInsert_("Marks",{studentId:"S1",evaluationId:"${E1.id}",subjectId:"${sid(E1, '5', 'English')}",theoryMarks:28,practicalMarks:"",state:"ENTERED"},"mrk")`);
  err(A('evalConfig.save', { evaluationId: E1.id, classId: cls(E1, '5').id, items: [item(sid(E1, '5', 'English'), 25, 0)] }), 'VALIDATION', /already have marks above/);
  assert.ok(A('evalConfig.save', { evaluationId: E1.id, classId: cls(E1, '5').id, items: [item(sid(E1, '5', 'English'), 28, 0)] }).ok);
  assert.ok(A('evalConfig.save', { evaluationId: E1.id, classId: cls(E1, '6').id, items: [item(sid(E1, '6', 'English'), 20, 0)] }).ok);       // other class unaffected
  A('evalConfig.save', { evaluationId: E1.id, classId: cls(E1, '5').id, items: [item(sid(E1, '5', 'English'), 40, 0)] });
  run(`dbInsert_("Marks",{studentId:"S1",evaluationId:"${E1.id}",subjectId:"${sid(E1, '5', 'English')}",theoryMarks:35,practicalMarks:"",state:"ENTERED"},"mrk")`);
  err(A('evalConfig.reset', { evaluationId: E1.id, classId: cls(E1, '5').id }), 'CONFLICT', /Cannot reset/);   // 35 > default 30
});
t('reset returns a class to defaults; copy between classes with matching subjects', () => {
  assert.ok(A('evalConfig.reset', { evaluationId: E1.id, classId: cls(E1, '6').id }).ok); assert.ok(row(E1, '6', 'English').isDefault);
  A('evalConfig.save', { evaluationId: E1.id, classId: cls(E1, '7').id, items: [item(sid(E1, '7', 'Sanskrit'), 25, 0), item(sid(E1, '7', 'Science'), 45, 0)] });
  const r = A('evalConfig.copy', { evaluationId: E1.id, fromClassId: cls(E1, '7').id, toClassId: cls(E1, '8').id }); assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(row(E1, '8', 'Sanskrit').theory, 25); assert.strictEqual(row(E1, '8', 'Science').theory, 45);
  err(A('evalConfig.copy', { evaluationId: E1.id, fromClassId: cls(E1, '7').id, toClassId: cls(E1, '7').id }), 'VALIDATION');
});
t('changing a subject component marks stored config for review and falls back to defaults', () => {
  const c = A('classes.list', { academicYearId: y1 }).data.classes.find(x => x.name === '7'), sci = c.subjects.find(x => x.name === 'Science');
  assert.ok(A('classSubjects.update', { assignmentId: sci.assignmentId, componentType: 'THEORY_PRACTICAL' }).ok);
  const r = row(E1, '7', 'Science'); assert.ok(r.needsReview && r.isDefault); assert.deepStrictEqual([r.theory, r.practical], [15, 15]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(run(`evalEffective_("${E1.id}","${c.id}","${sci.subjectId}")`))), { componentType: 'THEORY_PRACTICAL', theory: 15, practical: 15, total: 30, custom: false });
});
t('evalEffective_ returns null for an unassigned subject', () => assert.strictEqual(run(`evalEffective_("${E1.id}","${cls(E1, '5').id}","${sid(E1, '9', 'Life Science')}")`), null));
t('default totals are configurable via settings and validated', () => {
  err(A('settings.save', { key: 'evaluationDefaultMarks', value: [30, 50] }), 'VALIDATION'); err(A('settings.save', { key: 'evaluationDefaultMarks', value: [30, 0, 70] }), 'VALIDATION'); err(A('settings.save', { key: 'evaluationDefaultMarks', value: [30, 'x', 70] }), 'VALIDATION');
  assert.ok(A('settings.save', { key: 'evaluationDefaultMarks', value: [20, 40, 80] }).ok);
  assert.strictEqual(row(E3, '5', 'Bengali').theory, 80); assert.deepStrictEqual([row(E1, '6', 'Health Education').theory, row(E1, '6', 'Health Education').practical], [10, 10]); assert.deepStrictEqual([row(E1, '5', 'Health Education').theory, row(E1, '5', 'Health Education').practical], [20, 10]);   // stored override unaffected
  A('settings.save', { key: 'evaluationDefaultMarks', value: [30, 50, 70] });
});
t('published evaluation is locked for config but dates may still be corrected', () => {
  run(`dbUpdate_("Evaluations","${E2.id}",{status:"PUBLISHED"})`);
  err(A('evalConfig.save', { evaluationId: E2.id, classId: cls(E2, '5').id, items: [item(sid(E2, '5', 'English'), 40, 0)] }), 'CONFLICT', /locked/);
  err(A('evalConfig.reset', { evaluationId: E2.id, classId: cls(E2, '5').id }), 'CONFLICT', /locked/);
  assert.strictEqual(cfg(E2).evaluation.locked, true); assert.ok(A('evaluations.update', { evaluationId: E2.id, examDate: '2026-12-01', marksDeadline: '' }).ok);
});
t('archived year is read-only but still viewable', () => {
  const y2 = A('ay.create', { label: '2025-26', startDate: '2025-04-01', endDate: '2026-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y2 });
  const e = A('evaluations.list', { academicYearId: y2 }).data.evaluations[0]; assert.ok(A('ay.archive', { id: y2 }).ok || (env.reauth() && A('ay.archive', { id: y2 }).ok));
  err(A('evaluations.update', { evaluationId: e.id, examDate: '2025-09-01' }), 'CONFLICT'); assert.ok(A('evalConfig.get', { evaluationId: e.id }).data.evaluation.locked);
});
t('audit trail has config and date changes', () => { const a = JSON.stringify(env.store.sheets.Audit_Log.data); ['EVALUATION_DATES_SET', 'EVALUATION_CONFIG_SAVED', 'EVALUATION_CONFIG_RESET'].forEach(x => assert.ok(a.includes(x), x)); });
console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
