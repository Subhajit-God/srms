/**
 * RankingService.gs — stage 14: ranking, ties, toppers, merit lists (computed live from saved marks = DRAFT basis).
 * Ties are never broken silently: tied students share a rank and are flagged until the administrator resolves them
 * with a reason. Only students with COMPLETE marks are ranked. Resolutions are stored in `Rankings`
 * (scope key + JSON of the tied group) and every change is written to `Rank_Adjustments` and the Audit Log.
 */

function rankScopeKey_(scope, evId, classId, sectionId) { return scope + '|' + evId + '|' + classId + '|' + (scope === 'SECTION' ? sectionId : ''); }
function rankScope_(p) {
  var s = p.scope ? vEnum_(p.scope, 'Ranking scope', ['CLASS', 'SECTION']) : settingGet_('rankingScope', 'CLASS');
  return s === 'SECTION' ? 'SECTION' : 'CLASS';
}
function cents_(n) { return Math.round(Number(n) * 100); }

/** Eligible rows of a class/evaluation: [{s, res, totalC}] */
function rankEligible_(c) {
  return resultsCompute_(c, '').filter(function (x) { return x.res.status !== RESULT_STATUS.INCOMPLETE; })
    .map(function (x) { return { s: x.student, res: x.res, totalC: cents_(x.res.total) }; });
}

/** Rank one pool. Returns rows with rank (competition ranking 1,2,2,4), tie groups, and applied manual resolutions. */
function rankPool_(pool, resolutions) {
  var rows = pool.slice().sort(function (a, b) { return (b.totalC - a.totalC) || (Number(a.s.rollNo) - Number(b.s.rollNo)) || String(a.s.StudentId).localeCompare(String(b.s.StudentId)); });
  var groups = [], i = 0;
  while (i < rows.length) {
    var j = i; while (j + 1 < rows.length && rows[j + 1].totalC === rows[i].totalC) j++;
    var base = i + 1;
    for (var k = i; k <= j; k++) { rows[k].rank = base; rows[k].isTie = j > i; rows[k].resolved = false; }
    if (j > i) {
      var members = rows.slice(i, j + 1).map(function (r) { return r.s.StudentId; }), g = { total: rows[i].totalC, rank: base, members: members, resolved: false, stale: false };
      var rel = resolutions.filter(function (r) { return r.total === rows[i].totalC; });
      if (rel.length) {
        var same = rel.length === members.length && rel.every(function (r) { return members.some(function (m) { return lc_(m) === lc_(r.studentId); }); });
        if (same) {
          rel.sort(function (a, b) { return a.rank - b.rank; });
          rel.forEach(function (r) { var row = rows.slice(i, j + 1).filter(function (x) { return lc_(x.s.StudentId) === lc_(r.studentId); })[0]; row.rank = r.rank; row.isTie = false; row.resolved = true; });
          g.resolved = true;
        } else g.stale = true;
      }
      groups.push(g);
    }
    i = j + 1;
  }
  rows.sort(function (a, b) { return (a.rank - b.rank) || (Number(a.s.rollNo) - Number(b.s.rollNo)); });
  return { rows: rows, groups: groups };
}

function loadResolutions_(key) {
  return dbAll_('Rankings').filter(function (r) { return r.scope === key; }).map(function (r) {
    var d = {}; try { d = JSON.parse(r.resolution); } catch (e) {}
    return { id: r.RankingId, studentId: r.studentId, rank: Number(r.rank), total: d.total };
  });
}

function rankRowOut_(x, c) {
  return { rank: x.rank, isTie: x.isTie, resolved: x.resolved, studentId: x.s.StudentId, fullName: x.s.fullName, className: c.cls.className, sectionName: c.secs[x.s.sectionId], sectionId: x.s.sectionId,
    rollNo: x.s.rollNo, total: x.res.total, fullMarks: x.res.fullMarks, percentage: x.res.percentage, grade: x.res.grade, status: x.res.status };
}

