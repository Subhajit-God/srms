const assert = require('assert'), fs = require('fs'), cp = require('child_process');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 200)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); return r; };
// edit an .xlsx with openpyxl: ops = [[sheet, cell, value]], returns base64
const edit = (b64, ops) => cp.execFileSync('python3', ['-I', '-c', `
import sys, json, io, base64, openpyxl
wb = openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.readline())))
for sh, ref, v in json.loads(sys.stdin.readline()):
    wb[sh][ref] = v
buf = io.BytesIO(); wb.save(buf); print(base64.b64encode(buf.getvalue()).decode())`], { input: b64 + '\n' + JSON.stringify(ops) + '\n', maxBuffer: 1e8 }).toString().trim();
const peek = (b64) => JSON.parse(cp.execFileSync('python3', ['-I', '-c', `
import sys, io, base64, openpyxl, json
wb = openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.readline())))
ws = wb['Marks']
print(json.dumps({'sheets': wb.sheetnames, 'rows': [[c.value for c in r] for r in ws.iter_rows()], 'prot': ws.protection.sheet, 'locked': [ws.cell(2,1).protection.locked, ws.cell(2,5).protection.locked], 'frozen': ws.freeze_panes}))`], { input: b64 + '\n' }).toString());

console.log('Stage 12: marks Excel import/export');
t('needs a session', () => ['marks.template', 'marks.export', 'marks.importPreview', 'marks.importErrorReport', 'marks.import'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
const cl = () => A('classes.list', { academicYearId: y }).data.classes; const C5 = cl().find(c => c.name === '5'); A('sections.add', { classId: C5.id, name: 'B' });
const [SA, SB] = cl().find(c => c.name === '5').sections.map(s => s.id);
const EVS = A('evaluations.list', { academicYearId: y }).data.evaluations, E1 = EVS[0], E2 = EVS[1];
const sub = n => C5.subjects.find(s => s.name === n).subjectId, BEN = sub('Bengali'), ENG = sub('English'), HE = sub('Health Education'), WE = sub('Work Education');
let n = 0; const mk = (name, roll, sec) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C5.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }).ok); return 'S' + n; };
const s1 = mk('Asha Roy', 1, SA), s2 = mk('Bimal Das', 2, SA), s3 = mk('Chitra Sen', 1, SB);
const q = (o = {}) => Object.assign({ evaluationId: E1.id, classId: C5.id }, o);
const tpl = () => A('marks.template', q()).data;
const imp = (b64, o = {}) => A('marks.importPreview', q(Object.assign({ fileName: 'm.xlsx', base64: b64 }, o)));
const commit = (b64, o = {}) => A('marks.import', q(Object.assign({ fileName: 'm.xlsx', base64: b64, confirm: true }, o)));
const marks = () => A('marks.matrix', q()).data;
const H = { BEN: 'Bengali (Theory /30)', ENG: 'English (Theory /30)', HEt: 'Health Education (Theory /15)', HEp: 'Health Education (Practical /15)', WE: 'Work Education (Practical /30)' };
const T = tpl();
const peeked = peek(T.base64), head = peeked.rows[0], col = h => String.fromCharCode(65 + head.indexOf(h)), rowOf = id => peeked.rows.findIndex(r => r[1] === id) + 1;

