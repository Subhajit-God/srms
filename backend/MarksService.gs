/** MarksService.gs — stage 10: class-wise digital marks entry. Blank = not entered (never silently zero). */

var MARK_STATE = { DRAFT: 'DRAFT', SUBMITTED: 'SUBMITTED' };
var MAX_CELLS_PER_SAVE = 3000;

function marksCtx_(p, forWrite) {
  var e = forWrite ? evalWritable_(p.evaluationId, false) : evalLoad_(p.evaluationId);
  vId_(p.classId, 'Class');
  var cls = dbFind_('Classes', p.classId);
  if (!cls || cls.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.');
  var subs = {}; dbAll_('Subjects').forEach(function (s) { subs[s.SubjectId] = s.subjectName; });
  var columns = dbAll_('Class_Subjects').filter(function (a) { return a.classId === cls.ClassId && a.status === STATUS.ACTIVE && subs[a.subjectId]; })
    .sort(function (a, b) { return a.sortOrder - b.sortOrder; }).map(function (a) {
      var f = evalEffective_(e.EvaluationId, cls.ClassId, a.subjectId);
      return { subjectId: a.subjectId, name: subs[a.subjectId], componentType: a.componentType, fullTheory: f.theory, fullPractical: f.practical };
    });
  var secs = {}; dbAll_('Sections').forEach(function (s) { if (s.classId === cls.ClassId) secs[s.SectionId] = s.sectionName; });
  var students = dbAll_('Students').filter(function (s) { return s.academicYearId === e.academicYearId && s.classId === cls.ClassId && s.status === STATUS.ACTIVE; })
    .sort(function (a, b) { var x = String(secs[a.sectionId]).localeCompare(String(secs[b.sectionId])); return x || (Number(a.rollNo) - Number(b.rollNo)); });
  return { e: e, cls: cls, columns: columns, secs: secs, students: students };
}

function markKey_(studentId, subjectId) { return lc_(studentId) + '|' + subjectId; }
function marksIndex_(evaluationId) {
  var idx = {}; dbAll_('Marks').forEach(function (m) { if (m.evaluationId === evaluationId) idx[markKey_(m.studentId, m.subjectId)] = m; });
  return idx;
}
function parseMark_(v, full) {
  if (v === '' || v === null || v === undefined) return '';
  var n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^\s*\d{1,3}(\.\d{1,2})?\s*$/.test(v)) n = Number(v);
  else throw new Error('must be a number (for example 27 or 27.5)');
  if (!isFinite(n) || n < 0) throw new Error('cannot be negative');
  if (Math.round(n * 100) / 100 !== n) throw new Error('can have at most 2 decimal places');
  if (n > full) throw new Error('cannot be more than the full marks (' + full + ')');
  return n;
}
function submissionIndex_(evaluationId, classId) {
  var idx = {}; dbAll_('Marks_Submission_Status').forEach(function (s) { if (s.evaluationId === evaluationId && s.classId === classId) idx[s.subjectId] = s; });
  return idx;
}
function cellComplete_(col, m) {
  if (!m) return false;
  var needT = col.componentType !== COMPONENT.PRACTICAL, needP = col.componentType !== COMPONENT.THEORY;
  return (!needT || m.theoryMarks !== '') && (!needP || m.practicalMarks !== '');
}

