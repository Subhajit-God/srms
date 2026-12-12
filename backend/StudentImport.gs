/**
 * StudentImport.gs — student Excel template, export, whole-workbook validation, preview, error report and import.
 * Rules: the ENTIRE workbook is validated first; any error means nothing is written. Duplicate IDs are errors, never silently skipped.
 * Commit re-validates from the uploaded file (the preview is never trusted), writes in bounded chunks with a checkpoint,
 * and rolls back every inserted row if a write fails part-way.
 */
var IMPORT_MAX_ROWS = 5000, IMPORT_MAX_B64 = 1200000, IMPORT_CHUNK = 500;

var STUDENT_COLUMNS = [
  { key: 'studentId', header: 'Student ID', required: true, aliases: ['student id', 'studentid'] },
  { key: 'fullName', header: 'Full Name', required: true, aliases: ['full name', 'name', 'student name'] },
  { key: 'className', header: 'Class', required: true, aliases: ['class'] },
  { key: 'sectionName', header: 'Section', required: true, aliases: ['section'] },
  { key: 'rollNo', header: 'Roll No', required: true, aliases: ['roll no', 'roll number', 'roll'] },
  { key: 'fatherName', header: "Father's Name", required: true, aliases: ['fathers name', 'father name', 'father'] },
  { key: 'motherName', header: "Mother's Name", required: true, aliases: ['mothers name', 'mother name', 'mother'] },
  { key: 'dob', header: 'Date of Birth', required: true, aliases: ['date of birth', 'dob', 'birth date'] },
  { key: 'address', header: 'Address', required: false, aliases: ['address'] },
  { key: 'contact', header: 'Contact', required: false, aliases: ['contact', 'phone', 'contact number'] },
  { key: 'status', header: 'Status', required: false, aliases: ['status'] }
];

