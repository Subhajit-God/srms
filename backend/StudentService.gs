/**
 * StudentService.gs — student records.
 * Model: StudentId is the school's own ID and stays the same across years; each academic year has its own
 * record (RecordId) holding class, section and roll. StudentId cannot be edited after creation.
 * Roll numbers are unique per class + section among ACTIVE students of a year.
 */
var MAX_PHOTO_BYTES = 150 * 1024;

function lc_(s) { return String(s).toLowerCase(); }
function rollInt_(r) { var n = parseInt(r, 10); return isNaN(n) ? 0 : n; }
function stuYear_(id) { var y = yearOrThrow_(id); return y; }

function stuRecordOrThrow_(id) {
  vId_(id, 'Student record');
  var s = dbFind_('Students', id);
  if (!s) notFound_('Student not found.');
  return s;
}
function writableRecord_(id) {
  var s = stuRecordOrThrow_(id);
  openYearOrThrow_(s.academicYearId);
  return s;
}

/** Context used to validate students of one year (class/section lookups, custom field definitions). */
function studentCtx_(year) {
  var classes = dbAll_('Classes').filter(function (c) { return c.academicYearId === year.AcademicYearId && c.status === STATUS.ACTIVE; });
  var cid = {}; classes.forEach(function (c) { cid[c.ClassId] = c; });
  var secs = dbAll_('Sections').filter(function (s) { return cid[s.classId] && s.status === STATUS.ACTIVE; });
  var sid = {}; secs.forEach(function (s) { sid[s.SectionId] = s; });
  return { year: year, classes: classes, classById: cid, sections: secs, sectionById: sid, defs: settingGet_('studentCustomFields', []) };
}

function vPersonName_(v, label) {
  v = vStr_(v, label, 100, true);
  if (/^[=+\-@]/.test(v)) bad_(label + ' cannot start with = + - or @.');
  return v;
}

function vCustomValue_(def, v) {
  v = vStr_(v === null || v === undefined ? '' : (typeof v === 'number' ? String(v) : v), def.label, 200, def.required);
  if (!v) return '';
  if (def.type === 'number' && !/^-?\d+(\.\d+)?$/.test(v)) bad_(def.label + ' must be a number.');
  if (def.type === 'date') v = vDate_(v, def.label, true);
  if (def.type === 'email' && !notifyEmailOk_(v)) bad_(def.label + ' is not a valid email address.');
  if (def.type === 'choice' && def.options.map(lc_).indexOf(lc_(v)) < 0) bad_(def.label + ' must be one of: ' + def.options.join(', ') + '.');
  if (def.type === 'choice') v = def.options[def.options.map(lc_).indexOf(lc_(v))];
  return v;
}

/** Validate every field of a student; returns {clean, errors:[{column,message}]}. Never throws for field problems. */
function studentFieldErrors_(raw, ctx, today) {
  var errors = [], clean = {};
  function chk(column, fn) { try { return fn(); } catch (e) { var m = String(e.message); if (m.indexOf('VALIDATION:') !== 0) throw e; errors.push({ column: column, message: m.substring(11) }); return undefined; } }
  clean.studentId = chk('Student ID', function () {
    var v = vStr_(raw.studentId, 'Student ID', 30, true);
    if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]*$/.test(v)) bad_('Student ID may contain letters, digits and . _ / - only (no spaces).');
    return v; });
  clean.fullName = chk('Full Name', function () { return vPersonName_(raw.fullName, 'Full name'); });
  clean.classId = chk('Class', function () { if (!ctx.classById[raw.classId]) bad_('Class is not valid for this academic year.'); return raw.classId; });
  clean.sectionId = chk('Section', function () {
    var s = ctx.sectionById[raw.sectionId];
    if (!s || s.classId !== raw.classId) bad_('Section is not valid for the selected class.'); return raw.sectionId; });
  clean.rollNo = chk('Roll No', function () { return String(vInt_(typeof raw.rollNo === 'string' && /^\d+$/.test(raw.rollNo.trim()) ? Number(raw.rollNo) : raw.rollNo, 'Roll number', 1, 9999)); });
  clean.dob = chk('Date of Birth', function () {
    var d = vDate_(raw.dob, 'Date of birth', true), y = parseInt(d.substring(0, 4), 10), t = today || nowIso_().substring(0, 10);
    if (d >= t) bad_('Date of birth must be in the past.');
    var age = parseInt(t.substring(0, 4), 10) - y;
    if (age < 2 || age > 30) bad_('Date of birth gives an age outside 2–30 years. Please check it.');
    return d; });
  clean.fatherName = chk("Father's Name", function () { return vPersonName_(raw.fatherName, "Father's name"); });
  clean.motherName = chk("Mother's Name", function () { return vPersonName_(raw.motherName, "Mother's name"); });
  clean.address = chk('Address', function () { return vStr_(raw.address, 'Address', 250, false); });
  clean.contact = chk('Contact', function () {
    var v = vStr_(raw.contact, 'Contact', 20, false);
    if (v && !/^[0-9+\-() ]{6,20}$/.test(v)) bad_('Contact may contain digits, spaces, + - ( ) only.'); return v; });
  clean.status = chk('Status', function () { return vEnum_(raw.status || STATUS.ACTIVE, 'Status', [STATUS.ACTIVE, STATUS.ARCHIVED]); });
  clean.custom = {};
  ctx.defs.forEach(function (d) {
    var val = chk(d.label, function () { return vCustomValue_(d, raw.custom ? raw.custom[d.key] : ''); });
    if (val !== undefined) clean.custom[d.key] = val;
  });
  return { clean: clean, errors: errors };
}

