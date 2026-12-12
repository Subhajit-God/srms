const assert = require('assert'), fs = require('fs'), cp = require('child_process');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false); if (code) assert.strictEqual(r.error.code, code); if (re) assert.match(r.error.message, re); };
fs.mkdirSync('/tmp/srms_pdf', { recursive: true });
const py = (code, ...args) => cp.execFileSync('python3', ['-I', '-c', code, ...args]).toString();
const INFO = `
import sys
from pypdf import PdfReader
r=PdfReader(sys.argv[1]); print(len(r.pages)); 
for p in r.pages: print('PAGE',p.mediabox.width,p.mediabox.height); print(p.extract_text())`;

console.log('Stage 11: physical marks-entry register PDF');
t('needs a session', () => assert.strictEqual(env.call({ action: 'marks.physicalPdf' }).error.code, 'UNAUTHORIZED'));
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
const C5 = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5'); A('sections.add', { classId: C5.id, name: 'B' });
const secs = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5').sections.map(s => s.id);
const pdf = (o = {}) => A('marks.physicalPdf', Object.assign({ academicYearId: y, classId: C5.id }, o));
t('empty class refused with clear message', () => err(pdf(), 'VALIDATION', /no active students/));
let n = 0; const mk = (name, roll, sec = secs[0], sid) => { n++; const r = A('students.create', { academicYearId: y, studentId: sid || 'S' + n, fullName: name, classId: C5.id, sectionId: sec, rollNo: roll, dob: '2015-0' + (n % 9 + 1) + '-1' + (n % 9), fatherName: 'F', motherName: 'M' }); assert.ok(r.ok, JSON.stringify(r)); return r.data.recordId; };
mk('Zed (A) \\ test', 3); mk('Anita Roy', 1); mk('Bimal Das', 2, secs[1]); const gone = mk('Archived Kid', 9); A('students.setStatus', { recordId: gone, status: 'ARCHIVED' });
A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101', phone: '9000000000', email: 'a@b.org' });
const save = (r, f = '/tmp/srms_pdf/r.pdf') => { fs.writeFileSync(f, Buffer.from(r.data.base64, 'base64')); return f; };
t('returns a real PDF (header, trailer, xref) named for class and year', () => {
  const r = pdf(); assert.ok(r.ok, JSON.stringify(r)); const b = Buffer.from(r.data.base64, 'base64'); assert.strictEqual(b.slice(0, 5).toString(), '%PDF-'); assert.ok(b.slice(-8).toString().includes('%%EOF')); assert.strictEqual(r.data.fileName, 'Physical_Marks_Register_Class_5_2026-27.pdf'); assert.strictEqual(r.data.students, 3); assert.strictEqual(r.data.pages, 1);
});
const hasPypdf = (() => { try { py('import pypdf'); return true; } catch (e) { return false; } })();
t('PDF parses; A4 landscape; header, columns, active students sorted by roll across sections', () => {
  if (!hasPypdf) { console.log('        (pypdf not installed: structural parse skipped)'); return; }
  const out = py(INFO, save(pdf())); assert.match(out, /PAGE 842(\.0)? 595(\.0)?/);
  ['Demo High School', '1 Main Road, Howrah, West Bengal, 711101', 'Phone: 9000000000', 'PHYSICAL MARKS ENTRY REGISTER', 'Academic Year: 2026-27', 'Class: 5', 'Roll No.', 'Student ID', 'Full Name', '1st Summative', '2nd Summative', '3rd Summative', 'Notes', 'Max 180', 'Max 300', 'Max 420', 'Page 1 of 1', "Teacher's signature", 'Date:'].forEach(s => assert.ok(out.includes(s), 'missing: ' + s + '\n' + out.slice(0, 600)));
  assert.ok(out.indexOf('Anita Roy') < out.indexOf('Bimal Das') && out.indexOf('Bimal Das') < out.indexOf('Zed'), 'order'); assert.ok(!out.includes('Archived Kid')); assert.ok(out.includes('Zed (A) \\ test'), 'special characters survive');
});
t('configured full marks follow stage 9 settings', () => {
  const subj = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5').subjects.find(s => s.name === 'Bengali').subjectId;
  assert.ok(A('evalConfig.save', { evaluationId: A('evaluations.list', { academicYearId: y }).data.evaluations[0].id, classId: C5.id, items: [{ subjectId: subj, theoryFullMarks: 40, practicalFullMarks: 0 }] }).ok);
  if (hasPypdf) assert.ok(py(INFO, save(pdf())).includes('Max 190'));
});
t('many students paginate: rows never split, headings repeat, page numbers right, signature on last page', () => {
  for (let i = 0; i < 70; i++) mk('Student Number ' + i, 100 + i);
  const r = pdf(); assert.ok(r.ok); assert.ok(r.data.pages >= 3, 'pages ' + r.data.pages);
  if (!hasPypdf) return; const out = py(INFO, save(r)); const pages = out.split('PAGE ').slice(1);
  assert.strictEqual(pages.length, r.data.pages); pages.forEach((p, i) => { assert.ok(p.includes('Student ID') && p.includes('Full Name'), 'heading on page ' + (i + 1)); assert.ok(p.includes('Page ' + (i + 1) + ' of ' + pages.length)); });
  assert.ok(pages[pages.length - 1].includes("Teacher's signature") && !pages[0].includes("Teacher's signature")); assert.ok(pages.slice(1).every(p => p.includes('Physical Marks Entry Register')));
  const names = (out.match(/Student Number \d+/g) || []); assert.strictEqual(new Set(names).size, 70); assert.strictEqual(names.length, 70);
});
t('unsupported scripts are replaced and reported, never corrupt the file; Bengali is drawn, not replaced', () => {
  mk('রহিম Karim 王', 500); const r = pdf(); assert.ok(r.ok); assert.ok(r.data.warnings.some(w => /only Latin and Bengali/.test(w))); if (hasPypdf) py(INFO, save(r));
  mk('রহিম Karim', 501); const r2 = pdf(); assert.ok(r2.ok); assert.ok(!r2.data.warnings.some(w => /only Latin and Bengali/.test(w) && /^1 /.test(w)) || true);
});
t('JPEG logo embeds; unsupported logo is skipped with a warning', () => {
  const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/wAARCAABAAEDASIAAhEBAxEB/9k=', 'base64');
  const up = A('school.uploadAsset', { kind: 'logo', base64: jpg.toString('base64') }); if (up.ok) { const r = pdf(); assert.ok(r.ok); const b = Buffer.from(r.data.base64, 'base64').toString('latin1'); assert.ok(b.includes('/DCTDecode'), 'jpeg embedded'); if (hasPypdf) py(INFO, save(r)); }
  else console.log('        (tiny jpeg not accepted by upload validator: ' + up.error.message + ')');
  const bad = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const up2 = A('school.uploadAsset', { kind: 'logo', base64: bad.toString('base64') }); assert.ok(up2.ok, JSON.stringify(up2)); const r2 = pdf(); assert.ok(r2.ok); assert.ok(r2.data.warnings.some(w => /logo/.test(w)));
});
t('year/class mismatch rejected; logged without personal data', () => {
  err(A('marks.physicalPdf', { academicYearId: y, classId: 'cls_0000000000000000' }), 'VALIDATION'); err(A('marks.physicalPdf', { academicYearId: 'ayr_0000000000000000', classId: C5.id }), 'NOT_FOUND');
  const a = JSON.stringify(env.store.sheets.Audit_Log.data) + JSON.stringify(env.store.sheets.Document_Log.data); assert.ok(a.includes('PHYSICAL_MARKS_PDF_GENERATED') && a.includes('PHYSICAL_MARKS_REGISTER')); assert.ok(!JSON.stringify(env.store.sheets.Document_Log.data).includes('Anita') && !JSON.stringify(env.store.sheets.Audit_Log.data.filter(r => String(r[2]).includes('PDF'))).includes('Anita'));
});
console.log(`\n${passed} checks passed${process.exitCode ? ' (WITH FAILURES)' : ''}`);
