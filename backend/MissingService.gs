/**
 * MissingService.gs — stage 16: missing-marks monitor and result health check. Everything here is READ-ONLY except
 * missing.review (a review flag / follow-up note on a class-subject). A subject not assigned to a class is never "missing".
 */
var MISSING_CAP = 3000;

function missingEval_(p) { var e = evalLoad_(p.evaluationId); return e; }
function missingClasses_(e) {
  return dbAll_('Classes').filter(function (c) { return c.academicYearId === e.academicYearId && c.status === STATUS.ACTIVE; }).sort(function (a, b) { return a.sortOrder - b.sortOrder; });
}
function todayIsoMissing_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function deadlineState_(e) { return { date: e.marksDeadline || '', passed: !!e.marksDeadline && e.marksDeadline < todayIsoMissing_() }; }

/** Scan one class: per-subject counts and the list of affected records. idx = marksIndex_ of the evaluation. */
function missingScanClass_(c, idx, sub) {
  var subjects = c.columns.map(function (col) {
    var st = sub[col.subjectId], needT = col.componentType !== COMPONENT.PRACTICAL, needP = col.componentType !== COMPONENT.THEORY;
    return { subjectId: col.subjectId, name: col.name, componentType: col.componentType, expected: c.students.length, complete: 0, noRecord: 0, missingTheory: 0, missingPractical: 0,
      submission: st && st.status === MARK_STATE.SUBMITTED ? 'SUBMITTED' : 'NOT_SUBMITTED', submittedAt: st ? st.submittedAt : '', reviewed: !!st && st.reviewed === 'true', note: st ? st.note : '', needT: needT, needP: needP };
  });
  var records = [], incompleteStudents = {};
  c.students.forEach(function (s) {
    c.columns.forEach(function (col, i) {
      var m = idx[markKey_(s.StudentId, col.subjectId)], S = subjects[i], miss = [];
      if (!m) S.noRecord++;
      if (S.needT && (!m || m.theoryMarks === '')) { miss.push('Theory'); S.missingTheory++; }
      if (S.needP && (!m || m.practicalMarks === '')) { miss.push('Practical'); S.missingPractical++; }
      if (!miss.length) S.complete++;
      else { incompleteStudents[s.StudentId] = true; records.push({ studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionId: s.sectionId, sectionName: c.secs[s.sectionId], subjectId: col.subjectId, subject: col.name, missing: miss, noRecord: !m, submission: S.submission }); }
    });
  });
  return { subjects: subjects, records: records, incompleteStudents: Object.keys(incompleteStudents).length };
}
function missingClassSummary_(c, scan) {
  var cells = c.students.length * c.columns.length, done = 0, noRec = 0, mt = 0, mp = 0, awaiting = 0;
  scan.subjects.forEach(function (s) { done += s.complete; noRec += s.noRecord; mt += s.missingTheory; mp += s.missingPractical; if (s.submission !== 'SUBMITTED') awaiting++; });
  return { classId: c.cls.ClassId, name: c.cls.className, expectedStudents: c.students.length, subjects: c.columns.length, completeStudents: c.students.length - scan.incompleteStudents, incompleteStudents: scan.incompleteStudents,
    expectedCells: cells, completeCells: done, completionPct: cells ? pctOf_(done, cells) : null, missingSubjectRecords: noRec, missingTheory: mt, missingPractical: mp, subjectsAwaitingSubmission: awaiting, submittedSubjects: c.columns.length - awaiting };
}

function missingOverviewData_(e) {
  var idx = marksIndex_(e.EvaluationId), classes = [], tot = { expectedStudents: 0, completeStudents: 0, incompleteStudents: 0, expectedCells: 0, completeCells: 0, missingSubjectRecords: 0, missingTheory: 0, missingPractical: 0, subjectsAwaitingSubmission: 0, subjects: 0 };
  missingClasses_(e).forEach(function (cl) {
    var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cl.ClassId }, false), scan = missingScanClass_(c, idx, submissionIndex_(e.EvaluationId, cl.ClassId)), s = missingClassSummary_(c, scan);
    classes.push(s); Object.keys(tot).forEach(function (k) { tot[k] += s[k]; });
  });
  tot.completionPct = tot.expectedCells ? pctOf_(tot.completeCells, tot.expectedCells) : null;
  var dl = deadlineState_(e);
  return { classes: classes, totals: tot, deadline: dl, critical: tot.incompleteStudents > 0, alert: tot.incompleteStudents > 0 && dl.passed };
}
function missingOverview_(p) {
  var e = missingEval_(p), d = missingOverviewData_(e);
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName, status: e.status }, classes: d.classes, totals: d.totals, deadline: d.deadline, critical: d.critical, alert: d.alert,
    note: 'Missing marks are critical: an evaluation with incomplete marks cannot pass the pre-publication check. Blank is never treated as zero. Subjects not assigned to a class are not counted.' });
}