function rollTaken_(yearId, classId, sectionId, roll, exceptRecordId) {
  return dbAll_('Students').some(function (s) {
    return s.academicYearId === yearId && s.classId === classId && s.sectionId === sectionId && s.status === STATUS.ACTIVE &&
      String(s.rollNo) === String(roll) && s.RecordId !== exceptRecordId;
  });
}

function possibleDuplicates_(c, yearId, exceptRecordId) {
  var out = [], all = dbAll_('Students');
  all.forEach(function (s) {
    if (s.RecordId === exceptRecordId) return;
    var sameId = lc_(s.StudentId) === lc_(c.studentId);
    if (s.academicYearId === yearId) {
      if (!sameId && lc_(s.fullName) === lc_(c.fullName) && s.dob === c.dob) out.push('A student with the same name and date of birth already exists in this year (ID ' + s.StudentId + ').');
    } else if (sameId && (lc_(s.fullName) !== lc_(c.fullName) || s.dob !== c.dob)) {
      out.push('Student ID ' + s.StudentId + ' belongs to a student with a different name or date of birth in another year.');
    }
  });
  return out;
}

function customValuesFor_(studentId) {
  var out = {};
  dbAll_('Student_Custom_Fields').forEach(function (f) { if (f.studentId === studentId) out[f.fieldKey] = f.fieldValue; });
  return out;
}

function saveCustomValues_(studentId, values) {
  var existing = dbAll_('Student_Custom_Fields').filter(function (f) { return f.studentId === studentId; });
  var del = {}, ins = [];
  Object.keys(values).forEach(function (k) {
    var cur = existing.filter(function (f) { return f.fieldKey === k; })[0];
    if (cur) { if (values[k] === '') del[cur.FieldId] = true; else if (cur.fieldValue !== values[k]) dbUpdate_('Student_Custom_Fields', cur.FieldId, { fieldValue: values[k], updatedAt: nowIso_() }); }
    else if (values[k] !== '') ins.push({ studentId: studentId, fieldKey: k, fieldValue: values[k], updatedAt: nowIso_() });
  });
  dbInsertMany_('Student_Custom_Fields', ins, 'fld');
  if (Object.keys(del).length) dbDeleteMany_('Student_Custom_Fields', del);
}