/** Class/section ranking for one evaluation. */
function rankEvaluation_(c, scope) {
  var elig = rankEligible_(c), allCount = c.students.length, out = [], groups = [];
  var pools = {};
  if (scope === 'SECTION') elig.forEach(function (x) { (pools[x.s.sectionId] = pools[x.s.sectionId] || []).push(x); }); else pools['*'] = elig;
  Object.keys(pools).sort(function (a, b) { return String(c.secs[a]).localeCompare(String(c.secs[b])); }).forEach(function (pk) {
    var res = loadResolutions_(rankScopeKey_(scope, c.e.EvaluationId, c.cls.ClassId, pk)), r = rankPool_(pools[pk], res);
    r.rows.forEach(function (x) { out.push({ x: x, pool: pk }); });
    r.groups.forEach(function (g) { g.pool = pk; g.sectionName = scope === 'SECTION' ? c.secs[pk] : null; groups.push(g); });
  });
  return { rows: out, groups: groups, eligible: elig.length, ineligible: allCount - elig.length };
}

function rankingList_(p) {
  var kind = p.kind === 'year' ? 'year' : 'evaluation';
  if (kind === 'year') return rankingYear_(p);
  var c = marksCtx_(p, false), scope = rankScope_(p), sectionId = '';
  if (p.sectionId) { vId_(p.sectionId, 'Section'); if (!c.secs[p.sectionId]) bad_('Section is not valid for this class.'); sectionId = p.sectionId; }
  var r = rankEvaluation_(c, scope);
  var rows = r.rows.filter(function (o) { return !sectionId || o.x.s.sectionId === sectionId; }).map(function (o) { return rankRowOut_(o.x, c); });
  return ok_({ kind: 'evaluation', evaluation: { id: c.e.EvaluationId, name: c.e.evaluationName, status: c.e.status }, class: { id: c.cls.ClassId, name: c.cls.className }, scope: scope, rows: rows,
    ties: r.groups.map(function (g) { return { rank: g.rank, members: g.members, resolved: g.resolved, outdatedResolution: g.stale, sectionName: g.sectionName }; }),
    eligible: r.eligible, ineligible: r.ineligible, basis: 'DRAFT', meritListPublic: settingGet_('meritListPublic', false),
    note: 'Based on saved marks (draft). Only students with all marks entered are ranked. Students with equal totals share a rank and are flagged until you resolve the tie.' });
}

/** Academic-year merit list for one class: total of all three evaluations, only for students complete in every one. */
function rankingYear_(p) {
  vId_(p.classId, 'Class'); var cls = dbFind_('Classes', p.classId); if (!cls) bad_('Class is not valid.');
  var y = yearOrThrow_(cls.academicYearId), evs = dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId; }).sort(function (a, b) { return a.sequence - b.sequence; });
  var per = evs.map(function (e) { var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cls.ClassId }, false); return { c: c, items: rankEligible_(c) }; });
  var base = per[0].c, sectionId = '';
  if (p.sectionId) { vId_(p.sectionId, 'Section'); if (!base.secs[p.sectionId]) bad_('Section is not valid for this class.'); sectionId = p.sectionId; }
  var pool = [];
  base.students.forEach(function (s) {
    var totalC = 0, full = 0, ok = true;
    per.forEach(function (e) { var it = e.items.filter(function (x) { return lc_(x.s.StudentId) === lc_(s.StudentId); })[0]; if (!it) ok = false; else { totalC += it.totalC; full += cents_(it.res.fullMarks); } });
    if (ok) { var pct = pctOf_(totalC / 100, full / 100); pool.push({ s: s, totalC: totalC, res: { total: totalC / 100, fullMarks: full / 100, percentage: pct, grade: gradeFor_(pct, settingGet_('gradeBands', DEFAULT_GRADE_BANDS)), status: 'COMPLETE' } }); }
  });
  var r = rankPool_(pool, []);
  var rows = r.rows.filter(function (x) { return !sectionId || x.s.sectionId === sectionId; }).map(function (x) { return rankRowOut_(x, base); });
  return ok_({ kind: 'year', academicYear: { id: y.AcademicYearId, label: y.label }, class: { id: cls.ClassId, name: cls.className }, scope: 'CLASS', rows: rows, ties: r.groups.map(function (g) { return { rank: g.rank, members: g.members, resolved: false }; }),
    eligible: pool.length, ineligible: base.students.length - pool.length, basis: 'DRAFT', meritListPublic: settingGet_('meritListPublic', false),
    note: 'Total of all three evaluations. Only students with every mark entered in all three evaluations are ranked. Ties are flagged; manual tie resolution is available for single evaluations.' });
}

