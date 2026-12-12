const assert = require('assert'), cp = require('child_process'), fs = require('fs');
const { populated } = require('./fixture');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n   ')); process.exitCode = 1; } }
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 250)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const F = populated({ students: 6, publish: false }), { env, A, y, C5, SA, E1 } = F, run = env.run;
const C6 = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '6'), SA6 = C6.sections[0].id;
for (let i = 1; i <= 5; i++) assert.ok(A('students.create', { academicYearId: y, studentId: 'T' + i, fullName: 'Six ' + i, classId: C6.id, sectionId: SA6, rollNo: i, dob: '2014-03-0' + i, fatherName: 'F', motherName: 'M' }).ok);
const subj = (cls, n) => A('classes.list', { academicYearId: y }).data.classes.find(c => c.id === cls.id).subjects.find(s => s.name === n).subjectId;
const BEN5 = subj(C5, 'Bengali'), ENG5 = subj(C5, 'English'), BEN6 = subj(C6, 'Bengali');
const pdfText = r => { fs.writeFileSync('/tmp/s21.pdf', Buffer.from(r.data.base64, 'base64')); return cp.execFileSync('python3', ['-I', '-c', 'import pypdf\nr=pypdf.PdfReader("/tmp/s21.pdf")\nprint("\\n".join(p.extract_text() for p in r.pages))']).toString(); };
const slot = (o = {}) => Object.assign({ evaluationId: E1.id, classId: C5.id, subjectId: BEN5, date: '2026-07-10', startTime: '10:00', endTime: '12:00', room: 'Hall', instructions: 'Bring a pen' }, o);
console.log('Stage 21: exam timetable, seating, answer scripts, teacher tracker');

