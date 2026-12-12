/**
 * AttendanceService.gs — stage 15: daily class attendance (one record per student per date; session is always "DAY").
 * An unrecorded date is never an absence. Existing records change only through a correction with a reason.
 */
var ATT_MAX_ENTRIES = 600;

function todayIso_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function attConfig_() { return settingGet_('attendanceConfig', DEFAULT_SETTINGS.attendanceConfig); }
function attSets_(cfg) {
  var all = {}, num = {}, den = {}; cfg.statuses.forEach(function (s) { all[s.code] = s; if (s.inNumerator) num[s.code] = true; if (s.inDenominator) den[s.code] = true; });
  return { all: all, num: num, den: den };
}

function attCtx_(p, forWrite) {
  vId_(p.classId, 'Class');
  var cls = dbFind_('Classes', p.classId); if (!cls) bad_('Class is not valid.');
  var y = yearOrThrow_(cls.academicYearId);
  if (forWrite) openYearOrThrow_(y.AcademicYearId);
  if (p.academicYearId && p.academicYearId !== y.AcademicYearId) bad_('Class does not belong to the selected academic year.');
  var secs = {}; dbAll_('Sections').forEach(function (s) { if (s.classId === cls.ClassId) secs[s.SectionId] = s.sectionName; });
  var sectionId = '';
  if (p.sectionId) { vId_(p.sectionId, 'Section'); if (!secs[p.sectionId]) bad_('Section is not valid for this class.'); sectionId = p.sectionId; }
  var students = dbAll_('Students').filter(function (s) { return s.academicYearId === y.AcademicYearId && s.classId === cls.ClassId && s.status === STATUS.ACTIVE && (!sectionId || s.sectionId === sectionId); })
    .sort(function (a, b) { return String(secs[a.sectionId]).localeCompare(String(secs[b.sectionId])) || (Number(a.rollNo) - Number(b.rollNo)); });
  return { y: y, cls: cls, secs: secs, sectionId: sectionId, students: students };
}
function attDate_(v, y, label) {
  var d = vDate_(v, label || 'Date', true);
  if (d < y.startDate || d > y.endDate) bad_('Date must fall inside the academic year (' + y.startDate + ' to ' + y.endDate + ').');
  if (d > todayIso_()) bad_('Attendance cannot be recorded for a future date.');
  return d;
}
function attRecords_(yearId, studentIds, from, to) {
  var ids = null; if (studentIds) { ids = {}; studentIds.forEach(function (s) { ids[lc_(s)] = true; }); }
  return dbAll_('Attendance').filter(function (r) { return r.academicYearId === yearId && (!ids || ids[lc_(r.studentId)]) && (!from || r.date >= from) && (!to || r.date <= to); });
}

/** Load a class/date: every active student with their status or "unmarked". */
function attendanceDay_(p) {
  var c = attCtx_(p, false), date = attDate_(p.date, c.y), cfg = attConfig_();
  var recs = {}; attRecords_(c.y.AcademicYearId, c.students.map(function (s) { return s.StudentId; }), date, date).forEach(function (r) { recs[lc_(r.studentId)] = r; });
  var rows = c.students.map(function (s) { var r = recs[lc_(s.StudentId)]; return { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionName: c.secs[s.sectionId], status: r ? r.status : '', version: r ? r.updatedAt : '' }; });
  var marked = rows.filter(function (r) { return r.status !== ''; }).length;
  return ok_({ date: date, class: { id: c.cls.ClassId, name: c.cls.className }, statuses: cfg.statuses, rows: rows, total: rows.length, marked: marked, unmarked: rows.length - marked,
    dayState: !rows.length ? 'NO_STUDENTS' : marked === 0 ? 'NOT_RECORDED' : marked === rows.length ? 'COMPLETE' : 'PARTIAL', locked: c.y.status !== 'OPEN' });
}