function rankingResolveTie_(p, session) {
  requireRecentReauth_(p.sessionToken);
  var c = marksCtx_(p, true), scope = rankScope_(p), reason = vStr_(p.reason, 'Reason', 300, true);
  if (reason.length < 5) bad_('Please give a reason of at least 5 characters.');
  if (!Array.isArray(p.order) || p.order.length < 2 || p.order.length > 50) bad_('Provide the tied students in their new order.');
  return withLock_(function () {
    var r = rankEvaluation_(c, scope), order = p.order.map(function (x) { return String(x); });
    var g = r.groups.filter(function (gr) { return gr.members.some(function (m) { return lc_(m) === lc_(order[0]); }); })[0];
    if (!g) conflict_('That student is not part of a tie. Reload the page.');
    var uniq = {}; order.forEach(function (o) { uniq[lc_(o)] = true; });
    if (Object.keys(uniq).length !== order.length || order.length !== g.members.length || !g.members.every(function (m) { return uniq[lc_(m)]; })) bad_('The order must list every tied student exactly once.');
    var key = rankScopeKey_(scope, c.e.EvaluationId, c.cls.ClassId, g.pool), stored = g.members.map(function (m) { return m; });
    var old = dbAll_('Rankings').filter(function (x) { if (x.scope !== key) return false; var d = {}; try { d = JSON.parse(x.resolution); } catch (e) {} return d.total === g.total; }), del = {}; old.forEach(function (x) { del[x.RankingId] = true; });
    var now = nowIso_(), names = {}; c.students.forEach(function (s) { names[lc_(s.StudentId)] = s.StudentId; });
    var rows = [], adj = [];
    order.forEach(function (sid, i) {
      var id = newId_('rnk'), canon = names[lc_(sid)];
      rows.push({ RankingId: id, SnapshotId: '', studentId: canon, rank: g.rank + i, isTie: 'false', scope: key, resolution: JSON.stringify({ total: g.total, manual: true }) });
      adj.push({ RankingId: id, reason: reason, oldRank: g.rank, newRank: g.rank + i, actor: session.email, timestamp: now });
    });
    dbDeleteMany_('Rankings', del); dbInsertMany_('Rankings', rows, 'rnk'); dbInsertMany_('Rank_Adjustments', adj, 'adj');
    audit_(session.email, 'RANK_TIE_RESOLVED', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, scope: scope, students: order.length, firstRank: g.rank, reason: reason });
    return ok_({ resolved: order.length, firstRank: g.rank });
  });
}

function rankingClearResolution_(p, session) {
  requireRecentReauth_(p.sessionToken);
  var c = marksCtx_(p, true), scope = rankScope_(p), sid = vStr_(p.studentId, 'Student ID', 30, true), reason = vStr_(p.reason, 'Reason', 300, true);
  if (reason.length < 5) bad_('Please give a reason of at least 5 characters.');
  return withLock_(function () {
    var mine = dbAll_('Rankings').filter(function (x) { return x.scope.indexOf(scope + '|' + c.e.EvaluationId + '|' + c.cls.ClassId + '|') === 0 && lc_(x.studentId) === lc_(sid); })[0];
    if (!mine) conflict_('There is no manual resolution for this student.');
    var d = {}; try { d = JSON.parse(mine.resolution); } catch (e) {}
    var group = dbAll_('Rankings').filter(function (x) { if (x.scope !== mine.scope) return false; var q = {}; try { q = JSON.parse(x.resolution); } catch (e) {} return q.total === d.total; }), del = {}, now = nowIso_(), adj = [];
    group.forEach(function (x) { del[x.RankingId] = true; adj.push({ RankingId: x.RankingId, reason: 'Resolution removed: ' + reason, oldRank: x.rank, newRank: '', actor: session.email, timestamp: now }); });
    dbInsertMany_('Rank_Adjustments', adj, 'adj'); dbDeleteMany_('Rankings', del);
    audit_(session.email, 'RANK_TIE_RESOLUTION_REMOVED', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, scope: scope, students: group.length, reason: reason });
    return ok_({ removed: group.length });
  });
}

