/**
 * DeploymentService.gs — stage 19: publish, correct and roll back results; remarks.
 * Publishing is gated by the Result Health Check (critical problems always block), needs a recent password confirmation and a typed
 * confirmation, and creates immutable snapshots. Everything is recorded in Deployment_Log (append-only) and the audit log.
 * Current deployment state is DERIVED from that log, so there is no separate flag that can disagree with history.
 */
var DEP = { PUBLISH: 'PUBLISH', ROLLBACK: 'ROLLBACK', OPEN: 'CORRECTION_OPENED', CANCEL: 'CORRECTION_CANCELLED' };
var DEP_MAX_DETAIL = 200, REMARK_MAX = 200, REMARKS_PER_STUDENT = 3;

function depLog_(evaluationId) { return dbAll_('Deployment_Log').filter(function (x) { return x.evaluationId === evaluationId; }); }
function depState_(evaluationId) {
  var log = depLog_(evaluationId), last = log.length ? log[log.length - 1] : null, ver = 0, lastPub = null, reason = '';
  log.forEach(function (x) { if (x.action === DEP.PUBLISH) { lastPub = x; } ver = Math.max(ver, x.action === DEP.PUBLISH ? Number(x.version) : 0); });
  var open = !!last && last.action === DEP.OPEN; if (open) { try { reason = JSON.parse(last.details).reason; } catch (e) { reason = ''; } }
  var cur = !!last && last.action !== DEP.ROLLBACK && !!lastPub;
  return { lastAction: last ? last.action : '', latestVersion: ver, currentVersion: cur ? Number(lastPub.version) : 0, correctionOpen: open, correctionReason: reason, log: log };
}
function correctionOpen_(evaluationId) { return depState_(evaluationId).correctionOpen; }
function depAdd_(evaluationId, version, action, session, details) { dbInsert_('Deployment_Log', { evaluationId: evaluationId, version: version, action: action, actor: session.email, timestamp: nowIso_(), details: JSON.stringify(details || {}) }, 'dep'); }
function depEval_(p, needActive) {
  var e = evalLoad_(vId_(p.evaluationId, 'Evaluation')); openYearOrThrow_(e.academicYearId);
  var y = getActiveYear_(); if (needActive && (!y || y.AcademicYearId !== e.academicYearId)) conflict_('Only evaluations of the active academic year can be published or rolled back, because only the active year is shown on the public page.');
  return e;
}

function publishStatus_(p, session) {
  var e = evalLoad_(vId_(p.evaluationId, 'Evaluation')), st = depState_(e.EvaluationId), y = getActiveYear_(), activeYear = !!y && y.AcademicYearId === e.academicYearId;
  var hc = healthRun_({ evaluationId: e.EvaluationId }, session).data, pending = null;
  if (e.status === EVAL_STATUS.PUBLISHED) { var d = snapshotDiff_(e.EvaluationId, snapshotPlan_(e)); pending = { changed: d.changes.length, unchanged: d.unchanged, sample: d.changes.slice(0, 20) }; }
  var open = hc.issues.filter(function (i) { return i.severity !== 'INFO'; }).slice(0, 40);
  var hist = st.log.slice(-30).reverse().map(function (x) { var d2 = {}; try { d2 = JSON.parse(x.details); } catch (er) { d2 = {}; } return { action: x.action, version: Number(x.version), actor: x.actor, timestamp: x.timestamp, reason: d2.reason || '', snapshots: d2.snapshots, changed: d2.changedCount, withdrawn: d2.withdrawn }; });
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName, status: e.status }, activeYear: activeYear, published: e.status === EVAL_STATUS.PUBLISHED, currentVersion: st.currentVersion, latestVersion: st.latestVersion, correctionOpen: st.correctionOpen, correctionReason: st.correctionReason,
    health: { verdict: hc.verdict, counts: hc.counts, affectedStudents: hc.affectedStudents, studentsChecked: hc.studentsChecked, issues: open }, pendingChanges: pending,
    canPublish: activeYear && hc.verdict !== 'BLOCKED' && (e.status !== EVAL_STATUS.PUBLISHED || st.correctionOpen), history: hist });
}