function missingDetailData_(p) {
  var c = marksCtx_(p, false), sectionId = '', subjectId = '', st = '';
  if (p.sectionId) { vId_(p.sectionId, 'Section'); if (!c.secs[p.sectionId]) bad_('Section is not valid for this class.'); sectionId = p.sectionId; }
  if (p.subjectId) { vId_(p.subjectId, 'Subject'); if (!c.columns.some(function (x) { return x.subjectId === p.subjectId; })) bad_('Subject is not assigned to this class.'); subjectId = p.subjectId; }
  if (p.submissionStatus) st = vEnum_(p.submissionStatus, 'Submission status', ['SUBMITTED', 'NOT_SUBMITTED']);
  var scan = missingScanClass_(c, marksIndex_(c.e.EvaluationId), submissionIndex_(c.e.EvaluationId, c.cls.ClassId));
  var subs = scan.subjects.filter(function (s) { return (!subjectId || s.subjectId === subjectId) && (!st || s.submission === st); }), ok = {}; subs.forEach(function (s) { ok[s.subjectId] = true; });
  var recs = scan.records.filter(function (r) { return ok[r.subjectId] && (!sectionId || r.sectionId === sectionId); });
  return { c: c, scan: scan, subjects: subs, records: recs, sectionId: sectionId };
}
function missingDetail_(p) {
  var d = missingDetailData_(p), summary = missingClassSummary_(d.c, d.scan), more = d.records.length > MISSING_CAP;
  return ok_({ evaluation: { id: d.c.e.EvaluationId, name: d.c.e.evaluationName, status: d.c.e.status, marksDeadline: d.c.e.marksDeadline }, class: { id: d.c.cls.ClassId, name: d.c.cls.className }, summary: summary, deadline: deadlineState_(d.c.e),
    subjects: d.subjects.map(function (s) { delete s.needT; delete s.needP; return s; }), records: d.records.slice(0, MISSING_CAP), totalRecords: d.records.length, truncated: more });
}

