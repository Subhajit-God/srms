const assert = require('assert');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + e.message); process.exitCode = 1; } }
const env = loggedInEnv(); const A = env.admin;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]).toString('base64');
const prof = { schoolName: 'Test High School', address: '1 Main Rd', district: 'Howrah', state: 'West Bengal', pinCode: '711101', phone: '033-2222', email: 'school@x.org', website: 'https://school.example', schoolCode: '0123', headName: 'Head' };

console.log('Auth gate on new actions');
t('every new action rejects unauthenticated calls', () => {
  ['school.get', 'school.save', 'settings.save', 'ay.create', 'classes.list', 'classes.seedDefaults', 'subjects.add', 'classSubjects.assign']
    .forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a));
});

console.log('Stage 4: school profile & settings');
t('save profile validates required/format fields', () => {
  assert.strictEqual(A('school.save', { ...prof, schoolName: '' }).error.code, 'VALIDATION');
  assert.strictEqual(A('school.save', { ...prof, pinCode: '12' }).error.code, 'VALIDATION');
  assert.strictEqual(A('school.save', { ...prof, email: 'nope' }).error.code, 'VALIDATION');
  assert.strictEqual(A('school.save', { ...prof, website: 'javascript:alert(1)' }).error.code, 'VALIDATION');
});
t('save then get profile; PIN keeps text form', () => { assert.ok(A('school.save', prof).ok); const g = A('school.get').data; assert.strictEqual(g.profile.schoolName, 'Test High School'); assert.strictEqual(g.profile.pinCode, '711101'); });
t('Drive file IDs never returned to the browser', () => assert.ok(!JSON.stringify(A('school.get').data).includes('FileId')));
t('asset upload rejects non-images and oversize; accepts PNG', () => {
  assert.strictEqual(A('school.uploadAsset', { kind: 'logo', base64: Buffer.from('<svg onload=alert(1)>').toString('base64') }).error.code, 'VALIDATION');
  assert.strictEqual(A('school.uploadAsset', { kind: 'logo', base64: Buffer.alloc(500 * 1024, 1).toString('base64') }).error.code, 'VALIDATION');
  assert.strictEqual(A('school.uploadAsset', { kind: 'virus', base64: PNG }).error.code, 'VALIDATION');
  const r = A('school.uploadAsset', { kind: 'logo', base64: PNG }); assert.ok(r.ok && r.data.dataUrl.startsWith('data:image/png;base64,'));
});
t('replacing an asset trashes the old file; remove works', () => {
  const before = Object.keys(env.store.files).length; A('school.uploadAsset', { kind: 'logo', base64: PNG });
  assert.strictEqual(Object.values(env.store.files).filter(f => f.trashed).length, 1); assert.strictEqual(Object.keys(env.store.files).length, before + 1);
  assert.ok(A('school.removeAsset', { kind: 'logo' }).ok); assert.strictEqual(A('school.get').data.assets.logo, null);
});
t('public info shows school identity only (no ids)', () => { const d = env.call({ action: 'public.info' }).data; assert.strictEqual(d.school.name, 'Test High School'); assert.ok(!JSON.stringify(d).match(/FileId|ProfileId/)); });
t('defaults seeded; get returns all settings', () => { const s = A('settings.get').data.settings; assert.strictEqual(s.gradeBands.length, 7); assert.strictEqual(s.rankingScope, 'CLASS'); assert.strictEqual(s.attendanceConfig.statuses.length, 4); });
t('grade bands: valid custom save', () => assert.ok(A('settings.save', { key: 'gradeBands', value: [{ grade: 'Pass', min: 33, max: 100 }, { grade: 'Fail', min: 0, max: 32 }] }).ok));
t('grade bands: overlap, gap, bad ends, duplicates rejected', () => {
  const bad = v => assert.strictEqual(A('settings.save', { key: 'gradeBands', value: v }).error.code, 'VALIDATION');
  bad([{ grade: 'A', min: 50, max: 100 }, { grade: 'B', min: 0, max: 50 }]);
  bad([{ grade: 'A', min: 60, max: 100 }, { grade: 'B', min: 0, max: 40 }]);
  bad([{ grade: 'A', min: 50, max: 99 }, { grade: 'B', min: 0, max: 49 }]);
  bad([{ grade: 'A', min: 50, max: 100 }, { grade: 'B', min: 1, max: 49 }]);
  bad([{ grade: 'A', min: 50, max: 100 }, { grade: 'a', min: 0, max: 49 }]);
  bad([{ grade: 'A', min: 'x', max: 100 }, { grade: 'B', min: 0, max: 49 }]);
  bad([{ grade: 'A', min: 0, max: 100 }]);
});
t('gradeFor_ uses configured bands (default set restored)', () => {
  assert.ok(A('settings.save', { key: 'gradeBands', value: env.run('DEFAULT_GRADE_BANDS') }).ok);
  const g = p => env.run(`gradeFor_(${p}, settingGet_('gradeBands'))`);
  assert.deepStrictEqual([100, 90, 89.9, 80, 79, 70, 60, 59, 45, 44, 25, 24, 0].map(g), ['A+', 'A+', 'A', 'A', 'B+', 'B+', 'B', 'C+', 'C+', 'C', 'C', 'D', 'D']);
});
t('other settings validate and save; unknown key refused', () => {
  assert.strictEqual(A('settings.save', { key: 'rankingScope', value: 'SECTION' }).data.value, 'SECTION');
  assert.strictEqual(A('settings.save', { key: 'rankingScope', value: 'X' }).error.code, 'VALIDATION');
  assert.strictEqual(A('settings.save', { key: 'Admin_Config', value: 1 }).error.code, 'VALIDATION');
  assert.strictEqual(A('settings.save', { key: 'backupSettings', value: { autoBackup: 'yes', everyDays: 7, keep: 3 } }).error.code, 'VALIDATION');
  const att = env.run('JSON.parse(JSON.stringify(DEFAULT_SETTINGS.attendanceConfig))'); att.statuses.forEach(x => { x.inNumerator = false; });
  assert.strictEqual(A('settings.save', { key: 'attendanceConfig', value: att }).error.code, 'VALIDATION');   // nothing counts as present
  att.statuses.forEach(x => { x.inNumerator = x.code === 'P' || x.code === 'L'; x.inDenominator = x.code !== 'E'; });
  assert.ok(A('settings.save', { key: 'attendanceConfig', value: att }).ok);
});
t('settings changes audited with before/after', () => assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('SETTING_CHANGED')));
t('formula-looking text is neutralised on write', () => {
  assert.ok(A('school.save', { ...prof, headName: '=HYPERLINK("http://evil","x")' }).ok);
  assert.strictEqual(A('school.get').data.profile.headName, '=HYPERLINK("http://evil","x")');
  assert.strictEqual(env.store.sheets.School_Profile.formulas.length, 0); assert.ok(env.store.sheets.School_Profile.literal.length > 0);
});

