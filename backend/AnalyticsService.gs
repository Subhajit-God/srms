/**
 * AnalyticsService.gs — stage 17: grade distribution, class/subject analytics, trends, attendance-vs-performance, what-if.
 * Everything is READ-ONLY and computed live from saved marks (basis DRAFT until publication exists). Incomplete results are
 * never included in grade distributions or averages; they are counted and shown separately. Language is descriptive and neutral.
 */
var AN_MIN_SAMPLE = 5, AN_TOP_N = 10;

function anBands_() { return settingGet_('gradeBands', DEFAULT_GRADE_BANDS).slice().sort(function (a, b) { return b.min - a.min; }); }
function anSection_(c, p) {
  if (!p.sectionId) return ''; vId_(p.sectionId, 'Section'); if (!c.secs[p.sectionId]) bad_('Section is not valid for this class.'); return p.sectionId;
}
function anAvg_(arr) { return arr.length ? Math.floor(arr.reduce(function (a, b) { return a + b; }, 0) / arr.length * 100) / 100 : null; }
function anDist_(grades, bands) {
  var counts = {}; grades.forEach(function (g) { counts[g] = (counts[g] || 0) + 1; });
  return bands.map(function (b) { var n = counts[b.grade] || 0; return { grade: b.grade, min: b.min, max: b.max, count: n, percent: grades.length ? pctOf_(n, grades.length) : null }; });
}
function anPopulation_(c, sectionId, extra) {
  return 'Active students of Class ' + c.cls.className + (sectionId ? ', Section ' + c.secs[sectionId] : ', all sections') + ' in ' + c.e.evaluationName + (extra ? ' — ' + extra : '') + '. Results are calculated from saved marks (not yet published).';
}
function anStats_(rows) {
  var el = rows.filter(function (x) { return x.res.status !== RESULT_STATUS.INCOMPLETE; });
  return { students: rows.length, eligible: el.length, incomplete: rows.length - el.length, averagePercentage: anAvg_(el.map(function (x) { return x.res.percentage; })),
    highestPercentage: el.length ? Math.max.apply(null, el.map(function (x) { return x.res.percentage; })) : null, lowestPercentage: el.length ? Math.min.apply(null, el.map(function (x) { return x.res.percentage; })) : null };
}

function gradeDistributionData_(c, sectionId) {
  var bands = anBands_(), all = resultsCompute_(c, ''), rows = all.filter(function (x) { return !sectionId || x.student.sectionId === sectionId; });
  var el = rows.filter(function (x) { return x.res.status !== RESULT_STATUS.INCOMPLETE; }), st = {};
  rows.forEach(function (x) { st[x.res.status] = (st[x.res.status] || 0) + 1; });
  var overall = { included: el.length, excludedIncomplete: rows.length - el.length, total: rows.length, grades: anDist_(el.map(function (x) { return x.res.grade; }), bands) };
  var sections = Object.keys(c.secs).filter(function (k) { return !sectionId || k === sectionId; }).map(function (k) {
    var r = all.filter(function (x) { return x.student.sectionId === k; }), e = r.filter(function (x) { return x.res.status !== RESULT_STATUS.INCOMPLETE; });
    return { sectionId: k, sectionName: c.secs[k], included: e.length, excludedIncomplete: r.length - e.length, total: r.length, grades: anDist_(e.map(function (x) { return x.res.grade; }), bands) };
  }).sort(function (a, b) { return String(a.sectionName).localeCompare(String(b.sectionName)); });
  var subjects = c.columns.map(function (col) {
    var g = [], miss = 0; rows.forEach(function (x) { var s = x.res.subjects.filter(function (z) { return z.subjectId === col.subjectId; })[0]; if (s && s.obtained !== null && s.grade) g.push(s.grade); else miss++; });
    return { subjectId: col.subjectId, name: col.name, included: g.length, excludedMissing: miss, total: rows.length, grades: anDist_(g, bands) };
  });
  var order = [RESULT_STATUS.PASS, RESULT_STATUS.FAIL, RESULT_STATUS.COMPLETE, RESULT_STATUS.INCOMPLETE];
  return { overall: overall, sections: sections, subjects: subjects, statuses: order.filter(function (k) { return st[k]; }).map(function (k) { return { status: k, count: st[k] }; }), passRuleSet: settingGet_('resultRules', DEFAULT_SETTINGS.resultRules).passMarkPercent !== null || settingGet_('resultRules', DEFAULT_SETTINGS.resultRules).subjectPassPercent !== null };
}
function analyticsGradeDistribution_(p) {
  var c = marksCtx_(p, false), sectionId = anSection_(c, p), d = gradeDistributionData_(c, sectionId);
  return ok_({ evaluation: { id: c.e.EvaluationId, name: c.e.evaluationName, status: c.e.status }, class: { id: c.cls.ClassId, name: c.cls.className }, sectionId: sectionId, basis: 'DRAFT',
    population: anPopulation_(c, sectionId), denominator: 'Percentages use only students with every mark entered (the "included" count). Students with incomplete marks are excluded and shown separately.',
    overall: d.overall, sections: d.sections, subjects: d.subjects, statuses: d.statuses, passRuleSet: d.passRuleSet });
}