function missingReview_(p, session) {
  var e = evalLoad_(p.evaluationId); openYearOrThrow_(e.academicYearId); vId_(p.classId, 'Class'); vId_(p.subjectId, 'Subject');
  var cls = dbFind_('Classes', p.classId); if (!cls || cls.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.');
  if (!dbAll_('Class_Subjects').some(function (a) { return a.classId === p.classId && a.subjectId === p.subjectId && a.status === STATUS.ACTIVE; })) bad_('Subject is not assigned to this class.');
  var hasR = p.reviewed !== undefined && p.reviewed !== null, hasN = p.note !== undefined && p.note !== null;
  if (!hasR && !hasN) bad_('Nothing to save.');
  var reviewed = hasR ? vBool_(p.reviewed, 'Reviewed') : null, note = hasN ? vStr_(p.note, 'Note', 300, false) : null;
  return withLock_(function () {
    var st = submissionIndex_(e.EvaluationId, p.classId)[p.subjectId], patch = {};
    if (hasR) patch.reviewed = reviewed ? 'true' : 'false'; if (hasN) patch.note = note;
    if (st) dbUpdate_('Marks_Submission_Status', st.StatusId, patch);
    else dbInsert_('Marks_Submission_Status', { evaluationId: e.EvaluationId, classId: p.classId, subjectId: p.subjectId, teacherName: '', deadline: e.marksDeadline, status: MARK_STATE.DRAFT, submittedAt: '', reviewed: patch.reviewed || 'false', note: patch.note || '' }, 'sub');
    audit_(session.email, 'MISSING_MARKS_REVIEW', 'Evaluations', e.EvaluationId, { classId: p.classId, subjectId: p.subjectId, reviewed: hasR ? reviewed : undefined, noteLength: hasN ? note.length : undefined });
    return ok_({ reviewed: hasR ? reviewed : (st ? st.reviewed === 'true' : false), note: hasN ? note : (st ? st.note : '') });
  });
}

/** Dashboard alerts for a year (default: the active year). Open evaluations only. */
function missingAlerts_(p) {
  var y = p.academicYearId ? yearOrThrow_(vId_(p.academicYearId, 'Academic year')) : dbAll_('Academic_Years').filter(function (x) { return x.isActive === 'true'; })[0];
  if (!y) return ok_({ alerts: [], academicYear: null });
  var alerts = [];
  dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId && e.status !== EVAL_STATUS.PUBLISHED; }).sort(function (a, b) { return a.sequence - b.sequence; }).forEach(function (e) {
    var d = missingOverviewData_(e), t = d.totals; if (!t.expectedStudents) return;
    if (t.incompleteStudents > 0 || t.subjectsAwaitingSubmission > 0)
      alerts.push({ evaluationId: e.EvaluationId, evaluation: e.evaluationName, severity: d.alert ? 'CRITICAL' : (t.incompleteStudents > 0 ? 'WARNING' : 'INFO'), deadlinePassed: d.deadline.passed, marksDeadline: d.deadline.date,
        incompleteStudents: t.incompleteStudents, expectedStudents: t.expectedStudents, completionPct: t.completionPct, subjectsAwaiting: t.subjectsAwaitingSubmission,
        message: t.incompleteStudents + ' of ' + t.expectedStudents + ' students have incomplete marks (' + (t.completionPct === null ? 0 : t.completionPct) + '% complete)' + (d.deadline.passed ? '; the marks deadline (' + d.deadline.date + ') has passed' : '') + '.' });
  });
  return ok_({ academicYear: { id: y.AcademicYearId, label: y.label }, alerts: alerts });
}