console.log('Stage 5: academic years');
let y1, y2;
t('create first year: auto-active, 3 evaluations seeded', () => {
  const r = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }); assert.ok(r.data.activated); y1 = r.data.id;
  const ev = env.run('dbAll_("Evaluations")'); assert.strictEqual(ev.length, 3); assert.deepStrictEqual(Array.from(ev, e => e.sequence), [1, 2, 3]);
});
t('validation: dates, duplicate label, overlap', () => {
  assert.strictEqual(A('ay.create', { label: 'X', startDate: '2026-13-01', endDate: '2027-03-31' }).error.code, 'VALIDATION');
  assert.strictEqual(A('ay.create', { label: 'X', startDate: '2027-03-31', endDate: '2027-01-01' }).error.code, 'VALIDATION');
  assert.strictEqual(A('ay.create', { label: '2026-27', startDate: '2028-04-01', endDate: '2029-03-31' }).error.code, 'CONFLICT');
  assert.strictEqual(A('ay.create', { label: 'Overlap', startDate: '2026-12-01', endDate: '2027-06-30' }).error.code, 'CONFLICT');
});
t('second year is not active; dates stored as text', () => { const r = A('ay.create', { label: '2027-28', startDate: '2027-04-01', endDate: '2028-03-31' }); assert.ok(!r.data.activated); y2 = r.data.id; assert.strictEqual(env.run(`dbFind_("Academic_Years","${y2}").startDate`), '2027-04-01'); });
t('activate requires password re-entry', () => assert.strictEqual(A('ay.setActive', { id: y2 }).error.code, 'REAUTH_REQUIRED'));
t('after reauth only one year is active', () => {
  assert.ok(env.reauth().ok); assert.ok(A('ay.setActive', { id: y2 }).ok);
  const l = A('ay.list').data.years; assert.strictEqual(l.filter(y => y.isActive).length, 1); assert.ok(l.find(y => y.id === y2).isActive);
});
t('cannot archive the active year; can archive the other; archived cannot activate/edit', () => {
  assert.strictEqual(A('ay.archive', { id: y2 }).error.code, 'CONFLICT');
  assert.ok(A('ay.archive', { id: y1 }).ok);
  assert.strictEqual(A('ay.setActive', { id: y1 }).error.code, 'CONFLICT');
  assert.strictEqual(A('ay.update', { id: y1, label: 'Z', startDate: '2026-04-01', endDate: '2027-03-31' }).error.code, 'CONFLICT');
  assert.ok(A('ay.restore', { id: y1 }).ok);
});
t('update year works; evaluations/history untouched', () => { assert.ok(A('ay.update', { id: y1, label: '2026-2027', startDate: '2026-04-01', endDate: '2027-03-31' }).ok); assert.strictEqual(env.run(`dbAll_("Evaluations").filter(e => e.academicYearId === "${y1}").length`), 3); });
t('bad id format rejected', () => assert.strictEqual(A('ay.archive', { id: "x'; DROP" }).error.code, 'VALIDATION'));