function attendanceSave_(p, session) {
  var c = attCtx_(p, true), date = attDate_(p.date, c.y), cfg = attConfig_(), sets = attSets_(cfg);
  var entries = Array.isArray(p.entries) ? p.entries : []; if (entries.length > ATT_MAX_ENTRIES) bad_('Too many entries in one save.');
  var remaining = '';
  if (p.remainingStatus) {
    remaining = vStr_(p.remainingStatus, 'Status for remaining students', 3, true).toUpperCase();
    if (!sets.all[remaining]) bad_('Unknown attendance status for remaining students.');
    if (p.confirmRemaining !== true) bad_('Marking all remaining students needs your explicit confirmation.');
  }
  if (!entries.length && !remaining) bad_('There is nothing to save.');
  return withLock_(function () {
    var stu = {}; c.students.forEach(function (s) { stu[lc_(s.StudentId)] = s; });
    var recs = {}; attRecords_(c.y.AcademicYearId, null, date, date).forEach(function (r) { recs[lc_(r.studentId)] = r; });
    var seen = {}, errors = [], add = [], fix = [], same = 0, reasonNeeded = false, now = nowIso_(), reason = p.reason ? vStr_(p.reason, 'Reason', 300, false) : '';
    entries.forEach(function (e) {
      e = e || {}; var s = stu[lc_(String(e.studentId))];
      if (!s) { errors.push({ studentId: e.studentId, message: 'Student is not an active student of this class' + (c.sectionId ? ' and section' : '') + '.' }); return; }
      if (seen[lc_(s.StudentId)]) { errors.push({ studentId: s.StudentId, message: s.fullName + ' appears twice.' }); return; } seen[lc_(s.StudentId)] = true;
      if (e.status === '' || e.status === null || e.status === undefined) return;                                // unmarked stays unmarked
      var code = String(e.status).toUpperCase(); if (!sets.all[code]) { errors.push({ studentId: s.StudentId, message: s.fullName + ': unknown attendance status.' }); return; }
      var cur = recs[lc_(s.StudentId)];
      if (cur) {
        if (String(cur.updatedAt) !== String(e.version || '')) { errors.push({ studentId: s.StudentId, message: s.fullName + ': this record was changed since you loaded it. Reload and try again.' }); return; }
        if (cur.status === code) { same++; return; }
        reasonNeeded = true; fix.push({ cur: cur, code: code, s: s });
      } else {
        if (e.version) { errors.push({ studentId: s.StudentId, message: s.fullName + ': record no longer exists. Reload and try again.' }); return; }
        add.push({ s: s, code: code });
      }
    });
    if (remaining) c.students.forEach(function (s) { if (!seen[lc_(s.StudentId)] && !recs[lc_(s.StudentId)]) add.push({ s: s, code: remaining }); });
    if (errors.length) { var r = fail_('ATTENDANCE_INVALID', errors.length + ' problem(s); nothing was saved. ' + errors.slice(0, 4).map(function (x) { return x.message; }).join(' ')); r.error.details = errors.slice(0, 100); return r; }
    if (reasonNeeded && reason.length < 5) return fail_('CORRECTION_REASON_REQUIRED', fix.length + ' saved record(s) would change. Enter a reason (at least 5 characters) for the correction.');
    var inserts = add.map(function (a) { return { AttendanceId: newId_('att'), studentId: a.s.StudentId, academicYearId: c.y.AcademicYearId, date: date, session: 'DAY', status: a.code, updatedAt: now, updatedBy: session.email }; });
    var patches = {}, undo = {}, corr = [];
    fix.forEach(function (f) {
      patches[f.cur.AttendanceId] = { status: f.code, updatedAt: now, updatedBy: session.email }; undo[f.cur.AttendanceId] = { status: f.cur.status, updatedAt: f.cur.updatedAt, updatedBy: f.cur.updatedBy };
      corr.push({ CorrectionId: newId_('cor'), attendanceId: f.cur.AttendanceId, oldStatus: f.cur.status, newStatus: f.code, reason: reason, actor: session.email, timestamp: now });
    });
    try { dbInsertMany_('Attendance', inserts, 'att'); dbUpdateMany_('Attendance', patches); dbInsertMany_('Attendance_Corrections', corr, 'cor'); }
    catch (e) {
      var im = {}, cm = {}; inserts.forEach(function (x) { im[x.AttendanceId] = true; }); corr.forEach(function (x) { cm[x.CorrectionId] = true; }); var ok = true;
      try { dbDeleteMany_('Attendance', im); dbUpdateMany_('Attendance', undo); dbDeleteMany_('Attendance_Corrections', cm); } catch (e2) { ok = false; }
      audit_(session.email, ok ? 'ATTENDANCE_WRITE_ROLLED_BACK' : 'ATTENDANCE_WRITE_PARTIAL', 'Classes', c.cls.ClassId, { date: date });
      return fail_('WRITE_FAILED', ok ? 'Attendance could not be saved and every change was undone. Please try again.' : 'The save failed part-way and could not be undone. Reload and check the day; see the Audit Log.');
    }
    audit_(session.email, fix.length ? 'ATTENDANCE_CORRECTED' : 'ATTENDANCE_SAVED', 'Classes', c.cls.ClassId, { date: date, created: inserts.length, corrected: fix.length, reason: fix.length ? reason : undefined, markedRemaining: remaining || undefined });
    return ok_({ created: inserts.length, corrected: fix.length, unchanged: same });
  });
}