/* ---------- list ---------- */
function studentsList_(p) {
  var y = stuYear_(p.academicYearId), page = Math.max(1, parseInt(p.page, 10) || 1), size = Math.min(100, Math.max(5, parseInt(p.pageSize, 10) || 25));
  var status = p.status ? vEnum_(p.status, 'Status', [STATUS.ACTIVE, STATUS.ARCHIVED]) : '';
  var q = lc_(vStr_(p.search, 'Search', 60, false));
  var cls = {}, sec = {};
  dbAll_('Classes').forEach(function (c) { cls[c.ClassId] = c; }); dbAll_('Sections').forEach(function (s) { sec[s.SectionId] = s; });
  var rows = dbAll_('Students').filter(function (s) {
    if (s.academicYearId !== y.AcademicYearId) return false;
    if (status && s.status !== status) return false;
    if (p.classId && s.classId !== p.classId) return false;
    if (p.sectionId && s.sectionId !== p.sectionId) return false;
    if (q && lc_(s.fullName).indexOf(q) < 0 && lc_(s.StudentId).indexOf(q) < 0) return false;
    return true;
  });
  rows.sort(function (a, b) {
    var ca = cls[a.classId] ? cls[a.classId].sortOrder : 0, cb = cls[b.classId] ? cls[b.classId].sortOrder : 0;
    if (ca !== cb) return ca - cb;
    var sa = sec[a.sectionId] ? sec[a.sectionId].sectionName : '', sb = sec[b.sectionId] ? sec[b.sectionId].sectionName : '';
    if (sa !== sb) return sa < sb ? -1 : 1;
    return rollInt_(a.rollNo) - rollInt_(b.rollNo) || (a.fullName < b.fullName ? -1 : 1);
  });
  var start = (page - 1) * size;
  return ok_({ total: rows.length, page: page, pageSize: size, rows: rows.slice(start, start + size).map(function (s) {
    return { recordId: s.RecordId, studentId: s.StudentId, fullName: s.fullName, className: cls[s.classId] ? cls[s.classId].className : '?',
             sectionName: sec[s.SectionId] ? sec[s.SectionId].sectionName : '?', rollNo: s.rollNo, status: s.status };
  }) });
}

/* ---------- detail ---------- */
function studentsGet_(p) {
  var s = stuRecordOrThrow_(p.recordId);
  var cls = dbFind_('Classes', s.classId), sec = dbFind_('Sections', s.sectionId), yr = dbFind_('Academic_Years', s.academicYearId);
  var history = dbAll_('Students').filter(function (o) { return lc_(o.StudentId) === lc_(s.StudentId); }).map(function (o) {
    var oy = dbFind_('Academic_Years', o.academicYearId), oc = dbFind_('Classes', o.classId), os = dbFind_('Sections', o.sectionId);
    return { year: oy ? oy.label : '?', startDate: oy ? oy.startDate : '', className: oc ? oc.className : '?', sectionName: os ? os.sectionName : '?', rollNo: o.rollNo, status: o.status };
  }).sort(function (a, b) { return a.startDate < b.startDate ? 1 : -1; });
  return ok_({ student: { recordId: s.RecordId, studentId: s.StudentId, academicYearId: s.academicYearId, yearLabel: yr ? yr.label : '', fullName: s.fullName,
    classId: s.classId, className: cls ? cls.className : '?', sectionId: s.sectionId, sectionName: sec ? sec.sectionName : '?', rollNo: s.rollNo, dob: s.dob,
    fatherName: s.fatherName, motherName: s.motherName, address: s.address, contact: s.contact, status: s.status, photo: assetDataUrl_(s.photoFileId),
    custom: customValuesFor_(s.StudentId) }, customFields: settingGet_('studentCustomFields', []), history: history });
}

/* ---------- create / update ---------- */
function studentsCreate_(p, session) {
  var y = openYearOrThrow_(p.academicYearId), ctx = studentCtx_(y);
  var r = studentFieldErrors_(p, ctx);
  if (r.errors.length) bad_(r.errors.map(function (e) { return e.message; }).join(' '));
  var c = r.clean;
  return withLock_(function () {
    var all = dbAll_('Students');
    if (all.some(function (s) { return s.academicYearId === y.AcademicYearId && lc_(s.StudentId) === lc_(c.studentId); })) conflict_('Student ID "' + c.studentId + '" already exists in this academic year.');
    if (c.status === STATUS.ACTIVE && rollTaken_(y.AcademicYearId, c.classId, c.sectionId, c.rollNo, null)) conflict_('Roll number ' + c.rollNo + ' is already used in this class and section.');
    var dups = possibleDuplicates_(c, y.AcademicYearId, null);
    if (dups.length && p.acknowledgeDuplicate !== true) return fail_('POSSIBLE_DUPLICATE', dups.join(' ') + ' Save anyway?');
    var rec = dbInsert_('Students', { StudentId: c.studentId, academicYearId: y.AcademicYearId, fullName: c.fullName, classId: c.classId, sectionId: c.sectionId,
      rollNo: c.rollNo, dob: c.dob, fatherName: c.fatherName, motherName: c.motherName, address: c.address, contact: c.contact, photoFileId: '',
      status: c.status, createdAt: nowIso_(), updatedAt: nowIso_() }, 'stu');
    saveCustomValues_(c.studentId, c.custom);
    audit_(session.email, 'STUDENT_CREATED', 'Students', rec.RecordId, { studentId: c.studentId, name: c.fullName, class: ctx.classById[c.classId].className, year: y.label, warnedDuplicate: dups.length > 0 });
    return ok_({ recordId: rec.RecordId });
  });
}

