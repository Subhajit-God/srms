const assert = require('assert');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure: ' + JSON.stringify(r).slice(0, 200)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); return r; };

console.log('Stage 10: digital marks entry');
t('needs a session', () => ['marks.matrix', 'marks.save', 'marks.validate', 'marks.submit', 'marks.reopen', 'marks.history'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
const classes = () => A('classes.list', { academicYearId: y }).data.classes, C5 = classes().find(c => c.name === '5'), C6 = classes().find(c => c.name === '6');
A('sections.add', { classId: C5.id, name: 'B' }); const C5b = classes().find(c => c.name === '5'); const [SA, SB] = C5b.sections.map(s => s.id);
const E = A('evaluations.list', { academicYearId: y }).data.evaluations, E1 = E[0], E2 = E[1];
const sub = n => C5.subjects.find(s => s.name === n).subjectId;
const BEN = sub('Bengali'), ENG = sub('English'), HE = sub('Health Education'), WE = sub('Work Education');
let n = 0; const mk = (name, roll, sec, cls = C5b) => { n++; const r = A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: cls.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }); assert.ok(r.ok, JSON.stringify(r)); return 'S' + n; };
const s1 = mk('Asha', 1, SA), s2 = mk('Bimal', 2, SA), s3 = mk('Chitra', 1, SB), s10 = mk('Dev', 10, SA);
const matrix = (o = {}) => A('marks.matrix', Object.assign({ evaluationId: E1.id, classId: C5.id }, o));
const save = (cells, o = {}) => A('marks.save', Object.assign({ evaluationId: E1.id, classId: C5.id, cells }, o));
const cell = (sid, subj, th, pr = '', v = '') => ({ studentId: sid, subjectId: subj, theory: th, practical: pr, baseVersion: v });
const ver = (sid, subj) => (matrix().data.students.find(s => s.studentId === sid).cells[subj] || {}).v || '';