/** One student's records for the year (or a range) with correction history. */
function attendanceHistory_(p) {
  var sid = vStr_(p.studentId, 'Student ID', 30, true), yid = vId_(p.academicYearId, 'Academic year'); var y = yearOrThrow_(yid);
  var st = dbAll_('Students').filter(function (s) { return lc_(s.StudentId) === lc_(sid) && s.academicYearId === y.AcademicYearId; })[0]; if (!st) notFound_('Student not found in this academic year.');
  var from = p.from ? vDate_(p.from, 'From', true) : '', to = p.to ? vDate_(p.to, 'To', true) : '', cfg = attConfig_(), sets = attSets_(cfg);
  var recs = attRecords_(y.AcademicYearId, [st.StudentId], from, to).sort(function (a, b) { return a.date < b.date ? -1 : 1; }), byId = {}; recs.forEach(function (r) { byId[r.AttendanceId] = r; });
  var corr = dbAll_('Attendance_Corrections').filter(function (x) { return byId[x.attendanceId]; }).sort(function (a, b) { return a.timestamp < b.timestamp ? 1 : -1; }).map(function (x) { return { date: byId[x.attendanceId].date, oldStatus: x.oldStatus, newStatus: x.newStatus, reason: x.reason, actor: x.actor, timestamp: x.timestamp }; });
  return ok_({ student: { studentId: st.StudentId, fullName: st.fullName }, statuses: cfg.statuses, records: recs.map(function (r) { return { date: r.date, status: r.status, updatedAt: r.updatedAt }; }), corrections: corr, summary: attCalc_(recs, sets, cfg) });
}

/** Percentage rules: numerator = statuses that count as present; denominator = statuses that count in total days. Unrecorded dates are never counted. */
function attCalc_(recs, sets, cfg) {
  var by = {}, present = 0, den = 0, excluded = 0;
  recs.forEach(function (r) { by[r.status] = (by[r.status] || 0) + 1; if (sets.den[r.status]) den++; else excluded++; if (sets.num[r.status]) present++; });
  var enough = den >= cfg.minRecordedDays, pct = den ? pctOf_(present, den) : null;
  return { recorded: recs.length, counted: den, present: present, absent: den - present, excluded: excluded, byStatus: by, percentage: enough ? pct : null, enoughData: enough, belowThreshold: enough && pct !== null && pct < cfg.warnThresholdPct };
}
function attExplain_(cfg) {
  var n = cfg.statuses.filter(function (s) { return s.inNumerator; }).map(function (s) { return s.label; }), d = cfg.statuses.filter(function (s) { return s.inDenominator; }).map(function (s) { return s.label; }), x = cfg.statuses.filter(function (s) { return !s.inDenominator; }).map(function (s) { return s.label; });
  return 'Percentage = days counted as present (' + n.join(', ') + ') ÷ days counted in total (' + d.join(', ') + ')' + (x.length ? '; ' + x.join(', ') + ' days are left out of the total' : '') + '. Dates with no attendance record are never counted. Percentages need at least ' + cfg.minRecordedDays + ' counted days. Students below ' + cfg.warnThresholdPct + '% are listed only for staff review.';
}