/** Toppers: class, section, subject and evaluation-wise. Ties are all listed, never cut to one. */
function rankingToppers_(p) {
  var c = marksCtx_(p, false), cls = rankEvaluation_(c, 'CLASS'), sec = rankEvaluation_(c, 'SECTION'), idx = {};
  var pick = function (o) { return { studentId: o.x.s.StudentId, fullName: o.x.s.fullName, sectionName: c.secs[o.x.s.sectionId], rollNo: o.x.s.rollNo, total: o.x.res.total, fullMarks: o.x.res.fullMarks, percentage: o.x.res.percentage, grade: o.x.res.grade, tie: o.x.isTie }; };
  var classTop = cls.rows.filter(function (o) { return o.x.rank === 1; }).map(pick);
  var sectionTop = []; Object.keys(c.secs).sort(function (a, b) { return String(c.secs[a]).localeCompare(String(c.secs[b])); }).forEach(function (sid) {
    sectionTop.push({ sectionName: c.secs[sid], toppers: sec.rows.filter(function (o) { return o.pool === sid && o.x.rank === 1; }).map(pick) });
  });
  var comp = resultsCompute_(c, ''), subjectTop = c.columns.map(function (col) {
    var best = -1, list = [];
    comp.forEach(function (x) { var s = x.res.subjects.filter(function (z) { return z.subjectId === col.subjectId; })[0]; if (!s || s.obtained === null) return; var v = cents_(s.obtained); if (v > best) { best = v; list = []; } if (v === best) list.push({ studentId: x.student.StudentId, fullName: x.student.fullName, sectionName: c.secs[x.student.sectionId], obtained: s.obtained, full: s.full, percentage: s.percentage, grade: s.grade }); });
    return { subjectId: col.subjectId, subject: col.name, toppers: list };
  });
  var evs = dbAll_('Evaluations').filter(function (e) { return e.academicYearId === c.e.academicYearId; }).sort(function (a, b) { return a.sequence - b.sequence; });
  var evalTop = evs.map(function (e) { var ce = marksCtx_({ evaluationId: e.EvaluationId, classId: c.cls.ClassId }, false), r = rankEvaluation_(ce, 'CLASS'); return { evaluation: e.evaluationName, toppers: r.rows.filter(function (o) { return o.x.rank === 1; }).map(function (o) { return { studentId: o.x.s.StudentId, fullName: o.x.s.fullName, total: o.x.res.total, fullMarks: o.x.res.fullMarks, percentage: o.x.res.percentage, tie: o.x.isTie }; }) }; });
  return ok_({ class: { id: c.cls.ClassId, name: c.cls.className }, evaluation: c.e.evaluationName, classTopper: classTop, sectionToppers: sectionTop, subjectToppers: subjectTop, evaluationToppers: evalTop, eligible: cls.eligible });
}

/** Overall merit across classes for one evaluation — only students with the SAME grand full marks are compared. */
function rankingOverall_(p) {
  var e = evalLoad_(p.evaluationId), classes = dbAll_('Classes').filter(function (x) { return x.academicYearId === e.academicYearId && x.status === STATUS.ACTIVE; }).sort(function (a, b) { return a.sortOrder - b.sortOrder; });
  var groups = {};
  classes.forEach(function (cl) {
    var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cl.ClassId }, false);
    rankEligible_(c).forEach(function (x) { var k = String(cents_(x.res.fullMarks)); (groups[k] = groups[k] || { fullMarks: x.res.fullMarks, classes: {}, pool: [] }); groups[k].classes[cl.className] = true; x.c = c; groups[k].pool.push(x); });
  });
  var out = Object.keys(groups).sort(function (a, b) { return Number(b) - Number(a); }).map(function (k) {
    var g = groups[k], r = rankPool_(g.pool, []);
    return { fullMarks: g.fullMarks, classes: Object.keys(g.classes), comparable: true, rows: r.rows.map(function (x) { return rankRowOut_(x, x.c); }), ties: r.groups.length };
  });
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName }, groups: out, basis: 'DRAFT',
    note: 'Students are compared only with others who have the same grand full marks in this evaluation. Classes with different full marks appear in separate lists.' });
}