function publishRun_(p, session) {
  requireRecentReauth_(p.sessionToken); var e = depEval_(p, true);
  return withLock_(function () {
    var st = depState_(e.EvaluationId);
    if (e.status === EVAL_STATUS.PUBLISHED && !st.correctionOpen) conflict_('This evaluation is already published. To change a published result, open a correction first.');
    if (p.confirm !== 'PUBLISH') bad_('Type PUBLISH to confirm.');
    var hc = healthRun_({ evaluationId: e.EvaluationId }, session).data;
    if (hc.verdict === 'BLOCKED') { var r = fail_('HEALTH_BLOCKED', hc.counts.CRITICAL + ' critical problem(s) affecting ' + hc.affectedStudents + ' student(s) must be fixed before publishing. Run the Result Health Check for details.'); return r; }
    var warns = hc.issues.filter(function (i) { return i.severity === 'WARNING'; });
    if (warns.length && p.acknowledgeWarnings !== true) { var w = fail_('WARNINGS_NEED_ACK', warns.length + ' warning(s) remain. Review them and confirm you want to publish anyway.'); w.error.details = warns.slice(0, 20).map(function (i) { return (i.className ? 'Class ' + i.className + ': ' : '') + i.message; }); return w; }
    var plan = snapshotPlan_(e), diff = snapshotDiff_(e.EvaluationId, plan);
    if (st.correctionOpen && !diff.changes.length) return fail_('NO_CHANGES', 'No result differs from the published version, so there is nothing new to publish. Cancel the correction instead.');
    var version = st.latestVersion + 1, n = snapshotCommit_(e, plan, version, session.email);
    depAdd_(e.EvaluationId, version, DEP.PUBLISH, session, { snapshots: n, skippedIncomplete: plan.skipped, warningsAcknowledged: warns.length, correction: st.correctionOpen, reason: st.correctionOpen ? st.correctionReason : '', changedCount: diff.changes.length, changes: diff.changes.slice(0, DEP_MAX_DETAIL) });
    audit_(session.email, st.correctionOpen ? 'RESULT_CORRECTION_PUBLISHED' : 'RESULT_PUBLISHED', 'Evaluations', e.EvaluationId, { version: version, snapshots: n, changed: diff.changes.length, warningsAcknowledged: warns.length });
    return ok_({ version: version, snapshots: n, changed: diff.changes.length, affectedStudents: hc.studentsChecked });
  });
}

function publishRollback_(p, session) {
  requireRecentReauth_(p.sessionToken); var e = depEval_(p, false);
  if (p.confirm !== 'ROLLBACK') bad_('Type ROLLBACK to confirm.');
  var reason = vStr_(p.reason, 'Reason', 300, true); if (reason.length < 5) bad_('Enter a reason (at least 5 characters).');
  return withLock_(function () {
    if (e.status !== EVAL_STATUS.PUBLISHED) conflict_('This evaluation is not published.');
    var st = depState_(e.EvaluationId), patches = {}, n = 0;
    dbAll_('Published_Results').forEach(function (x) { if (x.evaluationId === e.EvaluationId && x.validityStatus === SNAP_VALID) { patches[x.SnapshotId] = { validityStatus: SNAP_WITHDRAWN }; n++; } });
    dbUpdateMany_('Published_Results', patches); dbUpdate_('Evaluations', e.EvaluationId, { status: EVAL_STATUS.DRAFT, updatedAt: nowIso_() });
    depAdd_(e.EvaluationId, st.currentVersion || st.latestVersion, DEP.ROLLBACK, session, { reason: reason, withdrawn: n });
    audit_(session.email, 'RESULT_ROLLED_BACK', 'Evaluations', e.EvaluationId, { version: st.currentVersion, withdrawn: n, reason: reason });
    return ok_({ withdrawn: n });
  });
}

function publishBeginCorrection_(p, session) {
  requireRecentReauth_(p.sessionToken); var e = depEval_(p, true), reason = vStr_(p.reason, 'Reason for correction', 300, true); if (reason.length < 10) bad_('Describe what needs correcting (at least 10 characters).');
  return withLock_(function () {
    var st = depState_(e.EvaluationId);
    if (e.status !== EVAL_STATUS.PUBLISHED) conflict_('Only a published evaluation needs a correction. Unpublished results can be edited directly.');
    if (st.correctionOpen) conflict_('A correction is already open for this evaluation.');
    depAdd_(e.EvaluationId, st.currentVersion, DEP.OPEN, session, { reason: reason }); audit_(session.email, 'RESULT_CORRECTION_OPENED', 'Evaluations', e.EvaluationId, { version: st.currentVersion, reason: reason });
    return ok_({ correctionOpen: true, note: 'The published version stays visible to the public. Marks, evaluation setup and remarks for this evaluation can now be edited (each marks change is recorded in the marks history). When finished, publish a new version.' });
  });
}
function publishCancelCorrection_(p, session) {
  requireRecentReauth_(p.sessionToken); var e = depEval_(p, true);
  return withLock_(function () {
    var st = depState_(e.EvaluationId); if (!st.correctionOpen) conflict_('No correction is open for this evaluation.');
    var diff = snapshotDiff_(e.EvaluationId, snapshotPlan_(e)); if (diff.changes.length) conflict_(diff.changes.length + ' result(s) now differ from the published version. Publish the new version, or restore the original marks, before cancelling.');
    depAdd_(e.EvaluationId, st.currentVersion, DEP.CANCEL, session, {}); audit_(session.email, 'RESULT_CORRECTION_CANCELLED', 'Evaluations', e.EvaluationId, { version: st.currentVersion });
    return ok_({ correctionOpen: false });
  });
}
function publishHistory_(p) {
  var e = evalLoad_(vId_(p.evaluationId, 'Evaluation'));
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName }, entries: depLog_(e.EvaluationId).reverse().map(function (x) { var d = {}; try { d = JSON.parse(x.details); } catch (er) { d = {}; } return { action: x.action, version: Number(x.version), actor: x.actor, timestamp: x.timestamp, details: d }; }) });
}