function studentsUpdate_(p, session) {
  var cur = writableRecord_(p.recordId), y = dbFind_('Academic_Years', cur.academicYearId), ctx = studentCtx_(y);
  var raw = JSON.parse(JSON.stringify(p)); raw.studentId = cur.StudentId;                 // Student ID can never be changed
  if (p.studentId && lc_(p.studentId) !== lc_(cur.StudentId)) bad_('Student ID cannot be changed after creation.');
  raw.status = cur.status;
  if (p.custom === undefined) raw.custom = customValuesFor_(cur.StudentId);   // untouched unless the caller sends values
  var r = studentFieldErrors_(raw, ctx);
  if (r.errors.length) bad_(r.errors.map(function (e) { return e.message; }).join(' '));
  var c = r.clean;
  return withLock_(function () {
    if (cur.status === STATUS.ACTIVE && rollTaken_(cur.academicYearId, c.classId, c.sectionId, c.rollNo, cur.RecordId)) conflict_('Roll number ' + c.rollNo + ' is already used in this class and section.');
    var dups = possibleDuplicates_(c, cur.academicYearId, cur.RecordId);
    if (dups.length && p.acknowledgeDuplicate !== true) return fail_('POSSIBLE_DUPLICATE', dups.join(' ') + ' Save anyway?');
    var changed = [];
    ['fullName', 'classId', 'sectionId', 'rollNo', 'dob', 'fatherName', 'motherName', 'address', 'contact'].forEach(function (k) { if (String(cur[k]) !== String(c[k])) changed.push(k); });
    var patch = { fullName: c.fullName, classId: c.classId, sectionId: c.sectionId, rollNo: c.rollNo, dob: c.dob, fatherName: c.fatherName,
                  motherName: c.motherName, address: c.address, contact: c.contact, updatedAt: nowIso_() };
    dbUpdate_('Students', cur.RecordId, patch);
    saveCustomValues_(cur.StudentId, c.custom);
    var det = { studentId: cur.StudentId, changedFields: changed };                       // sensitive values (DOB, parents, contact) are not logged
    if (changed.indexOf('fullName') >= 0) det.name = { before: cur.fullName, after: c.fullName };
    if (changed.indexOf('classId') >= 0 || changed.indexOf('sectionId') >= 0 || changed.indexOf('rollNo') >= 0) det.placement = { before: [cur.classId, cur.sectionId, cur.rollNo], after: [c.classId, c.sectionId, c.rollNo] };
    audit_(session.email, 'STUDENT_UPDATED', 'Students', cur.RecordId, det);
    return ok_({ saved: true });
  });
}

/* ---------- archive / restore / delete ---------- */
function studentsSetStatus_(p, session) {
  var cur = writableRecord_(p.recordId), st = vEnum_(p.status, 'Status', [STATUS.ACTIVE, STATUS.ARCHIVED]);
  return withLock_(function () {
    if (st === STATUS.ACTIVE) {
      var ctx = studentCtx_(dbFind_('Academic_Years', cur.academicYearId));
      if (!ctx.classById[cur.classId] || !ctx.sectionById[cur.sectionId]) conflict_('The student\'s class or section is archived. Restore it or move the student first.');
      if (rollTaken_(cur.academicYearId, cur.classId, cur.sectionId, cur.rollNo, cur.RecordId)) conflict_('Roll number ' + cur.rollNo + ' is now used by another student in this class and section. Edit the roll number after restoring is not possible; free the roll first.');
    }
    dbUpdate_('Students', cur.RecordId, { status: st, updatedAt: nowIso_() });          // archiving keeps all attendance, marks and results
    audit_(session.email, st === STATUS.ARCHIVED ? 'STUDENT_ARCHIVED' : 'STUDENT_RESTORED', 'Students', cur.RecordId, { studentId: cur.StudentId, reason: vStr_(p.reason, 'Reason', 200, false) });
    return ok_({ status: st });
  });
}