function marksMatrix_(p) {
  var c = marksCtx_(p, false), idx = marksIndex_(c.e.EvaluationId), sub = submissionIndex_(c.e.EvaluationId, c.cls.ClassId), sectionId = '';
  if (p.sectionId) { vId_(p.sectionId, 'Section'); if (!c.secs[p.sectionId]) bad_('Section is not valid for this class.'); sectionId = p.sectionId; }
  var rows = c.students.filter(function (s) { return !sectionId || s.sectionId === sectionId; }).map(function (s) {
    var cells = {};
    c.columns.forEach(function (col) { var m = idx[markKey_(s.StudentId, col.subjectId)]; if (m) cells[col.subjectId] = { t: m.theoryMarks, p: m.practicalMarks, state: m.state, v: m.updatedAt }; });
    return { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionId: s.sectionId, sectionName: c.secs[s.sectionId], cells: cells };
  });
  var summary = c.columns.map(function (col) {
    var done = 0; c.students.forEach(function (s) { if (cellComplete_(col, idx[markKey_(s.StudentId, col.subjectId)])) done++; });
    var st = sub[col.subjectId];
    return { subjectId: col.subjectId, completed: done, total: c.students.length, status: st ? st.status : MARK_STATE.DRAFT, submittedAt: st ? st.submittedAt : '' };
  });
  return ok_({ evaluation: { id: c.e.EvaluationId, name: c.e.evaluationName, status: c.e.status, marksDeadline: c.e.marksDeadline },
    class: { id: c.cls.ClassId, name: c.cls.className, sections: Object.keys(c.secs).map(function (k) { return { id: k, name: c.secs[k] }; }) },
    columns: c.columns, students: rows, summary: summary, classStudentCount: c.students.length,
    locked: (c.e.status === EVAL_STATUS.PUBLISHED && !correctionOpen_(c.e.EvaluationId)) || yearOrThrow_(c.e.academicYearId).status !== 'OPEN' });
}

/** Validate saved marks for the whole class (all sections): out-of-range values and missing components. */
function marksValidate_(p) {
  var c = marksCtx_(p, false), idx = marksIndex_(c.e.EvaluationId), problems = [], missing = 0, invalid = 0;
  c.students.forEach(function (s) {
    c.columns.forEach(function (col) {
      var m = idx[markKey_(s.StudentId, col.subjectId)];
      if (m && ((m.theoryMarks !== '' && Number(m.theoryMarks) > col.fullTheory) || (m.practicalMarks !== '' && Number(m.practicalMarks) > col.fullPractical))) {
        invalid++; if (problems.length < 100) problems.push({ studentId: s.StudentId, subjectId: col.subjectId, message: 'Marks are above the configured full marks.' });
      }
      if (!cellComplete_(col, m)) { missing++; if (problems.length < 100) problems.push({ studentId: s.StudentId, subjectId: col.subjectId, message: 'Marks not entered.' }); }
    });
  });
  return ok_({ complete: !missing && !invalid, missing: missing, invalid: invalid, problems: problems, students: c.students.length });
}

function marksSave_(p, session) {
  var c = marksCtx_(p, true);
  if (!Array.isArray(p.cells) || !p.cells.length) bad_('There is nothing to save.');
  if (p.cells.length > MAX_CELLS_PER_SAVE) bad_('Too many cells in one save (max ' + MAX_CELLS_PER_SAVE + ').');
  return withLock_(function () {
    var colBy = {}; c.columns.forEach(function (x) { colBy[x.subjectId] = x; });
    var stuBy = {}; c.students.forEach(function (s) { stuBy[lc_(s.StudentId)] = s; });
    var idx = marksIndex_(c.e.EvaluationId), sub = submissionIndex_(c.e.EvaluationId, c.cls.ClassId), seen = {}, errors = [], work = [];
    var who = function (s, col) { return s.fullName + ' (roll ' + s.rollNo + '), ' + col.name; };
    p.cells.forEach(function (it) {
      it = it || {};
      var s = stuBy[lc_(String(it.studentId))], col = colBy[it.subjectId];
      if (!s || !col) { errors.push({ studentId: it.studentId, subjectId: it.subjectId, message: 'Student or subject does not belong to this class and evaluation.' }); return; }
      var k = markKey_(s.StudentId, col.subjectId), err = function (m) { errors.push({ studentId: s.StudentId, subjectId: col.subjectId, message: who(s, col) + ': ' + m }); };
      if (seen[k]) { err('appears twice in this save.'); return; } seen[k] = true;
      var blank = function (x) { return x === '' || x === null || x === undefined; };
      if (col.componentType === COMPONENT.PRACTICAL && !blank(it.theory)) { err('is practical only; theory marks must be blank.'); return; }
      if (col.componentType === COMPONENT.THEORY && !blank(it.practical)) { err('is theory only; practical marks must be blank.'); return; }
      var t, pr;
      try { t = parseMark_(it.theory, col.fullTheory); } catch (x) { err('theory marks ' + x.message + '.'); return; }
      try { pr = parseMark_(it.practical, col.fullPractical); } catch (x) { err('practical marks ' + x.message + '.'); return; }
      var cur = idx[k];
      if (sub[col.subjectId] && sub[col.subjectId].status === MARK_STATE.SUBMITTED) { err('is submitted and locked. Reopen the subject to change it.'); return; }
      if (cur && String(cur.updatedAt) !== String(it.baseVersion || '')) { err('was changed by someone else since you loaded it. Reload and try again.'); return; }
      if (!cur && it.baseVersion) { err('no longer exists. Reload and try again.'); return; }
      if (!cur && t === '' && pr === '') return;                        // nothing to store
      if (cur && String(cur.theoryMarks) === String(t) && String(cur.practicalMarks) === String(pr)) return;   // unchanged
      work.push({ s: s, col: col, t: t, p: pr, cur: cur });
    });
    if (errors.length) { var r = fail_('MARKS_INVALID', errors.length + ' cell(s) were rejected and nothing was saved. ' + errors.slice(0, 5).map(function (e) { return e.message; }).join(' ')); r.error.details = errors.slice(0, 200); return r; }
    var res = marksWrite_(c, work, session, 'MARKS_SAVED', {});
    return res.error ? res.error : ok_({ created: res.created, changed: res.changed, savedAt: res.savedAt });
  });
}