function attSummaryData_(p) {
  var c = attCtx_(p, false), cfg = attConfig_(), sets = attSets_(cfg), from = p.from ? attDate_(p.from, c.y, 'From') : c.y.startDate, to = p.to ? attDate_(p.to, c.y, 'To') : (todayIso_() < c.y.endDate ? todayIso_() : c.y.endDate);
  if (from > to) bad_('"From" date cannot be after "To" date.');
  var recs = attRecords_(c.y.AcademicYearId, c.students.map(function (s) { return s.StudentId; }), from, to), per = {}, dates = {};
  recs.forEach(function (r) { (per[lc_(r.studentId)] = per[lc_(r.studentId)] || []).push(r); dates[r.date] = true; });
  var rows = c.students.map(function (s) { var calc = attCalc_(per[lc_(s.StudentId)] || [], sets, cfg); return { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionName: c.secs[s.sectionId], calc: calc }; });
  var withPct = rows.filter(function (r) { return r.calc.percentage !== null; });
  return { c: c, cfg: cfg, from: from, to: to, rows: rows, instructionalDays: Object.keys(dates).length,
    classAverage: withPct.length ? Math.floor(withPct.reduce(function (a, r) { return a + r.calc.percentage; }, 0) / withPct.length * 100) / 100 : null, below: rows.filter(function (r) { return r.calc.belowThreshold; }).length, insufficient: rows.filter(function (r) { return !r.calc.enoughData; }).length };
}
function attendanceSummary_(p) {
  var d = attSummaryData_(p);
  return ok_({ class: { id: d.c.cls.ClassId, name: d.c.cls.className }, academicYear: { id: d.c.y.AcademicYearId, label: d.c.y.label }, from: d.from, to: d.to, instructionalDays: d.instructionalDays, classAverage: d.classAverage, belowThreshold: d.below, insufficientData: d.insufficient,
    warnThresholdPct: d.cfg.warnThresholdPct, minRecordedDays: d.cfg.minRecordedDays, explanation: attExplain_(d.cfg), statuses: d.cfg.statuses,
    rows: d.rows.map(function (r) { return { studentId: r.studentId, fullName: r.fullName, rollNo: r.rollNo, sectionName: r.sectionName, recorded: r.calc.recorded, counted: r.calc.counted, present: r.calc.present, absent: r.calc.absent, excluded: r.calc.excluded, byStatus: r.calc.byStatus, percentage: r.calc.percentage, enoughData: r.calc.enoughData, belowThreshold: r.calc.belowThreshold }; }) });
}

/** Monthly register: students x days. Blank = not recorded (never absent). */
function attMonth_(v) { var m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(v || '')); if (!m) bad_('Month must look like 2026-07.'); return { year: Number(m[1]), month: Number(m[2]), days: new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate(), key: v }; }
function attendanceRegister_(p) {
  var c = attCtx_(p, false), mo = attMonth_(p.month), cfg = attConfig_(), sets = attSets_(cfg);
  var from = mo.key + '-01', to = mo.key + '-' + ('0' + mo.days).slice(-2), recs = attRecords_(c.y.AcademicYearId, c.students.map(function (s) { return s.StudentId; }), from, to), grid = {}, recorded = {};
  recs.forEach(function (r) { (grid[lc_(r.studentId)] = grid[lc_(r.studentId)] || {})[Number(r.date.slice(8, 10))] = r.status; recorded[Number(r.date.slice(8, 10))] = true; });
  return ok_({ month: mo.key, days: mo.days, recordedDays: Object.keys(recorded).map(Number).sort(function (a, b) { return a - b; }), statuses: cfg.statuses, class: { id: c.cls.ClassId, name: c.cls.className },
    rows: c.students.map(function (s) { var g = grid[lc_(s.StudentId)] || {}, mine = Object.keys(g).map(function (d) { return { status: g[d] }; }), calc = attCalc_(mine, sets, { minRecordedDays: 1, warnThresholdPct: cfg.warnThresholdPct });
      return { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, sectionName: c.secs[s.sectionId], cells: g, present: calc.present, absent: calc.absent, excluded: calc.excluded }; }) });
}

