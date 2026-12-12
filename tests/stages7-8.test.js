const assert = require('assert'), fs = require('fs'), path = require('path');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n   ')); process.exitCode = 1; } }
const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', n)).toString('base64');
const env = loggedInEnv(), A = env.admin, run = env.run;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]).toString('base64');

// --- setup: two years, classes seeded in the first
const y1 = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id;
const y2 = A('ay.create', { label: '2025-26', startDate: '2025-04-01', endDate: '2026-03-31' }).data.id;
A('classes.seedDefaults', { academicYearId: y1 });
const cl = () => A('classes.list', { academicYearId: y1 }).data.classes, cls = n => cl().find(c => c.name === n);
const C5 = cls('5'), C6 = cls('6');
const base = (o = {}) => ({ academicYearId: y1, studentId: 'S001', fullName: 'Asha Mondal', classId: C5.id, sectionId: C5.sections[0].id, rollNo: 1, dob: '2015-05-20',
  fatherName: 'Ramen Mondal', motherName: 'Sita Mondal', address: '5 Park St', contact: '9000000001', ...o });
const err = (r, code) => { assert.strictEqual(r.ok, false, 'expected failure'); if (code) assert.strictEqual(r.error.code, code, r.error.message); return r.error.message; };

console.log('Stage 7: auth gate');
t('student actions need a session', () => ['students.list', 'students.create', 'students.export', 'students.import', 'students.importPreview', 'students.template']
  .forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));

console.log('Stage 7: create, validate, read');
let rec1;
t('create a valid student; list hides DOB/parents; get shows them', () => {
  const r = A('students.create', base()); assert.ok(r.ok, JSON.stringify(r)); rec1 = r.data.recordId;
  const row = A('students.list', { academicYearId: y1 }).data.rows[0];
  assert.deepStrictEqual(Object.keys(row).sort(), ['className', 'fullName', 'recordId', 'rollNo', 'sectionName', 'status', 'studentId']);
  const g = A('students.get', { recordId: rec1 }).data.student; assert.strictEqual(g.dob, '2015-05-20'); assert.strictEqual(g.fatherName, 'Ramen Mondal'); assert.strictEqual(g.className, '5');
});
t('field validation messages', () => {
  const bad = (o, re) => assert.match(err(A('students.create', base({ studentId: 'V' + Math.random().toString(36).slice(2, 8), rollNo: 50, ...o })), 'VALIDATION'), re);
  bad({ fullName: '' }, /Full name is required/); bad({ fullName: '=cmd|x' }, /cannot start/); bad({ dob: '2030-01-01' }, /past/); bad({ dob: '1950-01-01' }, /age/);
  bad({ dob: '2015-02-30' }, /real date/); bad({ rollNo: 0 }, /between 1 and 9999/); bad({ rollNo: 'x' }, /whole number/); bad({ fatherName: '' }, /Father/); bad({ motherName: '' }, /Mother/);
  bad({ contact: 'abc' }, /Contact/); bad({ classId: 'cls_0000000000000000' }, /Class is not valid/); bad({ sectionId: C6.sections[0].id }, /Section is not valid/);
  assert.match(err(A('students.create', base({ studentId: 'has space' })), 'VALIDATION'), /Student ID/);
});
t('duplicate ID and roll rejected; case-insensitive', () => {
  assert.match(err(A('students.create', base({ studentId: 's001', rollNo: 9 })), 'CONFLICT'), /already exists/);
  assert.match(err(A('students.create', base({ studentId: 'S002' })), 'CONFLICT'), /Roll number 1/);
});
t('possible duplicate (same name + DOB) needs acknowledgement', () => {
  const r = A('students.create', base({ studentId: 'S003', rollNo: 3 })); assert.strictEqual(r.error.code, 'POSSIBLE_DUPLICATE');
  assert.ok(A('students.create', base({ studentId: 'S003', rollNo: 3, acknowledgeDuplicate: true })).ok);
});
t('sorting is by numeric roll and pagination works', () => {
  [2, 10, 4].forEach((n, i) => assert.ok(A('students.create', base({ studentId: 'R' + n, fullName: 'Roll ' + n, rollNo: n, dob: '2015-0' + (i + 1) + '-10' })).ok));
  const l = A('students.list', { academicYearId: y1, classId: C5.id }).data; assert.deepStrictEqual(l.rows.map(r => r.rollNo).map(Number), [1, 2, 3, 4, 10]);
  const p2 = A('students.list', { academicYearId: y1, pageSize: 5, page: 2 }).data; assert.strictEqual(p2.rows.length, 0); assert.strictEqual(p2.total, 5);
});
t('search by name or ID, filters by class/status', () => {
  assert.strictEqual(A('students.list', { academicYearId: y1, search: 'roll 1' }).data.total, 1); assert.strictEqual(A('students.list', { academicYearId: y1, search: 'r4' }).data.total, 1);
  assert.strictEqual(A('students.list', { academicYearId: y1, classId: C6.id }).data.total, 0); assert.strictEqual(A('students.list', { academicYearId: y1, status: 'ARCHIVED' }).data.total, 0);
});