/** Academic-year comparison: same class name and same evaluation number across years. */
function analyticsYearComparison_(p) {
  var c = marksCtx_(p, false), bands = anBands_(), out = [];
  dbAll_('Academic_Years').sort(function (a, b) { return a.startDate < b.startDate ? -1 : 1; }).forEach(function (y) {
    var cl = dbAll_('Classes').filter(function (x) { return x.academicYearId === y.AcademicYearId && x.className === c.cls.className && x.status === STATUS.ACTIVE; })[0];
    var ev = dbAll_('Evaluations').filter(function (x) { return x.academicYearId === y.AcademicYearId && Number(x.sequence) === Number(c.e.sequence); })[0];
    if (!cl || !ev) return;
    var cc = marksCtx_({ evaluationId: ev.EvaluationId, classId: cl.ClassId }, false), rows = resultsCompute_(cc, ''), el = rows.filter(function (x) { return x.res.status !== RESULT_STATUS.INCOMPLETE; });
    out.push({ academicYear: { id: y.AcademicYearId, label: y.label }, students: rows.length, included: el.length, excludedIncomplete: rows.length - el.length, averagePercentage: anAvg_(el.map(function (x) { return x.res.percentage; })), grades: anDist_(el.map(function (x) { return x.res.grade; }), bands) });
  });
  return ok_({ className: c.cls.className, evaluationName: c.e.evaluationName, years: out, note: 'Compares the same class and evaluation number across academic years. Each year uses the grade bands configured now, and only students with complete marks.' });
}

function analyticsOverview_(p) {
  var c = marksCtx_(p, false), sectionId = anSection_(c, p), rows = resultsCompute_(c, sectionId), el = rows.filter(function (x) { return x.res.status !== RESULT_STATUS.INCOMPLETE; });
  var rules = settingGet_('resultRules', DEFAULT_SETTINGS.resultRules), thr = p.supportBelowPct === undefined || p.supportBelowPct === '' ? (rules.passMarkPercent !== null ? rules.passMarkPercent : 40) : vInt_(p.supportBelowPct, 'Support threshold', 1, 100);
  var st = anStats_(rows), hi = el.length ? Math.max.apply(null, el.map(function (x) { return cents_(x.res.total); })) : null, lo = el.length ? Math.min.apply(null, el.map(function (x) { return cents_(x.res.total); })) : null;
  var who = function (list) { return list.map(function (x) { return { studentId: x.student.StudentId, fullName: x.student.fullName, rollNo: x.student.rollNo, sectionName: c.secs[x.student.sectionId], total: x.res.total, fullMarks: x.res.fullMarks, percentage: x.res.percentage, grade: x.res.grade }; }); };
  var subjects = c.columns.map(function (col) {
    var v = []; rows.forEach(function (x) { var s = x.res.subjects.filter(function (z) { return z.subjectId === col.subjectId; })[0]; if (s && s.obtained !== null) v.push({ x: x, s: s }); });
    var best = v.length ? Math.max.apply(null, v.map(function (o) { return cents_(o.s.obtained); })) : null, worst = v.length ? Math.min.apply(null, v.map(function (o) { return cents_(o.s.obtained); })) : null;
    return { subjectId: col.subjectId, name: col.name, entered: v.length, missing: rows.length - v.length, full: v.length ? v[0].s.full : null, averageMarks: v.length ? Math.floor(v.reduce(function (a, o) { return a + cents_(o.s.obtained); }, 0) / v.length) / 100 : null, averagePercentage: anAvg_(v.map(function (o) { return o.s.percentage; })),
      highest: best === null ? null : best / 100, lowest: worst === null ? null : worst / 100, toppers: v.filter(function (o) { return cents_(o.s.obtained) === best; }).map(function (o) { return { studentId: o.x.student.StudentId, fullName: o.x.student.fullName, obtained: o.s.obtained }; }) };
  });
  var support = el.filter(function (x) { return x.res.percentage < thr || x.res.subjects.some(function (s) { return s.percentage !== null && s.percentage < thr; }); }).map(function (x) {
    return { studentId: x.student.StudentId, fullName: x.student.fullName, rollNo: x.student.rollNo, sectionName: c.secs[x.student.sectionId], percentage: x.res.percentage, subjectsBelow: x.res.subjects.filter(function (s) { return s.percentage !== null && s.percentage < thr; }).map(function (s) { return s.name + ' (' + s.percentage + '%)'; }) }; });
  return ok_({ evaluation: { id: c.e.EvaluationId, name: c.e.evaluationName }, class: { id: c.cls.ClassId, name: c.cls.className }, sectionId: sectionId, basis: 'DRAFT', population: anPopulation_(c, sectionId),
    stats: st, highestTotal: hi === null ? null : hi / 100, lowestTotal: lo === null ? null : lo / 100, classToppers: who(el.filter(function (x) { return cents_(x.res.total) === hi; })), subjects: subjects,
    supportThreshold: thr, supportList: support, supportNote: 'Students whose overall or any subject percentage is below ' + thr + '% may benefit from additional support. This is a prompt for teacher review, not a judgement, and only covers students with complete marks (' + st.incomplete + ' with incomplete marks are not assessed).' });
}

