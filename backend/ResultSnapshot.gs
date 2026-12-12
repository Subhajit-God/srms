/**
 * ResultSnapshot.gs — immutable published-result snapshots.
 * A snapshot is a self-contained copy of one student's result for one evaluation at the moment of publication, so later edits to
 * marks never change what was published. Published_Results.validityStatus: VALID (current), SUPERSEDED (replaced by a newer
 * version), WITHDRAWN (rolled back). `version` is the evaluation's deployment version. The public checker and QR verification read
 * these rows; see DeploymentService.gs for the administrator workflow (health gate, confirmation, correction, rollback).
 */
var SNAP_VALID = 'VALID', SNAP_SUPERSEDED = 'SUPERSEDED', SNAP_WITHDRAWN = 'WITHDRAWN';

function snapshotBuild_(c, x, rank, remarks) {
  var y = c._year || (c._year = yearOrThrow_(c.e.academicYearId)), s = x.student, r = x.res;
  return {
    student: { studentId: s.StudentId, fullName: s.fullName, className: c.cls.className, sectionName: c.secs[s.sectionId] || '', rollNo: s.rollNo, fatherName: s.fatherName || '', motherName: s.motherName || '' },
    academicYear: y.label, evaluation: { name: c.e.evaluationName, sequence: Number(c.e.sequence) },
    subjects: r.subjects.map(function (z) { return { name: z.name, componentType: z.componentType, theory: z.theory, practical: z.practical, fullTheory: z.fullTheory, fullPractical: z.fullPractical, obtained: z.obtained, full: z.full, percentage: z.percentage, grade: z.grade }; }),
    total: r.total, fullMarks: r.fullMarks, percentage: r.percentage, grade: r.grade, status: r.status, failReasons: r.failReasons || [],
    rank: rank ? rank.rank : null, rankIsTie: rank ? !!rank.isTie : false, remarks: remarks || []
  };
}

/** New snapshots for every COMPLETE/PASS/FAIL student of every class of the evaluation (nothing is written). */
function snapshotPlan_(e) {
  var rem = {}; dbAll_('Remarks').forEach(function (m) { if (m.evaluationId === e.EvaluationId) (rem[lc_(m.studentId)] = rem[lc_(m.studentId)] || []).push(m.remark); });
  var items = [], skipped = 0;
  dbAll_('Classes').filter(function (cl) { return cl.academicYearId === e.academicYearId && cl.status === STATUS.ACTIVE; }).forEach(function (cl) {
    var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cl.ClassId }, false), rk = {};
    rankEvaluation_(c, 'CLASS').rows.forEach(function (o) { rk[lc_(o.x.s.StudentId)] = o.x; });
    resultsCompute_(c, '').forEach(function (x) {
      if (x.res.status === RESULT_STATUS.INCOMPLETE) { skipped++; return; }
      items.push({ studentId: x.student.StudentId, snap: snapshotBuild_(c, x, rk[lc_(x.student.StudentId)], rem[lc_(x.student.StudentId)]) });
    });
  });
  return { items: items, skipped: skipped };
}
function snapshotCurrent_(evaluationId) {
  var cur = {}; dbAll_('Published_Results').forEach(function (p) { if (p.evaluationId === evaluationId && p.validityStatus === SNAP_VALID) cur[lc_(p.studentId)] = p; }); return cur;
}
/** Differences between the current VALID snapshots and a plan: what a new version would change. */
function snapshotDiff_(evaluationId, plan) {
  var cur = snapshotCurrent_(evaluationId), seen = {}, changes = [], same = 0;
  plan.items.forEach(function (it) {
    seen[lc_(it.studentId)] = true; var old = cur[lc_(it.studentId)]; if (!old) { changes.push({ studentId: it.studentId, kind: 'ADDED', new: { total: it.snap.total, percentage: it.snap.percentage, grade: it.snap.grade, rank: it.snap.rank } }); return; }
    var o; try { o = JSON.parse(old.snapshotJson); } catch (e) { o = {}; }
    var ch = (o.subjects || []).filter(function (s, i) { var n = it.snap.subjects[i]; return !n || n.name !== s.name || n.theory !== s.theory || n.practical !== s.practical; }).map(function (s) { return s.name; });
    var meta = o.total !== it.snap.total || o.grade !== it.snap.grade || o.status !== it.snap.status || o.rank !== it.snap.rank || JSON.stringify(o.remarks || []) !== JSON.stringify(it.snap.remarks || []) || o.student.fullName !== it.snap.student.fullName || ch.length;
    if (!meta) { same++; return; }
    changes.push({ studentId: it.studentId, kind: 'CHANGED', old: { total: o.total, percentage: o.percentage, grade: o.grade, rank: o.rank }, new: { total: it.snap.total, percentage: it.snap.percentage, grade: it.snap.grade, rank: it.snap.rank }, subjectsChanged: ch, remarksChanged: JSON.stringify(o.remarks || []) !== JSON.stringify(it.snap.remarks || []) });
  });
  Object.keys(cur).forEach(function (k) { if (!seen[k]) changes.push({ studentId: cur[k].studentId, kind: 'REMOVED' }); });
  return { changes: changes, unchanged: same };
}
/** Writes a plan as a new version: supersedes current VALID rows, inserts the new ones, marks the evaluation PUBLISHED. */
function snapshotCommit_(e, plan, version, actor) {
  var now = nowIso_(), patches = {}; dbAll_('Published_Results').forEach(function (p) { if (p.evaluationId === e.EvaluationId && p.validityStatus === SNAP_VALID) patches[p.SnapshotId] = { validityStatus: SNAP_SUPERSEDED }; });
  var inserts = plan.items.map(function (it) { return { studentId: it.studentId, evaluationId: e.EvaluationId, version: version, publishedAt: now, validityStatus: SNAP_VALID, verificationToken: 'vt_' + (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), snapshotJson: JSON.stringify(it.snap) }; });
  dbUpdateMany_('Published_Results', patches); dbInsertMany_('Published_Results', inserts, 'snp');
  dbUpdate_('Evaluations', e.EvaluationId, { status: EVAL_STATUS.PUBLISHED, updatedAt: now });
  return inserts.length;
}
/** Test/foundation helper: publish without gates. NOT reachable from any API action. */
function snapshotPublishInternal_(evaluationId, actor, version) {
  var e = evalLoad_(evaluationId), plan = snapshotPlan_(e), ver = version || (dbAll_('Published_Results').filter(function (p) { return p.evaluationId === e.EvaluationId; }).reduce(function (m, p) { return Math.max(m, Number(p.version)); }, 0) + 1);
  var n = snapshotCommit_(e, plan, ver, actor); audit_(actor || 'system', 'SNAPSHOTS_PUBLISHED', 'Evaluations', e.EvaluationId, { snapshots: n, skippedIncomplete: plan.skipped });
  return { published: n, skippedIncomplete: plan.skipped };
}
