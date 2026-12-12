/** MarksImport.gs — stage 12: class-wise marks workbook (template, export, validated import). Blank cells never change saved marks. */

var MARKS_IMPORT_MAX_ROWS = 2000;
var MARKS_ID_HEADERS = [['roll no', 'Roll No'], ['student id', 'Student ID'], ['full name', 'Full Name'], ['section', 'Section']];

function marksTemplateCode_(c) { return sha256Hex_(c.e.EvaluationId + '|' + c.cls.ClassId).substring(0, 12); }
function marksColHeader_(col, comp) {
  var both = col.componentType === COMPONENT.BOTH;
  return col.name + ' (' + (comp === 't' ? 'Theory' : 'Practical') + ' /' + (comp === 't' ? col.fullTheory : col.fullPractical) + ')';
}
function marksMarkCols_(c) {          // ordered list of {col, comp, header}
  var out = [];
  c.columns.forEach(function (col) {
    if (col.componentType !== COMPONENT.PRACTICAL) out.push({ col: col, comp: 't', header: marksColHeader_(col, 't') });
    if (col.componentType !== COMPONENT.THEORY) out.push({ col: col, comp: 'p', header: marksColHeader_(col, 'p') });
  });
  return out;
}

function marksWorkbook_(c, p, withMarks, session) {
  var y = yearOrThrow_(c.e.academicYearId), sectionId = '';
  if (p.sectionId) { vId_(p.sectionId, 'Section'); if (!c.secs[p.sectionId]) bad_('Section is not valid for this class.'); sectionId = p.sectionId; }
  var mc = marksMarkCols_(c), idx = withMarks ? marksIndex_(c.e.EvaluationId) : {};
  var rows = [MARKS_ID_HEADERS.map(function (h) { return h[1]; }).concat(mc.map(function (x) { return x.header; }))];
  c.students.filter(function (s) { return !sectionId || s.sectionId === sectionId; }).forEach(function (s) {
    var m = [s.rollNo, s.StudentId, s.fullName, c.secs[s.sectionId]];
    mc.forEach(function (x) { var cur = idx[markKey_(s.StudentId, x.col.subjectId)]; var v = cur ? (x.comp === 't' ? cur.theoryMarks : cur.practicalMarks) : ''; m.push(v === '' ? '' : Number(v)); });
    rows.push(m);
  });
  var unlocked = []; mc.forEach(function (x, i) { unlocked.push(4 + i); });
  var info = [['Marks workbook — ' + (withMarks ? 'export' : 'template')], [''],
    ['Academic year', y.label], ['Evaluation', c.e.evaluationName], ['Class', c.cls.className], ['Template code', marksTemplateCode_(c)], [''],
    ['Type marks only in the white cells of the "Marks" sheet. The first four columns identify the student and are protected; do not change them.'],
    ['Leave a cell BLANK if the mark is not available. Blank cells never change saved marks and are never treated as zero. Type 0 only for a real zero.'],
    ['Marks must be numbers between 0 and the full marks in the column heading (up to 2 decimals). Formulas and text are rejected.'],
    ['The whole file is checked before anything is saved. If one cell is wrong, nothing is imported.'],
    ['Replacing an already saved mark needs your explicit confirmation after the preview. Submitted subjects are locked and cannot be imported until reopened.']];
  var blob = xlsxBuild_([{ name: 'Marks', rows: rows, headerRows: 1, widths: [9, 16, 28, 9].concat(mc.map(function () { return 18; })), protect: true, unlocked: unlocked },
                         { name: 'Details', rows: info, widths: [24, 60] }], 'marks.xlsx');
  var nm = 'Marks_' + (withMarks ? 'Export_' : 'Template_') + 'Class_' + c.cls.className.replace(/[^A-Za-z0-9_-]/g, '_') + '_' + c.e.evaluationName.substring(0, 3).replace(/[^A-Za-z0-9]/g, '') + '_' + y.label.replace(/[^A-Za-z0-9_-]/g, '_') + '.xlsx';
  return { fileName: nm, base64: Utilities.base64Encode(blob.getBytes()), count: rows.length - 1 };
}