function analyticsClassComparison_(p) {
  var e = evalLoad_(vId_(p.evaluationId, 'Evaluation')), out = [];
  dbAll_('Classes').filter(function (x) { return x.academicYearId === e.academicYearId && x.status === STATUS.ACTIVE; }).sort(function (a, b) { return a.sortOrder - b.sortOrder; }).forEach(function (cl) {
    var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cl.ClassId }, false); if (!c.students.length) return; var s = anStats_(resultsCompute_(c, '')); s.classId = cl.ClassId; s.name = cl.className; out.push(s);
  });
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName }, classes: out, basis: 'DRAFT', note: 'Classes have different subjects and full marks, so compare percentages only as a general guide. Averages use students with complete marks.' });
}
function analyticsEvaluationComparison_(p) {
  var cl = dbFind_('Classes', vId_(p.classId, 'Class')); if (!cl) bad_('Class is not valid.'); var y = yearOrThrow_(cl.academicYearId), out = [], sectionId = '';
  dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId; }).sort(function (a, b) { return a.sequence - b.sequence; }).forEach(function (e) {
    var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cl.ClassId }, false); sectionId = anSection_(c, p); var s = anStats_(resultsCompute_(c, sectionId)); s.evaluationId = e.EvaluationId; s.name = e.evaluationName; s.sequence = Number(e.sequence); out.push(s);
  });
  return ok_({ class: { id: cl.ClassId, name: cl.className }, academicYear: { id: y.AcademicYearId, label: y.label }, sectionId: sectionId, evaluations: out, basis: 'DRAFT', note: 'Each evaluation may cover different content and full marks. Averages use students with complete marks in that evaluation.' });
}

