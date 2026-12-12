const assert = require('assert'), fs = require('fs'), cp = require('child_process');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 200)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const py = (code, ...a) => cp.execFileSync('python3', ['-I', '-c', code, ...a]).toString();

console.log('Stage 14: ranking, ties, toppers, merit lists');
t('needs a session', () => ['ranking.list', 'ranking.resolveTie', 'ranking.clearResolution', 'ranking.toppers', 'ranking.overall', 'ranking.export', 'ranking.pdf'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101' });
const classes = () => A('classes.list', { academicYearId: y }).data.classes, C5 = classes().find(c => c.name === '5'), C6 = classes().find(c => c.name === '6'); A('sections.add', { classId: C5.id, name: 'B' });
const [SA, SB] = classes().find(c => c.name === '5').sections.map(s => s.id), SC6 = C6.sections[0].id;
const EV = A('evaluations.list', { academicYearId: y }).data.evaluations, E1 = EV[0], E2 = EV[1], E3 = EV[2];
const subj = (C, n) => C.subjects.find(s => s.name === n).subjectId;
let n = 0; const stu = (name, roll, sec, C = C5) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }).ok); return 'S' + n; };
// give a student a total (out of 180 for class 5 in evaluation 1) by filling subjects in order
const CAP5 = [['Bengali', 't', 30], ['English', 't', 30], ['Mathematics', 't', 30], ['Our Environment', 't', 30], ['Work Education', 'p', 30], ['Health Education', 'b', 30]];
const fillTotal = (ev, C, s, total, scale = 1) => {
  let left = total; const cells = [];
  CAP5.forEach(([name, kind, cap]) => { const take = Math.min(left, cap * scale); left -= take; const id = subj(C, name);
    const cur = A('marks.matrix', { evaluationId: ev.id, classId: C.id }).data.students.find(x => x.studentId === s).cells[id];
    const th = kind === 'p' ? '' : kind === 'b' ? Math.min(take, 15 * scale) : take, pr = kind === 't' ? '' : kind === 'p' ? take : take - Math.min(take, 15 * scale);
    cells.push({ studentId: s, subjectId: id, theory: th, practical: pr, baseVersion: cur ? cur.v : '' }); });
  const r = A('marks.save', { evaluationId: ev.id, classId: C.id, cells }); assert.ok(r.ok, JSON.stringify(r));
};
const a1 = stu('Asha', 1, SA), a2 = stu('Bimal', 2, SA), a3 = stu('Chitra', 3, SA), b1 = stu('Dev', 1, SB), b2 = stu('Esha', 2, SB), b3 = stu('Farhan', 3, SB);
fillTotal(E1, C5, a1, 150); fillTotal(E1, C5, a2, 150); fillTotal(E1, C5, a3, 120); fillTotal(E1, C5, b1, 170); fillTotal(E1, C5, b2, 150);      // b3 has no marks
const q = (o = {}) => Object.assign({ evaluationId: E1.id, classId: C5.id }, o);
const list = (o = {}) => A('ranking.list', q(o)).data; const by = (d, s) => d.rows.find(r => r.studentId === s);