console.log('Stage 7: update, audit, custom fields');
t('Student ID cannot change; other fields can; audit hides sensitive values', () => {
  assert.match(err(A('students.update', { ...base({ studentId: 'ZZZ' }), recordId: rec1 }), 'VALIDATION'), /cannot be changed/);
  assert.ok(A('students.update', { ...base({ fullName: 'Asha M. Mondal', dob: '2015-05-21', rollNo: 5 }), recordId: rec1 }).ok);
  assert.strictEqual(A('students.get', { recordId: rec1 }).data.student.fullName, 'Asha M. Mondal');
  const a = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(a.includes('STUDENT_UPDATED') && a.includes('changedFields') && !a.includes('2015-05-21') && !a.includes('Ramen'));
});
t('custom field definitions validated', () => {
  const bad = v => assert.strictEqual(A('settings.save', { key: 'studentCustomFields', value: v }).error.code, 'VALIDATION');
  bad([{ key: 'Bad Key', label: 'X', type: 'text' }]); bad([{ key: 'a', label: 'A', type: 'choice', options: ['one'] }]); bad([{ key: 'a', label: 'A', type: 'wat' }]);
  bad([{ key: 'a', label: 'A', type: 'text' }, { key: 'a', label: 'B', type: 'text' }]);
  assert.ok(A('settings.save', { key: 'studentCustomFields', value: [{ key: 'house', label: 'House', type: 'choice', options: ['Red', 'Blue'], required: false }, { key: 'height', label: 'Height cm', type: 'number' }] }).ok);
});
t('custom values: validated, saved, kept on update without custom, cleared when emptied', () => {
  assert.match(err(A('students.update', { ...base({ rollNo: 5, fullName: 'Asha M. Mondal', dob: '2015-05-21' }), recordId: rec1, custom: { house: 'Green' } }), 'VALIDATION'), /House must be one of/);
  assert.match(err(A('students.update', { ...base({ rollNo: 5, fullName: 'Asha M. Mondal', dob: '2015-05-21' }), recordId: rec1, custom: { height: 'tall' } }), 'VALIDATION'), /number/);
  const u = o => A('students.update', { ...base({ rollNo: 5, fullName: 'Asha M. Mondal', dob: '2015-05-21' }), recordId: rec1, ...o });
  assert.ok(u({ custom: { house: 'blue', height: '140.5' } }).ok); const g = () => A('students.get', { recordId: rec1 }).data.student.custom;
  assert.deepStrictEqual({ ...g() }, { house: 'Blue', height: '140.5' }); assert.ok(u({}).ok); assert.strictEqual(g().house, 'Blue');
  assert.ok(u({ custom: { house: '', height: '140.5' } }).ok); assert.strictEqual(g().house, undefined);
});

