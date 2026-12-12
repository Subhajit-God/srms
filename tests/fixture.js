// Shared test fixture: a realistic small school (year, classes, students, marks, remarks, notice, published evaluation 1).
const { loggedInEnv } = require('./gas-mock');
const JPG = '/9j/4AAQSkZJRgABAQEASABIAAD/wAARCAABAAEDASIAAhEBAxEB/9k=';
function populated(opts = {}) {
  const env = loggedInEnv(), A = env.admin, n = opts.students || 3, publish = opts.publish !== false;
  const must = (r, what) => { if (!r.ok) throw new Error(what + ': ' + JSON.stringify(r)); return r; };
  const y = must(A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }), 'ay').data.id; A('classes.seedDefaults', { academicYearId: y }); A('ay.setActive', { id: y });
  must(A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101', headName: 'A. K. Sen' }), 'school');
  ['logo', 'signature', 'stamp'].forEach(k => A('school.uploadAsset', { kind: k, base64: JPG }));
  const C5 = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '5'), SA = C5.sections[0].id;
  const evs = A('evaluations.list', { academicYearId: y }).data.evaluations, E1 = evs[0], dobs = [], ids = [];
  const rows = [];
  for (let i = 1; i <= n; i++) { const dob = '2015-' + String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + (i % 27)).padStart(2, '0'); dobs.push(dob); ids.push('S' + i);
    must(A('students.create', { academicYearId: y, studentId: 'S' + i, fullName: 'Student ' + i, classId: C5.id, sectionId: SA, rollNo: i, dob, fatherName: 'Father ' + i, motherName: 'Mother ' + i }), 'student ' + i); }
  const fill = (ev, s, pct) => { const m = A('marks.matrix', { evaluationId: ev.id, classId: C5.id }).data, row = m.students.find(x => x.studentId === s), cells = [];
    m.columns.forEach(col => { const cur = row.cells[col.subjectId], f = full => Math.round(full * pct / 100); cells.push({ studentId: s, subjectId: col.subjectId, theory: col.componentType === 'PRACTICAL' ? '' : f(col.fullTheory), practical: col.componentType === 'THEORY' ? '' : f(col.fullPractical), baseVersion: cur ? cur.v : '' }); });
    must(A('marks.save', { evaluationId: ev.id, classId: C5.id, cells }), 'marks'); };
  ids.forEach((s, i) => fill(E1, s, 100 - (i * 7) % 60));
  A('remarks.save', { evaluationId: E1.id, studentId: 'S1', remark: 'Excellent performance. Keep it up.' });
  A('notices.save', { title: 'Result day', body: 'Results from Monday.', status: 'PUBLISHED' });
  if (publish) { env.reauth(); must(A('publish.run', { evaluationId: E1.id, confirm: 'PUBLISH', acknowledgeWarnings: true }), 'publish'); }
  return { env, A, y, C5, SA, E1, evs, ids, dobs, fill };
}
module.exports = { populated, JPG };