/** Trend across the evaluations of a year (normally three) and most-improved students. */
function analyticsTrend_(p) {
  var cl = dbFind_('Classes', vId_(p.classId, 'Class')); if (!cl) bad_('Class is not valid.'); var y = yearOrThrow_(cl.academicYearId);
  var evs = dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId; }).sort(function (a, b) { return a.sequence - b.sequence; }), per = [], sectionId = '', secs = {};
  evs.forEach(function (e) { var c = marksCtx_({ evaluationId: e.EvaluationId, classId: cl.ClassId }, false); secs = c.secs; sectionId = anSection_(c, p); var m = {}; resultsCompute_(c, sectionId).forEach(function (x) { m[lc_(x.student.StudentId)] = x; }); per.push({ e: e, m: m, c: c }); });
  var base = per.length ? per[0].c : null, students = base ? base.students.filter(function (s) { return !sectionId || s.sectionId === sectionId; }) : [];
  var rows = students.map(function (s) {
    var pct = per.map(function (q) { var x = q.m[lc_(s.StudentId)]; return x && x.res.status !== RESULT_STATUS.INCOMPLETE ? x.res.percentage : null; }), done = pct.map(function (v, i) { return v === null ? null : i; }).filter(function (v) { return v !== null; });
    var change = done.length >= 2 ? r2_(pct[done[done.length - 1]] - pct[done[0]]) : null;
    return { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionName: secs[s.sectionId], percentages: pct, evaluationsComplete: done.length, change: change, direction: change === null ? 'Not enough data' : change > 0 ? 'Higher' : change < 0 ? 'Lower' : 'Same' };
  });
  var imp = rows.filter(function (r) { return r.change !== null && r.change > 0; }).sort(function (a, b) { return b.change - a.change; }), cut = imp.length > AN_TOP_N ? imp[AN_TOP_N - 1].change : -1;
  return ok_({ class: { id: cl.ClassId, name: cl.className }, academicYear: { id: y.AcademicYearId, label: y.label }, evaluations: evs.map(function (e) { return { id: e.EvaluationId, name: e.evaluationName, sequence: Number(e.sequence) }; }), sectionId: sectionId, basis: 'DRAFT', rows: rows,
    mostImproved: imp.filter(function (r) { return r.change >= cut; }), notEnoughData: rows.filter(function (r) { return r.change === null; }).length,
    note: 'Change = percentage in the latest complete evaluation minus the earliest complete one, in percentage points. Students with fewer than two complete evaluations are not compared. Ties at the cut-off are all shown.' });
}

function analyticsStudentHistory_(p) {
  var sid = vStr_(p.studentId, 'Student ID', 30, true), y = yearOrThrow_(vId_(p.academicYearId, 'Academic year'));
  var st = dbAll_('Students').filter(function (s) { return lc_(s.StudentId) === lc_(sid) && s.academicYearId === y.AcademicYearId; })[0]; if (!st) notFound_('Student not found in this academic year.');
  var evs = dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId; }).sort(function (a, b) { return a.sequence - b.sequence; });
  var out = evs.map(function (e) {
    var c = marksCtx_({ evaluationId: e.EvaluationId, classId: st.classId }, false), x = resultsCompute_(c, '').filter(function (r) { return lc_(r.student.StudentId) === lc_(st.StudentId); })[0], r = x ? x.res : null;
    return { evaluationId: e.EvaluationId, name: e.evaluationName, status: r ? r.status : 'INCOMPLETE', total: r ? r.total : null, fullMarks: r ? r.fullMarks : null, percentage: r ? r.percentage : null, grade: r ? r.grade : null, missing: r ? r.missing : [],
      subjects: r ? r.subjects.map(function (s) { return { name: s.name, obtained: s.obtained, full: s.full, percentage: s.percentage, grade: s.grade }; }) : [] };
  });
  var cls = dbFind_('Classes', st.classId);
  return ok_({ student: { studentId: st.StudentId, fullName: st.fullName, className: cls ? cls.className : '', rollNo: st.rollNo }, academicYear: { id: y.AcademicYearId, label: y.label }, evaluations: out, basis: 'DRAFT' });
}

