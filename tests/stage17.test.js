const assert = require('assert'), cp = require('child_process');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 200)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const xl = res => cp.execFileSync('python3', ['-I', '-c', 'import sys,base64,io,openpyxl\nwb=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))\nfor ws in wb:\n  print("##",ws.title)\n  for r in ws.iter_rows(values_only=True): print("|".join("" if c is None else str(c) for c in r))'], { input: res.data.base64 }).toString();

console.log('Stage 17: analytics');
t('needs a session', () => ['gradeDistribution', 'yearComparison', 'overview', 'classComparison', 'evaluationComparison', 'trend', 'studentHistory', 'attendancePerformance', 'whatIf', 'export'].forEach(a => assert.strictEqual(env.call({ action: 'analytics.' + a }).error.code, 'UNAUTHORIZED', a)));
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101' });
const classes = () => A('classes.list', { academicYearId: y }).data.classes, C5 = classes().find(c => c.name === '5'), C6 = classes().find(c => c.name === '6'); A('sections.add', { classId: C5.id, name: 'B' });
const [SA, SB] = classes().find(c => c.name === '5').sections.map(s => s.id);
const [E1, E2, E3] = A('evaluations.list', { academicYearId: y }).data.evaluations;
let n = 0; const stu = (name, roll, sec, C = C5) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }).ok); return 'S' + n; };
const q = (ev, o = {}) => Object.assign({ evaluationId: ev.id, classId: C5.id }, o);
const fillPct = (ev, s, pct, only) => {
  const m = A('marks.matrix', q(ev)).data, row = m.students.find(x => x.studentId === s), cells = [];
  m.columns.forEach(col => { if (only && col.name !== only) return; const cur = row.cells[col.subjectId]; const f = (full) => Math.round(full * pct / 100);
    cells.push({ studentId: s, subjectId: col.subjectId, theory: col.componentType === 'PRACTICAL' ? '' : f(col.fullTheory), practical: col.componentType === 'THEORY' ? '' : f(col.fullPractical), baseVersion: cur ? cur.v : '' }); });
  const r = A('marks.save', q(ev, { cells })); assert.ok(r.ok, JSON.stringify(r));
};
const names = ['Asha', 'Bimal', 'Chitra', 'Dev', 'Esha', 'Farhan', 'Gita', 'Hari'], P = [100, 80, 80, 60, 60, 40, 20];
const S = names.map((nm, i) => stu(nm, i % 4 + 1, i < 4 ? SA : SB));
P.forEach((p, i) => fillPct(E1, S[i], p)); fillPct(E1, S[7], 50, 'Bengali');                  // Hari has only Bengali => incomplete