/* ---------- exports ---------- */
function missingRows_(d) { return d.records.map(function (r) { return [d.c.cls.className, r.sectionName, r.rollNo, r.studentId, r.fullName, r.subject, r.missing.join(' + '), r.noRecord ? 'No record' : 'Partly entered', r.submission === 'SUBMITTED' ? 'Submitted' : 'Not submitted']; }); }
function missingExport_(p, session) {
  var d = missingDetailData_(p), sum = missingClassSummary_(d.c, d.scan), rows = [['Class', 'Section', 'Roll No', 'Student ID', 'Full Name', 'Subject', 'Missing', 'Record', 'Subject submission']].concat(missingRows_(d));
  var s2 = [['Subject', 'Expected', 'Complete', 'No record', 'Missing theory', 'Missing practical', 'Submission', 'Reviewed', 'Follow-up note']]; d.subjects.forEach(function (s) { s2.push([s.name, s.expected, s.complete, s.noRecord, s.missingTheory, s.missingPractical, s.submission === 'SUBMITTED' ? 'Submitted' : 'Not submitted', s.reviewed ? 'Yes' : 'No', s.note]); });
  var blob = xlsxBuild_([{ name: 'Missing marks', rows: rows, headerRows: 1, widths: [7, 8, 8, 14, 28, 20, 20, 14, 18] }, { name: 'By subject', rows: s2, headerRows: 1, widths: [22, 9, 9, 10, 14, 16, 14, 10, 40] }], 'missing.xlsx');
  audit_(session.email, 'MISSING_MARKS_EXPORTED', 'Evaluations', d.c.e.EvaluationId, { classId: d.c.cls.ClassId, rows: d.records.length });
  return ok_({ fileName: 'Missing_Marks_Class_' + String(d.c.cls.className).replace(/[^A-Za-z0-9_-]/g, '_') + '_' + String(d.c.e.evaluationName).substring(0, 3).replace(/[^A-Za-z0-9]/g, '') + '.xlsx', base64: Utilities.base64Encode(blob.getBytes()), count: d.records.length, completionPct: sum.completionPct });
}
function missingPdf_(p, session) {
  var d = missingDetailData_(p); if (!d.records.length) bad_('No marks are missing for this selection, so there is nothing to print.');
  var cols = [{ h: 'Roll', w: 36, a: 'center' }, { h: 'Sec', w: 34, a: 'center' }, { h: 'Student ID', w: 84 }, { h: 'Full Name', w: 190 }, { h: 'Subject', w: 120 }, { h: 'Missing', w: 90 }, { h: 'Submission', w: 80 }];
  var u = 0; cols.forEach(function (x) { u += x.w; }); cols.push({ h: 'Marks received (tick)', w: 770 - u });
  var rows = d.records.map(function (r) { return [r.rollNo, r.sectionName, r.studentId, r.fullName, r.subject, r.missing.join(' + '), r.submission === 'SUBMITTED' ? 'Submitted' : 'Pending', '']; });
  var built = attPdfSpec_(null, 'PENDING MARKS REGISTER', ['Evaluation: ' + d.c.e.evaluationName + '     Class: ' + d.c.cls.className + (d.sectionId ? '     Section: ' + d.c.secs[d.sectionId] : '') + '     Missing entries: ' + rows.length + '     Printed: ' + todayIsoMissing_()],
    cols, rows, ['Entries are listed per student and subject. Blank marks are never treated as zero. Follow up with the subject teacher; do not enter 0 for an absent or unreceived mark.'], ['Prepared by', 'Head of institution']);
  return attPdfOut_(session, built, 'Pending_Marks_Class_' + String(d.c.cls.className).replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', 'PENDING_MARKS_PDF', { id: d.c.cls.ClassId, name: d.c.cls.className }, rows.length);
}

/* ================= Result Health Check ================= */
var HEALTH_SEV = { CRITICAL: 'CRITICAL', WARNING: 'WARNING', INFO: 'INFO' };

function healthRun_(p, session) {
  var e = evalLoad_(vId_(p.evaluationId, 'Evaluation')), issues = [], affected = {};
  var add = function (sev, code, cls, msg, items, studentIds) {
    if (!items.length) return; var o = { severity: sev, code: code, classId: cls ? cls.ClassId : '', className: cls ? cls.className : '', message: msg, count: items.length, samples: items.slice(0, 5) };
    issues.push(o); if (sev === HEALTH_SEV.CRITICAL) (studentIds || []).forEach(function (s) { affected[lc_(s)] = true; });
  };
  var bands = settingGet_('gradeBands', DEFAULT_GRADE_BANDS), rules = settingGet_('resultRules', DEFAULT_SETTINGS.resultRules), gaps = [];
  for (var g = 0; g <= 100; g++) if (gradeFor_(g, bands) === null) gaps.push(g + '%');
  add(HEALTH_SEV.CRITICAL, 'GRADE_BANDS_GAP', null, 'Grade bands do not cover every percentage from 0 to 100.', gaps.length > 12 ? gaps.slice(0, 12).concat(['…']) : gaps);
  var allMarks = dbAll_('Marks').filter(function (m) { return m.evaluationId === e.EvaluationId; }), seen = {}, dups = [];
  allMarks.forEach(function (m) { var k = markKey_(m.studentId, m.subjectId); if (seen[k]) dups.push(m.studentId + ' / ' + m.subjectId); seen[k] = true; });
  add(HEALTH_SEV.CRITICAL, 'DUPLICATE_MARKS', null, 'More than one marks record exists for the same student and subject.', dups, dups.map(function (x) { return x.split(' / ')[0]; }));
  var idx = marksIndex_(e.EvaluationId), classes = missingClasses_(e), cfgRows = dbAll_('Evaluation_Config').filter(function (r) { return r.evaluationId === e.EvaluationId; });
  var activeStudents = {}, idsSeen = {}, dupIds = [];
  dbAll_('Students').filter(function (s) { return s.academicYearId === e.academicYearId && s.status === STATUS.ACTIVE; }).forEach(function (s) { if (idsSeen[lc_(s.StudentId)]) dupIds.push(s.StudentId); idsSeen[lc_(s.StudentId)] = true; });
  add(HEALTH_SEV.CRITICAL, 'DUPLICATE_STUDENT_ID', null, 'The same Student ID appears more than once among active students.', dupIds, dupIds);
  var resultsSaved = {}; dbAll_('Results').forEach(function (r) { if (r.evaluationId === e.EvaluationId) resultsSaved[lc_(r.studentId)] = r; });
  var totalStudents = 0, incompleteTotal = 0, calcBad = 0;
  classes.forEach(function (cl) {
    var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cl.ClassId }, false), sub = submissionIndex_(e.EvaluationId, cl.ClassId), scan = missingScanClass_(c, idx, sub); totalStudents += c.students.length;
    if (!c.students.length) { if (c.columns.length) add(HEALTH_SEV.INFO, 'NO_STUDENTS', cl, 'Class ' + cl.className + ' has no active students.', ['—']); return; }
    if (!c.columns.length) { add(HEALTH_SEV.CRITICAL, 'NO_SUBJECTS', cl, 'Class ' + cl.className + ' has students but no subjects assigned.', [cl.className], c.students.map(function (s) { return s.StudentId; })); return; }
    // student details
    var secOk = c.secs, nameBad = [], rollBad = [], secBad = [], dupRoll = [], rolls = {}, soft = [];
    c.students.forEach(function (s) {
      if (!String(s.fullName || '').trim()) nameBad.push(s.StudentId); if (String(s.rollNo || '').trim() === '') rollBad.push(s.fullName || s.StudentId); if (!secOk[s.sectionId]) secBad.push(s.fullName || s.StudentId);
      var rk = s.sectionId + '|' + String(s.rollNo); if (rolls[rk]) dupRoll.push(s.fullName + ' (roll ' + s.rollNo + ')'); rolls[rk] = true;
      if (!s.dob || !s.fatherName || !s.motherName) soft.push(s.fullName + ' (' + s.StudentId + ')');
    });
    add(HEALTH_SEV.CRITICAL, 'STUDENT_NAME_MISSING', cl, 'Students without a name.', nameBad, nameBad); add(HEALTH_SEV.CRITICAL, 'ROLL_MISSING', cl, 'Students without a roll number.', rollBad, rollBad);
    add(HEALTH_SEV.CRITICAL, 'SECTION_INVALID', cl, 'Students whose section is missing or not valid for this class.', secBad, secBad); add(HEALTH_SEV.CRITICAL, 'ROLL_DUPLICATE', cl, 'Two students share a roll number in the same section.', dupRoll, dupRoll);
    add(HEALTH_SEV.WARNING, 'STUDENT_DETAILS_INCOMPLETE', cl, 'Students with date of birth or parent names missing (these appear on result documents).', soft);
    // configuration
    var asg = {}; dbAll_('Class_Subjects').filter(function (a) { return a.classId === cl.ClassId && a.status === STATUS.ACTIVE; }).forEach(function (a) { asg[a.subjectId] = a; });
    var cfgBad = [], cfgOrphan = [], names = {}; c.columns.forEach(function (x) { names[x.subjectId] = x.name; });
    cfgRows.filter(function (r) { return r.classId === cl.ClassId; }).forEach(function (r) { var a = asg[r.subjectId]; if (!a) cfgOrphan.push(r.subjectId); else if (!evalComponentOk_(a.componentType, Number(r.theoryFullMarks), Number(r.practicalFullMarks))) cfgBad.push(names[r.subjectId] || r.subjectId); });
    add(HEALTH_SEV.CRITICAL, 'EVAL_CONFIG_INVALID', cl, 'Saved full marks do not fit the subject\'s components, so the default is being used instead. Re-save them in Evaluation Setup.', cfgBad, c.students.map(function (s) { return s.StudentId; }));
    add(HEALTH_SEV.INFO, 'EVAL_CONFIG_ORPHAN', cl, 'Saved full marks exist for subjects no longer assigned to this class (ignored).', cfgOrphan);
    var noFull = c.columns.filter(function (x) { return !(x.fullTheory + x.fullPractical > 0); }).map(function (x) { return x.name; });
    add(HEALTH_SEV.CRITICAL, 'FULL_MARKS_ZERO', cl, 'Subjects whose full marks are zero.', noFull, c.students.map(function (s) { return s.StudentId; }));
    // marks validity (range, applicability, type)
    var st = {}; c.students.forEach(function (s) { st[lc_(s.StudentId)] = s; });
    var bad = [], badIds = [], inapp = [], orphan = [], inactive = [];
    allMarks.forEach(function (m) {
      var s = st[lc_(m.studentId)], col = c.columns.filter(function (x) { return x.subjectId === m.subjectId; })[0];
      if (!s) return; if (!col) { orphan.push(s.fullName + ' / ' + m.subjectId); return; }
      [['Theory', m.theoryMarks, col.componentType !== COMPONENT.PRACTICAL, col.fullTheory], ['Practical', m.practicalMarks, col.componentType !== COMPONENT.THEORY, col.fullPractical]].forEach(function (k) {
        var v = k[1]; if (v === '' || v === null || v === undefined) return;
        if (!k[2]) { inapp.push(s.fullName + ': ' + col.name + ' ' + k[0]); badIds.push(s.StudentId); return; }
        if (typeof v !== 'number' || !isFinite(v)) { bad.push(s.fullName + ': ' + col.name + ' ' + k[0] + ' is not a number'); badIds.push(s.StudentId); }
        else if (v < 0) { bad.push(s.fullName + ': ' + col.name + ' ' + k[0] + ' is negative (' + v + ')'); badIds.push(s.StudentId); }
        else if (v > k[3]) { bad.push(s.fullName + ': ' + col.name + ' ' + k[0] + ' ' + v + ' is above full marks ' + k[3]); badIds.push(s.StudentId); }
      });
    });
    add(HEALTH_SEV.CRITICAL, 'MARKS_INVALID', cl, 'Marks that are negative, not numbers, or above full marks.', bad, badIds);
    add(HEALTH_SEV.CRITICAL, 'MARKS_NOT_APPLICABLE', cl, 'Marks entered for a component the subject does not have.', inapp, badIds);
    add(HEALTH_SEV.WARNING, 'MARKS_UNASSIGNED_SUBJECT', cl, 'Marks exist for subjects no longer assigned to this class (not used in results).', orphan);
    // missing marks
    var misIds = {}, misList = []; scan.records.forEach(function (r) { if (!misIds[r.studentId]) { misIds[r.studentId] = true; } }); incompleteTotal += scan.incompleteStudents;
    scan.subjects.forEach(function (s) { var n = s.expected - s.complete; if (n > 0) misList.push(s.name + ': ' + n + ' student(s)'); });
    add(HEALTH_SEV.CRITICAL, 'MISSING_MARKS', cl, scan.incompleteStudents + ' student(s) have incomplete marks. Missing marks are never treated as zero.', misList, Object.keys(misIds));
    var notSub = scan.subjects.filter(function (s) { return s.submission !== 'SUBMITTED' && s.complete === s.expected; }).map(function (s) { return s.name; });
    add(HEALTH_SEV.WARNING, 'NOT_SUBMITTED', cl, 'Subjects with all marks entered but not yet submitted.', notSub);
    // calculation sanity + draft results
    var rows = resultsCompute_(c, ''), calcErr = [], stale = [], none = [];
    rows.forEach(function (x) {
      var r = x.res; if (r.status === RESULT_STATUS.INCOMPLETE) { if (r.total !== null || r.percentage !== null || r.grade !== null) calcErr.push(x.student.fullName + ': incomplete result has a total'); }
      else { var sum = 0; r.subjects.forEach(function (s) { sum += s.obtained; if (s.grade === null || s.obtained > s.full || s.obtained < 0) calcErr.push(x.student.fullName + ': ' + s.name); });
        if (Math.round(sum * 100) !== Math.round(r.total * 100) || r.percentage < 0 || r.percentage > 100 || r.grade === null) calcErr.push(x.student.fullName + ': totals do not agree'); }
      if (!x.saved) none.push(x.student.fullName); else if (!x.upToDate) stale.push(x.student.fullName);
    });
    calcBad += calcErr.length;
    add(HEALTH_SEV.CRITICAL, 'CALCULATION_ERROR', cl, 'Calculated results that fail internal consistency checks.', calcErr, calcErr.map(function (x) { return x.split(':')[0]; }));
    add(HEALTH_SEV.WARNING, 'DRAFT_RESULTS_STALE', cl, 'Saved draft results are out of date with the current marks or rules. Recalculate in Results & Grading.', stale);
    add(HEALTH_SEV.INFO, 'DRAFT_RESULTS_NOT_SAVED', cl, 'Draft results have not been calculated and saved yet.', none);
    // ranking
    try {
      var rk = rankEvaluation_(c, rankScope_({})), unres = rk.groups.filter(function (x) { return !x.resolved && !x.stale; }).map(function (x) { return 'rank ' + x.rank + ' (' + x.members.length + ' students)'; }), old = rk.groups.filter(function (x) { return x.stale; }).map(function (x) { return 'rank ' + x.rank; });
      add(HEALTH_SEV.WARNING, 'RANK_TIES_UNRESOLVED', cl, 'Tied ranks not yet resolved; tied students share a rank.', unres); add(HEALTH_SEV.WARNING, 'RANK_RESOLUTION_OUTDATED', cl, 'An earlier tie resolution no longer applies because the marks changed.', old);
      add(HEALTH_SEV.INFO, 'RANK_NOT_ELIGIBLE', cl, rk.ineligible + ' student(s) are not ranked because their marks are incomplete.', rk.ineligible ? ['—'] : []);
    } catch (err) { add(HEALTH_SEV.WARNING, 'RANKING_NOT_CHECKED', cl, 'Ranking could not be checked for this class.', ['—']); }
  });
  var dl = deadlineState_(e);
  if (dl.passed && incompleteTotal) add(HEALTH_SEV.WARNING, 'DEADLINE_PASSED', null, 'The marks deadline (' + dl.date + ') has passed while marks are still incomplete.', [dl.date]);
  if (!e.marksDeadline) add(HEALTH_SEV.INFO, 'NO_DEADLINE', null, 'No marks deadline is set for this evaluation.', ['—']);
  if (!totalStudents) add(HEALTH_SEV.CRITICAL, 'NO_STUDENTS_AT_ALL', null, 'There are no active students in this academic year.', ['—']);
  if (e.status === EVAL_STATUS.PUBLISHED) add(HEALTH_SEV.INFO, 'ALREADY_PUBLISHED', null, 'This evaluation is already published; the check shows the current draft data.', ['—']);
  var order = { CRITICAL: 0, WARNING: 1, INFO: 2 }; issues.sort(function (a, b) { return order[a.severity] - order[b.severity] || a.className.localeCompare(b.className) || a.code.localeCompare(b.code); });
  var cnt = { CRITICAL: 0, WARNING: 0, INFO: 0 }; issues.forEach(function (i) { cnt[i.severity]++; });
  var verdict = cnt.CRITICAL ? 'BLOCKED' : cnt.WARNING ? 'REVIEW' : 'READY';
  audit_(session.email, 'HEALTH_CHECK_RUN', 'Evaluations', e.EvaluationId, { verdict: verdict, critical: cnt.CRITICAL, warning: cnt.WARNING, info: cnt.INFO });
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName, status: e.status }, ranAt: nowIso_(), verdict: verdict, counts: cnt, affectedStudents: Object.keys(affected).length, studentsChecked: totalStudents, issues: issues,
    canPublish: verdict !== 'BLOCKED', exceptionPolicy: 'None configured: critical problems always block publication.' });
}
function healthExport_(p, session) {
  var r = healthRun_(p, session).data, rows = [['Severity', 'Class', 'Check', 'Problem', 'Count', 'Examples']];
  r.issues.forEach(function (i) { rows.push([i.severity, i.className, i.code, i.message, i.count, i.samples.join('; ')]); });
  rows.push([]); rows.push(['Verdict', r.verdict, '', 'Students checked: ' + r.studentsChecked + '; students with critical problems: ' + r.affectedStudents]);
  var blob = xlsxBuild_([{ name: 'Health check', rows: rows, headerRows: 1, widths: [10, 7, 26, 70, 7, 60] }], 'health.xlsx');
  dbInsert_('Document_Log', { docType: 'HEALTH_CHECK_EXPORT', fileId: '', params: JSON.stringify({ evaluation: r.evaluation.name, verdict: r.verdict }), createdAt: nowIso_(), actor: session.email }, 'doc');
  return ok_({ fileName: 'Result_Health_Check_' + String(r.evaluation.name).substring(0, 3).replace(/[^A-Za-z0-9]/g, '') + '.xlsx', base64: Utilities.base64Encode(blob.getBytes()), count: r.issues.length });
}