/* ---------- attendance vs academic performance ---------- */
function anPearson_(xs, ys) {
  var n = xs.length, mx = xs.reduce(function (a, b) { return a + b; }, 0) / n, my = ys.reduce(function (a, b) { return a + b; }, 0) / n, sxy = 0, sxx = 0, syy = 0;
  for (var i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); syy += (ys[i] - my) * (ys[i] - my); }
  if (sxx === 0 || syy === 0) return null; return Math.round(sxy / Math.sqrt(sxx * syy) * 100) / 100;
}
function attendancePerformanceData_(p) {
  var c = marksCtx_(p, false), sectionId = anSection_(c, p), y = yearOrThrow_(c.e.academicYearId), today = todayIso_();
  var from = p.from ? vDate_(p.from, 'From', true) : y.startDate, to = p.to ? vDate_(p.to, 'To', true) : (c.e.examDate && c.e.examDate >= from && c.e.examDate <= today ? c.e.examDate : (today < y.endDate ? today : y.endDate));
  if (from > to) bad_('"From" date cannot be after "To" date.');
  var a = attSummaryData_({ classId: c.cls.ClassId, sectionId: sectionId || undefined, from: from, to: to }), cfg = a.cfg, attBy = {}; a.rows.forEach(function (r) { attBy[lc_(r.studentId)] = r.calc; });
  var rk = {}; rankEvaluation_(c, 'CLASS').rows.forEach(function (o) { rk[lc_(o.x.s.StudentId)] = { rank: o.x.rank, isTie: o.x.isTie }; });
  var base = resultsCompute_(c, sectionId), rows = [], pts = [];
  var avgAll = anAvg_(base.filter(function (x) { return x.res.status !== RESULT_STATUS.INCOMPLETE; }).map(function (x) { return x.res.percentage; }));
  base.forEach(function (x) {
    var s = x.student, k = attBy[lc_(s.StudentId)] || { recorded: 0, counted: 0, present: 0, absent: 0, excluded: 0, byStatus: {}, percentage: null, enoughData: false, belowThreshold: false }, r = x.res, reasons = [];
    if (r.status === RESULT_STATUS.INCOMPLETE) reasons.push('Marks incomplete'); if (!k.enoughData) reasons.push('Fewer than ' + cfg.minRecordedDays + ' counted attendance days');
    var flags = []; if (!reasons.length) { if (k.belowThreshold && avgAll !== null && r.percentage < avgAll) flags.push('Lower attendance and below class average — for staff review'); else if (k.belowThreshold) flags.push('Attendance below ' + cfg.warnThresholdPct + '% — for staff review'); }
    var row = { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionName: c.secs[s.sectionId], recordedDays: k.recorded, countedDays: k.counted, present: k.present, absent: k.absent, excusedOrExcluded: k.excluded, byStatus: k.byStatus, attendancePercentage: k.enoughData ? k.percentage : null,
      total: r.total, fullMarks: r.fullMarks, percentage: r.percentage, grade: r.grade, rank: rk[lc_(s.StudentId)] ? rk[lc_(s.StudentId)].rank : null, rankIsTie: rk[lc_(s.StudentId)] ? rk[lc_(s.StudentId)].isTie : false, included: !reasons.length, exclusionReasons: reasons, flags: flags };
    rows.push(row); if (!reasons.length) pts.push({ x: k.percentage, y: r.percentage, id: s.StudentId, name: s.fullName });
  });
  var thr = cfg.warnThresholdPct, bandDefs = [{ label: 'Below ' + thr + '%', f: function (v) { return v < thr; } }, { label: thr + '% to below 90%', f: function (v) { return v >= thr && v < 90; } }, { label: '90% and above', f: function (v) { return v >= 90; } }];
  if (thr >= 90) bandDefs = [{ label: 'Below ' + thr + '%', f: function (v) { return v < thr; } }, { label: thr + '% and above', f: function (v) { return v >= thr; } }];
  var bands = bandDefs.map(function (b) { var m = pts.filter(function (q) { return b.f(q.x); }); return { label: b.label, students: m.length, averagePercentage: anAvg_(m.map(function (q) { return q.y; })) }; });
  var r = pts.length >= AN_MIN_SAMPLE ? anPearson_(pts.map(function (q) { return q.x; }), pts.map(function (q) { return q.y; })) : null;
  var word = r === null ? null : Math.abs(r) < 0.3 ? 'weak' : Math.abs(r) < 0.6 ? 'moderate' : 'strong';
  return { c: c, a: a, from: from, to: to, rows: rows, pts: pts, bands: bands, r: r, word: word, cfg: cfg };
}
function analyticsAttendancePerformance_(p) {
  var d = attendancePerformanceData_(p), ex = d.rows.filter(function (x) { return !x.included; }), n = d.pts.length;
  return ok_({ evaluation: { id: d.c.e.EvaluationId, name: d.c.e.evaluationName, examDate: d.c.e.examDate || '' }, class: { id: d.c.cls.ClassId, name: d.c.cls.className }, sectionId: d.c.sectionId || (p.sectionId || ''), basis: 'DRAFT',
    attendanceRange: { from: d.from, to: d.to }, instructionalDays: d.a.instructionalDays, sampleSize: n, totalStudents: d.rows.length, excluded: ex.length, minRecordedDays: d.cfg.minRecordedDays, warnThresholdPct: d.cfg.warnThresholdPct,
    exclusions: { marksIncomplete: ex.filter(function (x) { return x.exclusionReasons.indexOf('Marks incomplete') >= 0; }).length, attendanceInsufficient: ex.filter(function (x) { return x.exclusionReasons.length && x.exclusionReasons.some(function (z) { return /Fewer than/.test(z); }); }).length },
    correlation: d.r, association: d.word, minSample: AN_MIN_SAMPLE, bands: d.bands, rows: d.rows, points: d.pts.map(function (q) { return { x: q.x, y: q.y, studentId: q.id, name: q.name }; }),
    explanation: attExplain_(d.cfg),
    caution: 'This is a descriptive comparison for authorised staff. A pattern between attendance and marks does not show that one caused the other, and no student is penalised or labelled by it. Students with incomplete marks or too few attendance days are left out rather than compared misleadingly.' +
      (n < AN_MIN_SAMPLE ? ' Fewer than ' + AN_MIN_SAMPLE + ' students qualify, so no correlation figure is shown.' : '') });
}