t('grade distribution: counts, percents of INCLUDED students, incomplete shown separately, sections and subjects', () => {
  const d = A('analytics.gradeDistribution', q(E1)).data; assert.deepStrictEqual([d.overall.included, d.overall.excludedIncomplete, d.overall.total], [7, 1, 8]);
  const g = Object.fromEntries(d.overall.grades.map(x => [x.grade, x])); assert.deepStrictEqual([g['A+'].count, g['A'].count, g['B'].count, g['C'].count, g['D'].count, g['B+'].count], [1, 2, 2, 1, 1, 0]); assert.strictEqual(g['A'].percent, 28.57); assert.strictEqual(d.overall.grades.map(x => x.grade).join(), 'A+,A,B+,B,C+,C,D');
  assert.match(d.denominator, /every mark entered/); assert.strictEqual(d.basis, 'DRAFT');
  assert.deepStrictEqual(d.sections.map(s => [s.sectionName, s.included, s.excludedIncomplete]), [['A', 4, 0], ['B', 3, 1]]);
  const ben = d.subjects.find(s => s.name === 'Bengali'), eng = d.subjects.find(s => s.name === 'English'); assert.deepStrictEqual([ben.included, ben.excludedMissing, eng.included, eng.excludedMissing], [8, 0, 7, 1]);
  assert.deepStrictEqual(d.statuses.map(x => [x.status, x.count]), [['COMPLETE', 7], ['INCOMPLETE', 1]]);
});
t('section filter, pass rule shows PASS/FAIL, bad section rejected', () => {
  const d = A('analytics.gradeDistribution', q(E1, { sectionId: SB })).data; assert.strictEqual(d.overall.included, 3); assert.strictEqual(d.sections.length, 1); err(A('analytics.gradeDistribution', q(E1, { sectionId: 'sec_0000000000000000' })), 'VALIDATION');
  A('settings.save', { key: 'resultRules', value: { passMarkPercent: 40, subjectPassPercent: null } }); const e = A('analytics.gradeDistribution', q(E1)).data; assert.strictEqual(e.passRuleSet, true); assert.deepStrictEqual(e.statuses.map(x => [x.status, x.count]), [['PASS', 6], ['FAIL', 1], ['INCOMPLETE', 1]]);
  A('settings.save', { key: 'resultRules', value: { passMarkPercent: null, subjectPassPercent: null } });
});
t('overview: class average, highest/lowest, toppers, subject averages, support list (neutral wording)', () => {
  const o = A('analytics.overview', q(E1)).data; assert.deepStrictEqual([o.stats.eligible, o.stats.incomplete, o.stats.highestPercentage, o.stats.lowestPercentage, o.stats.averagePercentage], [7, 1, 100, 20, 62.85]);
  assert.deepStrictEqual([o.highestTotal, o.lowestTotal], [180, 36]); assert.deepStrictEqual(o.classToppers.map(x => x.fullName), ['Asha']);
  const ben = o.subjects.find(s => s.name === 'Bengali'); assert.deepStrictEqual([ben.entered, ben.highest, ben.lowest, ben.toppers.map(x => x.fullName)], [8, 30, 6, ['Asha']]); assert.strictEqual(o.subjects.find(s => s.name === 'English').missing, 1);
  assert.deepStrictEqual(o.supportList.map(x => x.fullName), ['Gita']); assert.strictEqual(o.supportThreshold, 40); assert.ok(/may benefit from additional support/.test(o.supportNote) && !/weak|fail|poor|bad/i.test(o.supportNote));
  const o2 = A('analytics.overview', q(E1, { supportBelowPct: 61 })).data; assert.deepStrictEqual(o2.supportList.map(x => x.fullName), ['Dev', 'Esha', 'Farhan', 'Gita']); err(A('analytics.overview', q(E1, { supportBelowPct: 0 })), 'VALIDATION');
  assert.strictEqual(A('analytics.overview', q(E1, { sectionId: SB })).data.stats.eligible, 3);
});
t('tied toppers are all listed', () => {
  fillPct(E1, S[1], 100); const o = A('analytics.overview', q(E1)).data; assert.deepStrictEqual(o.classToppers.map(x => x.fullName).sort(), ['Asha', 'Bimal']); fillPct(E1, S[1], 80);
});
// second and third evaluations for a few students
fillPct(E2, S[0], 80); fillPct(E2, S[1], 100); fillPct(E2, S[2], 100); fillPct(E2, S[3], 80);
t('class comparison and evaluation comparison', () => {
  const cc = A('analytics.classComparison', { evaluationId: E1.id }).data; assert.deepStrictEqual(cc.classes.map(c => [c.name, c.students, c.eligible]), [['5', 8, 7]]);
  const ec = A('analytics.evaluationComparison', { classId: C5.id }).data; assert.deepStrictEqual(ec.evaluations.map(e => [e.sequence, e.eligible, e.incomplete]), [[1, 7, 1], [2, 4, 4], [3, 0, 8]]); assert.strictEqual(ec.evaluations[2].averagePercentage, null);
  assert.strictEqual(A('analytics.evaluationComparison', { classId: C5.id, sectionId: SA }).data.evaluations[1].eligible, 4); err(A('analytics.evaluationComparison', { classId: 'bad' }), 'VALIDATION');
});
t('trend: percentages per evaluation, change, most improved with ties, insufficient data not compared', () => {
  const d = A('analytics.trend', { classId: C5.id }).data, r = n => d.rows.find(x => x.fullName === n);
  assert.deepStrictEqual(r('Asha').percentages, [100, 80, null]); assert.deepStrictEqual([r('Asha').change, r('Asha').direction], [-20, 'Lower']); assert.deepStrictEqual([r('Bimal').change, r('Bimal').direction], [20, 'Higher']);
  assert.deepStrictEqual([r('Esha').change, r('Esha').direction], [null, 'Not enough data']); assert.deepStrictEqual(d.mostImproved.map(x => x.fullName).sort(), ['Bimal', 'Chitra', 'Dev']); assert.strictEqual(d.notEnoughData, 4);
  assert.strictEqual(A('analytics.trend', { classId: C5.id, sectionId: SB }).data.rows.length, 4);
});
t('student performance history', () => {
  const h = A('analytics.studentHistory', { studentId: S[0], academicYearId: y }).data; assert.deepStrictEqual(h.evaluations.map(e => [e.status, e.percentage]), [['COMPLETE', 100], ['COMPLETE', 80], ['INCOMPLETE', null]]); assert.strictEqual(h.evaluations[0].subjects.length, 6); assert.strictEqual(h.evaluations[2].missing.length, 6);
  err(A('analytics.studentHistory', { studentId: 'NOPE', academicYearId: y }), 'NOT_FOUND'); assert.strictEqual(A('analytics.studentHistory', { studentId: S[7], academicYearId: y }).data.evaluations[0].status, 'INCOMPLETE');
});
t('what-if: hypothetical result and estimated rank; nothing is saved', () => {
  const before = JSON.stringify(env.store.sheets.Marks.data) + JSON.stringify(env.store.sheets.Results.data) + JSON.stringify(env.store.sheets.Rankings.data);
  const sub = n => A('marks.matrix', q(E1)).data.columns.find(c => c.name === n).subjectId;
  const r = A('analytics.whatIf', q(E1, { studentId: S[5], changes: [{ subjectId: sub('Bengali'), theory: 30 }, { subjectId: sub('English'), theory: 30 }] })); assert.ok(r.ok, JSON.stringify(r)); const d = r.data;
  assert.strictEqual(d.hypothetical, true); assert.match(d.label, /HYPOTHETICAL/); assert.strictEqual(d.current.percentage, 40);
  assert.ok(d.hypotheticalResult.total > d.current.total); assert.ok(d.hypotheticalResult.estimatedRank <= d.current.estimatedRank); assert.strictEqual(d.rankedAmong, 7);
  assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data) + JSON.stringify(env.store.sheets.Results.data) + JSON.stringify(env.store.sheets.Rankings.data), before);
  const inc = A('analytics.whatIf', q(E1, { studentId: S[7], changes: [] })).data; assert.deepStrictEqual([inc.current.status, inc.current.estimatedRank], ['INCOMPLETE', null]);
  const fill = A('analytics.whatIf', q(E1, { studentId: S[7], changes: A('marks.matrix', q(E1)).data.columns.map(c => ({ subjectId: c.subjectId, theory: c.componentType === 'PRACTICAL' ? '' : 5, practical: c.componentType === 'THEORY' ? '' : 5 })) })).data; assert.strictEqual(fill.hypotheticalResult.status, 'COMPLETE'); assert.strictEqual(fill.hypotheticalResult.estimatedRank, 8);
  const bad = (ch) => A('analytics.whatIf', q(E1, { studentId: S[5], changes: ch })); err(bad([{ subjectId: sub('Bengali'), theory: 31 }]), 'VALIDATION', /full marks/); err(bad([{ subjectId: sub('Bengali'), theory: -1 }]), 'VALIDATION'); err(bad([{ subjectId: sub('Bengali'), practical: 5 }]), 'VALIDATION', /no practical/);
  err(bad([{ subjectId: sub('Bengali'), theory: 5 }, { subjectId: sub('Bengali'), theory: 6 }]), 'VALIDATION', /twice/); err(A('analytics.whatIf', q(E1, { studentId: 'NOPE', changes: [] })), 'NOT_FOUND');
});
// attendance: 12 days; present counts per student => 12,11,10,9,7,6,4 ; Hari always present
const present = [12, 11, 10, 9, 7, 6, 4, 12];
for (let d = 1; d <= 12; d++) { const date = '2026-08-' + String(d).padStart(2, '0'); const r = A('attendance.save', { classId: C5.id, date, entries: S.map((s, i) => ({ studentId: s, status: d <= present[i] ? 'P' : 'A' })) }); assert.ok(r.ok, JSON.stringify(r)); }
t('attendance vs performance: period, sample, exclusions, descriptive correlation, bands, flags (neutral)', () => {
  const r = A('analytics.attendancePerformance', q(E1, { from: '2026-08-01', to: '2026-08-12' })); assert.ok(r.ok, JSON.stringify(r)); const d = r.data, row = n => d.rows.find(x => x.fullName === n);
  assert.deepStrictEqual([d.attendanceRange.from, d.attendanceRange.to, d.instructionalDays, d.sampleSize, d.totalStudents, d.excluded], ['2026-08-01', '2026-08-12', 12, 7, 8, 1]); assert.deepStrictEqual(d.exclusions, { marksIncomplete: 1, attendanceInsufficient: 0 });
  assert.ok(d.correlation > 0.9 && d.correlation <= 1); assert.strictEqual(d.association, 'strong'); assert.match(d.caution, /does not show that one caused the other/); assert.match(d.explanation, /never counted/);
  assert.deepStrictEqual([row('Asha').attendancePercentage, row('Esha').attendancePercentage, row('Gita').attendancePercentage, row('Asha').rank, row('Asha').grade], [100, 58.33, 33.33, 1, 'A+']);
  assert.strictEqual(row('Hari').included, false); assert.deepStrictEqual(row('Hari').exclusionReasons, ['Marks incomplete']); assert.strictEqual(row('Hari').percentage, null);
  assert.deepStrictEqual(d.bands.map(b => b.students), [3, 2, 2]); assert.strictEqual(d.bands[2].averagePercentage, 90);
  assert.ok(row('Esha').flags[0].includes('for staff review') && row('Esha').flags[0].includes('below class average')); assert.deepStrictEqual(row('Dev').flags, []); assert.ok(!JSON.stringify(d).match(/penal|punish|truant|defaulter/i) || /no student is penalised/.test(d.caution));
});
t('too few counted days => excluded with reason; small sample => no correlation figure; period validation', () => {
  const r = A('analytics.attendancePerformance', q(E1, { from: '2026-08-01', to: '2026-08-05' })).data; assert.strictEqual(r.sampleSize, 0); assert.strictEqual(r.correlation, null); assert.strictEqual(r.exclusions.attendanceInsufficient, 8); assert.match(r.caution, /Fewer than 5 students qualify/); assert.ok(r.rows.every(x => x.attendancePercentage === null));
  const cfg = JSON.parse(JSON.stringify(run('attConfig_()'))); cfg.minRecordedDays = 3; A('settings.save', { key: 'attendanceConfig', value: cfg }); const s = A('analytics.attendancePerformance', q(E1, { from: '2026-08-01', to: '2026-08-05' })).data; assert.strictEqual(s.sampleSize, 7); cfg.minRecordedDays = 10; A('settings.save', { key: 'attendanceConfig', value: cfg });
  err(A('analytics.attendancePerformance', q(E1, { from: '2026-08-05', to: '2026-08-01' })), 'VALIDATION'); err(A('analytics.attendancePerformance', q(E1, { from: '2026-08-01', to: '2099-01-01' })), 'VALIDATION');
  assert.strictEqual(A('analytics.attendancePerformance', q(E1, { sectionId: SB, from: '2026-08-01', to: '2026-08-12' })).data.totalStudents, 4);
});
t('default period ends at the evaluation date when set (compatible periods)', () => {
  assert.ok(A('evaluations.update', { id: E1.id, evaluationId: E1.id, examDate: '2026-08-10', marksDeadline: '' }).ok); const d = A('analytics.attendancePerformance', q(E1)).data; assert.deepStrictEqual([d.attendanceRange.from, d.attendanceRange.to], ['2026-04-01', '2026-08-10']); assert.strictEqual(d.instructionalDays, 10);
});
t('year comparison uses the same class and evaluation number across years', () => {
  const y2 = A('ay.create', { label: '2027-28', startDate: '2027-04-01', endDate: '2028-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y2 }); const d = A('analytics.yearComparison', q(E1)).data;
  assert.deepStrictEqual(d.years.map(x => [x.academicYear.label, x.students, x.included]), [['2026-27', 8, 7], ['2027-28', 0, 0]]); assert.strictEqual(d.years[1].averagePercentage, null);
});
t('Excel exports: grade distribution and attendance-vs-performance; audited, nothing stored in Drive', () => {
  const g = A('analytics.export', q(E1, { report: 'grade' })); assert.ok(g.ok); assert.match(g.data.fileName, /^Grade_Distribution_Class_5_1st\.xlsx$/); const tx = xl(g); assert.match(tx, /## Overall/); assert.match(tx, /A\+\|90-100\|1\|14.28/); assert.match(tx, /Excluded \(incomplete\)\|\|1/); assert.match(tx, /## By subject/);
  const a = A('analytics.export', q(E1, { report: 'attendance', from: '2026-08-01', to: '2026-08-12' })); assert.ok(a.ok); const t2 = xl(a); assert.match(t2, /Asha/); assert.match(t2, /Marks incomplete/); assert.match(t2, /Descriptive only/); assert.match(t2, /Students compared: 7 of 8/);
  err(A('analytics.export', q(E1, { report: 'x' })), 'VALIDATION'); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('ANALYTICS_EXPORTED')); assert.ok(run('dbAll_("Document_Log")').every(d => d.fileId === ''));
});
console.log('\n' + passed + ' checks passed');
