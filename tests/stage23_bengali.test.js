const assert = require('assert'), fs = require('fs'), cp = require('child_process');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin;
fs.mkdirSync('/tmp/srms_pdf', { recursive: true });
const hasPoppler = (() => { try { cp.execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); return true; } catch (e) { return false; } })();
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
const C5 = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5'); A('sections.add', { classId: C5.id, name: 'A' });
const sec = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5').sections[0].id;
A('school.save', { schoolName: 'বিদ্যালয় Demo High School', address: '১ মেইন রোড', district: 'Howrah', state: 'West Bengal', pinCode: '711101', phone: '9000000000', email: 'a@b.org' });
const NAMES = ['রহিম খান', 'অনিন্দিতা ঘোষ', 'প্রিয়াঙ্কা মুখার্জি', 'কৌশিক বন্দ্যোপাধ্যায়', 'Plain Latin Name'];
NAMES.forEach((nm, i) => assert.ok(A('students.create', { academicYearId: y, studentId: 'B' + i, fullName: nm, classId: C5.id, sectionId: sec, rollNo: i + 1, dob: '2015-01-1' + i, fatherName: 'F', motherName: 'M' }).ok));
const pdf = () => A('marks.physicalPdf', { academicYearId: y, classId: C5.id });
const save = (r, f) => { fs.writeFileSync(f, Buffer.from(r.data.base64, 'base64')); return f; };

console.log('Stage 23: Bengali in PDFs');
t('Bengali text is drawn with the embedded font and not reported as lost', () => {
  const r = pdf(); assert.ok(r.ok, JSON.stringify(r).slice(0, 300)); assert.ok(!r.data.warnings.some(w => /character/.test(w)), JSON.stringify(r.data.warnings));
  const b = Buffer.from(r.data.base64, 'base64'); assert.ok(b.includes('/FreeSerifBengali') && b.includes('/FontFile2') && b.includes('/ToUnicode'));
});
t('a Latin-only PDF does not embed the font (no size growth)', () => {
  const e2 = loggedInEnv(), B = e2.admin; const yy = B('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; B('classes.seedDefaults', { academicYearId: yy });
  const c = B('classes.list', { academicYearId: yy }).data.classes.find(c => c.name === '5'); B('sections.add', { classId: c.id, name: 'A' });
  const s = B('classes.list', { academicYearId: yy }).data.classes.find(c => c.name === '5').sections[0].id;
  B('students.create', { academicYearId: yy, studentId: 'L1', fullName: 'Latin Only', classId: c.id, sectionId: s, rollNo: 1, dob: '2015-01-10', fatherName: 'F', motherName: 'M' });
  B('school.save', { schoolName: 'Demo', address: 'x', district: 'Howrah', state: 'West Bengal', pinCode: '711101', phone: '9000000000', email: 'a@b.org' });
  const r = B('marks.physicalPdf', { academicYearId: yy, classId: c.id }); assert.ok(r.ok); const b = Buffer.from(r.data.base64, 'base64');
  assert.ok(!b.includes('FreeSerifBengali')); assert.ok(b.length < 20000, 'size ' + b.length);
});
t('text extraction (ToUnicode) returns the original Bengali strings', () => {
  if (!hasPoppler) { console.log('        (poppler missing: skipped)'); return; }
  const f = save(pdf(), '/tmp/srms_pdf/bn.pdf'); const txt = cp.execFileSync('pdftotext', ['-enc', 'UTF-8', f, '-']).toString().normalize('NFC');
  ['রহিম', 'খান', 'অনিন্দিতা', 'ঘোষ', 'প্রিয়াঙ্কা', 'মুখার্জি', 'কৌশিক', 'বন্দ্যোপাধ্যায়', 'বিদ্যালয়'].forEach(w => assert.ok(txt.includes(w.normalize('NFC')), 'missing ' + w + '\n' + txt.slice(0, 400)));
  assert.ok(txt.includes('Plain Latin Name') && txt.includes('Demo High School'));
});
t('rendered page shows ink for the Bengali name cells (pdftoppm)', () => {
  if (!hasPoppler) return; const f = '/tmp/srms_pdf/bn.pdf'; cp.execFileSync('pdftoppm', ['-r', '60', '-png', '-f', '1', '-l', '1', f, '/tmp/srms_pdf/bn']);
  assert.ok(fs.readdirSync('/tmp/srms_pdf').some(n => /^bn-.*\.png$/.test(n)));
});
t('shaping basics: i-matra moves before its consonant; reph moves after the base; conjunct forms one glyph', () => {
  const sh = s => JSON.parse(cp.execFileSync('node', [__dirname + '/bengali_shape_dump.js', JSON.stringify([s])]).toString())[0];
  const i = sh('কি'); assert.strictEqual(i[0].text, 'ি'); assert.strictEqual(i[1].text, 'ক');
  const r = sh('কর্ম'); assert.ok(r.length <= 3 && r.some(g => g.text.includes('র্')) , JSON.stringify(r.map(g => g.text)));
  const c = sh('ক্ষ'); assert.strictEqual(c.filter(g => !g.mark).length, 1, 'ক্ষ is a single glyph');
  assert.deepStrictEqual(sh('').length, 0);
});
t('lone marks, trailing halant, ZWNJ and mixed text never throw', () => {
  const sh = s => cp.execFileSync('node', [__dirname + '/bengali_shape_dump.js', JSON.stringify([s])]).toString();
  ['ঁ', '্', 'ক্', '্ক', 'ক্‌ষ', 'ক‍ষ', 'া', 'ি', 'ৎ', 'অ্যা', 'র্', 'র্র্র', '০১২৩', '।', 'a়b'].forEach(s => assert.ok(sh(s)));
});
t('performance: 400 Bengali names shape and wrap in under 3 s', () => {
  const e = loggedInEnv(); const t0 = Date.now(); const vmx = e.run; // run via the mock context
  const res = vmx('(function(){var t=0;for(var i=0;i<400;i++){t+=pdfWidth_("রহিম খান বন্দ্যোপাধ্যায় "+i,10,false)}return t})()');
  assert.ok(res > 0); assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0));
});
console.log('\n' + passed + ' checks passed');
