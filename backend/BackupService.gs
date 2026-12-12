/**
 * BackupService.gs — stage 20: verified backups, restore with preview, hard reset.
 *
 * Honest design notes (also in docs/DEPLOYMENT.md):
 *  - A backup is one JSON file in the private FOLDER_BACKUPS Drive folder: every data sheet, a SHA-256 checksum and an HMAC signature.
 *  - NOTHING IS ENCRYPTED. Apps Script has no maintained AES library, and we do not invent one. Protection = private Drive folder + the
 *    signature (a file that was edited, or that came from another deployment, is refused). Keep downloaded copies private.
 *  - Admin_Config (the password hash) and Backup_Log are never exported. Audit_Log is exported but NEVER overwritten by a restore.
 *  - Google Sheets has no transactions. Restore/reset are staged: verified safety backup first, write sheet by sheet, verify, and on any
 *    failure put the safety backup back. A crash of the Apps Script runtime mid-way can still leave a partial state; the safety backup
 *    named in the audit log is then the recovery point.
 *  - Drive files (logo, signature, stamp, photos) are NOT inside the backup; only their IDs are.
 */
var BACKUP_FORMAT = 'SRMS_BACKUP', BACKUP_FORMAT_VERSION = 1, BACKUP_CHUNK = 1000, BACKUP_UPLOAD_MAX = 20000000;
var BACKUP_EXCLUDE = { Admin_Config: true, Backup_Log: true };       // never exported
var RESTORE_KEEP = { Audit_Log: true };                               // exported, never overwritten
var BACKUP_PURPOSES = ['MANUAL', 'SCHEDULED', 'PRE_RESTORE', 'PRE_RESET'];
var RESET_DATA_SHEETS = ['Students', 'Student_Custom_Fields', 'Attendance', 'Attendance_Corrections', 'Marks', 'Marks_History', 'Results', 'Published_Results', 'Rankings', 'Rank_Adjustments',
  'Remarks', 'Exam_Attendance', 'Seating_Allocations', 'Answer_Scripts', 'Marks_Submission_Status', 'Deployment_Log', 'Document_Log'];
var RESET_FULL_EXTRA = ['Evaluation_Config', 'Evaluations', 'Class_Subjects', 'Sections', 'Classes', 'Subjects', 'Academic_Years', 'Notices', 'Calendar_Events', 'Exam_Timetable', 'Exam_Rooms', 'Teacher_Assignments'];

function bkSheets_() { return Object.keys(SCHEMA).filter(function (n) { return !BACKUP_EXCLUDE[n]; }); }

/* ---------- raw sheet access ---------- */
function bkRead_(name) {
  var sh = sheet_(name), n = SCHEMA[name].length, last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, n).getValues().map(function (r) { return r.map(readCell_); }).filter(function (r) { return r.some(function (c) { return c !== '' && c !== null && c !== undefined; }); });
}
function bkWrite_(name, rows) {
  var sh = sheet_(name), n = SCHEMA[name].length, last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, n).clearContent();
  for (var i = 0; i < rows.length; i += BACKUP_CHUNK) {
    var part = rows.slice(i, i + BACKUP_CHUNK).map(function (r) { return r.map(writeCell_); });
    sh.getRange(2 + i, 1, part.length, n).setValues(part);
  }
}
function bkClear_(name) { bkWrite_(name, []); }
function bkRowsEqual_(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) { if (a[i].length !== b[i].length) return false; for (var j = 0; j < a[i].length; j++) if (String(a[i][j]) !== String(b[i][j])) return false; } return true; }
function bkTextOf_(rows) { return JSON.stringify(rows.map(function (r) { return r.map(String); })); }