/**
 * Apply validated work items [{s, col, t, p, cur}] — inserts, updates, history, audit. If any write fails, every change
 * made so far is undone so a failed save/import never leaves part of the data behind.
 */
function marksWrite_(c, work, session, auditAction, extra) {
  var now = nowIso_(), inserts = [], patches = {}, hist = [], undo = {};
  work.forEach(function (w) {
    if (w.cur) {
      patches[w.cur.MarkId] = { theoryMarks: w.t, practicalMarks: w.p, updatedAt: now, updatedBy: session.email };
      undo[w.cur.MarkId] = { theoryMarks: w.cur.theoryMarks, practicalMarks: w.cur.practicalMarks, updatedAt: w.cur.updatedAt, updatedBy: w.cur.updatedBy };
      hist.push({ HistoryId: newId_('mhs'), markId: w.cur.MarkId, oldTheory: w.cur.theoryMarks, oldPractical: w.cur.practicalMarks, newTheory: w.t, newPractical: w.p, actor: session.email, timestamp: now });
    } else {
      inserts.push({ MarkId: newId_('mrk'), studentId: w.s.StudentId, evaluationId: c.e.EvaluationId, subjectId: w.col.subjectId, theoryMarks: w.t, practicalMarks: w.p, state: MARK_STATE.DRAFT, updatedAt: now, updatedBy: session.email });
    }
  });
  try {
    for (var i = 0; i < inserts.length; i += 500) dbInsertMany_('Marks', inserts.slice(i, i + 500), 'mrk');
    dbUpdateMany_('Marks', patches);
    for (var j = 0; j < hist.length; j += 500) dbInsertMany_('Marks_History', hist.slice(j, j + 500), 'mhs');
  } catch (e) {
    var im = {}, hm = {}; inserts.forEach(function (x) { im[x.MarkId] = true; }); hist.forEach(function (x) { hm[x.HistoryId] = true; });
    var rolled = true;
    try { dbDeleteMany_('Marks', im); dbUpdateMany_('Marks', undo); dbDeleteMany_('Marks_History', hm); } catch (e2) { rolled = false; }
    audit_(session.email, rolled ? 'MARKS_WRITE_ROLLED_BACK' : 'MARKS_WRITE_PARTIAL', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, action: auditAction });
    return { error: fail_('WRITE_FAILED', rolled ? 'The marks could not be saved and every change was undone. Nothing was changed. Please try again.' : 'The save failed part-way and could not be undone. Reload and check the marks; see the Audit Log.') };
  }
  var d = { classId: c.cls.ClassId, created: inserts.length, changed: hist.length }; Object.keys(extra || {}).forEach(function (k) { d[k] = extra[k]; });
  audit_(session.email, auditAction, 'Evaluations', c.e.EvaluationId, d);
  return { created: inserts.length, changed: hist.length, savedAt: now };
}