/** True when marks, attendance or results exist for this student in this record's year. */
function studentHasHistory_(rec) {
  var evalIds = {}; dbAll_('Evaluations').forEach(function (e) { if (e.academicYearId === rec.academicYearId) evalIds[e.EvaluationId] = true; });
  var sid = lc_(rec.StudentId);
  if (dbAll_('Attendance').some(function (a) { return lc_(a.studentId) === sid && a.academicYearId === rec.academicYearId; })) return true;
  var hit = function (name) { return dbAll_(name).some(function (r) { return lc_(r.studentId) === sid && evalIds[r.evaluationId]; }); };
  return hit('Marks') || hit('Results') || hit('Published_Results');
}

function studentsDelete_(p, session) {
  requireRecentReauth_(p.sessionToken);
  var cur = writableRecord_(p.recordId);
  if (cur.status !== STATUS.ARCHIVED) conflict_('Only archived students can be deleted. Archive the student first.');
  if (vStr_(p.confirmStudentId, 'Confirmation', 30, true) !== cur.StudentId) bad_('Type the Student ID exactly to confirm deletion.');
  return withLock_(function () {
    if (studentHasHistory_(cur)) conflict_('This student has attendance, marks or results. Records with history cannot be deleted; keep the student archived.');
    var idm = {}; idm[cur.RecordId] = true; dbDeleteMany_('Students', idm);
    if (cur.photoFileId) { try { DriveApp.getFileById(cur.photoFileId).setTrashed(true); } catch (e) {} }
    if (!dbAll_('Students').some(function (s) { return lc_(s.StudentId) === lc_(cur.StudentId); })) {          // last record of this person: remove their custom values too
      var del = {}; dbAll_('Student_Custom_Fields').forEach(function (f) { if (lc_(f.studentId) === lc_(cur.StudentId)) del[f.FieldId] = true; });
      if (Object.keys(del).length) dbDeleteMany_('Student_Custom_Fields', del);
    }
    audit_(session.email, 'STUDENT_DELETED', 'Students', cur.RecordId, { studentId: cur.StudentId, name: cur.fullName });
    return ok_({ deleted: true });
  });
}

/* ---------- photo ---------- */
function studentsUploadPhoto_(p, session) {
  var cur = writableRecord_(p.recordId);
  if (typeof p.base64 !== 'string' || p.base64.length > MAX_PHOTO_BYTES * 1.4) bad_('Photo is too large (max 150 KB).');
  var bytes; try { bytes = Utilities.base64Decode(p.base64); } catch (e) { bad_('Photo data is not valid.'); }
  if (bytes.length > MAX_PHOTO_BYTES) bad_('Photo is too large (max 150 KB).');
  var mime = sniffImage_(bytes); if (!mime) bad_('Only PNG or JPEG photos are allowed.');
  return withLock_(function () {
    var f = DriveApp.getFolderById(props_().getProperty(PROP.FOLDER_PRIVATE)).createFile(Utilities.newBlob(bytes, mime, 'student_' + cur.RecordId + '_' + Date.now() + (mime === 'image/png' ? '.png' : '.jpg')));
    if (cur.photoFileId) { try { DriveApp.getFileById(cur.photoFileId).setTrashed(true); } catch (e) {} }
    dbUpdate_('Students', cur.RecordId, { photoFileId: f.getId(), updatedAt: nowIso_() });
    audit_(session.email, 'STUDENT_PHOTO_SET', 'Students', cur.RecordId, '');
    return ok_({ photo: assetDataUrl_(f.getId()) });
  });
}
function studentsRemovePhoto_(p, session) {
  var cur = writableRecord_(p.recordId);
  return withLock_(function () {
    if (cur.photoFileId) { try { DriveApp.getFileById(cur.photoFileId).setTrashed(true); } catch (e) {} }
    dbUpdate_('Students', cur.RecordId, { photoFileId: '', updatedAt: nowIso_() });
    audit_(session.email, 'STUDENT_PHOTO_REMOVED', 'Students', cur.RecordId, '');
    return ok_({ removed: true });
  });
}