/* ---------- exports ---------- */
function attendanceExport_(p, session) {
  var kind = p.kind === 'register' ? 'register' : 'summary', rows, sheetName, name, c;
  if (kind === 'register') {
    var r = attendanceRegister_(p).data, head = ['Roll No', 'Student ID', 'Full Name', 'Section']; for (var d = 1; d <= r.days; d++) head.push(d); head = head.concat(['Present', 'Absent', 'Excluded']);
    rows = [head]; r.rows.forEach(function (x) { var row = [x.rollNo, x.studentId, x.fullName, x.sectionName]; for (var k = 1; k <= r.days; k++) row.push(x.cells[k] || ''); rows.push(row.concat([x.present, x.absent, x.excluded])); });
    sheetName = 'Register ' + r.month; name = 'Attendance_Register_' + r.month + '_Class_' + String(r.class.name).replace(/[^A-Za-z0-9_-]/g, '_') + '.xlsx'; c = r.class;
  } else {
    var s = attendanceSummary_(p).data; rows = [['Roll No', 'Student ID', 'Full Name', 'Section', 'Recorded days', 'Counted days', 'Present', 'Absent', 'Excluded', 'Percentage', 'Review flag']];
    s.rows.forEach(function (x) { rows.push([x.rollNo, x.studentId, x.fullName, x.sectionName, x.recorded, x.counted, x.present, x.absent, x.excluded, x.percentage === null ? '' : x.percentage, x.belowThreshold ? 'Below ' + s.warnThresholdPct + '% - staff review' : (x.enoughData ? '' : 'Not enough recorded days')]); });
    rows.push([]); rows.push([s.explanation]); sheetName = 'Summary'; name = 'Attendance_Summary_Class_' + String(s.class.name).replace(/[^A-Za-z0-9_-]/g, '_') + '_' + s.from + '_to_' + s.to + '.xlsx'; c = s.class;
  }
  var blob = xlsxBuild_([{ name: sheetName, rows: rows, headerRows: 1, widths: [9, 14, 28, 9].concat(rows[0].slice(4).map(function () { return kind === 'register' ? 5 : 14; })) }], 'att.xlsx');
  audit_(session.email, 'ATTENDANCE_EXPORTED', 'Classes', c.id, { kind: kind, rows: rows.length - 1 });
  return ok_({ fileName: name, base64: Utilities.base64Encode(blob.getBytes()), count: rows.length - 1 });
}

function attPdfSpec_(c, title, lines, cols, rows, notes, sign) {
  var prof = getProfile_() || {}, logo = null, warn = [];
  if (prof.logoFileId) { try { logo = DriveApp.getFileById(prof.logoFileId).getBlob().getBytes(); } catch (e) { warn.push('The school logo could not be read.'); } }
  return { spec: { title: title, lines: lines, cols: cols, rows: rows, notes: notes, sign: sign, schoolName: prof.schoolName, address: [prof.address, prof.district, prof.state, prof.pinCode].filter(function (x) { return x; }).join(', '),
    footerText: (settingGet_('pdfSettings', DEFAULT_SETTINGS.pdfSettings).footerText || ''), logoBytes: logo, rowH: 20, headH: 24 }, warnings: warn };
}
function attPdfOut_(session, built, fileName, docType, cls, rowsN) {
  var out = pdfReport_(built.spec), warnings = built.warnings.slice();
  if (!built.spec.schoolName) warnings.push('School name is not set (Settings → School Profile).');
  if (out.lost) warnings.push(out.lost + ' character(s) in a script the PDF fonts do not cover (only Latin and Bengali are supported) were printed as "?".');
  dbInsert_('Document_Log', { docType: docType, fileId: '', params: JSON.stringify({ class: cls.name, rows: rowsN }), createdAt: nowIso_(), actor: session.email }, 'doc');
  audit_(session.email, docType + '_GENERATED', 'Classes', cls.id, { rows: rowsN, pages: out.pages });
  return ok_({ fileName: fileName, base64: Utilities.base64Encode(out.bytes), pages: out.pages, warnings: warnings });
}