/* ---------- file format ---------- */
function bkSign_(checksum, schemaVersion, createdAt) { return bytesToHex_(Utilities.computeHmacSha256Signature(checksum + '|' + schemaVersion + '|' + createdAt, props_().getProperty(PROP.HMAC_PEPPER))); }
function bkSnapshot_() { var sheets = {}, counts = {}; bkSheets_().forEach(function (n) { var rows = bkRead_(n); sheets[n] = { headers: SCHEMA[n].slice(), rows: rows }; counts[n] = rows.length; }); return { sheets: sheets, counts: counts }; }
function bkEnvelope_(snap, actor, purpose) {
  var createdAt = nowIso_(), checksum = sha256Hex_(JSON.stringify(snap.sheets));
  return { format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, schemaVersion: SCHEMA_VERSION, createdAt: createdAt, createdBy: actor, purpose: purpose, counts: snap.counts, checksum: checksum,
    signature: bkSign_(checksum, SCHEMA_VERSION, createdAt), payload: { sheets: snap.sheets } };
}
function bkParse_(text) { var env; try { env = JSON.parse(text); } catch (e) { return null; } return env && typeof env === 'object' ? env : null; }
/** Bytes -> text. Backups are stored gzip-compressed; older plain-JSON files and uploads are still read (detected by the gzip magic bytes). */
function bkBytesToText_(bytes) {
  var gz = bytes.length > 2 && (bytes[0] & 0xff) === 0x1f && (bytes[1] & 0xff) === 0x8b;
  return gz ? Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip')).getDataAsString() : Utilities.newBlob(bytes).getDataAsString();
}
function bkFileText_(fileId) { return bkBytesToText_(DriveApp.getFileById(fileId).getBlob().getBytes()); }

/** Structural + integrity validation. Returns { blockers, warnings }. Never throws on bad input. */
function bkValidate_(env) {
  var bl = [], wa = [];
  if (!env || env.format !== BACKUP_FORMAT) { return { blockers: ['This is not an SRMS backup file.'], warnings: [] }; }
  if (env.formatVersion !== BACKUP_FORMAT_VERSION) bl.push('Unsupported backup format version.');
  if (env.schemaVersion !== SCHEMA_VERSION) bl.push('This backup uses data layout version ' + env.schemaVersion + ', but this system uses version ' + SCHEMA_VERSION + '. It cannot be restored here without a migration.');
  if (!env.payload || !env.payload.sheets || typeof env.payload.sheets !== 'object') { bl.push('The backup has no data.'); return { blockers: bl, warnings: wa }; }
  var sheets = env.payload.sheets;
  if (sha256Hex_(JSON.stringify(sheets)) !== env.checksum) bl.push('Integrity check failed: the data does not match its checksum (the file is damaged or was edited).');
  else if (typeof env.signature !== 'string' || !constEq_(env.signature, bkSign_(env.checksum, env.schemaVersion, env.createdAt))) bl.push('The backup signature is not valid. It was not created by this system or has been altered.');
  bkSheets_().forEach(function (n) {
    var s = sheets[n]; if (!s || !Array.isArray(s.rows) || !Array.isArray(s.headers)) { bl.push('Missing data for ' + n + '.'); return; }
    if (JSON.stringify(s.headers) !== JSON.stringify(SCHEMA[n])) bl.push('Columns of ' + n + ' do not match this system.');
    else if (s.rows.some(function (r) { return !Array.isArray(r) || r.length !== SCHEMA[n].length; })) bl.push('A row in ' + n + ' has the wrong number of columns.');
    if (env.counts && s.rows && env.counts[n] !== s.rows.length) bl.push('Record count for ' + n + ' does not match the backup header.');
  });
  Object.keys(sheets).forEach(function (n) { if (!SCHEMA[n] || BACKUP_EXCLUDE[n]) bl.push('The backup contains an unexpected section (' + n.substring(0, 40) + ').'); });
  if (!bl.length) bkRelations_(sheets).forEach(function (w) { wa.push(w); });
  return { blockers: bl, warnings: wa };
}
/** Referential checks inside the backup itself (orphans are warnings: they show damage, they do not stop a restore). */
function bkRelations_(sheets) {
  var out = [], idx = function (sheet, col) { var c = SCHEMA[sheet].indexOf(col), o = {}; sheets[sheet].rows.forEach(function (r) { o[String(r[c]).toLowerCase()] = true; }); return o; };
  var stud = idx('Students', 'StudentId'), cls = idx('Classes', 'ClassId'), ev = idx('Evaluations', 'EvaluationId'), yr = idx('Academic_Years', 'AcademicYearId'), snap = idx('Published_Results', 'SnapshotId');
  var chk = function (sheet, col, set, what) { var c = SCHEMA[sheet].indexOf(col), n = 0; sheets[sheet].rows.forEach(function (r) { if (r[c] !== '' && !set[String(r[c]).toLowerCase()]) n++; }); if (n) out.push(n + ' record(s) in ' + sheet + ' refer to a missing ' + what + '.'); };
  chk('Students', 'classId', cls, 'class'); chk('Students', 'academicYearId', yr, 'academic year'); chk('Marks', 'studentId', stud, 'student'); chk('Marks', 'evaluationId', ev, 'evaluation');
  chk('Attendance', 'studentId', stud, 'student'); chk('Published_Results', 'studentId', stud, 'student'); chk('Published_Results', 'evaluationId', ev, 'evaluation'); chk('Rankings', 'SnapshotId', snap, 'published result');
  chk('Remarks', 'studentId', stud, 'student'); chk('Results', 'studentId', stud, 'student');
  return out;
}