console.log('Stage 6: classes, sections, subjects');
t('seed defaults into empty year', () => { const r = A('classes.seedDefaults', { academicYearId: y2 }); assert.ok(r.ok); assert.strictEqual(r.data.classes, 5); assert.strictEqual(r.data.subjectAssignments, 6 + 8 + 9 + 9 + 7); });
t('seeding twice refused', () => assert.strictEqual(A('classes.seedDefaults', { academicYearId: y2 }).error.code, 'CONFLICT'));
const L = () => A('classes.list', { academicYearId: y2 }).data.classes;
const byName = n => L().find(c => c.name === n);
t('default subject sets match the specification per class', () => {
  const names = n => byName(n).subjects.map(s => s.name);
  assert.deepStrictEqual(names('5'), ['Bengali', 'English', 'Mathematics', 'Our Environment', 'Work Education', 'Health Education']);
  assert.deepStrictEqual(names('6'), ['Bengali', 'English', 'Geography', 'History', 'Science', 'Mathematics', 'Health Education', 'Work Education']);
  assert.deepStrictEqual(names('7'), names('8')); assert.ok(names('7').includes('Sanskrit') && !names('6').includes('Sanskrit'));
  assert.deepStrictEqual(names('9'), ['Bengali', 'English', 'Geography', 'Life Science', 'Physical Science', 'Mathematics', 'History']);
});
t('default components: Health=both, Work=practical, others theory', () => {
  const comp = (c, s) => byName(c).subjects.find(x => x.name === s).componentType;
  assert.strictEqual(comp('7', 'Health Education'), 'THEORY_PRACTICAL'); assert.strictEqual(comp('7', 'Work Education'), 'PRACTICAL'); assert.strictEqual(comp('7', 'Science'), 'THEORY');
});
t('every class starts with section A; classes ordered 5..9', () => { assert.deepStrictEqual(L().map(c => c.name), ['5', '6', '7', '8', '9']); assert.ok(L().every(c => c.sections.length === 1 && c.sections[0].name === 'A')); });
t('subjects master has no duplicates', () => { const n = A('subjects.list').data.subjects.map(s => s.name.toLowerCase()); assert.strictEqual(new Set(n).size, n.length); assert.strictEqual(n.length, 12); });
t('add class/section; duplicates refused case-insensitively', () => {
  const c = A('classes.add', { academicYearId: y2, name: '10' }); assert.ok(c.ok);
  assert.strictEqual(A('classes.add', { academicYearId: y2, name: '10' }).error.code, 'CONFLICT');
  assert.ok(A('sections.add', { classId: c.data.id, name: 'B' }).ok); assert.strictEqual(A('sections.add', { classId: c.data.id, name: 'b' }).error.code, 'CONFLICT');
});
t('rename class/section', () => { const c = byName('10'); assert.ok(A('classes.update', { id: c.id, name: 'X' }).ok); assert.ok(A('sections.update', { id: c.sections[0].id, name: 'Blue' }).ok); assert.strictEqual(byName('X').sections[0].name, 'Blue'); });
t('subject CRUD; cannot archive subject still assigned', () => {
  const s = A('subjects.add', { name: 'Computer' }); assert.ok(s.ok); assert.strictEqual(A('subjects.add', { name: 'computer' }).error.code, 'CONFLICT');
  assert.ok(A('classSubjects.assign', { classId: byName('9').id, subjectId: s.data.id, componentType: 'THEORY_PRACTICAL' }).ok);
  assert.strictEqual(A('subjects.setStatus', { id: s.data.id, status: 'ARCHIVED' }).error.code, 'CONFLICT');
  const a = byName('9').subjects.find(x => x.name === 'Computer');
  assert.strictEqual(a.componentType, 'THEORY_PRACTICAL'); assert.strictEqual(a.sortOrder, 8);
  assert.strictEqual(A('classSubjects.assign', { classId: byName('9').id, subjectId: s.data.id, componentType: 'THEORY' }).error.code, 'CONFLICT');
  assert.ok(A('classSubjects.update', { assignmentId: a.assignmentId, componentType: 'PRACTICAL' }).ok); assert.strictEqual(byName('9').subjects.find(x => x.name === 'Computer').componentType, 'PRACTICAL');
  assert.strictEqual(A('classSubjects.update', { assignmentId: a.assignmentId, componentType: 'ORAL' }).error.code, 'VALIDATION');
  assert.ok(A('classSubjects.setStatus', { assignmentId: a.assignmentId, status: 'ARCHIVED' }).ok);
  assert.ok(!byName('9').subjects.some(x => x.name === 'Computer'));
  assert.ok(A('subjects.setStatus', { id: s.data.id, status: 'ARCHIVED' }).ok);
  assert.strictEqual(A('classSubjects.assign', { classId: byName('9').id, subjectId: s.data.id, componentType: 'THEORY' }).error.code, 'CONFLICT');   // archived subject
});
t('re-assigning a removed subject reactivates it, no duplicate row', () => {
  const sid = A('subjects.list').data.subjects.find(s => s.name === 'History').id, c9 = byName('9'), a = c9.subjects.find(x => x.name === 'History');
  A('classSubjects.setStatus', { assignmentId: a.assignmentId, status: 'ARCHIVED' }); const n = env.run('dbAll_("Class_Subjects").length');
  assert.ok(A('classSubjects.assign', { classId: c9.id, subjectId: sid, componentType: 'THEORY' }).ok); assert.strictEqual(env.run('dbAll_("Class_Subjects").length'), n);
});
t('cannot archive class with active students', () => {
  const c = byName('8'); env.run(`dbInsert_("Students",{academicYearId:"${y2}",fullName:"S",classId:"${c.id}",sectionId:"${c.sections[0].id}",rollNo:"1",status:"ACTIVE"},"stu")`);
  assert.strictEqual(A('classes.setStatus', { id: c.id, status: 'ARCHIVED' }).error.code, 'CONFLICT');
  assert.strictEqual(A('sections.setStatus', { id: c.sections[0].id, status: 'ARCHIVED' }).error.code, 'CONFLICT');
  const ex = byName('X'); assert.ok(A('classes.setStatus', { id: ex.id, status: 'ARCHIVED' }).ok); assert.ok(!byName('X'));
  assert.ok(A('classes.list', { academicYearId: y2, includeArchived: true }).data.classes.some(c => c.name === 'X'));
  assert.ok(A('classes.setStatus', { id: ex.id, status: 'ACTIVE' }).ok);
});
t('copy structure to next year; cannot copy into non-empty or same year', () => {
  assert.strictEqual(A('classes.copyFromYear', { fromYearId: y2, toYearId: y2 }).error.code, 'VALIDATION');
  const r = A('classes.copyFromYear', { fromYearId: y2, toYearId: y1 }); assert.ok(r.ok); assert.strictEqual(r.data.classes, 6);
  assert.strictEqual(A('classes.copyFromYear', { fromYearId: y2, toYearId: y1 }).error.code, 'CONFLICT');
  const l1 = A('classes.list', { academicYearId: y1 }).data.classes; assert.ok(l1.every(c => !L().some(o => o.id === c.id)));   // new IDs, history independent
});
t('archived year is read-only for structure', () => { A('ay.archive', { id: y1 }); assert.strictEqual(A('classes.add', { academicYearId: y1, name: '11' }).error.code, 'CONFLICT'); assert.ok(A('classes.list', { academicYearId: y1 }).ok); });
t('public info lists active-year classes by name only', () => { const d = env.call({ action: 'public.info' }).data; assert.ok(d.classes.length >= 5); assert.ok(d.classes.every(c => /^Class /.test(c.label) && !/cls_/.test(JSON.stringify(c)))); });
t('structural changes are audited', () => { const a = JSON.stringify(env.store.sheets.Audit_Log.data); ['CLASSES_SEEDED', 'SUBJECT_ASSIGNED', 'CLASS_ARCHIVED', 'ACADEMIC_YEAR_ACTIVATED', 'SCHOOL_PROFILE_SAVED'].forEach(x => assert.ok(a.includes(x), x)); });

console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