/* ---------- exports ---------- */
function rankingExport_(p, session) {
  var d = rankingList_(p); if (!d.ok) return d; d = d.data;
  var rows = [['Rank', 'Tie', 'Student Name', 'Student ID', 'Class', 'Section', 'Roll No', 'Total', 'Full Marks', 'Percentage', 'Grade', 'Status']];
  d.rows.forEach(function (r) { rows.push([r.rank, r.isTie ? 'TIE - unresolved' : (r.resolved ? 'Resolved manually' : ''), r.fullName, r.studentId, r.className, r.sectionName, r.rollNo, r.total, r.fullMarks, r.percentage, r.grade, r.status]); });
  var title = d.kind === 'year' ? 'Academic year merit list' : d.evaluation.name + ' merit list';
  var blob = xlsxBuild_([{ name: 'Merit list', rows: rows, headerRows: 1, widths: [7, 16, 28, 14, 8, 9, 9, 9, 11, 12, 8, 12] }, { name: 'Details', rows: [[title], ['Class ' + d.class.name], ['Scope: ' + d.scope], ['Basis: draft results from saved marks'], [d.note]], widths: [110] }], 'merit.xlsx');
  audit_(session.email, 'MERIT_LIST_EXPORTED', 'Classes', d.class.id, { kind: d.kind, rows: d.rows.length });
  return ok_({ fileName: 'Merit_List_' + (d.kind === 'year' ? 'Year' : d.evaluation.name.substring(0, 3).replace(/[^A-Za-z0-9]/g, '')) + '_Class_' + String(d.class.name).replace(/[^A-Za-z0-9_-]/g, '_') + '.xlsx', base64: Utilities.base64Encode(blob.getBytes()), count: d.rows.length });
}