/* ---------- create + verify ---------- */
function bkLogRow_(id) { return dbFind_('Backup_Log', id); }
function bkDetails_(row) { try { return JSON.parse(row.details || '{}'); } catch (e) { return {}; } }
/** Creates, stores and VERIFIES a backup. Returns the Backup_Log row; status is VERIFIED only after the stored file was read back and checked. Caller holds the lock. */
function bkCreate_(actor, purpose, note) {
  var snap = bkSnapshot_(), env = bkEnvelope_(snap, actor, purpose), text = JSON.stringify(env), stamp = env.createdAt.replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '_');
  var total = 0; Object.keys(snap.counts).forEach(function (k) { total += snap.counts[k]; });
  var id = newId_('bkp'), name = 'SRMS_Backup_' + stamp + '_' + id.substring(4, 10) + '.json', zname = name + '.gz', fileId = '', status = 'FAILED', problem = '';
  try {
    var folder = DriveApp.getFolderById(props_().getProperty(PROP.FOLDER_BACKUPS)), file = folder.createFile(Utilities.gzip(Utilities.newBlob(text, 'application/json', name), zname)); fileId = file.getId();
    var back = null, v = { blockers: [] }; try { back = bkParse_(bkFileText_(fileId)); v = bkValidate_(back); } catch (e3) { v = { blockers: ['The stored file could not be read back.'] }; }
    if (v.blockers.length) problem = 'Read-back check failed: ' + v.blockers[0];
    else if (back.checksum !== env.checksum || JSON.stringify(back.counts) !== JSON.stringify(snap.counts)) problem = 'Read-back does not match what was written.';
    else status = 'VERIFIED';
  } catch (e) { problem = 'Could not store the file in Drive.'; }
  var details = { purpose: purpose, createdBy: actor, fileName: name, storedAs: zname, compressed: true, totalRecords: total, sizeBytes: text.length, note: note || '', problem: problem, verifiedAt: status === 'VERIFIED' ? nowIso_() : '' };
  dbInsertMany_('Backup_Log', [{ BackupId: id, fileId: fileId, createdAt: env.createdAt, checksum: env.checksum, status: status, schemaVersion: SCHEMA_VERSION, details: JSON.stringify(details) }], 'bkp');
  if (status !== 'VERIFIED' && fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e2) {} }
  audit_(actor, status === 'VERIFIED' ? 'BACKUP_CREATED' : 'BACKUP_FAILED', 'Backup_Log', id, { purpose: purpose, records: total });
  return bkLogRow_(id);
}
function bkOut_(r) { var d = bkDetails_(r); return { id: r.BackupId, createdAt: r.createdAt, status: r.status, purpose: d.purpose || 'MANUAL', createdBy: d.createdBy || '', records: d.totalRecords || 0, sizeKb: Math.round((d.sizeBytes || 0) / 1024), checksum: String(r.checksum).substring(0, 12), verifiedAt: d.verifiedAt || '', note: d.note || '', problem: d.problem || '' }; }
function bkRow_(id) { vId_(id, 'Backup'); var r = bkLogRow_(id); if (!r) notFound_('Backup not found.'); return r; }
/** Loads a stored backup by ID, or an uploaded one (base64). Returns { env, row|null }. */
function bkLoad_(p) {
  if (p.backupId) { var r = bkRow_(p.backupId); if (r.status === 'PRUNED' || !r.fileId) conflict_('That backup file has been removed.'); var env; try { env = bkParse_(bkFileText_(r.fileId)); } catch (e) { conflict_('The backup file could not be read from Drive.'); } return { env: env, row: r }; }
  if (typeof p.base64 === 'string' && p.base64) { if (p.base64.length > BACKUP_UPLOAD_MAX) bad_('That file is too large.'); var t; try { t = bkBytesToText_(Utilities.base64Decode(p.base64)); } catch (e2) { bad_('That is not a readable backup file.'); } return { env: bkParse_(t), row: null }; }
  bad_('Choose a stored backup or upload a backup file.');
}

