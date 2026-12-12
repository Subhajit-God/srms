/** EvaluationService.gs — stage 9: the three evaluations per year, their dates, and full marks per class + subject. */

var EVAL_STATUS = { DRAFT: 'DRAFT', VALIDATED: 'VALIDATED', PUBLISHED: 'PUBLISHED' };
var MAX_FULL_MARKS = 500;

function evalLoad_(id) {
  vId_(id, 'Evaluation');
  var e = dbFind_('Evaluations', id);
  if (!e) notFound_('Evaluation not found.');
  return e;
}
function evalWritable_(id, allowPublished) {
  var e = evalLoad_(id);
  openYearOrThrow_(e.academicYearId);
  if (!allowPublished && e.status === EVAL_STATUS.PUBLISHED && !correctionOpen_(e.EvaluationId)) conflict_('This evaluation is published. It is locked unless a correction is opened (Publish & Deploy).');
  return e;
}

/** Default total full marks for an evaluation (setting evaluationDefaultMarks, default 30/50/70). */
function evalDefaultTotal_(sequence) {
  var arr = settingGet_('evaluationDefaultMarks', DEFAULT_SETTINGS.evaluationDefaultMarks);
  return Number(arr[Number(sequence) - 1]);
}
/** Theory + Practical splits the default total in half (30 -> 15+15, 50 -> 25+25, 70 -> 35+35). */
function evalDefaultSplit_(component, total) {
  if (component === COMPONENT.THEORY) return { t: total, p: 0 };
  if (component === COMPONENT.PRACTICAL) return { t: 0, p: total };
  return { t: Math.ceil(total / 2), p: Math.floor(total / 2) };
}
function evalComponentOk_(component, t, p) {
  if (component === COMPONENT.THEORY) return t >= 1 && p === 0;
  if (component === COMPONENT.PRACTICAL) return p >= 1 && t === 0;
  return t >= 1 && p >= 1;
}

/**
 * Effective full marks for one evaluation + class + subject. Later stages (marks entry, results) must use this
 * so nothing is hardcoded. Returns null when the subject is not assigned to the class.
 */
function evalEffective_(evaluationId, classId, subjectId) {
  var e = dbFind_('Evaluations', evaluationId); if (!e) return null;
  var a = dbAll_('Class_Subjects').filter(function (x) { return x.classId === classId && x.subjectId === subjectId && x.status === STATUS.ACTIVE; })[0];
  if (!a) return null;
  var row = dbAll_('Evaluation_Config').filter(function (c) { return c.evaluationId === evaluationId && c.classId === classId && c.subjectId === subjectId; })[0];
  var t, p, custom = false;
  if (row && evalComponentOk_(a.componentType, Number(row.theoryFullMarks), Number(row.practicalFullMarks))) { t = Number(row.theoryFullMarks); p = Number(row.practicalFullMarks); custom = true; }
  else { var d = evalDefaultSplit_(a.componentType, evalDefaultTotal_(e.sequence)); t = d.t; p = d.p; }
  return { componentType: a.componentType, theory: t, practical: p, total: t + p, custom: custom };
}

/* ---------- read ---------- */
function evaluationsList_(p) {
  var y = yearOrThrow_(p.academicYearId);
  var cfg = dbAll_('Evaluation_Config'), marks = dbAll_('Marks');
  var list = dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId; })
    .sort(function (a, b) { return a.sequence - b.sequence; })
    .map(function (e) {
      return { id: e.EvaluationId, name: e.evaluationName, sequence: Number(e.sequence), status: e.status, examDate: e.examDate, marksDeadline: e.marksDeadline,
        defaultTotal: evalDefaultTotal_(e.sequence), customConfigRows: cfg.filter(function (c) { return c.evaluationId === e.EvaluationId; }).length,
        hasMarks: marks.some(function (m) { return m.evaluationId === e.EvaluationId; }) };
    });
  return ok_({ academicYear: { id: y.AcademicYearId, label: y.label, status: y.status, startDate: y.startDate, endDate: y.endDate }, evaluations: list });
}