function marksTemplate_(p, session) {
  var c = marksCtx_(p, true), r = marksWorkbook_(c, p, false, session);
  audit_(session.email, 'MARKS_TEMPLATE_DOWNLOADED', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId });
  return ok_(r);
}
function marksExport_(p, session) {
  var c = marksCtx_(p, false), r = marksWorkbook_(c, p, true, session);
  dbInsert_('Document_Log', { docType: 'MARKS_EXPORT', fileId: '', params: JSON.stringify({ evaluation: c.e.evaluationName, class: c.cls.className, rows: r.count }), createdAt: nowIso_(), actor: session.email }, 'doc');
  audit_(session.email, 'MARKS_EXPORTED', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, rows: r.count });
  return ok_(r);
}

/** Validate a whole workbook against the database. Never writes. */
function marksValidateWorkbook_(c, bytes) {
  var wb = xlsxParse_(bytes), errors = [], out = { errors: errors, totalRows: 0, work: [], newCells: 0, overwrites: 0, unchanged: 0, blankCells: 0, changes: [] };
  var E = function (row, column, message) { errors.push({ row: row, column: column, message: message }); };
  var details = wb.sheets.filter(function (s) { return lc_(s.name) === 'details'; })[0], sheet = wb.sheets.filter(function (s) { return lc_(s.name) === 'marks'; })[0];
  if (!sheet || !details) { E(1, '', 'This is not a marks workbook made by this system. Download the template for this class and evaluation.'); return out; }
  var code = ''; details.rows.forEach(function (r) { if (r && lc_(cellText_(r[0])) === 'template code') code = cellText_(r[1]); });
  if (code !== marksTemplateCode_(c)) { E(1, 'Details', 'This workbook was made for a different evaluation or class. Download the template for ' + c.e.evaluationName + ', Class ' + c.cls.className + '.'); return out; }
  var hdr = -1; for (var i = 0; i < sheet.rows.length; i++) if ((sheet.rows[i] || []).some(function (x) { return cellText_(x) !== ''; })) { hdr = i; break; }
  if (hdr < 0) { E(1, '', 'The Marks sheet is empty.'); return out; }
  var idCol = {}, markCol = {}, wanted = {};
  marksMarkCols_(c).forEach(function (x) { wanted[lc_(x.col.name) + '|' + x.comp] = x; });
  var seenMark = {};
  sheet.rows[hdr].forEach(function (cell, ci) {
    var h = cellText_(cell); if (!h) return;
    var nh = normHeader_(h), id = MARKS_ID_HEADERS.filter(function (x) { return x[0] === nh; })[0];
    if (id) { if (idCol[id[0]] !== undefined) E(hdr + 1, h, 'Column "' + h + '" appears more than once.'); else idCol[id[0]] = ci; return; }
    var m = /^(.+?)\s*\(\s*(theory|practical)\s*\/\s*([0-9]+(?:\.[0-9]+)?)\s*\)$/i.exec(h);
    if (!m) { E(hdr + 1, h, 'Column "' + h + '" is not recognised. Use the template.'); return; }
    var comp = lc_(m[2]) === 'theory' ? 't' : 'p', x = wanted[lc_(m[1]) + '|' + comp];
    if (!x) { E(hdr + 1, h, 'This subject/component is not part of Class ' + c.cls.className + ' in this evaluation.'); return; }
    var max = comp === 't' ? x.col.fullTheory : x.col.fullPractical;
    if (Number(m[3]) !== max) { E(hdr + 1, h, 'Full marks in this heading (' + m[3] + ') differ from the configured full marks (' + max + '). Download a fresh template.'); return; }
    if (seenMark[h]) { E(hdr + 1, h, 'Column "' + h + '" appears more than once.'); return; }
    seenMark[h] = true; markCol[ci] = x;
  });
  if (idCol['student id'] === undefined) E(hdr + 1, 'Student ID', 'The "Student ID" column is missing.');
  if (!Object.keys(markCol).length && !errors.length) E(hdr + 1, '', 'The workbook has no marks columns.');
  if (errors.length) return out;

  var stu = {}; c.students.forEach(function (s) { stu[lc_(s.StudentId)] = s; });
  var idx = marksIndex_(c.e.EvaluationId), sub = submissionIndex_(c.e.EvaluationId, c.cls.ClassId), seen = {}, items = {}, rows = [];
  for (var r = hdr + 1; r < sheet.rows.length; r++) { var row = sheet.rows[r] || []; if (row.some(function (x) { return cellText_(x) !== '' || (x && typeof x === 'object'); })) rows.push(r); }
  out.totalRows = rows.length;
  if (!rows.length) { E(hdr + 2, '', 'The workbook has no student rows.'); return out; }
  if (rows.length > MARKS_IMPORT_MAX_ROWS) { E(hdr + 2, '', 'Too many rows (limit ' + MARKS_IMPORT_MAX_ROWS + ').'); return out; }
  rows.forEach(function (r) {
    var row = sheet.rows[r], n = r + 1, before = errors.length;
    var cellOf = function (key) { return idCol[key] === undefined ? null : row[idCol[key]]; };
    if (typeof cellOf('student id') === 'object' && cellOf('student id')) { E(n, 'Student ID', 'Formulas are not allowed.'); return; }
    var sid = cellText_(cellOf('student id'));
    if (!sid) { E(n, 'Student ID', 'Student ID is required.'); return; }
    var s = stu[lc_(sid)];
    if (!s) { E(n, 'Student ID', 'No active student "' + sid + '" in Class ' + c.cls.className + '. The identity columns must not be edited.'); return; }
    if (seen[lc_(sid)]) { E(n, 'Student ID', 'Student ID "' + sid + '" appears again (first on row ' + seen[lc_(sid)] + ').'); return; }
    seen[lc_(sid)] = n;
    if (idCol['roll no'] !== undefined && cellText_(cellOf('roll no')) !== String(s.rollNo)) E(n, 'Roll No', 'Roll number does not match the saved record (' + s.rollNo + '). Identity columns must not be edited.');
    if (idCol['full name'] !== undefined && lc_(cellText_(cellOf('full name'))) !== lc_(String(s.fullName).trim())) E(n, 'Full Name', 'Name does not match the saved record. Identity columns must not be edited.');
    if (idCol['section'] !== undefined && lc_(cellText_(cellOf('section'))) !== lc_(String(c.secs[s.sectionId]))) E(n, 'Section', 'Section does not match the saved record (' + c.secs[s.sectionId] + ').');
    Object.keys(markCol).forEach(function (ci) {
      var x = markCol[ci], raw = row[ci], header = marksColHeader_(x.col, x.comp);
      if (raw && typeof raw === 'object') { E(n, header, 'Formulas and errors are not allowed in marks cells.'); return; }
      if (raw === null || raw === undefined || cellText_(raw) === '') { out.blankCells++; return; }
      var val; try { val = parseMark_(typeof raw === 'number' ? raw : cellText_(raw), x.comp === 't' ? x.col.fullTheory : x.col.fullPractical); } catch (e) { E(n, header, s.StudentId + ': ' + e.message + '.'); return; }
      var k = markKey_(s.StudentId, x.col.subjectId), it = items[k] || (items[k] = { s: s, col: x.col, t: null, p: null, row: n, cur: idx[k] });
      it[x.comp] = val;
    });
  });
  if (errors.length) return out;
  Object.keys(items).forEach(function (k) {
    var it = items[k], cur = it.cur, t = it.t !== null ? it.t : (cur ? cur.theoryMarks : ''), p = it.p !== null ? it.p : (cur ? cur.practicalMarks : '');
    if (cur && String(cur.theoryMarks) === String(t) && String(cur.practicalMarks) === String(p)) { out.unchanged++; return; }
    if (sub[it.col.subjectId] && sub[it.col.subjectId].status === MARK_STATE.SUBMITTED) { E(it.row, it.col.name, it.s.StudentId + ': ' + it.col.name + ' is submitted and locked. Reopen the subject before importing changes.'); return; }
    if (cur) out.overwrites++; else out.newCells++;
    if (out.changes.length < 20) out.changes.push({ studentId: it.s.StudentId, fullName: it.s.fullName, subject: it.col.name, old: cur ? [cur.theoryMarks, cur.practicalMarks] : null, now: [t, p] });
    out.work.push({ s: it.s, col: it.col, t: t, p: p, cur: cur });
  });
  if (!errors.length && !out.work.length && !out.unchanged) E(1, '', 'The workbook contains no marks to import (all marks cells are blank).');
  return out;
}