/* ---------------- remarks ---------------- */
function remarkText_(v) {
  var t = vStr_(v, 'Remark', REMARK_MAX, true).replace(/\s+/g, ' ').trim(); if (t.length < 2) bad_('Remark is too short.'); if (/[<>]/.test(t)) bad_('Remarks cannot contain < or >.'); return t;
}
function remarksList_(p) {
  var c = marksCtx_(p, false), by = {}; dbAll_('Remarks').forEach(function (m) { if (m.evaluationId === c.e.EvaluationId) (by[lc_(m.studentId)] = by[lc_(m.studentId)] || []).push({ remarkId: m.RemarkId, remark: m.remark }); });
  return ok_({ evaluation: { id: c.e.EvaluationId, name: c.e.evaluationName, status: c.e.status }, class: { id: c.cls.ClassId, name: c.cls.className }, locked: c.e.status === EVAL_STATUS.PUBLISHED && !correctionOpen_(c.e.EvaluationId), predefined: settingGet_('predefinedRemarks', DEFAULT_SETTINGS.predefinedRemarks), max: REMARKS_PER_STUDENT,
    students: c.students.map(function (s) { return { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionName: c.secs[s.sectionId], remarks: by[lc_(s.StudentId)] || [] }; }) });
}
function remarksSave_(p, session) {
  var e = evalWritable_(vId_(p.evaluationId, 'Evaluation'), false), sid = vStr_(p.studentId, 'Student ID', 30, true), text = remarkText_(p.remark);
  var st = dbAll_('Students').filter(function (s) { return lc_(s.StudentId) === lc_(sid) && s.academicYearId === e.academicYearId && s.status === STATUS.ACTIVE; })[0]; if (!st) notFound_('Student not found in this academic year.');
  return withLock_(function () {
    var mine = dbAll_('Remarks').filter(function (m) { return m.evaluationId === e.EvaluationId && lc_(m.studentId) === lc_(st.StudentId); });
    if (p.remarkId) { vId_(p.remarkId, 'Remark'); var cur = mine.filter(function (m) { return m.RemarkId === p.remarkId; })[0]; if (!cur) notFound_('Remark not found.');
      dbUpdate_('Remarks', cur.RemarkId, { remark: text, updatedAt: nowIso_() }); audit_(session.email, 'REMARK_EDITED', 'Remarks', cur.RemarkId, { evaluationId: e.EvaluationId, studentId: st.StudentId }); return ok_({ remarkId: cur.RemarkId }); }
    if (mine.length >= REMARKS_PER_STUDENT) conflict_('A student can have at most ' + REMARKS_PER_STUDENT + ' remarks per evaluation.');
    if (mine.some(function (m) { return lc_(m.remark) === lc_(text); })) conflict_('This remark is already added for the student.');
    var id = dbInsert_('Remarks', { studentId: st.StudentId, evaluationId: e.EvaluationId, remark: text, updatedAt: nowIso_() }, 'rmk').RemarkId;
    audit_(session.email, 'REMARK_ADDED', 'Remarks', id, { evaluationId: e.EvaluationId, studentId: st.StudentId }); return ok_({ remarkId: id });
  });
}
function remarksDelete_(p, session) {
  var e = evalWritable_(vId_(p.evaluationId, 'Evaluation'), false); vId_(p.remarkId, 'Remark'); var m = dbFind_('Remarks', p.remarkId); if (!m || m.evaluationId !== e.EvaluationId) notFound_('Remark not found.');
  dbDeleteMany_('Remarks', (function () { var o = {}; o[m.RemarkId] = true; return o; })()); audit_(session.email, 'REMARK_DELETED', 'Remarks', m.RemarkId, { evaluationId: e.EvaluationId, studentId: m.studentId }); return ok_({});
}