function evalConfigGet_(p) {
  var e = evalLoad_(p.evaluationId), y = yearOrThrow_(e.academicYearId);
  var subs = {}; dbAll_('Subjects').forEach(function (s) { subs[s.SubjectId] = s; });
  var asg = dbAll_('Class_Subjects').filter(function (a) { return a.status === STATUS.ACTIVE && subs[a.subjectId]; });
  var cfg = dbAll_('Evaluation_Config').filter(function (c) { return c.evaluationId === e.EvaluationId; });
  var def = evalDefaultTotal_(e.sequence);
  var classes = dbAll_('Classes').filter(function (c) { return c.academicYearId === y.AcademicYearId && c.status === STATUS.ACTIVE; })
    .sort(function (a, b) { return a.sortOrder - b.sortOrder; }).map(function (c) {
      var total = 0, rows = asg.filter(function (a) { return a.classId === c.ClassId; }).sort(function (a, b) { return a.sortOrder - b.sortOrder; }).map(function (a) {
        var stored = cfg.filter(function (x) { return x.classId === c.ClassId && x.subjectId === a.subjectId; })[0], d = evalDefaultSplit_(a.componentType, def);
        var valid = stored && evalComponentOk_(a.componentType, Number(stored.theoryFullMarks), Number(stored.practicalFullMarks));
        var t = valid ? Number(stored.theoryFullMarks) : d.t, pr = valid ? Number(stored.practicalFullMarks) : d.p;
        total += t + pr;
        return { subjectId: a.subjectId, name: subs[a.subjectId].subjectName, componentType: a.componentType, theory: t, practical: pr, total: t + pr,
          isDefault: !valid, needsReview: !!stored && !valid, defaultTheory: d.t, defaultPractical: d.p };
      });
      return { id: c.ClassId, name: c.className, totalFullMarks: total, subjects: rows };
    });
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName, sequence: Number(e.sequence), status: e.status, defaultTotal: def, locked: (e.status === EVAL_STATUS.PUBLISHED && !correctionOpen_(e.EvaluationId)) || y.status !== 'OPEN' }, classes: classes });
}

/* ---------- write ---------- */
function evaluationsUpdate_(p, session) {
  var e = evalWritable_(p.evaluationId, true), y = yearOrThrow_(e.academicYearId);
  var exam = vDate_(p.examDate, 'Exam date', false), deadline = vDate_(p.marksDeadline, 'Marks deadline', false);
  if (exam && (exam < y.startDate || exam > y.endDate)) bad_('Exam date must fall inside the academic year (' + y.startDate + ' to ' + y.endDate + ').');
  if (deadline && (deadline < y.startDate || deadline > y.endDate)) bad_('Marks deadline must fall inside the academic year.');
  if (exam && deadline && deadline < exam) bad_('Marks deadline cannot be before the exam date.');
  return withLock_(function () {
    dbUpdate_('Evaluations', e.EvaluationId, { examDate: exam, marksDeadline: deadline, updatedAt: nowIso_() });
    audit_(session.email, 'EVALUATION_DATES_SET', 'Evaluations', e.EvaluationId, { examDate: exam, marksDeadline: deadline });
    return ok_({ examDate: exam, marksDeadline: deadline });
  });
}

/** Highest marks already entered for these students/subject, so full marks can never drop below real data. */
function evalMarksConflict_(e, classId, subjectId, t, pr) {
  var ids = {}; dbAll_('Students').forEach(function (s) { if (s.academicYearId === e.academicYearId && s.classId === classId) ids[lc_(s.StudentId)] = true; });
  var n = 0;
  dbAll_('Marks').forEach(function (m) {
    if (m.evaluationId !== e.EvaluationId || m.subjectId !== subjectId || !ids[lc_(m.studentId)]) return;
    if ((m.theoryMarks !== '' && Number(m.theoryMarks) > t) || (m.practicalMarks !== '' && Number(m.practicalMarks) > pr)) n++;
  });
  return n;
}