console.log('Stage 7: archive, restore, delete, photo, years');
t('archive frees the roll; restore conflicts if roll was taken', () => {
  assert.ok(A('students.setStatus', { recordId: rec1, status: 'ARCHIVED' }).ok); assert.strictEqual(A('students.list', { academicYearId: y1, status: 'ARCHIVED' }).data.total, 1);
  const o = A('students.create', base({ studentId: 'S777', fullName: 'Taker', rollNo: 5, dob: '2014-02-02' })); assert.ok(o.ok);
  assert.match(err(A('students.setStatus', { recordId: rec1, status: 'ACTIVE' }), 'CONFLICT'), /Roll number 5/);
  A('students.setStatus', { recordId: o.data.recordId, status: 'ARCHIVED' }); assert.ok(A('students.setStatus', { recordId: rec1, status: 'ACTIVE' }).ok);
  A('students.setStatus', { recordId: rec1, status: 'ARCHIVED' });
});
t('delete needs: archived, password re-entry, typed ID, no history', () => {
  const act = A('students.create', base({ studentId: 'DEL1', fullName: 'To Delete', rollNo: 30, dob: '2014-03-03' })).data.recordId;
  assert.match(err(A('students.delete', { recordId: act, confirmStudentId: 'DEL1' }), 'REAUTH_REQUIRED'), /password/i);
  env.reauth(); assert.match(err(A('students.delete', { recordId: act, confirmStudentId: 'DEL1' }), 'CONFLICT'), /archived/);
  A('students.setStatus', { recordId: act, status: 'ARCHIVED' });
  assert.match(err(A('students.delete', { recordId: act, confirmStudentId: 'WRONG' }), 'VALIDATION'), /exactly/);
  run(`dbInsert_("Attendance",{studentId:"DEL1",academicYearId:"${y1}",date:"2026-06-01",session:"D",status:"P"},"att")`);
  assert.match(err(A('students.delete', { recordId: act, confirmStudentId: 'DEL1' }), 'CONFLICT'), /history/);
  run('dbDeleteMany_("Attendance", Object.fromEntries(dbAll_("Attendance").map(a => [a.AttendanceId, true])))');
  assert.ok(A('students.delete', { recordId: act, confirmStudentId: 'DEL1' }).ok); assert.strictEqual(A('students.get', { recordId: act }).error.code, 'NOT_FOUND');
});
t('photo: PNG accepted, SVG rejected, Drive id hidden', () => {
  assert.match(err(A('students.uploadPhoto', { recordId: rec1, base64: Buffer.from('<svg/>').toString('base64') }), 'VALIDATION'), /PNG or JPEG/);
  assert.ok(A('students.uploadPhoto', { recordId: rec1, base64: PNG }).data.photo.startsWith('data:image/png'));
  assert.ok(!JSON.stringify(A('students.get', { recordId: rec1 }).data).includes('FILE_')); assert.ok(A('students.removePhoto', { recordId: rec1 }).ok);
});
t('history across years; cross-year ID reuse for another person warns', () => {
  run(`dbAll_("Classes")`); A('classes.copyFromYear', { fromYearId: y1, toYearId: y2 });
  const c25 = A('classes.list', { academicYearId: y2 }).data.classes.find(c => c.name === '5');
  const mk = o => A('students.create', { ...base(), academicYearId: y2, classId: c25.id, sectionId: c25.sections[0].id, rollNo: 1, ...o });
  assert.strictEqual(mk({ fullName: 'Someone Else', dob: '2013-01-01' }).error.code, 'POSSIBLE_DUPLICATE');
  assert.ok(mk({ fullName: 'Asha M. Mondal', dob: '2015-05-21' }).ok);                   // same person (same name+DOB) -> allowed, no warning
  const h = A('students.get', { recordId: rec1 }).data.history; assert.deepStrictEqual(h.map(x => x.year), ['2026-27', '2025-26']);
});
t('archived year is read-only for students', () => { A('ay.archive', { id: y2 }); assert.strictEqual(A('students.create', { ...base(), academicYearId: y2, studentId: 'NEW' }).error.code, 'CONFLICT'); });
t('dashboard counts', () => { const d = A('admin.dashboard').data.activeYear; assert.ok(d.activeStudents >= 4 && d.classes === 5 && d.sections === 5); });