/** Blank physical attendance register for a month: names and roll numbers printed, day boxes empty. */
function attendanceRegisterPdf_(p, session) {
  var c = attCtx_(p, false), mo = attMonth_(p.month); if (!c.students.length) bad_('This class has no active students, so there is nothing to print.');
  var W = 770, fixed = [{ h: 'Roll', w: 28, a: 'center' }, { h: 'Student ID', w: 62 }, { h: 'Full Name', w: 128 }], used = 28 + 62 + 128 + 36 + 36, dw = (W - used) / 31, cols = fixed.slice();
  for (var d = 1; d <= 31; d++) cols.push({ h: d <= mo.days ? String(d) : '', w: dw, a: 'center', hs: 7.5 }); cols.push({ h: 'P', w: 36, a: 'center' }, { h: 'A', w: 36, a: 'center' });
  var rows = c.students.map(function (s) { return [s.rollNo, s.StudentId, s.fullName]; });
  var built = attPdfSpec_(c, 'ATTENDANCE REGISTER', ['Academic Year: ' + c.y.label + '     Class: ' + c.cls.className + (c.sectionId ? '     Section: ' + c.secs[c.sectionId] : '') + '     Month: ' + mo.key + '     Students: ' + rows.length],
    cols, rows, ['Write the status code in each day box. ' + attConfig_().statuses.map(function (s) { return s.code + ' = ' + s.label; }).join(', ') + '. Leave a day blank if the class did not meet. P / A = total present / absent for the month.'], ['Class teacher', 'Checked by']);
  return attPdfOut_(session, built, 'Attendance_Register_' + mo.key + '_Class_' + String(c.cls.className).replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', 'ATTENDANCE_REGISTER_PDF', { id: c.cls.ClassId, name: c.cls.className }, rows.length);
}
function attendanceSummaryPdf_(p, session) {
  var d = attSummaryData_(p); if (!d.rows.length) bad_('This class has no active students, so there is nothing to print.');
  var cols = [{ h: 'Roll', w: 36, a: 'center' }, { h: 'Student ID', w: 80 }, { h: 'Full Name', w: 170 }, { h: 'Sec', w: 34, a: 'center' }, { h: 'Counted days', w: 62, a: 'right' }, { h: 'Present', w: 52, a: 'right' }, { h: 'Absent', w: 52, a: 'right' }, { h: 'Excluded', w: 54, a: 'right' }, { h: '%', w: 54, a: 'right' }]; var u = 0; cols.forEach(function (c) { u += c.w; }); cols.push({ h: 'For staff review', w: 770 - u });
  var rows = d.rows.map(function (r) { var k = r.calc; return [r.rollNo, r.studentId, r.fullName, r.sectionName, k.counted, k.present, k.absent, k.excluded, k.percentage === null ? '—' : k.percentage + '%', k.belowThreshold ? 'Below ' + d.cfg.warnThresholdPct + '%' : (k.enoughData ? '' : 'Not enough days')]; });
  var built = attPdfSpec_(d.c, 'ATTENDANCE SUMMARY', ['Academic Year: ' + d.c.y.label + '     Class: ' + d.c.cls.className + (d.c.sectionId ? '     Section: ' + d.c.secs[d.c.sectionId] : '') + '     From ' + d.from + ' to ' + d.to,
    'Days attendance was recorded: ' + d.instructionalDays + '     Class average: ' + (d.classAverage === null ? 'n/a' : d.classAverage + '%') + '     Below threshold: ' + d.below], cols, rows, [attExplain_(d.cfg).substring(0, 230), attExplain_(d.cfg).substring(230, 460), 'This list supports staff review only; it is not a disciplinary decision.'].filter(function (x) { return x; }), ['Prepared by', 'Head of institution']);
  return attPdfOut_(session, built, 'Attendance_Summary_Class_' + String(d.c.cls.className).replace(/[^A-Za-z0-9_-]/g, '_') + '_' + d.from + '_to_' + d.to + '.pdf', 'ATTENDANCE_SUMMARY_PDF', { id: d.c.cls.ClassId, name: d.c.cls.className }, rows.length);
}