function evalConfigSave_(p, session) {
  var e = evalWritable_(p.evaluationId, false);
  vId_(p.classId, 'Class');
  var cls = dbFind_('Classes', p.classId);
  if (!cls || cls.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.');
  if (!Array.isArray(p.items) || !p.items.length || p.items.length > 40) bad_('Provide between 1 and 40 subjects.');
  return withLock_(function () {
    var subs = {}; dbAll_('Subjects').forEach(function (s) { subs[s.SubjectId] = s.subjectName; });
    var asg = {}; dbAll_('Class_Subjects').forEach(function (a) { if (a.classId === cls.ClassId && a.status === STATUS.ACTIVE) asg[a.subjectId] = a; });
    var seen = {}, clean = [], errors = [];
    p.items.forEach(function (it) {
      it = it || {};
      var a = asg[it.subjectId];
      if (!a) { errors.push('A subject is not assigned to this class.'); return; }
      var name = subs[a.subjectId];
      if (seen[a.subjectId]) { errors.push(name + ' is listed twice.'); return; }
      seen[a.subjectId] = true;
      try {
        var t = vInt_(it.theoryFullMarks, name + ' theory marks', 0, MAX_FULL_MARKS), pr = vInt_(it.practicalFullMarks, name + ' practical marks', 0, MAX_FULL_MARKS);
        if (!evalComponentOk_(a.componentType, t, pr)) {
          bad_(name + ' is ' + (a.componentType === COMPONENT.THEORY ? 'Theory only: theory marks must be at least 1 and practical 0.' :
            a.componentType === COMPONENT.PRACTICAL ? 'Practical only: practical marks must be at least 1 and theory 0.' : 'Theory + Practical: both must be at least 1.'));
        }
        var over = evalMarksConflict_(e, cls.ClassId, a.subjectId, t, pr);
        if (over) bad_(name + ': ' + over + ' student(s) already have marks above these full marks. Correct those marks first.');
        clean.push({ subjectId: a.subjectId, t: t, p: pr, name: name });
      } catch (x) { errors.push(String(x.message).replace(/^VALIDATION:/, '')); }
    });
    if (errors.length) bad_(errors.join(' '));                                  // all-or-nothing
    var existing = dbAll_('Evaluation_Config').filter(function (c) { return c.evaluationId === e.EvaluationId && c.classId === cls.ClassId; });
    var byS = {}; existing.forEach(function (c) { byS[c.subjectId] = c; });
    var inserts = [];
    clean.forEach(function (c) {
      if (byS[c.subjectId]) dbUpdate_('Evaluation_Config', byS[c.subjectId].ConfigId, { theoryFullMarks: c.t, practicalFullMarks: c.p, updatedAt: nowIso_() });
      else inserts.push({ evaluationId: e.EvaluationId, classId: cls.ClassId, subjectId: c.subjectId, theoryFullMarks: c.t, practicalFullMarks: c.p, updatedAt: nowIso_() });
    });
    dbInsertMany_('Evaluation_Config', inserts, 'cfg');
    audit_(session.email, 'EVALUATION_CONFIG_SAVED', 'Evaluations', e.EvaluationId, { classId: cls.ClassId, subjects: clean.map(function (c) { return { s: c.name, t: c.t, p: c.p }; }) });
    return ok_({ saved: clean.length });
  });
}

/** Remove stored overrides for a class so the evaluation's defaults apply again. */
function evalConfigReset_(p, session) {
  var e = evalWritable_(p.evaluationId, false);
  vId_(p.classId, 'Class');
  var cls = dbFind_('Classes', p.classId);
  if (!cls || cls.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.');
  return withLock_(function () {
    var ids = {}, rows = dbAll_('Evaluation_Config').filter(function (c) { return c.evaluationId === e.EvaluationId && c.classId === cls.ClassId; });
    var asg = dbAll_('Class_Subjects').filter(function (a) { return a.classId === cls.ClassId && a.status === STATUS.ACTIVE; });
    var def = evalDefaultTotal_(e.sequence);
    rows.forEach(function (c) {
      var a = asg.filter(function (x) { return x.subjectId === c.subjectId; })[0], d = a ? evalDefaultSplit_(a.componentType, def) : { t: 0, p: 0 };
      var over = a ? evalMarksConflict_(e, cls.ClassId, c.subjectId, d.t, d.p) : 0;
      if (over) conflict_('Cannot reset: ' + over + ' student(s) already have marks above the default full marks for a subject.');
      ids[c.ConfigId] = true;
    });
    var n = dbDeleteMany_('Evaluation_Config', ids);
    audit_(session.email, 'EVALUATION_CONFIG_RESET', 'Evaluations', e.EvaluationId, { classId: cls.ClassId, removed: n });
    return ok_({ removed: n });
  });
}

/** Copy one class's configuration to other classes of the same evaluation where subject + component match. */
function evalConfigCopy_(p, session) {
  var e = evalWritable_(p.evaluationId, false);
  vId_(p.fromClassId, 'Source class'); vId_(p.toClassId, 'Target class');
  if (p.fromClassId === p.toClassId) bad_('Choose two different classes.');
  var cl = function (id) { var c = dbFind_('Classes', id); if (!c || c.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.'); return c; };
  var from = cl(p.fromClassId), to = cl(p.toClassId);
  var src = evalConfigGet_({ evaluationId: e.EvaluationId }).data.classes;
  var f = src.filter(function (c) { return c.id === from.ClassId; })[0], t = src.filter(function (c) { return c.id === to.ClassId; })[0];
  var items = [];
  t.subjects.forEach(function (ts) {
    var fs = f.subjects.filter(function (x) { return x.subjectId === ts.subjectId && x.componentType === ts.componentType; })[0];
    if (fs) items.push({ subjectId: ts.subjectId, theoryFullMarks: fs.theory, practicalFullMarks: fs.practical });
  });
  if (!items.length) bad_('No subjects with the same component type are shared by these classes.');
  var r = evalConfigSave_({ evaluationId: e.EvaluationId, classId: to.ClassId, items: items }, session);
  return r;
}
