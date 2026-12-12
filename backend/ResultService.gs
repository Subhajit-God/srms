/**
 * ResultService.gs — stage 13: result calculation and grading (DRAFT results only).
 * Missing marks are never treated as zero: a student with any missing required component is INCOMPLETE and gets no
 * total, percentage or grade. Published snapshots (Published_Results) are a separate, later stage.
 */

var RESULT_STATUS = { INCOMPLETE: 'INCOMPLETE', COMPLETE: 'COMPLETE', PASS: 'PASS', FAIL: 'FAIL' };

/** Percentage truncated (not rounded) to 2 decimals using integer arithmetic, so 89.999 never displays/grades as 90. */
function pctOf_(obtained, full) {
  if (!(full > 0)) return null;
  var o = Math.round(obtained * 100), f = Math.round(full * 100);
  return Math.floor(o * 10000 / f) / 100;
}
function r2_(n) { return Math.round(n * 100) / 100; }

function validateResultRules_(v) {
  v = v || {};
  var one = function (x, label) { if (x === null || x === undefined || x === '') return null; return vInt_(x, label, 1, 100); };
  return { passMarkPercent: one(v.passMarkPercent, 'Overall pass percentage'), subjectPassPercent: one(v.subjectPassPercent, 'Subject pass percentage') };
}

/**
 * Pure calculation for one student. cols: [{subjectId,name,componentType,fullTheory,fullPractical}],
 * marks: {subjectId: {theoryMarks, practicalMarks}}.
 */
function calcResult_(cols, marks, bands, rules) {
  var subjects = [], total = 0, fullAll = 0, enteredTotal = 0, enteredFull = 0, missing = [], failReasons = [];
  cols.forEach(function (col) {
    var m = marks[col.subjectId] || { theoryMarks: '', practicalMarks: '' };
    var needT = col.componentType !== COMPONENT.PRACTICAL, needP = col.componentType !== COMPONENT.THEORY;
    var t = needT && m.theoryMarks !== '' ? Number(m.theoryMarks) : null, p = needP && m.practicalMarks !== '' ? Number(m.practicalMarks) : null;
    var miss = []; if (needT && t === null) miss.push('Theory'); if (needP && p === null) miss.push('Practical');
    var full = (needT ? col.fullTheory : 0) + (needP ? col.fullPractical : 0), got = (t || 0) + (p || 0);
    enteredTotal += got; enteredFull += (t !== null ? col.fullTheory : 0) + (p !== null ? col.fullPractical : 0);
    var s = { subjectId: col.subjectId, name: col.name, componentType: col.componentType, theory: t, practical: p, fullTheory: needT ? col.fullTheory : null, fullPractical: needP ? col.fullPractical : null,
      full: full, obtained: miss.length ? null : got, percentage: null, grade: null, missing: miss };
    if (miss.length) missing.push({ subject: col.name, components: miss });
    else {
      s.percentage = pctOf_(got, full); s.grade = s.percentage === null ? null : gradeFor_(s.percentage, bands);
      total += got; fullAll += full;
      if (rules.subjectPassPercent !== null && s.percentage !== null && s.percentage < rules.subjectPassPercent) failReasons.push(col.name + ' below ' + rules.subjectPassPercent + '%');
    }
    subjects.push(s);
  });
  var out = { subjects: subjects, missing: missing, enteredTotal: r2_(enteredTotal), enteredFull: enteredFull };
  if (!cols.length) { out.status = RESULT_STATUS.INCOMPLETE; out.note = 'No subjects are assigned to this class.'; out.total = null; out.fullMarks = null; out.percentage = null; out.grade = null; return out; }
  if (missing.length) { out.status = RESULT_STATUS.INCOMPLETE; out.total = null; out.fullMarks = null; out.percentage = null; out.grade = null; return out; }
  out.total = r2_(total); out.fullMarks = r2_(fullAll); out.percentage = pctOf_(total, fullAll); out.grade = gradeFor_(out.percentage, bands);
  if (rules.passMarkPercent !== null && out.percentage < rules.passMarkPercent) failReasons.push('Overall below ' + rules.passMarkPercent + '%');
  out.failReasons = failReasons;
  out.status = (rules.passMarkPercent === null && rules.subjectPassPercent === null) ? RESULT_STATUS.COMPLETE : (failReasons.length ? RESULT_STATUS.FAIL : RESULT_STATUS.PASS);
  return out;
}

function resultInputsHash_(cols, marks, bands, rules) {
  return sha256Hex_(JSON.stringify([cols.map(function (c) { var m = marks[c.subjectId] || {}; return [c.subjectId, c.componentType, c.fullTheory, c.fullPractical, m.theoryMarks === undefined ? '' : m.theoryMarks, m.practicalMarks === undefined ? '' : m.practicalMarks]; }), bands, rules])).substring(0, 20);
}