/* ---------- what-if (never saved) ---------- */
function analyticsWhatIf_(p) {
  var c = marksCtx_(p, false), sid = vStr_(p.studentId, 'Student ID', 30, true), s = c.students.filter(function (x) { return lc_(x.StudentId) === lc_(sid); })[0]; if (!s) notFound_('Student is not an active student of this class.');
  var changes = Array.isArray(p.changes) ? p.changes : []; if (changes.length > 40) bad_('Too many changes.');
  var bands = settingGet_('gradeBands', DEFAULT_GRADE_BANDS), rules = settingGet_('resultRules', DEFAULT_SETTINGS.resultRules), idx = marksIndex_(c.e.EvaluationId), marks = {}, seen = {}, errs = [];
  c.columns.forEach(function (col) { var m = idx[markKey_(s.StudentId, col.subjectId)]; marks[col.subjectId] = { theoryMarks: m ? m.theoryMarks : '', practicalMarks: m ? m.practicalMarks : '' }; });
  var current = calcResult_(c.columns, JSON.parse(JSON.stringify(marks)), bands, rules);
  changes.forEach(function (ch) {
    ch = ch || {}; var col = c.columns.filter(function (x) { return x.subjectId === ch.subjectId; })[0]; if (!col) { errs.push('A subject is not assigned to this class.'); return; } if (seen[col.subjectId]) { errs.push(col.name + ' appears twice.'); return; } seen[col.subjectId] = true;
    [['theory', 'theoryMarks', col.componentType !== COMPONENT.PRACTICAL, col.fullTheory, 'Theory'], ['practical', 'practicalMarks', col.componentType !== COMPONENT.THEORY, col.fullPractical, 'Practical']].forEach(function (k) {
      var v = ch[k[0]]; if (v === undefined || v === null || v === '') return; if (!k[2]) { errs.push(col.name + ' has no ' + k[4].toLowerCase() + ' component.'); return; }
      try { marks[col.subjectId][k[1]] = parseMark_(v, k[3]); } catch (e) { errs.push(col.name + ' ' + k[4].toLowerCase() + ' ' + e.message + '.'); } });
  });
  if (errs.length) bad_(errs.slice(0, 4).join(' '));
  var hyp = calcResult_(c.columns, marks, bands, rules), others = rankEligible_(c).filter(function (x) { return lc_(x.s.StudentId) !== lc_(s.StudentId); });
  var rankOf = function (r) { if (r.status === RESULT_STATUS.INCOMPLETE) return null; var t = cents_(r.total); return 1 + others.filter(function (x) { return x.totalC > t; }).length; };
  var tiedWith = function (r) { if (r.status === RESULT_STATUS.INCOMPLETE) return 0; var t = cents_(r.total); return others.filter(function (x) { return x.totalC === t; }).length; };
  var out = function (r, rank, ties) { return { status: r.status, total: r.total, fullMarks: r.fullMarks, percentage: r.percentage, grade: r.grade, missing: r.missing, failReasons: r.failReasons || [], estimatedRank: rank, tiedWithOthers: ties }; };
  return ok_({ hypothetical: true, label: 'HYPOTHETICAL — not saved, not official, never published', student: { studentId: s.StudentId, fullName: s.fullName }, evaluation: { id: c.e.EvaluationId, name: c.e.evaluationName }, rankedAmong: others.length + 1,
    current: out(current, rankOf(current), tiedWith(current)), hypotheticalResult: out(hyp, rankOf(hyp), tiedWith(hyp)),
    note: 'Estimated rank compares the hypothetical total with the other students\' saved totals in the whole class (only students with complete marks). Equal totals share a rank; nothing is written to marks, results or rankings.' });
}