/** Mark subjects submitted. Every active student in the class (all sections) must have every applicable component entered. */
function marksSubmit_(p, session) {
  var c = marksCtx_(p, true);
  if (!Array.isArray(p.subjectIds) || !p.subjectIds.length || p.subjectIds.length > 40) bad_('Choose the subjects to submit.');
  return withLock_(function () {
    var idx = marksIndex_(c.e.EvaluationId), sub = submissionIndex_(c.e.EvaluationId, c.cls.ClassId), chosen = [], problems = [];
    p.subjectIds.forEach(function (sid) {
      var col = c.columns.filter(function (x) { return x.subjectId === sid; })[0];
      if (!col) bad_('A subject is not assigned to this class.');
      if (chosen.indexOf(col) < 0) chosen.push(col);
    });
    chosen.forEach(function (col) {
      var miss = c.students.filter(function (s) { return !cellComplete_(col, idx[markKey_(s.StudentId, col.subjectId)]); });
      if (miss.length) problems.push(col.name + ': ' + miss.length + ' student(s) have missing marks');
    });
    if (!c.students.length) bad_('This class has no active students.');
    if (problems.length) bad_('Cannot submit yet. ' + problems.join('; ') + '.');
    var now = nowIso_(), patches = {};
    chosen.forEach(function (col) {
      c.students.forEach(function (s) { var m = idx[markKey_(s.StudentId, col.subjectId)]; patches[m.MarkId] = { state: MARK_STATE.SUBMITTED }; });
      var st = sub[col.subjectId];
      if (st) dbUpdate_('Marks_Submission_Status', st.StatusId, { status: MARK_STATE.SUBMITTED, submittedAt: now, deadline: c.e.marksDeadline, reviewed: 'false' });
      else dbInsert_('Marks_Submission_Status', { evaluationId: c.e.EvaluationId, classId: c.cls.ClassId, subjectId: col.subjectId, teacherName: '', deadline: c.e.marksDeadline,
        status: MARK_STATE.SUBMITTED, submittedAt: now, reviewed: 'false', note: '' }, 'sub');
    });
    dbUpdateMany_('Marks', patches);
    audit_(session.email, 'MARKS_SUBMITTED', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, subjects: chosen.map(function (x) { return x.name; }) });
    return ok_({ submitted: chosen.length, submittedAt: now });     // submitting never publishes anything
  });
}

function marksReopen_(p, session) {
  var c = marksCtx_(p, true);
  vId_(p.subjectId, 'Subject');
  var reason = vStr_(p.reason, 'Reason', 200, true);
  return withLock_(function () {
    var st = submissionIndex_(c.e.EvaluationId, c.cls.ClassId)[p.subjectId];
    if (!st || st.status !== MARK_STATE.SUBMITTED) conflict_('This subject is not submitted.');
    var patches = {}, ids = {}; c.students.forEach(function (s) { ids[lc_(s.StudentId)] = true; });
    dbAll_('Marks').forEach(function (m) { if (m.evaluationId === c.e.EvaluationId && m.subjectId === p.subjectId && ids[lc_(m.studentId)]) patches[m.MarkId] = { state: MARK_STATE.DRAFT }; });
    dbUpdateMany_('Marks', patches);
    dbUpdate_('Marks_Submission_Status', st.StatusId, { status: MARK_STATE.DRAFT, note: reason });
    audit_(session.email, 'MARKS_REOPENED', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, subjectId: p.subjectId, reason: reason });
    return ok_({ reopened: true });
  });
}

function marksHistory_(p) {
  var e = evalLoad_(p.evaluationId); vId_(p.subjectId, 'Subject'); var sid = vStr_(p.studentId, 'Student ID', 30, true);
  var m = marksIndex_(e.EvaluationId)[markKey_(sid, p.subjectId)];
  if (!m) return ok_({ history: [] });
  var h = dbAll_('Marks_History').filter(function (x) { return x.markId === m.MarkId; }).sort(function (a, b) { return a.timestamp < b.timestamp ? 1 : -1; });
  return ok_({ history: h.map(function (x) { return { oldTheory: x.oldTheory, oldPractical: x.oldPractical, newTheory: x.newTheory, newPractical: x.newPractical, actor: x.actor, timestamp: x.timestamp }; }) });
}