function resultsCompute_(c, sectionId) {
  var bands = settingGet_('gradeBands', DEFAULT_GRADE_BANDS), rules = settingGet_('resultRules', DEFAULT_SETTINGS.resultRules), idx = marksIndex_(c.e.EvaluationId);
  var saved = {}; dbAll_('Results').forEach(function (r) { if (r.evaluationId === c.e.EvaluationId) saved[lc_(r.studentId)] = r; });
  return c.students.filter(function (s) { return !sectionId || s.sectionId === sectionId; }).map(function (s) {
    var marks = {}; c.columns.forEach(function (col) { var m = idx[markKey_(s.StudentId, col.subjectId)]; if (m) marks[col.subjectId] = m; });
    var res = calcResult_(c.columns, marks, bands, rules), hash = resultInputsHash_(c.columns, marks, bands, rules), sv = saved[lc_(s.StudentId)], svHash = '';
    if (sv) { try { svHash = JSON.parse(sv.detailJson).hash || ''; } catch (e) { svHash = ''; } }
    return { student: s, res: res, hash: hash, saved: sv || null, upToDate: !!sv && svHash === hash };
  });
}

function resultsList_(p) {
  var c = marksCtx_(p, false), sectionId = '';
  if (p.sectionId) { vId_(p.sectionId, 'Section'); if (!c.secs[p.sectionId]) bad_('Section is not valid for this class.'); sectionId = p.sectionId; }
  var rows = resultsCompute_(c, sectionId), cnt = { total: rows.length, incomplete: 0, complete: 0, pass: 0, fail: 0, saved: 0, upToDate: 0 }, sum = 0, n = 0;
  var out = rows.map(function (x) {
    var r = x.res; cnt[r.status.toLowerCase()]++; if (x.saved) cnt.saved++; if (x.upToDate) cnt.upToDate++; if (r.percentage !== null) { sum += r.percentage; n++; }
    return { studentId: x.student.StudentId, fullName: x.student.fullName, rollNo: x.student.rollNo, sectionName: c.secs[x.student.sectionId], status: r.status, total: r.total, fullMarks: r.fullMarks, percentage: r.percentage, grade: r.grade,
      missing: r.missing, failReasons: r.failReasons || [], subjects: r.subjects.map(function (s) { return { subjectId: s.subjectId, obtained: s.obtained, full: s.full, percentage: s.percentage, grade: s.grade, theory: s.theory, practical: s.practical }; }),
      saved: !!x.saved, savedAt: x.saved ? x.saved.calculatedAt : '', upToDate: x.upToDate };
  });
  return ok_({ evaluation: { id: c.e.EvaluationId, name: c.e.evaluationName, status: c.e.status }, class: { id: c.cls.ClassId, name: c.cls.className },
    columns: c.columns.map(function (x) { return { subjectId: x.subjectId, name: x.name, componentType: x.componentType, full: (x.componentType !== COMPONENT.PRACTICAL ? x.fullTheory : 0) + (x.componentType !== COMPONENT.THEORY ? x.fullPractical : 0) }; }),
    rules: settingGet_('resultRules', DEFAULT_SETTINGS.resultRules), counts: cnt, averagePercentage: n ? Math.floor(sum / n * 100) / 100 : null, rows: out });
}

/** Save DRAFT results for every active student in the class (all sections). Never touches marks or published data. */
function resultsCalculate_(p, session) {
  var e = evalLoad_(p.evaluationId); openYearOrThrow_(e.academicYearId);
  return withLock_(function () {
    var c = marksCtx_(p, false);
    var rows = resultsCompute_(c, ''), now = nowIso_(), inserts = [], patches = {};
    if (!rows.length) bad_('This class has no active students.');
    rows.forEach(function (x) {
      var r = x.res, detail = JSON.stringify({ hash: x.hash, subjects: r.subjects, missing: r.missing, failReasons: r.failReasons || [], enteredTotal: r.enteredTotal, enteredFull: r.enteredFull });
      var f = { total: r.total === null ? '' : r.total, fullMarks: r.fullMarks === null ? '' : r.fullMarks, percentage: r.percentage === null ? '' : r.percentage, grade: r.grade === null ? '' : r.grade, status: r.status, detailJson: detail, calculatedAt: now };
      if (x.saved) patches[x.saved.ResultId] = f; else inserts.push(Object.assign({ studentId: x.student.StudentId, evaluationId: c.e.EvaluationId }, f));
    });
    dbInsertMany_('Results', inserts, 'res'); dbUpdateMany_('Results', patches);
    var cnt = { incomplete: 0, complete: 0, pass: 0, fail: 0 }; rows.forEach(function (x) { cnt[x.res.status.toLowerCase()]++; });
    audit_(session.email, 'RESULTS_CALCULATED', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, students: rows.length, incomplete: cnt.incomplete });
    return ok_({ calculated: rows.length, counts: cnt, calculatedAt: now, note: 'Draft results only. Nothing is published.' });
  });
}

/** Full breakdown for one student (used by the detail view). */
function resultsStudent_(p) {
  var c = marksCtx_(p, false), sid = vStr_(p.studentId, 'Student ID', 30, true);
  var x = resultsCompute_(c, '').filter(function (r) { return lc_(r.student.StudentId) === lc_(sid); })[0];
  if (!x) notFound_('Student not found in this class.');
  return ok_({ studentId: x.student.StudentId, fullName: x.student.fullName, rollNo: x.student.rollNo, result: x.res, upToDate: x.upToDate });
}