function backupList_(p, session) {
  var rows = dbAll_('Backup_Log').sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; }).map(bkOut_), trig = false; try { trig = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'scheduledBackup'; }); } catch (e) {}
  var last = rows.filter(function (r) { return r.status === 'VERIFIED'; })[0] || null;
  return ok_({ backups: rows.slice(0, 100), settings: settingGet_('backupSettings', DEFAULT_SETTINGS.backupSettings), triggerInstalled: trig, lastVerified: last ? last.createdAt : null,
    encryption: 'NONE', note: 'Backups are not encrypted. They are signed and checksummed and stored in a private Drive folder. Keep any downloaded copy private.' });
}
function backupCreate_(p, session) {
  var note = p.note ? vStr_(p.note, 'Note', 200, false) : '';
  var row = withLock_(function () { return bkCreate_(session.email, 'MANUAL', note); }, 60000);
  if (row.status !== 'VERIFIED') conflict_('The backup could not be verified, so it is not counted as a backup. ' + (bkDetails_(row).problem || ''));
  return ok_({ backup: bkOut_(row) });
}
function backupVerify_(p, session) {
  var r = bkRow_(p.backupId); if (r.status === 'PRUNED') conflict_('That backup file has been removed.');
  var res = { blockers: [], warnings: [] }, env = null; try { env = bkParse_(bkFileText_(r.fileId)); res = bkValidate_(env); } catch (e) { res.blockers.push('The file could not be read from Drive.'); }
  if (!res.blockers.length && env.checksum !== r.checksum) res.blockers.push('The file does not match the checksum recorded when it was created.');
  var d = bkDetails_(r); d.verifiedAt = res.blockers.length ? d.verifiedAt : nowIso_(); d.problem = res.blockers[0] || ''; dbUpdate_('Backup_Log', r.BackupId, { status: res.blockers.length ? 'CORRUPT' : 'VERIFIED', details: JSON.stringify(d) });
  audit_(session.email, 'BACKUP_VERIFIED', 'Backup_Log', r.BackupId, { ok: !res.blockers.length });
  return ok_({ ok: !res.blockers.length, blockers: res.blockers, warnings: res.warnings, backup: bkOut_(bkLogRow_(r.BackupId)) });
}
function backupDownload_(p, session) {
  requireRecentReauth_(p.sessionToken); var r = bkRow_(p.backupId); if (r.status !== 'VERIFIED') conflict_('Only a verified backup can be downloaded.');
  var text = bkFileText_(r.fileId), v = bkValidate_(bkParse_(text)); if (v.blockers.length) conflict_('This backup failed its integrity check. Run Verify.');
  audit_(session.email, 'BACKUP_DOWNLOADED', 'Backup_Log', r.BackupId, {});
  return ok_({ fileName: bkDetails_(r).fileName || 'SRMS_Backup.json', base64: Utilities.base64Encode(Utilities.newBlob(text).getBytes()) });
}