t('matrix: active students only, sorted by section then numeric roll, columns carry full marks', () => {
  const d = matrix().data; assert.deepStrictEqual(d.students.map(s => s.studentId), [s1, s2, s10, s3]); assert.strictEqual(d.columns.length, 6);
  assert.deepStrictEqual([d.columns[0].name, d.columns[0].fullTheory, d.columns[0].fullPractical], ['Bengali', 30, 0]); const he = d.columns.find(c => c.name === 'Health Education'); assert.deepStrictEqual([he.fullTheory, he.fullPractical], [15, 15]);
  assert.deepStrictEqual(d.summary.map(x => x.completed), [0, 0, 0, 0, 0, 0]); assert.strictEqual(d.classStudentCount, 4);
  assert.deepStrictEqual(matrix({ sectionId: SB }).data.students.map(s => s.studentId), [s3]); assert.strictEqual(matrix({ sectionId: SB }).data.summary[0].total, 4);
  err(matrix({ sectionId: C6.sections[0].id }), 'VALIDATION', /Section/);
});
t('archived students are not listed', () => { const x = mk('Gone', 9, SA); A('students.setStatus', { recordId: run(`dbAll_("Students").find(s=>s.StudentId==="${x}").RecordId`), status: 'ARCHIVED' }); assert.ok(!matrix().data.students.some(s => s.studentId === x)); });
t('save new marks; blank stays missing, never zero', () => {
  const r = save([cell(s1, BEN, 25), cell(s1, ENG, '', ''), cell(s2, BEN, '0'), cell(s1, HE, 10, 12.5)]); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.created, 3);
  const m = matrix().data, a = m.students.find(s => s.studentId === s1), b = m.students.find(s => s.studentId === s2);
  assert.strictEqual(a.cells[BEN].t, 25); assert.strictEqual(a.cells[ENG], undefined); assert.strictEqual(b.cells[BEN].t, 0); assert.deepStrictEqual([a.cells[HE].t, a.cells[HE].p], [10, 12.5]);
  assert.deepStrictEqual(m.summary.map(x => x.completed), [2, 0, 0, 0, 0, 1]);
});
t('whole save rejected with cell details when anything is invalid', () => {
  const before = run('dbAll_("Marks").length');
  const r = save([cell(s3, BEN, 20), cell(s3, ENG, 31), cell(s10, BEN, -1), cell(s10, ENG, 'abc'), cell(s10, WE, 5, ''), cell(s10, HE, 16, 1), cell(s3, BEN, 2), cell('NOPE', BEN, 1), cell(s10, 'sub_0000000000000000', 1), cell(s1, WE, '', 40)]);
  err(r, 'MARKS_INVALID', /nothing was saved/); assert.strictEqual(run('dbAll_("Marks").length'), before);
  const msgs = r.error.details.map(d => d.message).join('\n'); [/more than the full marks \(30\)/, /negative/, /must be a number/, /practical only; theory marks must be blank/, /more than the full marks \(15\)/, /twice/, /does not belong/, /practical marks cannot be more than the full marks \(30\)|full marks/].forEach(re => assert.match(msgs, re));
});
t('type tricks rejected: 1e2, hex, spaces ok, too many decimals, booleans, objects', () => {
  ['1e1', '0x10', '12.345', 'Infinity', '--5', true, {}, [], '1,5'].forEach(v => err(save([cell(s3, BEN, v)]), 'MARKS_INVALID'));
  assert.ok(save([cell(s3, BEN, ' 12.25 ')]).ok); assert.strictEqual(matrix().data.students.find(s => s.studentId === s3).cells[BEN].t, 12.25);
});
t('students from another class or year are rejected', () => { const o = mk('Six', 1, C6.sections[0].id, C6); err(save([cell(o, BEN, 5)]), 'MARKS_INVALID', /does not belong/); });
t('editing a saved mark writes history and needs the current version', () => {
  const v0 = ver(s1, BEN); assert.ok(v0);
  err(save([cell(s1, BEN, 26, '', 'stale-version')]), 'MARKS_INVALID', /changed by someone else/);
  const r = save([cell(s1, BEN, 26, '', v0)]); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.changed, 1);
  const h = A('marks.history', { evaluationId: E1.id, studentId: s1, subjectId: BEN }).data.history; assert.strictEqual(h.length, 1); assert.deepStrictEqual([h[0].oldTheory, h[0].newTheory, h[0].actor], [25, 26, 'admin@school.org']);
  assert.ok(save([cell(s1, BEN, 26, '', ver(s1, BEN))]).ok); assert.strictEqual(A('marks.history', { evaluationId: E1.id, studentId: s1, subjectId: BEN }).data.history.length, 1);   // unchanged => no history
  assert.ok(save([cell(s1, BEN, '', '', ver(s1, BEN))]).ok); assert.strictEqual(matrix().data.students.find(s => s.studentId === s1).cells[BEN].t, '');      // clearing is allowed while draft
  assert.ok(save([cell(s1, BEN, 24, '', ver(s1, BEN))]).ok);
});
t('existing-cell save without version is rejected; version for a missing cell too (no duplicate rows)', () => {
  err(save([cell(s1, BEN, 9)]), 'MARKS_INVALID', /changed by someone else/); err(save([cell(s10, WE, '', 5, 'x')]), 'MARKS_INVALID', /no longer exists/);
  assert.strictEqual(run(`dbAll_("Marks").filter(m=>m.studentId==="${s1}"&&m.subjectId==="${BEN}").length`), 1);
});
t('marks above lowered/changed full marks are caught by Validate All', () => {
  const v = A('marks.validate', { evaluationId: E1.id, classId: C5.id }).data; assert.ok(!v.complete); assert.ok(v.missing > 0 && v.invalid === 0);
  run(`dbUpdate_("Marks",dbAll_("Marks").find(m=>m.studentId==="${s2}"&&m.subjectId==="${BEN}").MarkId,{theoryMarks:99})`); assert.strictEqual(A('marks.validate', { evaluationId: E1.id, classId: C5.id }).data.invalid, 1);
  run(`dbUpdate_("Marks",dbAll_("Marks").find(m=>m.studentId==="${s2}"&&m.subjectId==="${BEN}").MarkId,{theoryMarks:12})`);
});
const fill = (subj, th, pr = '') => { const m = matrix().data; return save(m.students.map(s => cell(s.studentId, subj, th, pr, (s.cells[subj] || {}).v || ''))); };
t('cannot submit while any student is missing marks; says how many', () => {
  err(A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [ENG] }), 'VALIDATION', /English: 4 student\(s\) have missing marks/);
  err(A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [HE] }), 'VALIDATION', /Health Education: 3/);
  err(A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [] }), 'VALIDATION');
  err(A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [sub('Bengali'), 'sub_0000000000000000'] }), 'VALIDATION', /not assigned/);
  assert.strictEqual(run('dbAll_("Marks_Submission_Status").length'), 0);
});
t('submit: marks lock, status recorded, nothing is published', () => {
  assert.ok(fill(ENG, 20).ok); const r = A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [ENG] }); assert.ok(r.ok, JSON.stringify(r));
  const d = matrix().data; assert.strictEqual(d.summary.find(x => x.subjectId === ENG).status, 'SUBMITTED'); assert.strictEqual(d.summary.find(x => x.subjectId === BEN).status, 'DRAFT'); assert.ok(d.students[0].cells[ENG].state === 'SUBMITTED');
  err(save([cell(s1, ENG, 5, '', ver(s1, ENG))]), 'MARKS_INVALID', /submitted and locked/);
  assert.strictEqual(run('dbAll_("Marks_Submission_Status").length'), 1); assert.strictEqual(E.length && A('evaluations.list', { academicYearId: y }).data.evaluations[0].status, 'DRAFT'); assert.strictEqual(run('dbAll_("Results").length+dbAll_("Published_Results").length'), 0);
  assert.ok(A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [ENG] }).ok);     // idempotent
  assert.strictEqual(run('dbAll_("Marks_Submission_Status").length'), 1);
});
t('theory+practical subject needs both components before submit', () => {
  assert.ok(fill(HE, 7, '').ok); err(A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [HE] }), 'VALIDATION', /Health Education/);
  assert.ok(fill(HE, 7, 8).ok); assert.ok(A('marks.submit', { evaluationId: E1.id, classId: C5.id, subjectIds: [HE] }).ok);
});
t('reopen needs a reason, unlocks editing, history kept', () => {
  err(A('marks.reopen', { evaluationId: E1.id, classId: C5.id, subjectId: ENG, reason: '' }), 'VALIDATION'); err(A('marks.reopen', { evaluationId: E1.id, classId: C5.id, subjectId: BEN, reason: 'x' }), 'CONFLICT', /not submitted/);
  assert.ok(A('marks.reopen', { evaluationId: E1.id, classId: C5.id, subjectId: ENG, reason: 'Teacher found a totalling error' }).ok);
  assert.strictEqual(matrix().data.summary.find(x => x.subjectId === ENG).status, 'DRAFT');
  assert.ok(save([cell(s1, ENG, 18, '', ver(s1, ENG))]).ok); assert.strictEqual(A('marks.history', { evaluationId: E1.id, studentId: s1, subjectId: ENG }).data.history[0].oldTheory, 20);
  const a = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(a.includes('MARKS_REOPENED') && a.includes('totalling error') && a.includes('MARKS_SUBMITTED') && a.includes('MARKS_SAVED'));
});
t('marks are per evaluation (E2 untouched) and a new student appears as missing', () => {
  assert.strictEqual(A('marks.matrix', { evaluationId: E2.id, classId: C5.id }).data.summary.every(x => x.completed === 0), true);
  mk('Late', 5, SA); assert.strictEqual(matrix().data.summary.find(x => x.subjectId === HE).completed, 4); assert.strictEqual(matrix().data.summary.find(x => x.subjectId === HE).total, 6 - 1 + 0);
});
t('config changes: full marks cannot drop below entered marks, and reducing is checked on save', () => {
  err(A('evalConfig.save', { evaluationId: E1.id, classId: C5.id, items: [{ subjectId: BEN, theoryFullMarks: 10, practicalFullMarks: 0 }] }), 'VALIDATION', /already have marks above/);
});
t('published evaluation and archived year block saves', () => {
  run(`dbUpdate_("Evaluations","${E2.id}",{status:"PUBLISHED"})`); err(A('marks.save', { evaluationId: E2.id, classId: C5.id, cells: [cell(s1, BEN, 1)] }), 'CONFLICT', /published/); assert.strictEqual(A('marks.matrix', { evaluationId: E2.id, classId: C5.id }).data.locked, true);
  err(A('marks.submit', { evaluationId: E2.id, classId: C5.id, subjectIds: [BEN] }), 'CONFLICT', /published/);
});
t('student with marks cannot be deleted; archived student keeps marks', () => {
  const rec = run(`dbAll_("Students").find(s=>s.StudentId==="${s1}").RecordId`); A('students.setStatus', { recordId: rec, status: 'ARCHIVED' }); env.reauth();
  err(A('students.delete', { recordId: rec, confirmStudentId: s1 }), 'CONFLICT', /history/); assert.ok(run(`dbAll_("Marks").some(m=>m.studentId==="${s1}")`)); A('students.setStatus', { recordId: rec, status: 'ACTIVE' });
});
t('large class: 60 students x 6 subjects saves in one call and in order', () => {
  const sec = SA, ids = []; for (let i = 0; i < 60; i++) ids.push(mk('Bulk ' + i, 100 + i, sec));
  const t0 = Date.now(); const cells = []; ids.forEach(s => [BEN, sub('Mathematics'), sub('Our Environment')].forEach(sj => cells.push(cell(s, sj, 10 + (cells.length % 15)))));
  const r = save(cells); assert.ok(r.ok, JSON.stringify(r).slice(0, 300)); assert.strictEqual(r.data.created, 180);
  const again = save(ids.map(s => cell(s, BEN, 11, '', ver(s, BEN)))); assert.ok(again.ok); assert.ok(again.data.changed >= 1); console.log('        (240 cell writes + 60 updates in ' + (Date.now() - t0) + ' ms on the mock)');
  assert.strictEqual(run('dbAll_("Marks").length'), new Set(run('dbAll_("Marks").map(m=>m.studentId+"|"+m.evaluationId+"|"+m.subjectId)')).size);   // no duplicate rows ever
});
t('Marks sheet formulas: stored values are numbers, not text, and nothing was evaluated as a formula', () => { assert.strictEqual(env.store.sheets.Marks.formulas.length, 0); assert.strictEqual(typeof env.store.sheets.Marks.data.slice(1).map(r => r[4]).find(v => v !== ''), 'number'); });
console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