function normHeader_(s) { return String(s).toLowerCase().replace(/[‘’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }

function decodeUpload_(p) {
  if (typeof p.base64 !== 'string' || !p.base64.length) bad_('Choose an .xlsx file first.');
  if (p.base64.length > IMPORT_MAX_B64) bad_('The file is too large (limit about 850 KB). Split it into smaller files.');
  var name = vStr_(p.fileName, 'File name', 150, false);
  if (name && !/\.xlsx$/i.test(name)) bad_('Only .xlsx files are accepted.');
  try { return Utilities.base64Decode(p.base64); } catch (e) { bad_('The file data is not valid.'); }
}

function toIsoDob_(cell) {
  if (typeof cell === 'number') return excelSerialToIso_(cell) || String(cell);
  var s = cellText_(cell), m;
  if ((m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(s))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);   // DD/MM/YYYY
  return s;
}

/** Parse + validate a workbook against the database for one year. Never writes. */
function validateStudentWorkbook_(year, bytes) {
  var wb = xlsxParse_(bytes), ctx = studentCtx_(year);
  var sheet = wb.sheets.filter(function (s) { return lc_(s.name) === 'students'; })[0] || wb.sheets[0];
  var errors = [], out = { valid: [], errors: errors, totalRows: 0, warnings: [], sheetName: sheet.name };
  var hdr = -1;
  for (var i = 0; i < sheet.rows.length; i++) if ((sheet.rows[i] || []).some(function (c) { return cellText_(c) !== ''; })) { hdr = i; break; }
  if (hdr < 0) { errors.push({ row: 1, column: '', message: 'The sheet is empty.' }); return out; }
  var lookup = {};
  STUDENT_COLUMNS.forEach(function (d) { d.aliases.forEach(function (a) { lookup[a] = { kind: 'std', def: d }; }); });
  ctx.defs.forEach(function (d) { lookup[normHeader_(d.label)] = { kind: 'custom', def: d }; });
  var colMap = {}, seenKeys = {};
  sheet.rows[hdr].forEach(function (c, ci) {
    var h = cellText_(c); if (!h) return;
    var hit = lookup[normHeader_(h)];
    if (!hit) { errors.push({ row: hdr + 1, column: h, message: 'Column "' + h + '" is not recognised. Remove it or use the template.' }); return; }
    var k = (hit.kind === 'std' ? 's:' : 'c:') + hit.def.key;
    if (seenKeys[k]) { errors.push({ row: hdr + 1, column: h, message: 'Column "' + h + '" appears more than once.' }); return; }
    seenKeys[k] = true; colMap[ci] = hit;
  });
  STUDENT_COLUMNS.forEach(function (d) { if (d.required && !seenKeys['s:' + d.key]) errors.push({ row: hdr + 1, column: d.header, message: 'Required column "' + d.header + '" is missing.' }); });
  ctx.defs.forEach(function (d) { if (d.required && !seenKeys['c:' + d.key]) errors.push({ row: hdr + 1, column: d.label, message: 'Required column "' + d.label + '" is missing.' }); });
  if (errors.length) return out;

  var dataRows = [];
  for (var r = hdr + 1; r < sheet.rows.length; r++) {
    var row = sheet.rows[r] || [];
    if (row.some(function (c) { return cellText_(c) !== '' || (c && typeof c === 'object'); })) dataRows.push(r);
  }
  out.totalRows = dataRows.length;
  if (!dataRows.length) { errors.push({ row: hdr + 2, column: '', message: 'The workbook has no student rows.' }); return out; }
  if (dataRows.length > IMPORT_MAX_ROWS) { errors.push({ row: hdr + 2, column: '', message: 'A single import is limited to ' + IMPORT_MAX_ROWS + ' students. Split the file.' }); return out; }

  var classByName = {}; ctx.classes.forEach(function (c) { classByName[lc_(c.className)] = c; });
  var secByClass = {}; ctx.sections.forEach(function (s) { (secByClass[s.classId] = secByClass[s.classId] || {})[lc_(s.sectionName)] = s; });
  var existing = dbAll_('Students'), idInYear = {}, rollUsed = {}, nameDob = {};
  existing.forEach(function (s) {
    if (s.academicYearId === year.AcademicYearId) {
      idInYear[lc_(s.StudentId)] = true;
      if (s.status === STATUS.ACTIVE) rollUsed[s.classId + '|' + s.sectionId + '|' + s.rollNo] = s.StudentId;
      nameDob[lc_(s.fullName) + '|' + s.dob] = s.StudentId;
    }
  });
  var otherYearPeople = {}; existing.forEach(function (s) { if (s.academicYearId !== year.AcademicYearId) otherYearPeople[lc_(s.StudentId)] = lc_(s.fullName) + '|' + s.dob; });
  var fileIds = {}, today = nowIso_().substring(0, 10);

  dataRows.forEach(function (ri) {
    var row = sheet.rows[ri], n = ri + 1, rowErrs = [], raw = { custom: {} }, own = {};
    function err(col, msg) { rowErrs.push({ row: n, column: col, message: msg }); }
    Object.keys(colMap).forEach(function (ci) {
      var hit = colMap[ci], cell = row[ci] === undefined ? null : row[ci], head = hit.kind === 'std' ? hit.def.header : hit.def.label;
      if (cell && typeof cell === 'object') { err(head, cell.error === 'formula' ? 'Formulas are not allowed in import files.' : 'The cell contains an error value.'); own[head] = true; return; }
      if (hit.kind === 'custom') { raw.custom[hit.def.key] = (hit.def.type === 'date' && typeof cell === 'number') ? (excelSerialToIso_(cell) || '') : cellText_(cell); return; }
      var k = hit.def.key;
      if (k === 'dob') raw.dob = toIsoDob_(cell);
      else if (k === 'rollNo') raw.rollNo = typeof cell === 'number' ? cell : cellText_(cell);
      else raw[k] = cellText_(cell);
    });
    // resolve class + section names to IDs
    var cls = classByName[lc_(String(raw.className || '').replace(/^class\s+/i, ''))];
    if (!raw.className) { err('Class', 'Class is required.'); own.Class = own.Section = true; }
    else if (!cls) { err('Class', 'Class "' + raw.className + '" does not exist in ' + year.label + '.'); own.Class = own.Section = true; }
    else {
      raw.classId = cls.ClassId;
      var sec = (secByClass[cls.ClassId] || {})[lc_(raw.sectionName || '')];
      if (!raw.sectionName) { err('Section', 'Section is required.'); own.Section = true; }
      else if (!sec) { err('Section', 'Section "' + raw.sectionName + '" does not exist in Class ' + cls.className + '.'); own.Section = true; }
      else raw.sectionId = sec.SectionId;
    }
    if (raw.status) raw.status = String(raw.status).toUpperCase();
    var res = studentFieldErrors_(raw, ctx, today);
    res.errors.forEach(function (e) { if (!own[e.column]) err(e.column, e.message); });
    var c = res.clean;
    if (c.studentId && !res.errors.some(function (e) { return e.column === 'Student ID'; })) {
      var key = lc_(c.studentId);
      if (idInYear[key]) err('Student ID', 'Student ID "' + c.studentId + '" already exists in ' + year.label + '.');
      else if (fileIds[key]) err('Student ID', 'Student ID "' + c.studentId + '" is repeated (first used in row ' + fileIds[key] + ').');
      else fileIds[key] = n;
    }
    if (!rowErrs.length && c.status === STATUS.ACTIVE) {
      var rk = c.classId + '|' + c.sectionId + '|' + c.rollNo;
      if (rollUsed[rk]) err('Roll No', 'Roll ' + c.rollNo + ' is already used by ' + rollUsed[rk] + ' in this class and section.');
      else rollUsed[rk] = c.studentId + ' (row ' + n + ')';
    }
    if (rowErrs.length) { rowErrs.forEach(function (e) { errors.push(e); }); return; }
    var nd = lc_(c.fullName) + '|' + c.dob;
    if (nameDob[nd]) out.warnings.push('Row ' + n + ': same name and date of birth as ' + nameDob[nd] + '.'); else nameDob[nd] = c.studentId;
    if (otherYearPeople[lc_(c.studentId)] && otherYearPeople[lc_(c.studentId)] !== nd) out.warnings.push('Row ' + n + ': Student ID ' + c.studentId + ' has a different name or date of birth in another year.');
    out.valid.push({ row: n, clean: c, className: cls.className, sectionName: raw.sectionName });
  });
  return out;
}

function sha256B64_(b64) { return sha256Hex_(b64); }

/* ---------- template ---------- */
function studentsTemplate_(p, session) {
  var y = stuYear_(p.academicYearId), ctx = studentCtx_(y);
  var headers = STUDENT_COLUMNS.map(function (d) { return d.header; }).concat(ctx.defs.map(function (d) { return d.label; }));
  var info = [['Student import template — ' + y.label], [''], ['Fill the "Students" sheet starting on row 2. Do not rename or remove the header row.'],
    ['Required: Student ID, Full Name, Class, Section, Roll No, Father\'s Name, Mother\'s Name, Date of Birth.'],
    ['Date of Birth: use YYYY-MM-DD (or DD/MM/YYYY, or a real Excel date).'], ['Student ID may contain letters, digits and . _ / - (no spaces). It cannot be changed later.'],
    ['Roll No must be unique within a class and section.'], ['Status is optional: ACTIVE (default) or ARCHIVED.'],
    ['The whole file is checked first. If any row has a problem nothing is imported and you receive a list of problems to fix.'], [''], ['Classes and sections in ' + y.label + ':']];
  ctx.classes.sort(function (a, b) { return a.sortOrder - b.sortOrder; }).forEach(function (c) {
    info.push(['Class ' + c.className + ': sections ' + ctx.sections.filter(function (s) { return s.classId === c.ClassId; }).map(function (s) { return s.sectionName; }).join(', ')]); });
  ctx.defs.forEach(function (d) { info.push(['Custom column "' + d.label + '" (' + d.type + (d.type === 'choice' ? ': ' + d.options.join(' / ') : '') + (d.required ? ', required' : '') + ')']); });
  var blob = xlsxBuild_([{ name: 'Students', rows: [headers], headerRows: 1, widths: headers.map(function (h) { return Math.max(14, h.length + 4); }) },
                         { name: 'Instructions', rows: info, widths: [110] }], 'Student_Import_Template.xlsx');
  audit_(session.email, 'STUDENT_TEMPLATE_DOWNLOADED', 'Academic_Years', y.AcademicYearId, '');
  return ok_({ fileName: 'Student_Import_Template_' + y.label.replace(/[^A-Za-z0-9_-]/g, '_') + '.xlsx', base64: Utilities.base64Encode(blob.getBytes()) });
}

/* ---------- export ---------- */
function studentsExport_(p, session) {
  var y = stuYear_(p.academicYearId), ctx = studentCtx_(y);
  var all = dbAll_('Students'), cls = {}, sec = {};
  dbAll_('Classes').forEach(function (c) { cls[c.ClassId] = c; }); dbAll_('Sections').forEach(function (s) { sec[s.SectionId] = s; });
  var status = p.status ? vEnum_(p.status, 'Status', [STATUS.ACTIVE, STATUS.ARCHIVED]) : '';
  var rows = all.filter(function (s) { return s.academicYearId === y.AcademicYearId && (!status || s.status === status) && (!p.classId || s.classId === p.classId) && (!p.sectionId || s.sectionId === p.sectionId); });
  rows.sort(function (a, b) {
    var ca = cls[a.classId] ? cls[a.classId].sortOrder : 0, cb = cls[b.classId] ? cls[b.classId].sortOrder : 0; if (ca !== cb) return ca - cb;
    var sa = sec[a.sectionId] ? sec[a.sectionId].sectionName : '', sb = sec[b.sectionId] ? sec[b.sectionId].sectionName : ''; if (sa !== sb) return sa < sb ? -1 : 1;
    return rollInt_(a.rollNo) - rollInt_(b.rollNo); });
  var customAll = {}; if (ctx.defs.length) dbAll_('Student_Custom_Fields').forEach(function (f) { (customAll[lc_(f.studentId)] = customAll[lc_(f.studentId)] || {})[f.fieldKey] = f.fieldValue; });
  var headers = STUDENT_COLUMNS.map(function (d) { return d.header; }).concat(ctx.defs.map(function (d) { return d.label; }));
  var data = [headers].concat(rows.map(function (s) {
    var cv = customAll[lc_(s.StudentId)] || {};
    return [s.StudentId, s.fullName, cls[s.classId] ? cls[s.classId].className : '', sec[s.sectionId] ? sec[s.sectionId].sectionName : '', rollInt_(s.rollNo), s.fatherName, s.motherName, s.dob, s.address, s.contact, s.status]
      .concat(ctx.defs.map(function (d) { return cv[d.key] || ''; })); }));
  var blob = xlsxBuild_([{ name: 'Students', rows: data, headerRows: 1, widths: headers.map(function (h) { return Math.max(14, h.length + 4); }) }], 'export.xlsx');
  var bytes = blob.getBytes();
  var check = xlsxParse_(bytes);                                   // verify the file we are about to hand over really opens
  if (!bytes.length || check.sheets[0].rows.length !== data.length) throw new Error('EXPORT_VERIFY_FAILED');
  var name = 'Students_' + y.label.replace(/[^A-Za-z0-9_-]/g, '_') + '_' + nowIso_().substring(0, 10) + '.xlsx';
  dbInsert_('Document_Log', { docType: 'STUDENT_EXPORT', fileId: '', params: JSON.stringify({ year: y.label, rows: rows.length }), createdAt: nowIso_(), actor: session.email }, 'doc');
  audit_(session.email, 'STUDENTS_EXPORTED', 'Academic_Years', y.AcademicYearId, { rows: rows.length, classId: p.classId || '', sectionId: p.sectionId || '', status: status });
  return ok_({ fileName: name, base64: Utilities.base64Encode(bytes), count: rows.length });
}

/* ---------- preview / error report / import ---------- */
function importSummary_(res) {
  return { totalRows: res.totalRows, validRows: res.valid.length, errorCount: res.errors.length, warnings: res.warnings.slice(0, 25), warningCount: res.warnings.length,
    errors: res.errors.slice(0, 200), canImport: res.errors.length === 0 && res.valid.length > 0, sheetName: res.sheetName,
    preview: res.valid.slice(0, 20).map(function (v) { return { row: v.row, studentId: v.clean.studentId, fullName: v.clean.fullName, className: v.className, sectionName: v.sectionName, rollNo: v.clean.rollNo, status: v.clean.status }; }) };
}

function studentsImportPreview_(p, session) {
  var y = openYearOrThrow_(p.academicYearId), bytes = decodeUpload_(p), res = validateStudentWorkbook_(y, bytes);
  var s = importSummary_(res); s.fileHash = sha256B64_(p.base64);
  audit_(session.email, 'STUDENT_IMPORT_PREVIEW', 'Academic_Years', y.AcademicYearId, { rows: res.totalRows, errors: res.errors.length, fileHash: s.fileHash.substring(0, 16) });
  return ok_(s);
}

function studentsImportErrorReport_(p, session) {
  var y = openYearOrThrow_(p.academicYearId), res = validateStudentWorkbook_(y, decodeUpload_(p));
  var rows = [['Row', 'Column', 'Problem']].concat(res.errors.slice(0, 5000).map(function (e) { return [e.row, e.column, e.message]; }));
  if (rows.length === 1) rows.push(['', '', 'No problems found.']);
  var blob = xlsxBuild_([{ name: 'Import problems', rows: rows, headerRows: 1, widths: [8, 22, 100] }], 'errors.xlsx');
  return ok_({ fileName: 'Student_Import_Problems.xlsx', base64: Utilities.base64Encode(blob.getBytes()), count: res.errors.length });
}

function studentsImport_(p, session) {
  var y = openYearOrThrow_(p.academicYearId), bytes = decodeUpload_(p);
  if (p.confirm !== true) bad_('Please confirm the import.');
  var expected = vInt_(p.expectedCount, 'Expected count', 1, IMPORT_MAX_ROWS);
  return withLock_(function () {
    var res = validateStudentWorkbook_(y, bytes);                         // authoritative re-validation inside the lock
    if (res.errors.length) return fail_('IMPORT_INVALID', 'The file has ' + res.errors.length + ' problem(s). Nothing was imported.');
    if (res.valid.length !== expected) return fail_('IMPORT_CHANGED', 'The file now contains ' + res.valid.length + ' students, not ' + expected + '. Preview it again.');
    var jobId = newId_('job'), now = nowIso_();
    var students = [], customRows = [];
    res.valid.forEach(function (v) {
      var c = v.clean;
      students.push({ RecordId: newId_('stu'), StudentId: c.studentId, academicYearId: y.AcademicYearId, fullName: c.fullName, classId: c.classId, sectionId: c.sectionId,
        rollNo: c.rollNo, dob: c.dob, fatherName: c.fatherName, motherName: c.motherName, address: c.address, contact: c.contact, photoFileId: '', status: c.status, createdAt: now, updatedAt: now });
      Object.keys(c.custom).forEach(function (k) { if (c.custom[k] !== '') customRows.push({ FieldId: newId_('fld'), studentId: c.studentId, fieldKey: k, fieldValue: c.custom[k], updatedAt: now }); });
    });
    settingSet_('importJob', { id: jobId, state: 'RUNNING', total: students.length, written: 0, startedAt: now });
    var written = 0;
    try {
      for (var i = 0; i < students.length; i += IMPORT_CHUNK) {
        dbInsertMany_('Students', students.slice(i, i + IMPORT_CHUNK), 'stu');
        written = Math.min(students.length, i + IMPORT_CHUNK);
        settingSet_('importJob', { id: jobId, state: 'RUNNING', total: students.length, written: written, startedAt: now });
      }
      for (var j = 0; j < customRows.length; j += IMPORT_CHUNK) dbInsertMany_('Student_Custom_Fields', customRows.slice(j, j + IMPORT_CHUNK), 'fld');
    } catch (e) {
      var sm = {}, cm = {}; students.forEach(function (s) { sm[s.RecordId] = true; }); customRows.forEach(function (f) { cm[f.FieldId] = true; });
      var rolled = false;
      try { dbDeleteMany_('Students', sm); dbDeleteMany_('Student_Custom_Fields', cm); rolled = true; } catch (e2) { rolled = false; }
      try { settingSet_('importJob', { id: jobId, state: rolled ? 'ROLLED_BACK' : 'ROLLBACK_FAILED', total: students.length, written: written, startedAt: now }); } catch (e3) {}
      audit_(session.email, rolled ? 'STUDENT_IMPORT_ROLLED_BACK' : 'STUDENT_IMPORT_PARTIAL', 'Academic_Years', y.AcademicYearId, { job: jobId, attempted: students.length });
      return fail_('IMPORT_FAILED', rolled ? 'The import could not be completed and was rolled back. No students were added. Please try again.'
        : 'The import failed part-way and automatic rollback also failed. Contact the administrator: job ' + jobId + ' (see Audit Log).');
    }
    settingSet_('importJob', { id: jobId, state: 'DONE', total: students.length, written: students.length, startedAt: now });
    audit_(session.email, 'STUDENTS_IMPORTED', 'Academic_Years', y.AcademicYearId, { job: jobId, count: students.length, fileHash: sha256B64_(p.base64).substring(0, 16) });
    return ok_({ imported: students.length, job: jobId });
  }, 60000);
}