/* ---------- restore ---------- */
function bkDiff_(snapEnv) {
  var out = [], sheets = snapEnv.payload.sheets;
  bkSheets_().forEach(function (n) {
    var cur = bkRead_(n), mine = sheets[n].rows, ci = {}, bi = {}, add = 0, rem = 0, chg = 0;
    cur.forEach(function (r) { ci[String(r[0])] = bkTextOf_([r]); }); mine.forEach(function (r) { bi[String(r[0])] = bkTextOf_([r]); });
    Object.keys(bi).forEach(function (k) { if (!(k in ci)) add++; else if (ci[k] !== bi[k]) chg++; }); Object.keys(ci).forEach(function (k) { if (!(k in bi)) rem++; });
    out.push({ name: n, backup: mine.length, current: cur.length, willAdd: add, willRemove: rem, willChange: chg, kept: !!RESTORE_KEEP[n] });
  });
  return out;
}
function bkAssets_() { var pr = dbAll_('School_Profile')[0], miss = []; if (!pr) return miss; ['logoFileId', 'signatureFileId', 'stampFileId'].forEach(function (k) { if (pr[k]) { try { DriveApp.getFileById(pr[k]).getBlob(); } catch (e) { miss.push(k.replace('FileId', '')); } } }); return miss; }
function backupPreview_(p, session) {
  var src = bkLoad_(p), env = src.env, v = bkValidate_(env), out = { valid: !v.blockers.length, blockers: v.blockers, warnings: v.warnings };
  if (env && env.format === BACKUP_FORMAT) out.source = { createdAt: env.createdAt, createdBy: env.createdBy, purpose: env.purpose, schemaVersion: env.schemaVersion, stored: !!src.row };
  if (out.valid) {
    out.sheets = bkDiff_(env); out.totals = out.sheets.reduce(function (a, s) { if (!s.kept) { a.add += s.willAdd; a.remove += s.willRemove; a.change += s.willChange; } return a; }, { add: 0, remove: 0, change: 0 });
    out.keptNote = 'Audit_Log is never overwritten. The administrator account and backup history are not part of a backup and are not changed.';
    var miss = bkAssets_(); if (miss.length) out.warnings.push('Files for the school ' + miss.join(', ') + ' cannot be read from Drive. Upload them again after restoring (files are not part of a backup).');
  }
  return ok_(out);
}
/** Writes every restorable sheet from a validated envelope, then re-reads each sheet and compares. Throws on any mismatch. */
function bkApply_(env, only) {
  var names = (only || bkSheets_()).filter(function (n) { return !RESTORE_KEEP[n]; });
  names.forEach(function (n) { bkWrite_(n, env.payload.sheets[n].rows); });
  names.forEach(function (n) { if (!bkRowsEqual_(bkRead_(n), env.payload.sheets[n].rows)) throw new Error('RESTORE_VERIFY_FAILED:' + n); });
  return names.length;
}
function backupRestore_(p, session) {
  requireRecentReauth_(p.sessionToken); if (p.confirm !== 'RESTORE') bad_('Type RESTORE to confirm.');
  var src = bkLoad_(p), env = src.env, v = bkValidate_(env); if (v.blockers.length) conflict_('This backup cannot be restored: ' + v.blockers[0]);
  if (src.row && src.row.status !== 'VERIFIED') conflict_('Only a verified backup can be restored. Run Verify first.');
  return withLock_(function () {
    var safety = bkCreate_(session.email, 'PRE_RESTORE', 'Automatic safety copy before a restore'); if (safety.status !== 'VERIFIED') conflict_('A safety backup could not be made, so nothing was changed.');
    var safeEnv = bkParse_(bkFileText_(safety.fileId));
    try { bkApply_(env); }
    catch (e) {
      var rolled = true; try { bkApply_(safeEnv); } catch (e2) { rolled = false; }
      audit_(session.email, rolled ? 'RESTORE_FAILED_ROLLED_BACK' : 'RESTORE_FAILED_NEEDS_RECOVERY', 'Backup_Log', safety.BackupId, { safetyBackup: safety.BackupId });
      conflict_(rolled ? 'The restore failed and your previous data was put back. Nothing was lost.' : 'The restore failed and the automatic rollback also failed. Restore the safety backup ' + safety.BackupId + ' (see Backup & Restore) before doing anything else.');
    }
    audit_(session.email, 'RESTORE_COMPLETED', 'Backup_Log', src.row ? src.row.BackupId : '', { from: env.createdAt, safetyBackup: safety.BackupId, uploaded: !src.row });
    return ok_({ restored: true, safetyBackup: bkOut_(bkLogRow_(safety.BackupId)), message: 'Restore verified: every restored sheet was re-read and matches the backup.' });
  }, 120000);
}

/* ---------- schedule ---------- */
function backupSchedule_(p, session) {
  var enabled = vBool_(p.enabled, 'Automatic backup'), every = vInt_(p.everyDays, 'Backup interval (days)', 1, 30), keep = vInt_(p.keep, 'Backups to keep', 1, 60);
  settingSet_('backupSettings', { autoBackup: enabled, everyDays: every, keep: keep });
  var had = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'scheduledBackup'; });
  if (enabled && !had.length) ScriptApp.newTrigger('scheduledBackup').timeBased().everyDays(1).atHour(2).create();
  if (!enabled) had.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  audit_(session.email, 'BACKUP_SCHEDULE_CHANGED', 'System_Settings', 'backupSettings', { enabled: enabled, everyDays: every, keep: keep });
  return ok_({ settings: { autoBackup: enabled, everyDays: every, keep: keep }, triggerInstalled: enabled });
}
/** Time-driven trigger entry point (installed by backup.schedule). Not reachable from the web. */
function scheduledBackup() {
  try { return scheduledBackup_(); } finally { notifyFlush_(); }
}
function scheduledBackup_() {
  var s = settingGet_('backupSettings', DEFAULT_SETTINGS.backupSettings); if (!s.autoBackup) return { skipped: 'disabled' };
  var logs = dbAll_('Backup_Log').filter(function (r) { return r.status === 'VERIFIED' && bkDetails_(r).purpose === 'SCHEDULED'; }).sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  if (logs.length && (Date.now() - new Date(logs[0].createdAt).getTime()) < (s.everyDays * 24 - 2) * 3600000) return { skipped: 'not due' };
  var row = withLock_(function () { return bkCreate_('system', 'SCHEDULED', ''); }, 60000);
  if (row.status !== 'VERIFIED') { try { var a = getAdmin_(); MailApp.sendEmail(a.email, 'School result system: scheduled backup failed', 'The scheduled backup could not be verified. Please open Backup & Restore and create one manually.'); } catch (e) {} return { ok: false }; }
  var old = dbAll_('Backup_Log').filter(function (r) { return r.status === 'VERIFIED' && bkDetails_(r).purpose === 'SCHEDULED'; }).sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; }).slice(s.keep);   // only SCHEDULED copies are ever pruned
  old.forEach(function (r) { try { DriveApp.getFileById(r.fileId).setTrashed(true); } catch (e) {} dbUpdate_('Backup_Log', r.BackupId, { status: 'PRUNED' }); audit_('system', 'BACKUP_PRUNED', 'Backup_Log', r.BackupId, {}); });
  return { ok: true, pruned: old.length };
}