function marksImportSummary_(res) {
  return { totalRows: res.totalRows, newCells: res.newCells, overwrites: res.overwrites, unchanged: res.unchanged, blankCells: res.blankCells, errorCount: res.errors.length,
    errors: res.errors.slice(0, 200), changes: res.changes, canImport: !res.errors.length && (res.newCells + res.overwrites) > 0 };
}
function marksImportPreview_(p, session) {
  var c = marksCtx_(p, true), res = marksValidateWorkbook_(c, decodeUpload_(p)), s = marksImportSummary_(res);
  audit_(session.email, 'MARKS_IMPORT_PREVIEW', 'Evaluations', c.e.EvaluationId, { classId: c.cls.ClassId, rows: res.totalRows, errors: res.errors.length });
  return ok_(s);
}
function marksImportErrorReport_(p, session) {
  var c = marksCtx_(p, true), res = marksValidateWorkbook_(c, decodeUpload_(p));
  var rows = [['Row', 'Column', 'Problem']].concat(res.errors.slice(0, 5000).map(function (e) { return [e.row, e.column, e.message]; }));
  if (rows.length === 1) rows.push(['', '', 'No problems found.']);
  var blob = xlsxBuild_([{ name: 'Import problems', rows: rows, headerRows: 1, widths: [8, 30, 100] }], 'errors.xlsx');
  return ok_({ fileName: 'Marks_Import_Problems.xlsx', base64: Utilities.base64Encode(blob.getBytes()), count: res.errors.length });
}
function marksImport_(p, session) {
  marksCtx_(p, true); var bytes = decodeUpload_(p);
  if (p.confirm !== true) bad_('Please confirm the import.');
  var expNew = vInt_(p.expectedNew, 'Expected new marks', 0, 100000), expOver = vInt_(p.expectedOverwrites, 'Expected replaced marks', 0, 100000);
  return withLock_(function () {
    var c = marksCtx_(p, true), res = marksValidateWorkbook_(c, bytes);       // authoritative re-validation inside the lock
    if (res.errors.length) return fail_('IMPORT_INVALID', 'The file has ' + res.errors.length + ' problem(s). Nothing was imported.');
    if (res.newCells !== expNew || res.overwrites !== expOver) return fail_('IMPORT_CHANGED', 'The saved marks changed since the preview (now ' + res.newCells + ' new, ' + res.overwrites + ' replaced). Preview the file again.');
    if (res.overwrites > 0 && p.confirmOverwrite !== true) return fail_('OVERWRITE_CONFIRMATION_REQUIRED', res.overwrites + ' saved mark(s) would be replaced. Confirm the replacement to continue.');
    var w = marksWrite_(c, res.work, session, 'MARKS_IMPORTED', { fileHash: sha256Hex_(p.base64).substring(0, 16), overwrites: res.overwrites });
    return w.error ? w.error : ok_({ created: w.created, replaced: w.changed });
  }, 60000);
}