function rankingPdf_(p, session) {
  var r = rankingList_(p); if (!r.ok) return r; var d = r.data;
  if (!d.rows.length) bad_('There are no ranked students yet, so there is nothing to print.');
  var prof = getProfile_() || {}, doc = pdfNew_(842, 595), warnings = [], pdfCfg = settingGet_('pdfSettings', DEFAULT_SETTINGS.pdfSettings);
  var logoIdx = -1; if (prof.logoFileId) { try { var img = pdfParseImage_(DriveApp.getFileById(prof.logoFileId).getBlob().getBytes()); if (img) logoIdx = pdfAddImage_(doc, img); else warnings.push('The school logo format cannot be placed in the PDF (use JPEG or PNG without transparency).'); } catch (e) {} }
  var logo = logoIdx >= 0 ? doc.images[logoIdx] : null;
  var yearLabel = d.kind === 'year' ? d.academicYear.label : yearOrThrow_(dbFind_('Evaluations', d.evaluation.id).academicYearId).label;
  var title = (d.kind === 'year' ? 'ACADEMIC YEAR MERIT LIST' : 'MERIT LIST — ' + d.evaluation.name.toUpperCase()), M = 36, W = 842 - 2 * M, ROW = 20, THEAD = 24, FOOT = 26;
  var cols = [{ h: 'Rank', w: 44, a: 'center' }, { h: 'Student Name', w: 190 }, { h: 'Student ID', w: 90 }, { h: 'Class', w: 44, a: 'center' }, { h: 'Sec', w: 40, a: 'center' }, { h: 'Roll', w: 44, a: 'center' }, { h: 'Total', w: 62, a: 'right' }, { h: 'Full', w: 62, a: 'right' }, { h: '%', w: 66, a: 'right' }, { h: 'Grade', w: 56, a: 'center' }];
  var used = 0; cols.forEach(function (c) { used += c.w; }); cols.push({ h: 'Remarks', w: W - used });
  var addr = [prof.address, prof.district, prof.state, prof.pinCode].filter(function (x) { return x; }).join(', ');
  var tieNote = d.ties.some(function (t) { return !t.resolved; }) ? 'T = tied total, rank not yet resolved by the administrator.' : '';
  var hdr1 = 100, hdrN = 40, sig = 56 + (tieNote ? 12 : 0), avail = function (first) { return 595 - 2 * M - FOOT - (first ? hdr1 : hdrN) - THEAD; };
  var pages = [], i = 0; while (i < d.rows.length) { var cap = Math.max(1, Math.floor(avail(!pages.length) / ROW)); pages.push(d.rows.slice(i, i + cap)); i += cap; }
  if (avail(pages.length === 1) - pages[pages.length - 1].length * ROW < sig) pages.push([]);
  pages.forEach(function (rows, pi) {
    var pg = pdfPage_(doc), top = M;
    if (pi === 0) {
      if (logo) { var sc = Math.min(54 / logo.w, 54 / logo.h); pdfImage_(doc, pg, logoIdx, M, top + (54 - logo.h * sc) / 2, logo.w * sc, logo.h * sc); }
      pdfText_(doc, pg, M, top + 14, pdfFit_(prof.schoolName || 'School name not set', 16, true, W - 130), 16, true, 'center', W); pdfText_(doc, pg, M, top + 28, pdfFit_(addr, 9, false, W - 130), 9, false, 'center', W);
      pdfText_(doc, pg, M, top + 54, title, 12, true, 'center', W);
      pdfText_(doc, pg, M, top + 72, 'Academic Year: ' + yearLabel + '     Class: ' + d.class.name + '     Scope: ' + (d.scope === 'SECTION' ? 'Class + Section' : 'Whole class') + '     Ranked students: ' + d.eligible, 10, false, 'center', W);
      pdfText_(doc, pg, M, top + 86, 'Draft ranking from saved marks — not an official published result', 8, false, 'center', W); top += hdr1;
    } else { pdfText_(doc, pg, M, top + 12, pdfFit_(prof.schoolName || '', 10, true, W / 2), 10, true); pdfText_(doc, pg, M, top + 12, title + '  |  Class ' + d.class.name, 9, false, 'right', W); pdfLine_(doc, pg, M, top + 20, M + W, top + 20, 0.5); top += hdrN; }
    var x = M; cols.forEach(function (c) { pdfRect_(doc, pg, x, top, c.w, THEAD, 0.8); pdfText_(doc, pg, x, top + 16, c.h, 9, true, 'center', c.w); x += c.w; });
    var ry = top + THEAD;
    rows.forEach(function (r) {
      var vals = [r.rank + (r.isTie ? ' T' : ''), r.fullName, r.studentId, r.className, r.sectionName, r.rollNo, r.total, r.fullMarks, r.percentage + '%', r.grade, r.resolved ? 'Tie resolved' : ''], cx = M;
      cols.forEach(function (c, ci) { pdfRect_(doc, pg, cx, ry, c.w, ROW, 0.5); var t = pdfFit_(String(vals[ci]), 9, false, c.w - 8); pdfText_(doc, pg, cx + (c.a ? 0 : 4), ry + 14, t, 9, false, c.a || 'left', c.w - (c.a === 'right' ? 4 : 0)); cx += c.w; });
      ry += ROW;
    });
    if (pi === pages.length - 1) { var by = ry + 14; if (tieNote) { pdfText_(doc, pg, M, by, tieNote, 8, false); by += 12; } by += 26; pdfText_(doc, pg, M, by, 'Prepared by: ______________________', 10, false); pdfText_(doc, pg, M + 330, by, 'Head of institution: ______________________', 10, false); }
    pdfLine_(doc, pg, M, 595 - M - 14, M + W, 595 - M - 14, 0.4); pdfText_(doc, pg, M, 595 - M - 3, pdfFit_(pdfCfg.footerText || '', 8, false, W - 140), 8, false); pdfText_(doc, pg, M, 595 - M - 3, 'Page ' + (pi + 1) + ' of ' + pages.length, 8, false, 'right', W);
  });
  if (doc.lost) warnings.push(doc.lost + ' character(s) in a script the PDF fonts do not cover (only Latin and Bengali are supported) were printed as "?".');
  var bytes = pdfFinish_(doc, title + ' - Class ' + d.class.name);
  dbInsert_('Document_Log', { docType: 'MERIT_LIST', fileId: '', params: JSON.stringify({ kind: d.kind, class: d.class.name, rows: d.rows.length }), createdAt: nowIso_(), actor: session.email }, 'doc');
  audit_(session.email, 'MERIT_LIST_PDF_GENERATED', 'Classes', d.class.id, { kind: d.kind, rows: d.rows.length });
  return ok_({ fileName: 'Merit_List_' + (d.kind === 'year' ? 'Year' : d.evaluation.name.substring(0, 3).replace(/[^A-Za-z0-9]/g, '')) + '_Class_' + String(d.class.name).replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', base64: Utilities.base64Encode(bytes), pages: pages.length, warnings: warnings });
}