const yB = A('ay.create', { label: '2029-30', startDate: '2029-04-01', endDate: '2030-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: yB });
const yI = A('ay.create', { label: '2028-29', startDate: '2028-04-01', endDate: '2029-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: yI });
console.log('Stage 8: xlsx writer/parser');
t('our writer output is a real zip with the standard xlsx parts, readable by openpyxl', () => {
  const r = A('students.template', { academicYearId: y1 }); assert.ok(r.ok); const buf = Buffer.from(r.data.base64, 'base64');
  assert.strictEqual(buf.slice(0, 2).toString(), 'PK'); fs.mkdirSync('/tmp/srms_t', { recursive: true }); fs.writeFileSync('/tmp/srms_t/template.xlsx', buf);
  const out = require('child_process').execFileSync('python3', ['-I', '-c', "import openpyxl;wb=openpyxl.load_workbook('/tmp/srms_t/template.xlsx');ws=wb['Students'];print('|'.join(c.value for c in ws[1]));print(wb.sheetnames);print(ws['A1'].font.b)"]).toString();
  assert.match(out, /Student ID\|Full Name\|Class\|Section\|Roll No\|Father's Name\|Mother's Name\|Date of Birth\|Address\|Contact\|Status\|House\|Height cm/); assert.match(out, /Instructions/); assert.match(out, /True/);
});
t('template carries no student data and lists classes + sections', () => {
  const buf = Buffer.from(A('students.template', { academicYearId: y1 }).data.base64, 'base64'); const s = require('zlib').inflateRawSync ? buf.toString('latin1') : '';
  assert.ok(!s.includes('Asha')); const p = run('1'); // parse via backend parser
  const parsed = run(`xlsxParse_(Utilities.base64Decode("${buf.toString('base64')}"))`); const inst = parsed.sheets.find(x => x.name === 'Instructions').rows.map(r => r[0]).join('\n');
  assert.match(inst, /Class 5: sections A/); assert.match(inst, /Custom column "House"/);
});
t('parser reads openpyxl workbook: shared strings, dates, numbers', () => {
  const p = run(`xlsxParse_(Utilities.base64Decode("${fx('good.xlsx')}"))`); const s = p.sheets.find(x => x.name === 'Students');
  assert.strictEqual(s.rows[1][0], '0002'); assert.strictEqual(s.rows[2][0], 1001); assert.strictEqual(s.rows[1][4], 1); assert.strictEqual(typeof s.rows[1][7], 'number'); assert.strictEqual(s.rows[3][8], 'Flat <2>');
});
t('non-xlsx / truncated files rejected cleanly', () => {
  assert.match(err(A('students.importPreview', { academicYearId: yI, fileName: 'a.xlsx', base64: fx('notxlsx.xlsx') }), 'VALIDATION'), /not a valid/);
  assert.match(err(A('students.importPreview', { academicYearId: yI, fileName: 'a.csv', base64: fx('good.xlsx') }), 'VALIDATION'), /Only .xlsx/);
  assert.match(err(A('students.importPreview', { academicYearId: yI, fileName: 'a.xlsx', base64: fx('good.xlsx').slice(0, 3000) }), 'VALIDATION'), /valid/);
  assert.match(err(A('students.importPreview', { academicYearId: yI, fileName: 'a.xlsx', base64: 'A'.repeat(1300000) }), 'VALIDATION'), /too large/);
});

console.log('Stage 8: preview and whole-workbook validation');
const count = () => run('dbAll_("Students").length'); const countI = () => run(`dbAll_("Students").filter(s=>s.academicYearId==="${yI}").length`);
t('good workbook previews cleanly with DOB conversion and warnings-free', () => {
  const r = A('students.importPreview', { academicYearId: yI, fileName: 'good.xlsx', base64: fx('good.xlsx') }); assert.ok(r.ok, JSON.stringify(r)); const d = r.data;
  assert.strictEqual(d.errorCount, 0, JSON.stringify(d.errors)); assert.strictEqual(d.validRows, 4); assert.ok(d.canImport); assert.strictEqual(d.fileHash.length, 64);
  assert.deepStrictEqual(d.preview.map(x => x.studentId), ['0002', '1001', 'S-3', 'S-4']); assert.ok(!JSON.stringify(d).includes('2015-03-14'));        // preview omits DOB
});
t('preview writes nothing', () => { const n = count(); A('students.importPreview', { academicYearId: yI, fileName: 'good.xlsx', base64: fx('good.xlsx') }); assert.strictEqual(count(), n); });
let badErrs;
t('bad workbook: every problem reported with row + column; nothing imported', () => {
  const d = A('students.importPreview', { academicYearId: yI, fileName: 'bad.xlsx', base64: fx('bad.xlsx') }).data; badErrs = d.errors; assert.ok(!d.canImport);
  const has = (row, col, re) => assert.ok(d.errors.some(e => e.row === row && e.column === col && re.test(e.message)), `row ${row} ${col} ${re}\n` + JSON.stringify(d.errors));
  has(3, 'Student ID', /repeated/); has(4, 'Class', /does not exist/); has(5, 'Section', /does not exist/); has(6, 'Date of Birth', /past/); has(7, 'Full Name', /required/);
  has(8, 'Address', /Formulas are not allowed/); has(10, 'Roll No', /whole number/); has(11, 'Student ID', /letters, digits/);
  assert.ok(!d.errors.some(e => e.row === 2), 'valid first row must have no errors'); assert.strictEqual(d.totalRows, 10);
  has(9, 'Roll No', /already used/);
});
t('commit of an invalid file is refused and writes nothing', () => {
  const n = count(); const r = A('students.import', { academicYearId: yI, fileName: 'bad.xlsx', base64: fx('bad.xlsx'), confirm: true, expectedCount: 1 });
  assert.strictEqual(r.error.code, 'IMPORT_INVALID'); assert.strictEqual(count(), n);
});
t('error report is a real xlsx listing the problems', () => {
  const r = A('students.importErrorReport', { academicYearId: yI, fileName: 'bad.xlsx', base64: fx('bad.xlsx') }).data; assert.strictEqual(r.count, badErrs.length);
  const p = run(`xlsxParse_(Utilities.base64Decode("${r.base64}"))`).sheets[0].rows; assert.deepStrictEqual(Array.from(p[0]), ['Row', 'Column', 'Problem']); assert.strictEqual(p.length, badErrs.length + 1);
});
t('bad header (unknown + missing columns) stops before any row is read', () => {
  const d = A('students.importPreview', { academicYearId: yI, fileName: 'h.xlsx', base64: fx('badheader.xlsx') }).data;
  assert.ok(d.errors.some(e => /Mystery Column/.test(e.message)) && d.errors.some(e => /"Mother's Name" is missing|Mother/.test(e.message)) && d.errors.some(e => /Date of Birth/.test(e.message))); assert.ok(!d.canImport);
});
t('empty workbook is an error, not a successful import of zero', () => { const d = A('students.importPreview', { academicYearId: yI, fileName: 'e.xlsx', base64: fx('empty.xlsx') }).data; assert.ok(!d.canImport && d.errors.length === 1); });

console.log('Stage 8: import commit');
const good = { academicYearId: yI, fileName: 'good.xlsx', base64: fx('good.xlsx') };
t('commit needs confirmation and the exact previewed count', () => {
  assert.match(err(A('students.import', { ...good, expectedCount: 4 }), 'VALIDATION'), /confirm/i);
  assert.strictEqual(A('students.import', { ...good, confirm: true, expectedCount: 3 }).error.code, 'IMPORT_CHANGED');
});
t('failure part-way rolls back every inserted row', () => {
  const before = count(); const ids = run('dbAll_("Student_Custom_Fields").length');
  env.store.failWrites = { sheet: 'Students', after: 1 };            // checkpoint write fails after the job starts
  const r = A('students.import', { academicYearId: yB, fileName: 'big.xlsx', base64: fx('big.xlsx'), confirm: true, expectedCount: 1200 });
  env.store.failWrites = null; assert.strictEqual(r.error.code, 'IMPORT_FAILED'); assert.match(r.error.message, /rolled back/); assert.strictEqual(count(), before);
  assert.strictEqual(run('dbAll_("Student_Custom_Fields").length'), ids); assert.strictEqual(run('settingGet_("importJob").state'), 'ROLLED_BACK');
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('STUDENT_IMPORT_ROLLED_BACK'));
});
t('successful import writes exactly the validated rows', () => {
  const before = count(); const r = A('students.import', { ...good, confirm: true, expectedCount: 4 }); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.imported, 4); assert.strictEqual(count(), before + 4);
  const find = id => A('students.get', { recordId: run(`dbAll_("Students").find(s=>s.StudentId==="${id}").RecordId`) }).data.student;
  const a = find('0002'); assert.strictEqual(a.dob, '2015-03-14'); assert.strictEqual(a.className, '5'); assert.strictEqual(a.sectionName, 'A'); assert.strictEqual(a.custom.house, 'Red');
  const b = find('1001'); assert.strictEqual(b.rollNo, '2'); assert.strictEqual(b.dob, '2015-07-01'); assert.strictEqual(b.custom.house, 'Blue'); assert.strictEqual(b.address, '');
  const c = find('S-3'); assert.strictEqual(c.dob, '2014-09-21'); assert.strictEqual(c.fullName, 'Chandra Sen & Sons'); assert.strictEqual(c.address, 'Flat <2>'); assert.strictEqual(c.className, '6');
  assert.strictEqual(find('S-4').status, 'ARCHIVED'); assert.strictEqual(run('settingGet_("importJob").state'), 'DONE'); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('STUDENTS_IMPORTED'));
});
t('importing the same file again fails on duplicates and writes nothing', () => {
  const before = count(); const d = A('students.importPreview', { ...good }).data; assert.ok(!d.canImport && d.errors.length >= 4 && d.errors.every(e => /already exists/.test(e.message)));
  assert.strictEqual(A('students.import', { ...good, confirm: true, expectedCount: 4 }).error.code, 'IMPORT_INVALID'); assert.strictEqual(count(), before);
});
t('1,200-student import commits in chunks and is complete', () => {
  const before = count(); const pv = A('students.importPreview', { academicYearId: yB, fileName: 'big.xlsx', base64: fx('big.xlsx') }).data; assert.strictEqual(pv.validRows, 1200, JSON.stringify(pv.errors.slice(0, 3)));
  const t0 = Date.now(); const r = A('students.import', { academicYearId: yB, fileName: 'big.xlsx', base64: fx('big.xlsx'), confirm: true, expectedCount: 1200 }); assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(count(), before + 1200); assert.strictEqual(A('students.list', { academicYearId: yB, classId: A('classes.list',{academicYearId:yB}).data.classes.find(c=>c.name==='9').id }).data.total, 240); console.log('        (1,200 rows validated+written in ' + (Date.now() - t0) + ' ms on the mock)');
});

console.log('Stage 8: export');
t('export round-trips: real xlsx with header + every row, sorted, with custom columns', () => {
  const r = A('students.export', { academicYearId: yI }); assert.ok(r.ok); assert.match(r.data.fileName, /^Students_2028-29_\d{4}-\d{2}-\d{2}\.xlsx$/); assert.strictEqual(r.data.count, countI());   // minus the year-2 record
  const rows = run(`xlsxParse_(Utilities.base64Decode("${r.data.base64}"))`).sheets[0].rows; assert.strictEqual(rows.length, r.data.count + 1); assert.strictEqual(rows[0][11], 'House');
  const rolls = Array.from(rows.slice(1).filter(x => x[2] === '5' && x[3] === 'A'), x => x[4]); assert.deepStrictEqual([...rolls].sort((a, b) => a - b), rolls);
});
t('export honours filters and is audited without personal data', () => {
  const r = A('students.export', { academicYearId: yI, classId: A('classes.list',{academicYearId:yI}).data.classes.find(c=>c.name==='6').id, status: 'ACTIVE' }); assert.ok(r.ok); assert.ok(r.data.count >= 1); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('STUDENTS_EXPORTED'));
  assert.ok(!JSON.stringify(env.store.sheets.Audit_Log.data).includes('Ramen'));
});
t('export neutralises formula-leading text', () => {
  const rid = A('students.create', base({ studentId: 'F1', fullName: 'Formula Test', rollNo: 77, dob: '2014-04-04', address: '=HYPERLINK("http://evil","x")' })).data.recordId;
  assert.strictEqual(A('students.get', { recordId: rid }).data.student.address, '=HYPERLINK("http://evil","x")');
  const rows = run(`xlsxParse_(Utilities.base64Decode("${A('students.export', { academicYearId: y1, classId: C5.id }).data.base64}"))`).sheets[0].rows;
  const mine = rows.find(r => r[0] === 'F1'); assert.strictEqual(mine[8], '\'=HYPERLINK("http://evil","x")');
});
t('year-to-year: export from 2026-27 imports cleanly into a fresh year with the same classes', () => {
  const y3 = A('ay.create', { label: '2027-28', startDate: '2027-04-01', endDate: '2028-03-31' }).data.id; A('classes.copyFromYear', { fromYearId: y1, toYearId: y3 });
  const exp = A('students.export', { academicYearId: y1, classId: C5.id, status: 'ACTIVE' }).data;
  const pv = A('students.importPreview', { academicYearId: y3, fileName: exp.fileName, base64: exp.base64 }).data; assert.strictEqual(pv.errorCount, 0, JSON.stringify(pv.errors.slice(0, 3))); assert.strictEqual(pv.validRows, exp.count);
  assert.ok(A('students.import', { academicYearId: y3, fileName: exp.fileName, base64: exp.base64, confirm: true, expectedCount: exp.count }).ok);
  assert.strictEqual(A('students.list', { academicYearId: y3 }).data.total, exp.count);
});

console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