t('class ranking: highest total is rank 1; equal totals share a rank and are FLAGGED, not broken; incomplete students are not ranked', () => {
  const d = list(); assert.strictEqual(d.scope, 'CLASS'); assert.deepStrictEqual(d.rows.map(r => [r.studentId, r.rank, r.isTie]), [[b1, 1, false], [a1, 2, true], [a2, 2, true], [b2, 2, true], [a3, 5, false]]);
  assert.deepStrictEqual([d.eligible, d.ineligible, d.basis, d.meritListPublic], [5, 1, 'DRAFT', false]); assert.ok(!d.rows.some(r => r.studentId === b3)); assert.strictEqual(d.ties.length, 1); assert.strictEqual(d.ties[0].members.length, 3);
  const r = by(d, b1); assert.deepStrictEqual([r.total, r.fullMarks, r.percentage, r.grade, r.className, r.sectionName, Number(r.rollNo)], [170, 180, 94.44, 'A+', '5', 'B', 1]);
});
t('section scope ranks within each section', () => {
  const d = list({ scope: 'SECTION' }); assert.deepStrictEqual(d.rows.map(r => [r.studentId, r.sectionName, r.rank, r.isTie]), [[a1, 'A', 1, true], [a2, 'A', 1, true], [a3, 'A', 3, false], [b1, 'B', 1, false], [b2, 'B', 2, false]]);
  assert.strictEqual(list({ sectionId: SB }).rows.length, 2); err(A('ranking.list', q({ scope: 'GALAXY' })), 'VALIDATION'); err(A('ranking.list', q({ sectionId: 'sec_0000000000000000' })), 'VALIDATION');
  assert.ok(A('settings.save', { key: 'rankingScope', value: 'SECTION' }).ok); assert.strictEqual(list().scope, 'SECTION'); A('settings.save', { key: 'rankingScope', value: 'CLASS' });
});
t('manual tie resolution: needs password re-entry, a reason, and the complete tied group', () => {
  const body = (o) => A('ranking.resolveTie', q(Object.assign({ order: [b2, a1, a2], reason: 'Higher Mathematics marks decided by the Head' }, o)));
  err(body({}), 'REAUTH_REQUIRED'); env.reauth();
  err(body({ reason: '' }), 'VALIDATION'); err(body({ reason: 'abc' }), 'VALIDATION', /at least 5/); err(body({ order: [b2, a1] }), 'VALIDATION', /every tied student/); err(body({ order: [b2, a1, a1] }), 'VALIDATION'); err(body({ order: [a3, b1] }), 'CONFLICT', /not part of a tie/);
  assert.strictEqual(run('dbAll_("Rankings").length'), 0);
});
t('resolution gives distinct ranks in the chosen order; nobody else moves; audited with reason; marks untouched', () => {
  const marks = JSON.stringify(env.store.sheets.Marks.data); const r = A('ranking.resolveTie', q({ order: [b2, a1, a2], reason: 'Higher Mathematics marks decided by the Head' })); assert.ok(r.ok, JSON.stringify(r)); assert.deepStrictEqual([r.data.resolved, r.data.firstRank], [3, 2]);
  const d = list(); assert.deepStrictEqual(d.rows.map(x => [x.studentId, x.rank, x.isTie, x.resolved]), [[b1, 1, false, false], [b2, 2, false, true], [a1, 3, false, true], [a2, 4, false, true], [a3, 5, false, false]]); assert.strictEqual(d.ties.length, 1); assert.strictEqual(d.ties[0].resolved, true);
  assert.strictEqual(run('dbAll_("Rank_Adjustments").length'), 3); const adj = run('dbAll_("Rank_Adjustments")').find(x => x.newRank === 3); assert.deepStrictEqual([adj.oldRank, adj.actor, adj.reason], [2, 'admin@school.org', 'Higher Mathematics marks decided by the Head']);
  const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('RANK_TIE_RESOLVED') && au.includes('Higher Mathematics')); assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data), marks);
  assert.strictEqual(list({ scope: 'SECTION' }).rows.find(x => x.studentId === a1).isTie, true);                 // section-scope ties are independent of class-scope resolutions
});
t('re-resolving replaces the previous order and keeps the full adjustment history', () => {
  env.reauth(); assert.ok(A('ranking.resolveTie', q({ order: [a2, a1, b2], reason: 'Corrected after recheck' })).ok); assert.deepStrictEqual(list().rows.map(x => x.studentId), [b1, a2, a1, b2, a3]); assert.strictEqual(run('dbAll_("Rankings").length'), 3); assert.strictEqual(run('dbAll_("Rank_Adjustments").length'), 6);
});
t('if marks change so the tied group changes, the old resolution is NOT applied (ties re-flagged correctly)', () => {
  const cur = A('marks.matrix', q()).data.students.find(x => x.studentId === a2).cells[subj(C5, 'Bengali')]; A('marks.save', q({ cells: [{ studentId: a2, subjectId: subj(C5, 'Bengali'), theory: 25, practical: '', baseVersion: cur.v }] }));   // a2 now 145
  let d = list(); assert.deepStrictEqual(d.rows.map(x => [x.studentId, x.rank, x.isTie]), [[b1, 1, false], [a1, 2, true], [b2, 2, true], [a2, 4, false], [a3, 5, false]]); assert.strictEqual(d.ties[0].outdatedResolution, true);
  const cur2 = A('marks.matrix', q()).data.students.find(x => x.studentId === a2).cells[subj(C5, 'Bengali')]; A('marks.save', q({ cells: [{ studentId: a2, subjectId: subj(C5, 'Bengali'), theory: 30, practical: '', baseVersion: cur2.v }] }));
});
t('clearing a resolution needs reauth + reason and re-flags the tie', () => {
  env.clock.now += 6 * 60 * 1000; err(A('ranking.clearResolution', q({ studentId: a1, reason: 'Undo please' })), 'REAUTH_REQUIRED'); env.reauth(); err(A('ranking.clearResolution', q({ studentId: a1, reason: 'no' })), 'VALIDATION'); err(A('ranking.clearResolution', q({ studentId: b1, reason: 'not resolved' })), 'CONFLICT');
  assert.ok(A('ranking.clearResolution', q({ studentId: a1, reason: 'Resolved by mistake' })).ok); assert.strictEqual(run('dbAll_("Rankings").length'), 0); assert.strictEqual(list().ties[0].resolved, false); assert.strictEqual(by(list(), a1).isTie, true);
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('RANK_TIE_RESOLUTION_REMOVED'));
});
t('toppers: class, section, subject and evaluation-wise — tied toppers are all listed', () => {
  const d = A('ranking.toppers', q()).data; assert.deepStrictEqual(d.classTopper.map(x => x.studentId), [b1]); const sA = d.sectionToppers.find(x => x.sectionName === 'A'), sB = d.sectionToppers.find(x => x.sectionName === 'B');
  assert.deepStrictEqual(sA.toppers.map(x => x.studentId).sort(), [a1, a2].sort()); assert.ok(sA.toppers.every(x => x.tie)); assert.deepStrictEqual(sB.toppers.map(x => x.studentId), [b1]);
  const bn = d.subjectToppers.find(x => x.subject === 'Bengali'); assert.strictEqual(bn.toppers.length, 5); assert.ok(bn.toppers.every(x => x.obtained === 30));      // everyone ranked has full Bengali marks: all five are listed
  const hl = d.subjectToppers.find(x => x.subject === 'Health Education'); assert.deepStrictEqual(hl.toppers.map(x => x.studentId), [b1]); assert.strictEqual(hl.toppers[0].obtained, 20);
  assert.deepStrictEqual(d.evaluationToppers.map(e => [e.evaluation, e.toppers.length]), [['1st Summative Evaluation', 1], ['2nd Summative Evaluation', 0], ['3rd Summative Evaluation', 0]]);
});
t('academic-year merit list: only students complete in ALL three evaluations, ranked on the combined total', () => {
  let d = A('ranking.list', { kind: 'year', classId: C5.id }).data; assert.deepStrictEqual([d.rows.length, d.eligible, d.ineligible], [0, 0, 6]);
  fillTotal(E2, C5, a1, 250, 50 / 30); fillTotal(E3, C5, a1, 300, 70 / 30); fillTotal(E2, C5, b1, 200, 50 / 30); fillTotal(E3, C5, b1, 300, 70 / 30); fillTotal(E2, C5, a2, 100, 50 / 30);
  d = A('ranking.list', { kind: 'year', classId: C5.id }).data; assert.deepStrictEqual(d.rows.map(r => [r.studentId, r.rank, r.total, r.fullMarks]), [[a1, 1, 700, 900], [b1, 2, 670, 900]]); assert.strictEqual(d.rows[0].percentage, 77.77); assert.strictEqual(d.rows[0].grade, 'B+');
  assert.strictEqual(d.ineligible, 4);
});
t('overall merit compares only students with the same grand full marks; classes with different full marks are separate lists', () => {
  const s6 = stu('Six One', 1, SC6, C6); const cap = C6.subjects.map(s => s.name); const cells = []; const m = A('marks.matrix', { evaluationId: E1.id, classId: C6.id }).data;
  m.columns.forEach(col => cells.push({ studentId: s6, subjectId: col.subjectId, theory: col.componentType === 'PRACTICAL' ? '' : col.fullTheory, practical: col.componentType === 'THEORY' ? '' : col.fullPractical, baseVersion: '' }));
  assert.ok(A('marks.save', { evaluationId: E1.id, classId: C6.id, cells }).ok);
  const d = A('ranking.overall', { evaluationId: E1.id }).data; assert.strictEqual(d.groups.length, 2); const g5 = d.groups.find(g => g.classes.includes('5')), g6 = d.groups.find(g => g.classes.includes('6'));
  assert.ok(g5.fullMarks !== g6.fullMarks && !g5.classes.includes('6')); assert.deepStrictEqual(g5.rows.map(r => r.rank), [1, 2, 2, 2, 5]); assert.deepStrictEqual(g6.rows.map(r => [r.studentId, r.rank, r.percentage]), [[s6, 1, 100]]);
});
t('Excel export: real workbook with rank, tie flag, details; audited', () => {
  const x = A('ranking.export', q()).data; assert.match(x.fileName, /^Merit_List_1st_Class_5\.xlsx$/); fs.mkdirSync('/tmp/srms_rank', { recursive: true }); fs.writeFileSync('/tmp/srms_rank/m.xlsx', Buffer.from(x.base64, 'base64'));
  const out = py("import openpyxl;wb=openpyxl.load_workbook('/tmp/srms_rank/m.xlsx');ws=wb['Merit list'];print(wb.sheetnames);[print([c.value for c in r]) for r in ws.iter_rows()]");
  assert.match(out, /'Merit list', 'Details'/); assert.match(out, /\['Rank', 'Tie', 'Student Name'/); assert.match(out, new RegExp("\\[1, None, 'Dev', '" + b1 + "'")); assert.match(out, /TIE - unresolved/);
  assert.strictEqual(x.count, 5); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('MERIT_LIST_EXPORTED'));
  const y2 = A('ranking.export', { kind: 'year', classId: C5.id }).data; assert.match(y2.fileName, /Year_Class_5/);
});
const hasPypdf = (() => { try { py('import pypdf'); return true; } catch (e) { return false; } })();
t('merit list PDF: A4 landscape, header, columns, tie legend, signatures, page numbers', () => {
  const r = A('ranking.pdf', q()); assert.ok(r.ok, JSON.stringify(r)); const b = Buffer.from(r.data.base64, 'base64'); assert.strictEqual(b.slice(0, 5).toString(), '%PDF-'); fs.writeFileSync('/tmp/srms_rank/m.pdf', b);
  if (!hasPypdf) return; const out = py("import sys;from pypdf import PdfReader;r=PdfReader(sys.argv[1]);print(len(r.pages),r.pages[0].mediabox.width,r.pages[0].mediabox.height);print(r.pages[0].extract_text())", '/tmp/srms_rank/m.pdf');
  ['MERIT LIST', '1st Summative Evaluation'.toUpperCase(), 'Demo High School', 'Academic Year: 2026-27', 'Class: 5', 'Student Name', 'Student ID', 'Grade', 'Dev', 'T = tied total', 'Prepared by', 'Page 1 of 1', 'not an official published result'].forEach(s => assert.ok(out.includes(s), 'missing ' + s + '\n' + out));
  assert.match(out, /^1 842(\.0)? 595(\.0)?/); assert.ok(out.includes('2 T')); assert.ok(!out.includes('Farhan'));
});
t('PDF with many students paginates with repeated headings', () => {
  for (let i = 0; i < 45; i++) { const s = stu('Bulk ' + i, 200 + i, SA); fillTotal(E1, C5, s, 20 + i); }
  const r = A('ranking.pdf', q()); assert.ok(r.ok); assert.ok(r.data.pages >= 2); if (!hasPypdf) return; fs.writeFileSync('/tmp/srms_rank/big.pdf', Buffer.from(r.data.base64, 'base64'));
  const out = py("import sys;from pypdf import PdfReader;r=PdfReader(sys.argv[1]);[print('PAGE',p.extract_text()) for p in r.pages]", '/tmp/srms_rank/big.pdf'); const pages = out.split('PAGE ').slice(1); assert.ok(pages.every(p => p.includes('Student Name') && /Page \d+ of \d+/.test(p)));
  assert.strictEqual((out.match(/Bulk \d+/g) || []).length, 45);
});
t('empty class cannot produce a PDF; public merit list is OFF by default and the setting is boolean-only', () => {
  err(A('ranking.pdf', { evaluationId: E2.id, classId: C6.id }), 'VALIDATION', /nothing to print/); assert.strictEqual(A('settings.get').data.settings.meritListPublic, false);
  err(A('settings.save', { key: 'meritListPublic', value: 'yes' }), 'VALIDATION'); assert.ok(A('settings.save', { key: 'meritListPublic', value: true }).ok); assert.strictEqual(list().meritListPublic, true); A('settings.save', { key: 'meritListPublic', value: false });
  const pub = env.call({ action: 'public.info' }); assert.ok(!JSON.stringify(pub).includes('Dev'));
});
console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
