/**
 * ScriptService.gs — answer-script custody tracking and the teacher tracker (stage 21).
 * A script batch (evaluation + class + subject) moves: received -> with a teacher -> returned -> acknowledged. Every step is audited.
 * The Answer_Scripts row holds the CURRENT state; the audit log holds the history.
 */
var SCRIPT_STEPS = ['RECEIVE', 'DISTRIBUTE', 'RETURN', 'ACKNOWLEDGE', 'RESET'];
function scriptState_(r) { if (!r || r.received === '' || r.received === undefined) return 'NOT_RECEIVED'; if (r.ack === 'YES') return 'ACKNOWLEDGED'; if (r.returned !== '' && r.returned !== undefined) return 'RETURNED'; if (r.distributedTo) return 'WITH_TEACHER'; return 'RECEIVED'; }
function scriptClasses_(e, classId) { return dbAll_('Classes').filter(function (c) { return c.academicYearId === e.academicYearId && c.status === STATUS.ACTIVE && (!classId || c.ClassId === classId); }).sort(function (a, b) { return a.sortOrder - b.sortOrder; }); }
function scriptExpected_(e) { var n = {}; dbAll_('Students').forEach(function (s) { if (s.academicYearId === e.academicYearId && s.status === STATUS.ACTIVE) n[s.classId] = (n[s.classId] || 0) + 1; }); return n; }
function scriptRows_(e, classId) {
  var subs = {}; dbAll_('Subjects').forEach(function (s) { subs[s.SubjectId] = s.subjectName; }); var exp = scriptExpected_(e), cur = {}; dbAll_('Answer_Scripts').forEach(function (r) { if (r.evaluationId === e.EvaluationId) cur[r.classId + '|' + r.subjectId] = r; });
  var assigns = dbAll_('Class_Subjects').filter(function (a) { return a.status === STATUS.ACTIVE && subs[a.subjectId]; }), out = [];
  scriptClasses_(e, classId).forEach(function (c) { assigns.filter(function (a) { return a.classId === c.ClassId; }).sort(function (a, b) { return a.sortOrder - b.sortOrder; }).forEach(function (a) {
    var r = cur[c.ClassId + '|' + a.subjectId], st = scriptState_(r), rec = r && r.received !== '' ? Number(r.received) : null, ret = r && r.returned !== '' ? Number(r.returned) : null, w = [];
    if (rec !== null && rec !== (exp[c.ClassId] || 0)) w.push('Received ' + rec + ' of ' + (exp[c.ClassId] || 0) + ' expected.'); if (rec !== null && ret !== null && ret < rec) w.push((rec - ret) + ' script(s) not returned.');
    out.push({ classId: c.ClassId, className: c.className, subjectId: a.subjectId, subject: subs[a.subjectId], expected: exp[c.ClassId] || 0, state: st, received: rec, distributedTo: r ? r.distributedTo : '', returned: ret, date: r ? r.date : '', staff: r ? r.staff : '', warnings: w, rowId: r ? r.ScriptId : '' }); }); });
  return out;
}
function scriptsList_(p) {
  var e = evalLoad_(p.evaluationId), classId = p.classId ? (vId_(p.classId, 'Class'), p.classId) : '', rows = scriptRows_(e, classId), sum = { NOT_RECEIVED: 0, RECEIVED: 0, WITH_TEACHER: 0, RETURNED: 0, ACKNOWLEDGED: 0 }; rows.forEach(function (r) { sum[r.state]++; });
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName }, rows: rows, summary: sum, flagged: rows.filter(function (r) { return r.warnings.length; }).length });
}
function scriptsSave_(p, session) {
  var e = evalLoad_(p.evaluationId); vId_(p.classId, 'Class'); vId_(p.subjectId, 'Subject'); var step = vEnum_(p.step, 'Step', SCRIPT_STEPS), cls = dbFind_('Classes', p.classId); if (!cls || cls.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.');
  if (!dbAll_('Class_Subjects').some(function (a) { return a.classId === cls.ClassId && a.subjectId === p.subjectId && a.status === STATUS.ACTIVE; })) bad_('This subject is not taught in this class.');
  var date = p.date ? vDate_(p.date, 'Date', true) : todayIso_(), expected = scriptExpected_(e)[cls.ClassId] || 0;
  return withLock_(function () {
    var r = dbAll_('Answer_Scripts').filter(function (x) { return x.evaluationId === e.EvaluationId && x.classId === cls.ClassId && x.subjectId === p.subjectId; })[0], st = scriptState_(r), patch, details = { step: step, date: date };
    if (step === 'RECEIVE') { if (st !== 'NOT_RECEIVED' && st !== 'RECEIVED') conflict_('Scripts have already been given out. Reset this batch to start again.'); var n = vInt_(p.count, 'Number of scripts received', 0, 1000); if (n > expected) bad_('More scripts (' + n + ') than active students (' + expected + ').'); patch = { received: n, date: date, staff: session.email, distributedTo: '', returned: '', ack: '' }; details.count = n; }
    else if (step === 'DISTRIBUTE') { if (st === 'NOT_RECEIVED') conflict_('Record the scripts as received first.'); if (st === 'RETURNED' || st === 'ACKNOWLEDGED') conflict_('These scripts have already been returned.'); var t = vStr_(p.teacher, 'Teacher', 80, true); if (/[<>]/.test(t)) bad_('Teacher name cannot contain < or >.'); patch = { distributedTo: t, date: date, staff: session.email }; details.teacher = t;
      var asg = dbAll_('Teacher_Assignments').filter(function (a) { return a.evaluationId === e.EvaluationId && a.classId === cls.ClassId && a.subjectId === p.subjectId; })[0]; if (asg && lc_(asg.teacherName) !== lc_(t)) details.differsFromAssignment = true; }
    else if (step === 'RETURN') { if (st !== 'WITH_TEACHER' && st !== 'RETURNED') conflict_(st === 'ACKNOWLEDGED' ? 'This batch is already acknowledged.' : 'Give the scripts to a teacher first.'); var rt = vInt_(p.count, 'Number of scripts returned', 0, 1000); if (rt > Number(r.received)) bad_('More scripts returned (' + rt + ') than received (' + r.received + ').'); patch = { returned: rt, date: date, staff: session.email, ack: '' }; details.count = rt; }
    else if (step === 'ACKNOWLEDGE') { if (st !== 'RETURNED') conflict_('Record the returned scripts first.'); if (Number(r.returned) !== Number(r.received)) conflict_((Number(r.received) - Number(r.returned)) + ' script(s) are unaccounted for. Find them, or correct the returned count, before acknowledging.'); patch = { ack: 'YES', date: date, staff: session.email }; }
    else { if (st === 'NOT_RECEIVED') conflict_('Nothing to reset.'); var why = vStr_(p.reason, 'Reason', 200, true); if (why.length < 5) bad_('Give a reason of at least 5 characters.'); patch = { received: '', distributedTo: '', returned: '', ack: '', date: date, staff: session.email }; details.reason = why; }
    var id; if (r) { dbUpdate_('Answer_Scripts', r.ScriptId, patch); id = r.ScriptId; } else { id = dbInsert_('Answer_Scripts', Object.assign({ evaluationId: e.EvaluationId, classId: cls.ClassId, subjectId: p.subjectId, received: '', distributedTo: '', returned: '', staff: session.email, date: date, ack: '' }, patch), 'scr').ScriptId; }
    audit_(session.email, 'SCRIPTS_' + step, 'Answer_Scripts', id, details); return ok_({ state: scriptState_(dbFind_('Answer_Scripts', id)) });
  });
}
function scriptsPdf_(p, session) {
  var e = evalLoad_(p.evaluationId), classId = p.classId ? (vId_(p.classId, 'Class'), p.classId) : '', rows = scriptRows_(e, classId); if (!rows.length) bad_('There are no scripts to list.');
  var label = { NOT_RECEIVED: 'Not received', RECEIVED: 'Received', WITH_TEACHER: 'With teacher', RETURNED: 'Returned', ACKNOWLEDGED: 'Acknowledged' };
  var cols = [{ h: 'Class', w: 44, a: 'center' }, { h: 'Subject', w: 130 }, { h: 'Expected', w: 54, a: 'center' }, { h: 'Received', w: 54, a: 'center' }, { h: 'With teacher', w: 130 }, { h: 'Returned', w: 54, a: 'center' }, { h: 'Status', w: 90 }, { h: 'Date', w: 70 }, { h: 'Note', w: 144 }];
  var list = rows.map(function (r) { return [r.className, r.subject, r.expected, r.received === null ? '' : r.received, r.distributedTo, r.returned === null ? '' : r.returned, label[r.state], r.date, r.warnings.join(' ')]; });
  var built = attPdfSpec_(null, 'ANSWER SCRIPT REGISTER', [e.evaluationName + (classId ? '' : '     All classes')], cols, list, ['Scripts must be counted when received and when returned. Any difference is recorded in the Note column.'], ['Prepared by', 'Examination in-charge']);
  return attPdfOut_(session, built, 'Answer_Scripts_' + String(e.evaluationName).replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', 'ANSWER_SCRIPT_PDF', { id: classId || e.EvaluationId, name: classId ? 'class' : 'all' }, list.length);
}

/* ---------- teacher tracker ---------- */
function teachersSave_(p, session) {
  var e = evalLoad_(p.evaluationId); vId_(p.classId, 'Class'); vId_(p.subjectId, 'Subject'); var name = vStr_(p.teacherName, 'Teacher name', 80, true); if (/[<>]/.test(name)) bad_('Teacher name cannot contain < or >.');
  var cls = dbFind_('Classes', p.classId); if (!cls || cls.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.'); if (!dbAll_('Class_Subjects').some(function (a) { return a.classId === cls.ClassId && a.subjectId === p.subjectId && a.status === STATUS.ACTIVE; })) bad_('This subject is not taught in this class.');
  return withLock_(function () {
    var same = dbAll_('Teacher_Assignments').filter(function (a) { return a.evaluationId === e.EvaluationId && a.classId === cls.ClassId && a.subjectId === p.subjectId; })[0];
    if (p.id) { vId_(p.id, 'Assignment'); var cur = dbFind_('Teacher_Assignments', p.id); if (!cur || cur.evaluationId !== e.EvaluationId) notFound_('Assignment not found.'); if (same && same.TeacherAssignmentId !== cur.TeacherAssignmentId) conflict_('That subject already has a teacher in this class.'); dbUpdate_('Teacher_Assignments', cur.TeacherAssignmentId, { teacherName: name, classId: cls.ClassId, subjectId: p.subjectId }); audit_(session.email, 'TEACHER_ASSIGNMENT_UPDATED', 'Teacher_Assignments', cur.TeacherAssignmentId, {}); return ok_({ id: cur.TeacherAssignmentId }); }
    if (same) conflict_('That subject already has a teacher in this class (' + same.teacherName + '). Edit that assignment instead.');
    var row = dbInsert_('Teacher_Assignments', { teacherName: name, classId: cls.ClassId, subjectId: p.subjectId, evaluationId: e.EvaluationId }, 'tas'); audit_(session.email, 'TEACHER_ASSIGNED', 'Teacher_Assignments', row.TeacherAssignmentId, {}); return ok_({ id: row.TeacherAssignmentId });
  });
}
function teachersDelete_(p, session) { vId_(p.id, 'Assignment'); var a = dbFind_('Teacher_Assignments', p.id); if (!a) notFound_('Assignment not found.'); var m = {}; m[a.TeacherAssignmentId] = true; dbDeleteMany_('Teacher_Assignments', m); audit_(session.email, 'TEACHER_ASSIGNMENT_REMOVED', 'Teacher_Assignments', a.TeacherAssignmentId, {}); return ok_({ deleted: true }); }
function teachersCopy_(p, session) {
  var from = evalLoad_(p.fromEvaluationId), to = evalLoad_(p.toEvaluationId); if (from.EvaluationId === to.EvaluationId) bad_('Choose two different evaluations.'); if (from.academicYearId !== to.academicYearId) bad_('Both evaluations must belong to the same academic year.');
  return withLock_(function () { var have = {}; dbAll_('Teacher_Assignments').forEach(function (a) { if (a.evaluationId === to.EvaluationId) have[a.classId + '|' + a.subjectId] = true; });
    var add = dbAll_('Teacher_Assignments').filter(function (a) { return a.evaluationId === from.EvaluationId && !have[a.classId + '|' + a.subjectId]; }).map(function (a) { return { teacherName: a.teacherName, classId: a.classId, subjectId: a.subjectId, evaluationId: to.EvaluationId }; });
    if (add.length) dbInsertMany_('Teacher_Assignments', add, 'tas'); audit_(session.email, 'TEACHER_ASSIGNMENTS_COPIED', 'Evaluations', to.EvaluationId, { copied: add.length }); return ok_({ copied: add.length }); });
}
function teacherData_(e) {
  var idx = marksIndex_(e.EvaluationId), scan = {}, names = {}, cnames = {}, sr = {}; dbAll_('Subjects').forEach(function (s) { names[s.SubjectId] = s.subjectName; }); dbAll_('Classes').forEach(function (c) { cnames[c.ClassId] = c.className; });
  scriptRows_(e, '').forEach(function (r) { sr[r.classId + '|' + r.subjectId] = r.state; }); var dl = deadlineState_(e);
  var scanFor = function (classId) { if (!scan[classId]) { var c = marksCtx_({ evaluationId: e.EvaluationId, classId: classId }, false); scan[classId] = missingScanClass_(c, idx, submissionIndex_(e.EvaluationId, classId)); } return scan[classId]; };
  var asg = dbAll_('Teacher_Assignments').filter(function (a) { return a.evaluationId === e.EvaluationId && cnames[a.classId]; }), by = {}, assigned = {};
  asg.forEach(function (a) { assigned[a.classId + '|' + a.subjectId] = true; var sub = scanFor(a.classId).subjects.filter(function (s) { return s.subjectId === a.subjectId; })[0]; if (!sub) return;
    var pct = sub.expected ? Math.round(1000 * sub.complete / sub.expected) / 10 : null, late = dl.passed && sub.submission !== 'SUBMITTED';
    (by[a.teacherName] = by[a.teacherName] || []).push({ assignmentId: a.TeacherAssignmentId, classId: a.classId, className: cnames[a.classId], subjectId: a.subjectId, subject: names[a.subjectId] || '', expected: sub.expected, complete: sub.complete, completionPct: pct, submission: sub.submission, scripts: sr[a.classId + '|' + a.subjectId] || 'NOT_RECEIVED', overdue: late }); });
  var teachers = Object.keys(by).sort().map(function (n) { var items = by[n], ex = 0, cm = 0, pend = 0, od = 0; items.forEach(function (i) { ex += i.expected; cm += i.complete; if (i.submission !== 'SUBMITTED') pend++; if (i.overdue) od++; }); return { teacher: n, assignments: items, completionPct: ex ? Math.round(1000 * cm / ex) / 10 : null, pendingSubmissions: pend, overdue: od }; });
  var unassigned = []; Object.keys(scan).length; scriptClasses_(e, '').forEach(function (c) { dbAll_('Class_Subjects').forEach(function (a) { if (a.classId === c.ClassId && a.status === STATUS.ACTIVE && names[a.subjectId] && !assigned[c.ClassId + '|' + a.subjectId]) unassigned.push({ classId: c.ClassId, className: c.className, subjectId: a.subjectId, subject: names[a.subjectId] }); }); });
  return { teachers: teachers, unassigned: unassigned, deadline: dl };
}
function teachersList_(p) { var e = evalLoad_(p.evaluationId), d = teacherData_(e); return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName }, teachers: d.teachers, unassigned: d.unassigned, deadline: d.deadline }); }
function teachersPdf_(p, session) {
  var e = evalLoad_(p.evaluationId), d = teacherData_(e), rows = []; d.teachers.forEach(function (t) { t.assignments.forEach(function (a) { rows.push([t.teacher, a.className, a.subject, a.complete + ' / ' + a.expected, a.submission === 'SUBMITTED' ? 'Submitted' : 'Pending', a.overdue ? 'OVERDUE' : '']); }); }); if (!rows.length) bad_('No teachers are assigned yet.');
  var cols = [{ h: 'Teacher', w: 170 }, { h: 'Class', w: 54, a: 'center' }, { h: 'Subject', w: 150 }, { h: 'Marks entered', w: 100, a: 'center' }, { h: 'Submission', w: 100 }, { h: 'Flag', w: 196 }];
  var built = attPdfSpec_(null, 'TEACHER MARKS-ENTRY TRACKER', [e.evaluationName + (d.deadline.date ? '     Deadline: ' + d.deadline.date : '')], cols, rows, ['Marks entered counts students with a complete mark; blanks are never treated as zero.'], ['Prepared by', 'Head of institution']);
  return attPdfOut_(session, built, 'Teacher_Tracker_' + String(e.evaluationName).replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', 'TEACHER_TRACKER_PDF', { id: e.EvaluationId, name: 'tracker' }, rows.length);
}