/* ---------- exports ---------- */
function analyticsExport_(p, session) {
  var report = vEnum_(p.report, 'Report', ['grade', 'attendance']), sheets, name, e, cls;
  if (report === 'grade') {
    var c = marksCtx_(p, false), sectionId = anSection_(c, p), d = gradeDistributionData_(c, sectionId), hdr = ['Grade', 'Range', 'Students', 'Percent of included'];
    var grid = function (g) { return g.grades.map(function (x) { return [x.grade, x.min + '-' + x.max, x.count, x.percent === null ? '' : x.percent]; }); };
    var o = [hdr].concat(grid(d.overall)); o.push([]); o.push(['Included (all marks entered)', '', d.overall.included]); o.push(['Excluded (incomplete)', '', d.overall.excludedIncomplete]); o.push([anPopulation_(c, sectionId)]);
    var sec = [['Section'].concat(hdr)]; d.sections.forEach(function (s) { grid(s).forEach(function (r) { sec.push([s.sectionName].concat(r)); }); });
    var sub = [['Subject'].concat(hdr, ['Excluded (missing)'])]; d.subjects.forEach(function (s) { grid(s).forEach(function (r, i) { sub.push([s.name].concat(r, [i === 0 ? s.excludedMissing : ''])); }); });
    sheets = [{ name: 'Overall', rows: o, headerRows: 1, widths: [28, 10, 10, 18] }, { name: 'By section', rows: sec, headerRows: 1, widths: [12, 8, 10, 10, 18] }, { name: 'By subject', rows: sub, headerRows: 1, widths: [22, 8, 10, 10, 18, 18] }];
    name = 'Grade_Distribution_Class_' + String(c.cls.className).replace(/[^A-Za-z0-9_-]/g, '_') + '_' + String(c.e.evaluationName).substring(0, 3).replace(/[^A-Za-z0-9]/g, '') + '.xlsx'; e = c.e; cls = c.cls;
  } else {
    var a = attendancePerformanceData_(p), rows = [['Roll No', 'Student ID', 'Full Name', 'Section', 'Recorded days', 'Counted days', 'Present', 'Absent', 'Excluded days', 'Attendance %', 'Total', 'Full marks', 'Marks %', 'Grade', 'Rank', 'Included in comparison', 'Reason left out', 'For staff review']];
    a.rows.forEach(function (r) { rows.push([r.rollNo, r.studentId, r.fullName, r.sectionName, r.recordedDays, r.countedDays, r.present, r.absent, r.excusedOrExcluded, r.attendancePercentage === null ? '' : r.attendancePercentage, r.total === null ? '' : r.total, r.fullMarks === null ? '' : r.fullMarks, r.percentage === null ? '' : r.percentage, r.grade || '', r.rank === null ? '' : r.rank + (r.rankIsTie ? ' (tie)' : ''), r.included ? 'Yes' : 'No', r.exclusionReasons.join('; '), r.flags.join('; ')]); });
    rows.push([]); rows.push(['Attendance period: ' + a.from + ' to ' + a.to + '. Evaluation: ' + a.c.e.evaluationName + '. Students compared: ' + a.pts.length + ' of ' + a.rows.length + '.']); rows.push(['Descriptive only; a pattern does not show cause. Unrecorded days are never counted as absences.']);
    sheets = [{ name: 'Attendance vs marks', rows: rows, headerRows: 1, widths: [8, 14, 26, 8, 9, 9, 8, 8, 10, 11, 8, 9, 9, 7, 9, 12, 36, 40] }];
    name = 'Attendance_vs_Performance_Class_' + String(a.c.cls.className).replace(/[^A-Za-z0-9_-]/g, '_') + '_' + String(a.c.e.evaluationName).substring(0, 3).replace(/[^A-Za-z0-9]/g, '') + '.xlsx'; e = a.c.e; cls = a.c.cls;
  }
  var blob = xlsxBuild_(sheets, name);
  dbInsert_('Document_Log', { docType: 'ANALYTICS_' + report.toUpperCase() + '_EXPORT', fileId: '', params: JSON.stringify({ evaluation: e.evaluationName, class: cls.className }), createdAt: nowIso_(), actor: session.email }, 'doc');
  audit_(session.email, 'ANALYTICS_EXPORTED', 'Evaluations', e.EvaluationId, { report: report, classId: cls.ClassId });
  return ok_({ fileName: name, base64: Utilities.base64Encode(blob.getBytes()) });
}