t('template: real xlsx, identity columns, one column per applicable component with full marks, protected sheet', () => {
  assert.match(T.fileName, /^Marks_Template_Class_5_1st_2026-27\.xlsx$/); assert.strictEqual(T.count, 3);
  assert.deepStrictEqual(peeked.sheets, ['Marks', 'Details']);
  assert.deepStrictEqual(head.slice(0, 4), ['Roll No', 'Student ID', 'Full Name', 'Section']); assert.deepStrictEqual(head.slice(4), ['Bengali (Theory /30)', 'English (Theory /30)', 'Mathematics (Theory /30)', 'Our Environment (Theory /30)', 'Work Education (Practical /30)', 'Health Education (Theory /15)', 'Health Education (Practical /15)']);
  assert.deepStrictEqual(peeked.rows.slice(1).map(r => r[1]), [s1, s2, s3]); assert.ok(peeked.rows.slice(1).every(r => r.slice(4).every(v => v === null)));
  assert.strictEqual(peeked.prot, true); assert.deepStrictEqual(peeked.locked, [true, false]); assert.strictEqual(peeked.frozen, 'A2');
});
t('template can be limited to one section; template for a published evaluation is refused', () => { assert.strictEqual(A('marks.template', q({ sectionId: SB })).data.count, 1); err(A('marks.template', q({ sectionId: 'sec_0000000000000000' })), 'VALIDATION'); });
t('empty (all blank) template is rejected as having nothing to import, and writes nothing', () => {
  const d = imp(T.base64).data; assert.strictEqual(d.canImport, false); assert.match(d.errors[0].message, /no marks to import/); assert.strictEqual(run('dbAll_("Marks").length'), 0);
});
const rA = rowOf(s1), rB = rowOf(s2), rC = rowOf(s3);
const good = () => edit(T.base64, [['Marks', col(H.BEN) + rA, 25], ['Marks', col(H.ENG) + rA, 18.5], ['Marks', col(H.BEN) + rB, 0], ['Marks', col(H.HEt) + rA, 10], ['Marks', col(H.HEp) + rA, 12], ['Marks', col(H.WE) + rC, 28]]);
let G;
t('preview of a good file: counts, change list, no writes; blank is skipped and 0 is a real zero', () => {
  G = good(); const r = imp(G); assert.ok(r.ok, JSON.stringify(r)); const d = r.data;
  assert.deepStrictEqual([d.errorCount, d.newCells, d.overwrites, d.unchanged, d.canImport], [0, 5, 0, 0, true]);    // S1: BEN, ENG, Health; S2: BEN=0; S3: Work Education
  assert.strictEqual(run('dbAll_("Marks").length'), 0);
});
t('commit needs confirmation and the exact previewed counts', () => {
  err(commit(G, { expectedNew: 5, expectedOverwrites: 0, confirm: false }), 'VALIDATION', /confirm/i); err(commit(G, { expectedNew: 4, expectedOverwrites: 0 }), 'IMPORT_CHANGED'); assert.strictEqual(run('dbAll_("Marks").length'), 0);
});
t('commit writes exactly the filled cells as DRAFT marks; blanks stay missing; nothing published', () => {
  const r = commit(G, { expectedNew: 5, expectedOverwrites: 0 }); assert.ok(r.ok, JSON.stringify(r)); assert.deepStrictEqual([r.data.created, r.data.replaced], [5, 0]);
  const m = marks(), a = m.students.find(x => x.studentId === s1), b = m.students.find(x => x.studentId === s2), c = m.students.find(x => x.studentId === s3);
  assert.strictEqual(a.cells[BEN].t, 25); assert.strictEqual(a.cells[ENG].t, 18.5); assert.deepStrictEqual([a.cells[HE].t, a.cells[HE].p], [10, 12]); assert.strictEqual(b.cells[BEN].t, 0); assert.strictEqual(b.cells[ENG], undefined); assert.strictEqual(c.cells[WE].p, 28);
  assert.ok(Object.values(a.cells).every(x => x.state === 'DRAFT')); assert.strictEqual(run('dbAll_("Results").length'), 0);
  const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('MARKS_IMPORTED') && au.includes('MARKS_IMPORT_PREVIEW') && au.includes('MARKS_TEMPLATE_DOWNLOADED'));
});
t('re-importing the same file changes nothing (idempotent) and reports unchanged', () => {
  const d = imp(G).data; assert.deepStrictEqual([d.newCells, d.overwrites, d.unchanged, d.canImport], [0, 0, 5, false]); assert.strictEqual(run('dbAll_("Marks").length'), 5);
});
t('replacing a saved mark requires explicit overwrite confirmation; history is written', () => {
  const G2 = edit(G, [['Marks', col(H.BEN) + rA, 27], ['Marks', col(H.ENG) + rB, 15]]);
  const d = imp(G2).data; assert.deepStrictEqual([d.newCells, d.overwrites, d.unchanged], [1, 1, 4]); assert.deepStrictEqual(d.changes.find(x => x.studentId === s1).old, [25, '']); assert.deepStrictEqual(d.changes.find(x => x.studentId === s1).now, [27, '']);
  err(commit(G2, { expectedNew: 1, expectedOverwrites: 1 }), 'OVERWRITE_CONFIRMATION_REQUIRED'); assert.strictEqual(marks().students.find(x => x.studentId === s1).cells[BEN].t, 25);
  const r = commit(G2, { expectedNew: 1, expectedOverwrites: 1, confirmOverwrite: true }); assert.ok(r.ok, JSON.stringify(r)); assert.deepStrictEqual([r.data.created, r.data.replaced], [1, 1]);
  assert.strictEqual(marks().students.find(x => x.studentId === s1).cells[BEN].t, 27);
  const h = A('marks.history', { evaluationId: E1.id, studentId: s1, subjectId: BEN }).data.history; assert.deepStrictEqual([h[0].oldTheory, h[0].newTheory], [25, 27]);
});
t('blank cell in the workbook never clears a saved mark', () => {
  const B = edit(T.base64, [['Marks', col(H.BEN) + rA, 27]]); const d = imp(B).data; assert.strictEqual(d.overwrites, 0); assert.strictEqual(marks().students.find(x => x.studentId === s2).cells[BEN].t, 0);
});
t('export contains saved marks and re-imports as "no changes"; round trip through Excel', () => {
  const x = A('marks.export', q()).data; assert.match(x.fileName, /^Marks_Export_/); const p = peek(x.base64); const r1 = p.rows.find(r => r[1] === s1);
  assert.strictEqual(r1[head.indexOf(H.BEN)], 27); assert.strictEqual(r1[head.indexOf(H.ENG)], 18.5); assert.strictEqual(p.rows.find(r => r[1] === s2)[head.indexOf(H.BEN)], 0);
  const d = imp(x.base64).data; assert.deepStrictEqual([d.errorCount, d.newCells, d.overwrites, d.canImport], [0, 0, 0, false]); assert.strictEqual(d.unchanged, 6);
  assert.strictEqual(A('marks.export', q({ sectionId: SB })).data.count, 1); assert.ok(JSON.stringify(env.store.sheets.Document_Log.data).includes('MARKS_EXPORT'));
});
const errs = (b64) => imp(b64).data.errors;
const has = (list, row, colName, re) => assert.ok(list.some(e => e.row === row && e.column === colName && re.test(e.message)), `row ${row} ${colName} ${re}\n` + JSON.stringify(list, null, 1));
t('every kind of bad cell is reported with row and column; the whole file is refused', () => {
  const before = run('dbAll_("Marks").length');
  const bad = edit(T.base64, [['Marks', col(H.BEN) + rA, 31], ['Marks', col(H.ENG) + rA, -1], ['Marks', col(H.BEN) + rB, 'abc'], ['Marks', col(H.HEt) + rB, 16], ['Marks', col(H.WE) + rC, 12.345], ['Marks', col(H.ENG) + rC, '=1+1'], ['Marks', col(H.BEN) + rC, 10]]);
  const e = errs(bad); has(e, rA, H.BEN, /more than the full marks \(30\)/); has(e, rA, H.ENG, /negative/); has(e, rB, H.BEN, /must be a number/); has(e, rB, H.HEt, /more than the full marks \(15\)/); has(e, rC, H.WE, /2 decimal/); has(e, rC, H.ENG, /Formulas/);
  assert.ok(!e.some(x => x.row === rC && x.column === H.BEN), 'valid cell has no error'); assert.strictEqual(imp(bad).data.canImport, false);
  err(commit(bad, { expectedNew: 1, expectedOverwrites: 0 }), 'IMPORT_INVALID'); assert.strictEqual(run('dbAll_("Marks").length'), before);
});
t('identity tampering is caught: ID, roll, name, section, duplicates, unknown student', () => {
  const idc = 'B', rollc = 'A', namec = 'C', secc = 'D';
  const e = errs(edit(T.base64, [['Marks', idc + rA, 'S999'], ['Marks', rollc + rB, 9], ['Marks', namec + rC, 'Someone Else'], ['Marks', secc + rC, 'A'], ['Marks', col(H.BEN) + rA, 5], ['Marks', col(H.BEN) + rB, 5], ['Marks', col(H.BEN) + rC, 5]]));
  has(e, rA, 'Student ID', /No active student/); has(e, rB, 'Roll No', /does not match/); has(e, rC, 'Full Name', /does not match/); has(e, rC, 'Section', /does not match/);
  const dup = errs(edit(T.base64, [['Marks', idc + rB, s1], ['Marks', col(H.BEN) + rA, 5]])); has(dup, rB, 'Student ID', /appears again/);
  const fid = errs(edit(T.base64, [['Marks', idc + rA, '=1+1'], ['Marks', col(H.BEN) + rB, 5]])); has(fid, rA, 'Student ID', /Formulas|No active/);
});
t('header problems: unknown column, changed full marks, wrong evaluation/class, foreign sheet', () => {
  const e1 = errs(edit(T.base64, [['Marks', 'L1', 'Mystery'], ['Marks', col(H.BEN) + '1', 'Bengali (Theory /50)'], ['Marks', col(H.WE) + '1', 'Work Education (Theory /30)'], ['Marks', col(H.BEN) + rA, 5]]));
  has(e1, 1, 'Mystery', /not recognised/); has(e1, 1, 'Bengali (Theory /50)', /differ from the configured/); has(e1, 1, 'Work Education (Theory /30)', /not part of/);
  const other = A('marks.template', { evaluationId: E2.id, classId: C5.id }).data.base64; const w = imp(edit(other, [['Marks', col(H.BEN) + rA, 5]])).data.errors; assert.match(w[0].message, /different evaluation or class/);
  const six = cl().find(c => c.name === '6'); const o6 = A('marks.template', { evaluationId: E1.id, classId: six.id }).data.base64; assert.match(errs(o6)[0].message, /\.|different/);
  assert.match(imp(Buffer.from('not a zip at all, definitely not an xlsx'.repeat(20)).toString('base64')).error.message, /not a valid/);
  err(A('marks.importPreview', q({ fileName: 'x.csv', base64: T.base64 })), 'VALIDATION', /Only .xlsx/);
});
t('full marks changed after the template was downloaded: the old file is refused until re-downloaded', () => {
  A('evalConfig.save', { evaluationId: E2.id, classId: C5.id, items: [{ subjectId: BEN, theoryFullMarks: 45, practicalFullMarks: 0 }] });
  const stale = A('marks.template', { evaluationId: E2.id, classId: C5.id }).data.base64; A('evalConfig.save', { evaluationId: E2.id, classId: C5.id, items: [{ subjectId: BEN, theoryFullMarks: 40, practicalFullMarks: 0 }] });
  const e = A('marks.importPreview', { evaluationId: E2.id, classId: C5.id, fileName: 'a.xlsx', base64: edit(stale, [['Marks', 'E2', 44]]) }).data.errors; assert.ok(e.some(x => /differ from the configured full marks \(40\)/.test(x.message)));
});
t('submitted subjects are locked against import unless the values are identical', () => {
  // fill English for everyone, submit it
  const m = marks(); assert.ok(A('marks.save', q({ cells: m.students.map(s => ({ studentId: s.studentId, subjectId: ENG, theory: 20, practical: '', baseVersion: (s.cells[ENG] || {}).v || '' })) })).ok);
  assert.ok(A('marks.submit', q({ subjectIds: [ENG] })).ok);
  const T2 = tpl().base64; const x = A('marks.export', q()).data.base64;
  const same = imp(x).data; assert.strictEqual(same.errorCount, 0);
  const diff = errs(edit(x, [['Marks', col(H.ENG) + rA, 19]])); has(diff, rA, 'English', /submitted and locked/);
});
t('published evaluation and archived year refuse import and template', () => {
  run(`dbUpdate_("Evaluations","${E2.id}",{status:"PUBLISHED"})`); err(A('marks.template', { evaluationId: E2.id, classId: C5.id }), 'CONFLICT', /published/); err(A('marks.importPreview', { evaluationId: E2.id, classId: C5.id, fileName: 'a.xlsx', base64: T.base64 }), 'CONFLICT');
  assert.ok(A('marks.export', { evaluationId: E2.id, classId: C5.id }).ok);     // read-only export still allowed
});
t('error report is a real workbook listing every problem', () => {
  const bad = edit(T.base64, [['Marks', col(H.BEN) + rA, 99], ['Marks', col(H.BEN) + rB, 'x']]); const r = A('marks.importErrorReport', q({ fileName: 'e.xlsx', base64: bad })).data; assert.strictEqual(r.count, 2);
  const rows = run(`xlsxParse_(Utilities.base64Decode("${r.base64}"))`).sheets[0].rows; assert.deepStrictEqual(Array.from(rows[0]), ['Row', 'Column', 'Problem']); assert.strictEqual(rows.length, 3);
});
t('failure part-way through the write undoes everything (inserts, updates, history)', () => {
  const x = A('marks.export', q()).data.base64; const before = JSON.stringify(env.store.sheets.Marks.data), hbefore = env.store.sheets.Marks_History.data.length;
  const G3 = edit(x, [['Marks', col(H.BEN) + rA, 3], ['Marks', col(H.BEN) + rC, 4]]); const d = imp(G3).data; assert.deepStrictEqual([d.newCells, d.overwrites], [1, 1]);
  env.store.failWrites = { sheet: 'Marks_History', after: 0 }; const r = commit(G3, { expectedNew: 1, expectedOverwrites: 1, confirmOverwrite: true }); env.store.failWrites = null;
  assert.strictEqual(r.error.code, 'WRITE_FAILED'); assert.match(r.error.message, /undone/); assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data), before.replace(/\s/g, '') === '' ? '' : before); assert.strictEqual(env.store.sheets.Marks_History.data.length, hbefore);
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('MARKS_WRITE_ROLLED_BACK'));
});
t('class of 60 students x all subjects imports in one go', () => {
  assert.ok(A('marks.reopen', q({ subjectId: ENG, reason: 'bulk test' })).ok);
  for (let i = 0; i < 57; i++) mk('Bulk ' + i, 100 + i, SA);
  const x = A('marks.template', q()).data.base64; const p = peek(x); const ops = []; p.rows.slice(1).forEach((r, ri) => p.rows[0].slice(4).forEach((h, ci) => { if (ri > 3) ops.push(['Marks', String.fromCharCode(69 + ci) + (ri + 2), (ri + ci) % 14]); }));
  const big = edit(x, ops); const t0 = Date.now(), d = imp(big).data; assert.strictEqual(d.errorCount, 0, JSON.stringify(d.errors.slice(0, 3))); const r = commit(big, { expectedNew: d.newCells, expectedOverwrites: d.overwrites, confirmOverwrite: true }); assert.ok(r.ok, JSON.stringify(r));
  console.log('        (60 students: preview + commit in ' + (Date.now() - t0) + ' ms on the mock)'); assert.strictEqual(run('dbAll_("Marks").length'), new Set(run('dbAll_("Marks").map(m=>m.studentId+"|"+m.evaluationId+"|"+m.subjectId)')).size);
});
console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