/* ---------- hard reset ---------- */
function bkResetSheets_(scope) { return scope === 'FULL' ? RESET_DATA_SHEETS.concat(RESET_FULL_EXTRA) : RESET_DATA_SHEETS.slice(); }
function systemResetPreview_(p, session) {
  var scope = vEnum_(p.scope || 'DATA', 'Scope', ['DATA', 'FULL']), names = bkResetSheets_(scope), total = 0;
  var list = names.map(function (n) { var c = bkRead_(n).length; total += c; return { name: n, records: c }; });
  var keep = bkSheets_().filter(function (n) { return names.indexOf(n) < 0; });
  return ok_({ scope: scope, affected: list, totalRecords: total, kept: keep.concat(['Administrator account', 'Backup history']), confirmWord: 'RESET ALL DATA',
    notes: ['A verified backup is made automatically first; the reset stops if it cannot be verified.', scope === 'DATA' ? 'Classes, subjects, evaluations and settings are kept. All evaluations return to Draft.' : 'Everything except the school profile, settings, audit log, backup history and your account is removed.', 'Files in Drive (logo, signature, stamp, photos) are not deleted.', 'To undo: Backup & Restore → restore the backup named in the result.'] });
}
function systemHardReset_(p, session) {
  requireRecentReauth_(p.sessionToken); var scope = vEnum_(p.scope || 'DATA', 'Scope', ['DATA', 'FULL']); if (p.confirm !== 'RESET ALL DATA') bad_('Type RESET ALL DATA to confirm.');
  var names = bkResetSheets_(scope);
  return withLock_(function () {
    var safety = bkCreate_(session.email, 'PRE_RESET', 'Automatic backup before a reset (' + scope + ')'); if (safety.status !== 'VERIFIED') conflict_('A verified backup could not be made, so nothing was reset.');
    var safeEnv = bkParse_(bkFileText_(safety.fileId)), done = [];
    try {
      names.forEach(function (n) { bkClear_(n); done.push(n); });
      if (scope === 'DATA') { var ev = dbAll_('Evaluations'), patch = {}; ev.forEach(function (e) { patch[e.EvaluationId] = { status: 'DRAFT' }; }); dbUpdateMany_('Evaluations', patch); }
      names.forEach(function (n) { if (bkRead_(n).length) throw new Error('RESET_VERIFY_FAILED:' + n); });
    } catch (e) {
      var rolled = true; try { bkApply_(safeEnv); } catch (e2) { rolled = false; }
      audit_(session.email, rolled ? 'RESET_FAILED_ROLLED_BACK' : 'RESET_FAILED_NEEDS_RECOVERY', 'Backup_Log', safety.BackupId, { cleared: done.length, safetyBackup: safety.BackupId });
      conflict_(rolled ? 'The reset failed and your data was put back.' : 'The reset failed and the automatic rollback also failed. Restore the backup ' + safety.BackupId + ' from Backup & Restore.');
    }
    audit_(session.email, 'HARD_RESET_COMPLETED', 'System', scope, { sheets: names.length, safetyBackup: safety.BackupId });
    return ok_({ reset: true, scope: scope, cleared: names.length, safetyBackup: bkOut_(bkLogRow_(safety.BackupId)) });
  }, 120000);
}