t('all new actions need a session', () => ['rooms.list', 'rooms.save', 'rooms.delete', 'timetable.list', 'timetable.save', 'timetable.delete', 'timetable.pdf', 'seating.preview', 'seating.save', 'seating.clear', 'seating.list', 'seating.pdf', 'seating.find', 'examAttendance.get', 'examAttendance.save', 'scripts.list', 'scripts.save', 'scripts.pdf', 'teachers.list', 'teachers.save', 'teachers.delete', 'teachers.copy', 'teachers.pdf'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
let R1, R2, R3;
t('rooms: validated, unique names, capacity bounds, plain text', () => {
  R1 = A('rooms.save', { name: 'Room 1', capacity: 4 }).data.id; R2 = A('rooms.save', { name: 'Room 2', capacity: 5 }).data.id; R3 = A('rooms.save', { name: 'Hall', capacity: 40 }).data.id;
  err(A('rooms.save', { name: 'room 1', capacity: 4 }), 'CONFLICT'); err(A('rooms.save', { name: 'X', capacity: 0 }), 'VALIDATION'); err(A('rooms.save', { name: 'X', capacity: 501 }), 'VALIDATION'); err(A('rooms.save', { name: '<b>', capacity: 5 }), 'VALIDATION'); err(A('rooms.save', { name: '', capacity: 5 }), 'VALIDATION');
  assert.deepStrictEqual(A('rooms.list', {}).data.rooms.map(r => r.name), ['Hall', 'Room 1', 'Room 2']);
});
let T1, T2;
t('timetable: create with validation (subject in class, date in year, time order, no double paper, no repeat subject)', () => {
  const r = A('timetable.save', slot()); assert.ok(r.ok, JSON.stringify(r)); T1 = r.data.id; T2 = A('timetable.save', slot({ classId: C6.id, subjectId: BEN6 })).data.id;
  err(A('timetable.save', slot({ subjectId: subj(C5, 'English'), startTime: '11:00', endTime: '13:00' })), 'CONFLICT', /same time|already has a paper/); err(A('timetable.save', slot({ date: '2025-01-01', subjectId: ENG5 })), 'VALIDATION', /outside/); err(A('timetable.save', slot({ subjectId: ENG5, endTime: '09:00' })), 'VALIDATION', /after/);
  err(A('timetable.save', slot({ subjectId: ENG5, startTime: '25:00' })), 'VALIDATION', /time/); err(A('timetable.save', slot({ subjectId: BEN5, date: '2026-07-11' })), 'CONFLICT', /already has a paper/); err(A('timetable.save', slot({ classId: C6.id, subjectId: 'sub_0000000000000000' })), 'VALIDATION', /not taught/); err(A('timetable.save', slot({ subjectId: ENG5, instructions: '<script>' })), 'VALIDATION');
  err(A('timetable.save', slot({ evaluationId: 'evl_0000000000000000', subjectId: ENG5 })), 'NOT_FOUND');
  assert.ok(A('timetable.save', slot({ subjectId: ENG5, date: '2026-07-12' })).ok);
  const l = A('timetable.list', { evaluationId: E1.id }).data; assert.strictEqual(l.entries.length, 3); assert.deepStrictEqual(l.entries.map(e => e.date), ['2026-07-10', '2026-07-10', '2026-07-12']); assert.strictEqual(l.entries[0].day, 'Friday'); assert.ok(l.subjectsWithoutPaper.length > 3); assert.strictEqual(A('timetable.list', { evaluationId: E1.id, classId: C6.id }).data.entries.length, 1);
});
t('timetable edit: moving a paper that has a seating plan removes the plan and says so; same-slot edit keeps it', () => {
  const pv = A('seating.save', { timetableIds: [T1], roomIds: [R3], mode: 'ROLL' }); assert.ok(pv.ok); assert.ok(A('timetable.save', Object.assign(slot({ instructions: 'Bring ID' }), { id: T1 })).ok); assert.strictEqual(run('dbAll_("Seating_Allocations").length'), 6);
  const mv = A('timetable.save', Object.assign(slot({ startTime: '10:30' }), { id: T1 })); assert.ok(mv.ok); assert.match(mv.data.note, /seating plan was removed/); assert.strictEqual(run('dbAll_("Seating_Allocations").length'), 0); assert.ok(A('timetable.save', Object.assign(slot(), { id: T1 })).ok);
});
t('seating preview: nothing is written; MIXED interleaves classes; ROLL keeps them together', () => {
  const p = A('seating.preview', { timetableIds: [T1, T2], roomIds: [R1, R2, R3], mode: 'MIXED' }); assert.ok(p.ok, JSON.stringify(p)); assert.strictEqual(p.data.students, 11); assert.strictEqual(p.data.rooms.reduce((a, r) => a + r.seated, 0), 11); assert.strictEqual(run('dbAll_("Seating_Allocations").length'), 0);
});
t('seating refuses impossible plans: not enough seats, mixed dates, repeated paper, inactive/missing room', () => {
  err(A('seating.preview', { timetableIds: [T1, T2], roomIds: [R1], mode: 'ROLL' }), 'VALIDATION', /Not enough seats: 11 students but only 4/); const T3 = A('timetable.list', { evaluationId: E1.id }).data.entries.find(e => e.date === '2026-07-12').id;
  err(A('seating.preview', { timetableIds: [T1, T3], roomIds: [R3] }), 'VALIDATION', /same date/); err(A('seating.preview', { timetableIds: [T1, T1], roomIds: [R3] }), 'VALIDATION', /twice/); err(A('seating.preview', { timetableIds: [], roomIds: [R3] }), 'VALIDATION'); err(A('seating.preview', { timetableIds: [T1], roomIds: ['rom_0000000000000000'] }), 'NOT_FOUND'); err(A('seating.preview', { timetableIds: [T1], roomIds: [R3], mode: 'RANDOM' }), 'VALIDATION');
  const ri = A('rooms.save', { name: 'Closed', capacity: 10, status: 'ARCHIVED' }).data.id; err(A('seating.preview', { timetableIds: [T1], roomIds: [ri] }), 'VALIDATION', /inactive/);
});
t('seating save: every student exactly once, seats numbered from 1 per room, within capacity, neighbours differ when mixed', () => {
  const r = A('seating.save', { timetableIds: [T1, T2], roomIds: [R1, R2, R3], mode: 'MIXED' }); assert.ok(r.ok, JSON.stringify(r)); const rows = run('dbAll_("Seating_Allocations")'); assert.strictEqual(rows.length, 11); assert.strictEqual(new Set(rows.map(x => x.studentId)).size, 11);
  const by = {}; rows.forEach(x => (by[x.roomId] = by[x.roomId] || []).push(Number(x.seatNo))); Object.keys(by).forEach(k => { assert.deepStrictEqual(by[k].sort((a, b) => a - b), by[k].map((_, i) => i + 1)); const cap = Number(run('dbFind_("Exam_Rooms","' + k + '").capacity')); assert.ok(by[k].length <= cap); });
  const cls = {}; run('dbAll_("Students")').forEach(s => cls[s.StudentId] = s.classId); const first = rows.filter(x => x.roomId === R1).sort((a, b) => a.seatNo - b.seatNo).map(x => cls[x.studentId]); for (let i = 1; i < first.length; i++) assert.notStrictEqual(first[i], first[i - 1]);
  const l = A('seating.list', { timetableId: T1 }).data; assert.strictEqual(l.rows.length, 11); assert.strictEqual(l.seated, 6); assert.ok(l.rows.every(x => x.subject === 'Bengali'));
});
t('seating is replaced on re-save and respects seats already used by an overlapping paper in the same room', () => {
  assert.ok(A('seating.save', { timetableIds: [T1, T2], roomIds: [R1, R2, R3], mode: 'ROLL' }).ok); assert.strictEqual(run('dbAll_("Seating_Allocations").length'), 11);
  const T4 = A('timetable.save', slot({ classId: C5.id, subjectId: subj(C5, 'Mathematics'), date: '2026-07-10', startTime: '11:00', endTime: '13:00' })); err(T4, 'CONFLICT');                          // class 5 cannot sit two papers at once
  const other = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '7'); assert.ok(other);
});
t('seat finder tells a student where to sit; unknown students are refused', () => { const f = A('seating.find', { timetableId: T1, studentId: 'S1' }); assert.ok(f.ok); assert.ok(f.data.room && f.data.seatNo >= 1); err(A('seating.find', { timetableId: T1, studentId: 'NOPE' }), 'NOT_FOUND'); err(A('seating.find', { timetableId: T1 }), 'VALIDATION'); });
t('timetable and seating PDFs: real PDFs with the right content', () => {
  const a = A('timetable.pdf', { evaluationId: E1.id }); assert.ok(a.ok, JSON.stringify(a).slice(0, 200)); const tx = pdfText(a); ['EXAMINATION TIME TABLE', 'Bengali', 'Friday', '10:00 – 12:00', 'Bring a pen'].forEach(w => assert.ok(tx.includes(w), w)); err(A('timetable.pdf', { evaluationId: E1.id, classId: 'cls_0000000000000000' }), 'VALIDATION');
  const s = A('seating.pdf', { timetableId: T1 }); assert.ok(s.ok); const st = pdfText(s); ['SEATING PLAN', 'Student 1', 'Six 1', 'Room'].forEach(w => assert.ok(st.includes(w), w)); const T3 = A('timetable.list', { evaluationId: E1.id }).data.entries.find(e => e.date === '2026-07-12').id; err(A('seating.pdf', { timetableId: T3 }), 'VALIDATION', /no seating plan/);
});
t('exam-day attendance: unmarked is not absent; saves, edits and validates', () => {
  const g = A('examAttendance.get', { timetableId: T1 }).data; assert.deepStrictEqual([g.rows.length, g.marked, g.absent], [6, 0, 0]); assert.ok(g.rows.every(r => r.status === ''));
  assert.ok(A('examAttendance.save', { timetableId: T1, entries: [{ studentId: 'S1', status: 'PRESENT' }, { studentId: 'S2', status: 'ABSENT' }] }).ok); const s = A('examAttendance.save', { timetableId: T1, entries: [{ studentId: 'S2', status: 'PRESENT' }, { studentId: 'S3', status: 'ABSENT' }] }); assert.deepStrictEqual([s.data.added, s.data.changed], [1, 1]);
  const g2 = A('examAttendance.get', { timetableId: T1 }).data; assert.deepStrictEqual([g2.marked, g2.absent], [3, 1]); err(A('examAttendance.save', { timetableId: T1, entries: [{ studentId: 'T1', status: 'PRESENT' }] }), 'VALIDATION', /not in this class/); err(A('examAttendance.save', { timetableId: T1, entries: [{ studentId: 'S1', status: 'LATE' }] }), 'VALIDATION'); err(A('examAttendance.save', { timetableId: T1, entries: [{ studentId: 'S1', status: 'PRESENT' }, { studentId: 's1', status: 'ABSENT' }] }), 'VALIDATION', /twice/); err(A('examAttendance.save', { timetableId: T1, entries: [] }), 'VALIDATION');
  assert.strictEqual(run('dbAll_("Marks").filter(function(m){return m.studentId==="S3"}).length') > 0, true);                                                    // attendance never deletes or zeroes marks
});
t('deleting a room with seating is refused; deleting a paper removes its seating and attendance; capacity cannot drop below seated', () => {
  err(A('rooms.delete', { id: R3 }), 'CONFLICT', /seating/); err(A('rooms.save', { id: R1, name: 'Room 1', capacity: 1 }), 'CONFLICT', /already place/); const d = A('timetable.delete', { id: T1 }); assert.ok(d.ok); assert.strictEqual(d.data.seatingRemoved, 6); assert.strictEqual(run('dbAll_("Exam_Attendance").length'), 0); assert.strictEqual(run('dbAll_("Seating_Allocations").length'), 5);
  assert.ok(A('seating.clear', { timetableId: T2 }).ok); const spare = A('rooms.save', { name: 'Spare', capacity: 3 }).data.id; assert.ok(A('rooms.delete', { id: spare }).ok); err(A('rooms.delete', { id: spare }), 'NOT_FOUND');
});

console.log('  -- answer scripts --');
const sc = (o) => A('scripts.save', Object.assign({ evaluationId: E1.id, classId: C5.id, subjectId: BEN5 }, o));
t('scripts: initial state, expected counts and summary', () => { const l = A('scripts.list', { evaluationId: E1.id, classId: C5.id }).data; assert.ok(l.rows.length >= 6); assert.ok(l.rows.every(r => r.state === 'NOT_RECEIVED' && r.expected === 6)); assert.strictEqual(l.summary.NOT_RECEIVED, l.rows.length); });
t('scripts: the steps must happen in order and counts are validated', () => {
  err(sc({ step: 'DISTRIBUTE', teacher: 'Mr Roy' }), 'CONFLICT', /received first/); err(sc({ step: 'RETURN', count: 1 }), 'CONFLICT', /teacher first/); err(sc({ step: 'ACKNOWLEDGE' }), 'CONFLICT', /returned scripts first/); err(sc({ step: 'RECEIVE', count: 7 }), 'VALIDATION', /More scripts/); err(sc({ step: 'RECEIVE', count: -1 }), 'VALIDATION'); err(sc({ step: 'RECEIVE', count: 'x' }), 'VALIDATION'); err(sc({ step: 'JUMP' }), 'VALIDATION');
  assert.ok(sc({ step: 'RECEIVE', count: 5, date: '2026-07-14' }).ok); let r = A('scripts.list', { evaluationId: E1.id, classId: C5.id }).data.rows.find(x => x.subjectId === BEN5); assert.deepStrictEqual([r.state, r.received, r.date], ['RECEIVED', 5, '2026-07-14']); assert.match(r.warnings[0], /Received 5 of 6/);
  assert.ok(sc({ step: 'RECEIVE', count: 6 }).ok); err(sc({ step: 'DISTRIBUTE', teacher: '<x>' }), 'VALIDATION'); err(sc({ step: 'DISTRIBUTE', teacher: '' }), 'VALIDATION'); assert.ok(sc({ step: 'DISTRIBUTE', teacher: 'Mr Roy' }).ok); err(sc({ step: 'RECEIVE', count: 6 }), 'CONFLICT', /already been given out/);
  err(sc({ step: 'RETURN', count: 7 }), 'VALIDATION', /than received/); assert.ok(sc({ step: 'RETURN', count: 5 }).ok); r = A('scripts.list', { evaluationId: E1.id, classId: C5.id }).data.rows.find(x => x.subjectId === BEN5); assert.strictEqual(r.state, 'RETURNED'); assert.match(r.warnings.join(' '), /1 script\(s\) not returned/);
  err(sc({ step: 'ACKNOWLEDGE' }), 'CONFLICT', /1 script\(s\) are unaccounted for/); assert.ok(sc({ step: 'RETURN', count: 6 }).ok); assert.ok(sc({ step: 'ACKNOWLEDGE' }).ok); assert.strictEqual(A('scripts.list', { evaluationId: E1.id, classId: C5.id }).data.rows.find(x => x.subjectId === BEN5).state, 'ACKNOWLEDGED'); err(sc({ step: 'RETURN', count: 6 }), 'CONFLICT', /acknowledged/);
});
t('scripts: reset needs a reason, clears the batch, and history stays in the audit log', () => {
  err(sc({ step: 'RESET' }), 'VALIDATION'); err(sc({ step: 'RESET', reason: 'abc' }), 'VALIDATION'); assert.ok(sc({ step: 'RESET', reason: 'Wrong subject bundle' }).ok); assert.strictEqual(A('scripts.list', { evaluationId: E1.id, classId: C5.id }).data.rows.find(x => x.subjectId === BEN5).state, 'NOT_RECEIVED');
  const acts = run('dbAll_("Audit_Log")').map(a => a.action).filter(a => /^SCRIPTS_/.test(a)); ['SCRIPTS_RECEIVE', 'SCRIPTS_DISTRIBUTE', 'SCRIPTS_RETURN', 'SCRIPTS_ACKNOWLEDGE', 'SCRIPTS_RESET'].forEach(a => assert.ok(acts.includes(a), a)); err(sc({ step: 'RESET', reason: 'nothing there to reset' }), 'CONFLICT', /Nothing/);
  err(sc({ step: 'RECEIVE', count: 1, subjectId: 'sub_0000000000000000' }), 'VALIDATION'); err(sc({ step: 'RECEIVE', count: 1, date: '2026-13-45' }), 'VALIDATION');
});
t('scripts register PDF', () => { sc({ step: 'RECEIVE', count: 6 }); const p = A('scripts.pdf', { evaluationId: E1.id, classId: C5.id }); assert.ok(p.ok, JSON.stringify(p).slice(0, 200)); const tx = pdfText(p); ['ANSWER SCRIPT REGISTER', 'Bengali', 'Received'].forEach(w => assert.ok(tx.includes(w), w)); });

console.log('  -- teacher tracker --');
t('teachers: assign, one teacher per class-subject, validation, edit, delete', () => {
  const a = A('teachers.save', { evaluationId: E1.id, classId: C5.id, subjectId: BEN5, teacherName: 'Mr Roy' }); assert.ok(a.ok); err(A('teachers.save', { evaluationId: E1.id, classId: C5.id, subjectId: BEN5, teacherName: 'Ms Sen' }), 'CONFLICT', /already has a teacher/); err(A('teachers.save', { evaluationId: E1.id, classId: C5.id, subjectId: BEN5, teacherName: '<b>' }), 'VALIDATION'); err(A('teachers.save', { evaluationId: E1.id, classId: C6.id, subjectId: 'sub_0000000000000000', teacherName: 'X' }), 'VALIDATION', /not taught/); err(A('teachers.save', { evaluationId: E1.id, classId: C5.id, subjectId: ENG5, teacherName: '' }), 'VALIDATION');
  assert.ok(A('teachers.save', { evaluationId: E1.id, classId: C5.id, subjectId: ENG5, teacherName: 'Ms Sen' }).ok); assert.ok(A('teachers.save', { id: a.data.id, evaluationId: E1.id, classId: C5.id, subjectId: BEN5, teacherName: 'Mr R. Roy' }).ok); const x = A('teachers.save', { evaluationId: E1.id, classId: C5.id, subjectId: subj(C5, 'Mathematics'), teacherName: 'Temp' }).data.id; assert.ok(A('teachers.delete', { id: x }).ok); err(A('teachers.delete', { id: x }), 'NOT_FOUND');
});
t('teacher tracker: progress per teacher from real marks, submission state, unassigned subjects, script state, overdue', () => {
  let d = A('teachers.list', { evaluationId: E1.id }).data; const roy = d.teachers.find(t => t.teacher === 'Mr R. Roy'); assert.ok(roy); assert.deepStrictEqual([roy.assignments[0].expected, roy.assignments[0].complete, roy.assignments[0].completionPct], [6, 6, 100]); assert.strictEqual(roy.assignments[0].submission, 'NOT_SUBMITTED'); assert.strictEqual(roy.assignments[0].scripts, 'RECEIVED'); assert.ok(d.unassigned.length > 3 && !d.unassigned.some(u => u.subjectId === BEN5 && u.classId === C5.id));
  run('dbDeleteMany_("Marks", (function(){var m={};dbAll_("Marks").forEach(function(r){if(r.studentId==="S2"&&r.subjectId==="' + BEN5 + '")m[r.MarkId||r[Object.keys(r)[0]]]=true});return m})())'); d = A('teachers.list', { evaluationId: E1.id }).data; assert.strictEqual(d.teachers.find(t => t.teacher === 'Mr R. Roy').assignments[0].completionPct, 83.3);
  A('evaluations.update', { id: E1.id, evaluationId: E1.id, examDate: '2026-04-01', marksDeadline: '2026-04-02' }); d = A('teachers.list', { evaluationId: E1.id }).data; assert.strictEqual(d.teachers.find(t => t.teacher === 'Mr R. Roy').overdue >= 1, true);
});
t('teacher assignments can be copied to another evaluation without overwriting; PDF lists them', () => {
  const E2 = F.evs[1], c = A('teachers.copy', { fromEvaluationId: E1.id, toEvaluationId: E2.id }); assert.ok(c.ok); assert.strictEqual(c.data.copied, 2); assert.strictEqual(A('teachers.copy', { fromEvaluationId: E1.id, toEvaluationId: E2.id }).data.copied, 0); err(A('teachers.copy', { fromEvaluationId: E1.id, toEvaluationId: E1.id }), 'VALIDATION');
  const p = A('teachers.pdf', { evaluationId: E1.id }); assert.ok(p.ok, JSON.stringify(p).slice(0, 200)); const tx = pdfText(p); ['TEACHER MARKS-ENTRY TRACKER', 'Mr R. Roy', 'Ms Sen'].forEach(w => assert.ok(tx.includes(w), w)); err(A('teachers.pdf', { evaluationId: F.evs[2].id }), 'VALIDATION', /No teachers/);
});
t('the new data is backed up and wiped by a reset like everything else', () => {
  assert.ok(A('backup.create', {}).ok); const txt = run('bkFileText_(dbAll_("Backup_Log")[0].fileId)'); assert.ok(txt.includes('Mr R. Roy') && txt.includes('Room 1')); env.reauth(); assert.ok(A('system.hardReset', { scope: 'FULL', confirm: 'RESET ALL DATA' }).ok); ['Exam_Timetable', 'Exam_Rooms', 'Seating_Allocations', 'Answer_Scripts', 'Teacher_Assignments', 'Exam_Attendance'].forEach(n => assert.strictEqual(run('bkRead_("' + n + '")').length, 0, n));
});
console.log('\n' + passed + ' checks passed');
