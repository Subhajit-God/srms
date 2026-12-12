/* Notifications (free): e-mail through Google's MailApp and browser push through Firebase Cloud Messaging (HTTP v1).
 * Every audited action can notify. The admin chooses, per event, whether the admin and/or students are told.
 * Principles: a failed notification never fails the action; no marks, dates of birth or other personal data are put in
 * messages; student messages are generic and sent in BCC groups; daily e-mail quota is respected; floods are collapsed. */

var NOTIFY_PENDING_ = [];
function notifyEmailOk_(e) { return typeof e === 'string' && e.length <= 120 && /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/.test(e); }
var NOTIFY_MAX_DEVICES = 10, NOTIFY_MAX_EXTRA = 5, NOTIFY_LOG_MAX = 25, NOTIFY_FLOOD_MAX = 5, NOTIFY_FLOOD_SEC = 600, NOTIFY_RESERVE = 10;

/** Known audited actions: [action, group, defaultAdmin, studentKind]. Actions seen later in the audit log are added automatically (default off). */
var NOTIFY_KNOWN_ = [
  ['AUTH_LOGIN', 'Security', 1], ['AUTH_LOGOUT_ALL', 'Security', 1], ['SECURITY_REVIEW_RUN', 'Security', 0], ['AUTH_ATTACK_LEVEL', 'Security', 1], ['AUTH_LOGIN_FAILED', 'Security', 1], ['AUTH_GOOGLE_DENIED', 'Security', 1], ['AUTH_REAUTH_FAILED', 'Security', 0], ['AUTH_LOGOUT', 'Security', 0],
  ['AUTH_RESET_REQUESTED', 'Security', 1], ['AUTH_PASSWORD_RESET', 'Security', 1], ['AUTH_RESET_DENIED', 'Security', 1], ['AUTH_REGISTER_BAD_KEY', 'Security', 1], ['ADMIN_REGISTERED', 'Security', 1],
  ['PUBLIC_LOOKUP_LOCKED', 'Security', 1], ['PUBLIC_LOOKUP_ABUSE_LEVEL', 'Security', 1],
  ['BACKUP_CREATED', 'Backup', 0], ['BACKUP_FAILED', 'Backup', 1], ['BACKUP_VERIFIED', 'Backup', 0], ['BACKUP_DOWNLOADED', 'Backup', 1], ['BACKUP_PRUNED', 'Backup', 0], ['BACKUP_SCHEDULE_CHANGED', 'Backup', 1],
  ['RESTORE_COMPLETED', 'Backup', 1], ['HARD_RESET_COMPLETED', 'Backup', 1], ['HEALTH_CHECK_RUN', 'System', 0], ['SETUP_DATABASE', 'System', 1], ['SETTING_CHANGED', 'System', 1],
  ['ACADEMIC_YEAR_CREATED', 'Academic year', 0], ['ACADEMIC_YEAR_UPDATED', 'Academic year', 0], ['ACADEMIC_YEAR_ACTIVATED', 'Academic year', 1], ['ACADEMIC_YEAR_ARCHIVED', 'Academic year', 1], ['ACADEMIC_YEAR_RESTORED', 'Academic year', 0],
  ['CLASSES_SEEDED', 'Classes', 0], ['CLASSES_COPIED', 'Classes', 0], ['CLASS_CREATED', 'Classes', 0], ['CLASS_RENAMED', 'Classes', 0], ['SECTION_CREATED', 'Classes', 0], ['SECTION_RENAMED', 'Classes', 0],
  ['SUBJECT_CREATED', 'Classes', 0], ['SUBJECT_RENAMED', 'Classes', 0], ['SUBJECT_ASSIGNED', 'Classes', 0], ['SUBJECT_ASSIGNMENT_UPDATED', 'Classes', 0],
  ['STUDENT_CREATED', 'Students', 0], ['STUDENT_UPDATED', 'Students', 0], ['STUDENT_DELETED', 'Students', 1], ['STUDENTS_IMPORTED', 'Students', 1], ['STUDENT_IMPORT_PREVIEW', 'Students', 0], ['STUDENTS_EXPORTED', 'Students', 1],
  ['STUDENT_PHOTO_SET', 'Students', 0], ['STUDENT_PHOTO_REMOVED', 'Students', 0], ['STUDENT_TEMPLATE_DOWNLOADED', 'Students', 0],
  ['ATTENDANCE_EXPORTED', 'Attendance', 0],
  ['EVALUATION_CONFIG_SAVED', 'Marks', 0], ['EVALUATION_CONFIG_RESET', 'Marks', 0], ['EVALUATION_DATES_SET', 'Marks', 0], ['MARKS_SUBMITTED', 'Marks', 1], ['MARKS_REOPENED', 'Marks', 1],
  ['MARKS_EXPORTED', 'Marks', 0], ['MARKS_IMPORT_PREVIEW', 'Marks', 0], ['MARKS_TEMPLATE_DOWNLOADED', 'Marks', 0], ['MISSING_MARKS_EXPORTED', 'Marks', 0], ['MISSING_MARKS_REVIEW', 'Marks', 0],
  ['RESULTS_CALCULATED', 'Results', 0], ['SNAPSHOTS_PUBLISHED', 'Results', 0], ['RESULT_PUBLISHED', 'Results', 1, 'ALL'], ['RESULT_CORRECTION_PUBLISHED', 'Results', 1, 'ALL'], ['RESULT_ROLLED_BACK', 'Results', 1], ['RESULT_CORRECTION_OPENED', 'Results', 1], ['RESULT_CORRECTION_CANCELLED', 'Results', 0],
  ['RESULT_PDF_GENERATED', 'Results', 0], ['MERIT_LIST_PDF_GENERATED', 'Results', 0], ['MERIT_LIST_EXPORTED', 'Results', 0], ['PHYSICAL_MARKS_PDF_GENERATED', 'Results', 0], ['ANALYTICS_EXPORTED', 'Results', 0],
  ['RANK_TIE_RESOLVED', 'Results', 0], ['RANK_TIE_RESOLUTION_REMOVED', 'Results', 0],
  ['REMARK_ADDED', 'Remarks', 0], ['REMARK_EDITED', 'Remarks', 0], ['REMARK_DELETED', 'Remarks', 0],
  ['NOTICE_CREATED', 'Notices', 1, 'NOTICE'], ['NOTICE_PUBLISHED', 'Notices', 1, 'NOTICE'], ['NOTICE_UNPUBLISHED', 'Notices', 0], ['NOTICE_UPDATED', 'Notices', 0], ['NOTICE_DELETED', 'Notices', 0],
  ['CALENDAR_EVENT_CREATED', 'Calendar', 0], ['CALENDAR_EVENT_UPDATED', 'Calendar', 0], ['CALENDAR_EVENT_DELETED', 'Calendar', 0],
  ['SCHOOL_PROFILE_SAVED', 'School', 0], ['SCHOOL_ASSET_UPLOADED', 'School', 0], ['SCHOOL_ASSET_REMOVED', 'School', 0], ['AUDIT_EXPORTED', 'System', 1],
  ['ATTENDANCE_SAVED', 'Attendance', 0], ['ATTENDANCE_CORRECTED', 'Attendance', 0], ['ATTENDANCE_WRITE_PARTIAL', 'Problems', 1], ['ATTENDANCE_WRITE_ROLLED_BACK', 'Problems', 1], ['MARKS_WRITE_PARTIAL', 'Problems', 1], ['MARKS_WRITE_ROLLED_BACK', 'Problems', 1],
  ['STUDENT_IMPORT_PARTIAL', 'Problems', 1], ['STUDENT_IMPORT_ROLLED_BACK', 'Problems', 1], ['RESTORE_FAILED_ROLLED_BACK', 'Problems', 1], ['RESTORE_FAILED_NEEDS_RECOVERY', 'Problems', 1], ['RESET_FAILED_ROLLED_BACK', 'Problems', 1], ['RESET_FAILED_NEEDS_RECOVERY', 'Problems', 1],
  ['CLASS_ARCHIVED', 'Classes', 0], ['CLASS_RESTORED', 'Classes', 0], ['SECTION_ARCHIVED', 'Classes', 0], ['SECTION_RESTORED', 'Classes', 0], ['SUBJECT_ARCHIVED', 'Classes', 0], ['SUBJECT_RESTORED', 'Classes', 0], ['SUBJECT_REASSIGNED', 'Classes', 0], ['SUBJECT_UNASSIGNED', 'Classes', 0], ['STUDENT_ARCHIVED', 'Students', 0], ['STUDENT_RESTORED', 'Students', 0],
  ['EXAM_ROOM_CREATED', 'Examinations', 0], ['EXAM_ROOM_UPDATED', 'Examinations', 0], ['EXAM_ROOM_DELETED', 'Examinations', 0],
  ['EXAM_TIMETABLE_CREATED', 'Examinations', 1, 'CLASS'], ['EXAM_TIMETABLE_UPDATED', 'Examinations', 1, 'CLASS'], ['EXAM_TIMETABLE_DELETED', 'Examinations', 1],
  ['SEATING_PLAN_SAVED', 'Examinations', 1, 'SEATED'], ['SEATING_PLAN_CLEARED', 'Examinations', 0], ['EXAM_ATTENDANCE_SAVED', 'Examinations', 0],
  ['SCRIPTS_RECEIVE', 'Answer scripts', 1], ['SCRIPTS_DISTRIBUTE', 'Answer scripts', 1], ['SCRIPTS_RETURN', 'Answer scripts', 1], ['SCRIPTS_ACKNOWLEDGE', 'Answer scripts', 1], ['SCRIPTS_RESET', 'Answer scripts', 1],
  ['TEACHER_ASSIGNED', 'Teachers', 0], ['TEACHER_ASSIGNMENT_UPDATED', 'Teachers', 0], ['TEACHER_ASSIGNMENT_REMOVED', 'Teachers', 0], ['TEACHER_ASSIGNMENTS_COPIED', 'Teachers', 0]
];
var NOTIFY_SKIP_ = { NOTIFY_CONFIG_CHANGED: 1, NOTIFY_DEVICE_ADDED: 1, NOTIFY_DEVICE_REMOVED: 1, NOTIFY_TEST: 1 };   // never notify about notifications
var NOTIFY_STUDENT_TEXT_ = {
  RESULT_CORRECTION_PUBLISHED: ['Results updated', 'Corrected results have been published. You can view them on the school result website.'],
  RESULT_PUBLISHED: ['Results published', 'Results have been published. You can view them on the school result website.'],
  NOTICE_PUBLISHED: ['New notice', 'A new notice has been published by the school. Please check the school website.'],
  NOTICE_CREATED: ['New notice', 'A new notice has been published by the school. Please check the school website.'],
  EXAM_TIMETABLE_CREATED: ['Exam time table', 'An exam time table entry has been added for your class. Please check the school website or notice board.'],
  EXAM_TIMETABLE_UPDATED: ['Exam time table changed', 'An exam time table entry for your class has been changed. Please check the school website or notice board.'],
  SEATING_PLAN_SAVED: ['Exam seating plan', 'An exam seating plan has been published. Please check the notice board at school.']
};

function notifyLabel_(a) { var s = String(a).toLowerCase().replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.substring(1); }
function notifyCatalog_() {
  var seen = {}, out = [];
  NOTIFY_KNOWN_.forEach(function (k) { seen[k[0]] = 1; out.push({ action: k[0], label: notifyLabel_(k[0]), group: k[1], adminDefault: !!k[2], studentKind: k[3] || '', studentDefault: !!k[3] }); });
  try {
    var rows = dbAll_('Audit_Log'), start = Math.max(0, rows.length - 3000);
    for (var i = start; i < rows.length; i++) { var a = rows[i].action; if (a && !seen[a] && !NOTIFY_SKIP_[a] && /^[A-Z][A-Z0-9_]{2,60}$/.test(a)) { seen[a] = 1; out.push({ action: a, label: notifyLabel_(a), group: 'Other', adminDefault: false, studentKind: '', studentDefault: false }); } }
  } catch (e) {}
  return out;
}
var NOTIFY_DEFAULT_CONFIG = { adminEmail: true, adminPush: true, extraEmails: [], studentEmail: true, studentEmailField: '', events: {}, adminDailyCap: 40 };
function notifyConfig_() {
  var c = settingGet_('notifyConfig', null), d = NOTIFY_DEFAULT_CONFIG, o = {};
  Object.keys(d).forEach(function (k) { o[k] = c && c[k] !== undefined ? c[k] : d[k]; });
  return o;
}
function notifyRule_(cfg, entry) {
  var ov = cfg.events && Object.prototype.hasOwnProperty.call(cfg.events, entry.action) ? cfg.events[entry.action] : null;
  return { admin: ov && ov.admin !== undefined ? !!ov.admin : entry.adminDefault, student: entry.studentKind ? (ov && ov.student !== undefined ? !!ov.student : entry.studentDefault) : false };
}

/* ---------- queue + flush ---------- */
/** Called by audit_(); only queues (cheap). */
function notifyQueue_(actor, action, entityType, entityId, details) {
  if (!action || NOTIFY_SKIP_[action]) return;
  NOTIFY_PENDING_.push({ actor: actor || 'system', action: String(action), entityType: entityType || '', entityId: entityId || '', details: details ? String(typeof details === 'string' ? details : JSON.stringify(details)).substring(0, 200) : '', at: nowIso_() });
  if (NOTIFY_PENDING_.length > 50) NOTIFY_PENDING_.shift();
}
/** Sends what the request queued. Never throws. */
function notifyFlush_() {
  var items = NOTIFY_PENDING_; NOTIFY_PENDING_ = [];
  if (!items.length) return;
  try { notifyDeliver_(items); } catch (e) { console.error('NOTIFY_FAILED ' + String(e && e.message).substring(0, 120)); }
}
function notifyFlood_(action) {
  try { var c = CacheService.getScriptCache(), k = 'ntf:' + action, n = Number(c.get(k) || 0) + 1; c.put(k, String(n), NOTIFY_FLOOD_SEC); return n > NOTIFY_FLOOD_MAX; } catch (e) { return false; }
}
function notifyQuota_() { try { return MailApp.getRemainingDailyQuota(); } catch (e) { return 0; } }
function notifySchool_() { try { var p = getProfile_(); return (p && p.schoolName) || 'School Result System'; } catch (e) { return 'School Result System'; } }
function notifyAdminEmails_(cfg) {
  var list = [], a = getAdmin_(); if (a && a.email) list.push(String(a.email).toLowerCase());
  (cfg.extraEmails || []).forEach(function (e) { if (list.indexOf(e) < 0) list.push(e); });
  return list;
}
function notifyDay_() { return nowIso_().substring(0, 10); }
function notifyDailyCount_(inc) {
  var c = CacheService.getScriptCache(), k = 'ntd:' + notifyDay_(), n = Number(c.get(k) || 0) + (inc || 0); if (inc) c.put(k, String(n), 86400); return n;
}

function notifyDeliver_(items) {
  var cfg = notifyConfig_(), cat = {}, school = notifySchool_(), log = [];
  notifyCatalog_().forEach(function (c) { cat[c.action] = c; });
  var adminItems = [], studentItems = [];
  items.forEach(function (it) {
    var entry = cat[it.action] || { action: it.action, adminDefault: false, studentKind: '', studentDefault: false }, rule = notifyRule_(cfg, entry);
    if (!rule.admin && !rule.student) return;
    if (notifyFlood_(it.action)) { log.push({ t: it.at, a: it.action, ch: 'ALL', s: 'SUPPRESSED', n: 0, note: 'Repeated more than ' + NOTIFY_FLOOD_MAX + ' times in 10 minutes' }); return; }
    if (rule.admin) adminItems.push({ it: it, label: notifyLabel_(it.action) });
    if (rule.student) studentItems.push({ it: it, kind: entry.studentKind });
  });
  if (adminItems.length) {
    var subject = adminItems.length === 1 ? school + ': ' + adminItems[0].label : school + ': ' + adminItems.length + ' updates';
    var lines = adminItems.map(function (x) { return '• ' + x.label + ' — by ' + x.it.actor + ' at ' + x.it.at.replace('T', ' ').substring(0, 16) + ' UTC' + (x.it.details && x.it.details !== '{}' ? ' (' + x.it.details.substring(0, 160) + ')' : ''); });
    if (cfg.adminEmail) log.push(notifyAdminEmail_(cfg, subject, lines));
    if (cfg.adminPush) log.push(notifyPush_(school, adminItems.length === 1 ? adminItems[0].label + ' — by ' + adminItems[0].it.actor : adminItems.map(function (x) { return x.label; }).slice(0, 3).join(', ') + (adminItems.length > 3 ? ' +' + (adminItems.length - 3) + ' more' : '')));
  }
  if (studentItems.length && cfg.studentEmail) studentItems.forEach(function (x) { log.push(notifyStudents_(cfg, school, x.it, x.kind)); });
  notifyLogAdd_(log.filter(function (l) { return l; }));
}
function notifyAdminEmail_(cfg, subject, lines) {
  var to = notifyAdminEmails_(cfg), rec = { t: nowIso_(), a: subject.substring(0, 80), ch: 'EMAIL', s: 'SKIPPED', n: 0, note: '' };
  if (!to.length) { rec.note = 'No admin e-mail address'; return rec; }
  if (notifyDailyCount_(0) >= cfg.adminDailyCap) { rec.note = 'Daily admin e-mail limit (' + cfg.adminDailyCap + ') reached'; return rec; }
  if (notifyQuota_() < to.length) { rec.note = 'Google daily e-mail quota used up'; return rec; }
  try { MailApp.sendEmail({ to: to.join(','), subject: subject.substring(0, 150), body: lines.join('\n') + '\n\nThis is an automatic message from the school result system. Change what is sent under Notifications.', name: 'School Result System' }); notifyDailyCount_(1); rec.s = 'SENT'; rec.n = to.length; }
  catch (e) { rec.s = 'FAILED'; rec.note = 'E-mail could not be sent'; }
  return rec;
}

/* ---------- students ---------- */
function notifyStudentEmailKey_(cfg) {
  if (cfg.studentEmailField) return cfg.studentEmailField;
  var defs = settingGet_('studentCustomFields', []); for (var i = 0; i < defs.length; i++) if (defs[i].type === 'email') return defs[i].key;
  return '';
}
function notifyStudentRecipients_(cfg, it, kind) {
  var key = notifyStudentEmailKey_(cfg); if (!key) return { emails: [], reason: 'No student e-mail field is set' };
  var students = dbAll_('Students').filter(function (s) { return s.status === STATUS.ACTIVE; }), keep = null;
  try {
    if (kind === 'NOTICE') {                       // drafts and not-yet-visible notices are never announced
      var nt = dbFind_('Notices', it.entityId), today = nowIso_().substring(0, 10);
      if (!nt || nt.status !== 'PUBLISHED' || (nt.publishAt && String(nt.publishAt) > today) || (nt.expiryAt && String(nt.expiryAt) < today)) return { emails: [], reason: 'The notice is not published yet' };
      kind = 'ALL';
    }
    if (kind === 'CLASS') { var t = dbFind_('Exam_Timetable', it.entityId); keep = t ? function (s) { return s.classId === t.classId && s.academicYearId === notifyEvalYear_(t.evaluationId); } : function () { return false; }; }
    else if (kind === 'SEATED') { var ids = {}; dbAll_('Seating_Allocations').forEach(function (r) { if (r.timetableId === it.entityId) ids[r.studentId] = 1; }); keep = function (s) { return ids[s.StudentId]; }; }
    else { var y = dbAll_('Academic_Years').filter(function (a) { return a.status === STATUS.ACTIVE; }); var yid = y.length ? y[0].AcademicYearId : ''; keep = function (s) { return !yid || s.academicYearId === yid; }; }
  } catch (e) { return { emails: [], reason: 'Recipients could not be worked out' }; }
  var byId = {}; students.forEach(function (s) { if (keep(s)) byId[lc_(s.StudentId)] = 1; });
  var seen = {}, out = [];
  dbAll_('Student_Custom_Fields').forEach(function (f) { if (f.fieldKey === key && byId[lc_(f.studentId)] && notifyEmailOk_(String(f.fieldValue))) { var e = String(f.fieldValue).toLowerCase(); if (!seen[e]) { seen[e] = 1; out.push(e); } } });
  return { emails: out, reason: '' };
}
function notifyEvalYear_(evaluationId) { var e = dbFind_('Evaluations', evaluationId); return e ? e.academicYearId : ''; }
function notifyStudents_(cfg, school, it, kind) {
  var txt = NOTIFY_STUDENT_TEXT_[it.action], rec = { t: nowIso_(), a: notifyLabel_(it.action), ch: 'STUDENT_EMAIL', s: 'SKIPPED', n: 0, note: '' };
  if (!txt) { rec.note = 'No student message for this event'; return rec; }
  var r = notifyStudentRecipients_(cfg, it, kind); if (!r.emails.length) { rec.note = r.reason || 'No student has an e-mail address'; return rec; }
  var a = getAdmin_(), reply = a ? a.email : '', room = notifyQuota_() - NOTIFY_RESERVE, sent = 0;
  if (room <= 0) { rec.note = 'Google daily e-mail quota used up'; return rec; }
  var targets = r.emails.slice(0, room);
  for (var i = 0; i < targets.length; i += 45) {
    var chunk = targets.slice(i, i + 45);
    try { MailApp.sendEmail({ to: reply, bcc: chunk.join(','), subject: (school + ': ' + txt[0]).substring(0, 150), body: txt[1] + '\n\nThis is an automatic message from ' + school + '. Please do not reply with personal details.', name: school.substring(0, 60) }); sent += chunk.length; }
    catch (e) { rec.s = 'FAILED'; rec.note = 'Some e-mails could not be sent'; }
  }
  if (sent) { rec.s = rec.s === 'FAILED' ? 'PARTIAL' : 'SENT'; rec.n = sent; }
  if (targets.length < r.emails.length) rec.note = (rec.note ? rec.note + '. ' : '') + (r.emails.length - targets.length) + ' not sent: daily quota';
  return rec;
}

/* ---------- push (Firebase Cloud Messaging, HTTP v1) ---------- */
function notifyDevices_() { try { var v = JSON.parse(PropertiesService.getScriptProperties().getProperty('PUSH_DEVICES') || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function notifyDevicesSave_(list) { PropertiesService.getScriptProperties().setProperty('PUSH_DEVICES', JSON.stringify(list.slice(0, NOTIFY_MAX_DEVICES))); }
function notifyServiceAccount_() {
  try { var s = JSON.parse(PropertiesService.getScriptProperties().getProperty('FCM_SERVICE_ACCOUNT') || 'null'); return s && s.client_email && s.private_key && s.project_id ? s : null; } catch (e) { return null; }
}
function notifyB64u_(s) { return Utilities.base64EncodeWebSafe(s).replace(/=+$/, ''); }
function notifyAccessToken_(sa) {
  var cache = CacheService.getScriptCache(), hit = cache.get('fcm:at'); if (hit) return hit;
  var now = Math.floor(Date.now() / 1000), head = notifyB64u_(JSON.stringify({ alg: 'RS256', typ: 'JWT' })),
      claim = notifyB64u_(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })),
      sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(head + '.' + claim, sa.private_key)).replace(/=+$/, '');
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', muteHttpExceptions: true, payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig } });
  if (r.getResponseCode() !== 200) throw new Error('FCM_AUTH');
  var tok = JSON.parse(r.getContentText()).access_token; if (!tok) throw new Error('FCM_AUTH');
  cache.put('fcm:at', tok, 3000); return tok;
}
function notifyPush_(title, body, forced) {
  var rec = { t: nowIso_(), a: String(body).substring(0, 80), ch: 'PUSH', s: 'SKIPPED', n: 0, note: '' };
  var devs = notifyDevices_(); if (!devs.length) { rec.note = 'No device has push turned on'; return rec; }
  var sa = notifyServiceAccount_(); if (!sa) { rec.note = 'Firebase is not set up on the server'; return rec; }
  var sent = 0, failed = 0, dead = [];
  try {
    var at = notifyAccessToken_(sa);
    devs.forEach(function (d) {
      try {
        var r = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) + '/messages:send', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + at },
          payload: JSON.stringify({ message: { token: d.token, notification: { title: String(title).substring(0, 80), body: String(body).substring(0, 180) }, webpush: { notification: { icon: 'favicon.ico' } } } }) });
        var code = r.getResponseCode();
        if (code === 200) sent++; else if (code === 404 || (code === 400 && /UNREGISTERED|INVALID_ARGUMENT/.test(r.getContentText()))) dead.push(d.id); else failed++;
      } catch (e) { failed++; }
    });
  } catch (e) { rec.s = 'FAILED'; rec.note = 'Firebase sign-in failed. Check the service account.'; return rec; }
  if (dead.length) notifyDevicesSave_(devs.filter(function (d) { return dead.indexOf(d.id) < 0; }));
  rec.n = sent; rec.s = sent ? (failed ? 'PARTIAL' : 'SENT') : 'FAILED';
  if (dead.length) rec.note = dead.length + ' expired device(s) removed'; else if (failed && !sent) rec.note = 'Push could not be delivered';
  return rec;
}

/* ---------- log ---------- */
function notifyLogAdd_(recs) {
  if (!recs.length) return;
  var props = PropertiesService.getScriptProperties(), cur = [];     // kept out of the database so backups/restores don't carry delivery history
  try { cur = JSON.parse(props.getProperty('NOTIFY_LOG') || '[]'); } catch (e) { cur = []; } if (!Array.isArray(cur)) cur = [];
  recs.forEach(function (r) { r.a = String(r.a).substring(0, 60); r.note = String(r.note || '').substring(0, 80); });
  props.setProperty('NOTIFY_LOG', JSON.stringify(recs.concat(cur).slice(0, NOTIFY_LOG_MAX)));
}

/* ---------- actions ---------- */
function notifyOut_(cfg) {
  var cat = notifyCatalog_(), a = getAdmin_(), fields = settingGet_('studentCustomFields', []).filter(function (f) { return f.type === 'email'; }).map(function (f) { return { key: f.key, label: f.label }; }),
      key = notifyStudentEmailKey_(cfg), withEmail = 0;
  if (key) { var ids = {}; dbAll_('Student_Custom_Fields').forEach(function (f) { if (f.fieldKey === key && f.fieldValue) ids[lc_(f.studentId)] = 1; }); withEmail = Object.keys(ids).length; }
  return {
    config: { adminEmail: cfg.adminEmail, adminPush: cfg.adminPush, extraEmails: cfg.extraEmails, studentEmail: cfg.studentEmail, studentEmailField: cfg.studentEmailField, adminDailyCap: cfg.adminDailyCap },
    events: cat.map(function (c) { var r = notifyRule_(cfg, c); return { action: c.action, label: c.label, group: c.group, admin: r.admin, student: r.student, studentCapable: !!c.studentKind, adminDefault: c.adminDefault, studentDefault: c.studentDefault }; }),
    adminEmail: a ? a.email : '', quotaRemaining: notifyQuota_(), sentToday: notifyDailyCount_(0),
    push: { devices: notifyDevices_().map(function (d) { return { id: d.id, label: d.label, addedAt: d.addedAt }; }), serverReady: !!notifyServiceAccount_(), max: NOTIFY_MAX_DEVICES },
    studentEmailFields: fields, studentEmailFieldInUse: key, studentsWithEmail: withEmail,
    log: (function () { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('NOTIFY_LOG') || '[]'); } catch (e) { return []; } })()
  };
}
function notifyGet_(p, session) { return ok_(notifyOut_(notifyConfig_())); }
function notifySave_(p, session) {
  var cur = notifyConfig_(), nw = {};
  nw.adminEmail = vBool_(p.adminEmail, 'Admin e-mail'); nw.adminPush = vBool_(p.adminPush, 'Admin push'); nw.studentEmail = vBool_(p.studentEmail, 'Student e-mail');
  nw.adminDailyCap = vInt_(p.adminDailyCap, 'Daily admin e-mail limit', 1, 90);
  var extra = Array.isArray(p.extraEmails) ? p.extraEmails : (p.extraEmails === undefined || p.extraEmails === null ? [] : bad_('Extra e-mail addresses must be a list.'));
  if (extra.length > NOTIFY_MAX_EXTRA) bad_('At most ' + NOTIFY_MAX_EXTRA + ' extra e-mail addresses.');
  var seen = {}; nw.extraEmails = extra.map(function (e) { var v = vEmail_(e, 'Extra e-mail', true).toLowerCase(); if (!notifyEmailOk_(v)) bad_('Extra e-mail is not a valid email address.'); if (seen[v]) bad_('Duplicate e-mail address.'); seen[v] = 1; return v; });
  var changedMail = JSON.stringify(nw.extraEmails) !== JSON.stringify(cur.extraEmails);
  if (changedMail) requireRecentReauth_(p.sessionToken);          // new recipients of admin alerts need a fresh password check
  var defs = settingGet_('studentCustomFields', []), fk = p.studentEmailField === undefined || p.studentEmailField === null ? '' : String(p.studentEmailField);
  if (fk && !defs.some(function (d) { return d.key === fk && d.type === 'email'; })) bad_('Choose one of the custom fields of type e-mail.');
  nw.studentEmailField = fk;
  var cat = {}; notifyCatalog_().forEach(function (c) { cat[c.action] = c; });
  if (!p.events || typeof p.events !== 'object' || Array.isArray(p.events)) bad_('Events must be an object.');
  var ev = {}, keys = Object.keys(p.events); if (keys.length > 400) bad_('Too many events.');
  keys.forEach(function (k) {
    if (!cat[k]) bad_('Unknown event.'); var v = p.events[k]; if (!v || typeof v !== 'object') bad_('Invalid event setting.');
    var o = {}; o.admin = vBool_(v.admin, 'Admin'); o.student = cat[k].studentKind ? vBool_(v.student, 'Student') : false;
    if (o.admin !== cat[k].adminDefault || (cat[k].studentKind && o.student !== cat[k].studentDefault)) ev[k] = o;     // only differences are stored
  });
  nw.events = ev;
  return withLock_(function () {
    settingSet_('notifyConfig', nw);
    audit_(session.email, 'NOTIFY_CONFIG_CHANGED', 'Setting', 'notifyConfig', { overrides: Object.keys(ev).length, extraEmails: nw.extraEmails.length, adminEmail: nw.adminEmail, adminPush: nw.adminPush, studentEmail: nw.studentEmail });
    return ok_(notifyOut_(nw));
  });
}
function notifyTest_(p, session) {
  var ch = vEnum_(p.channel, 'Channel', ['EMAIL', 'PUSH']), cfg = notifyConfig_();
  if (ch === 'EMAIL') {
    var to = notifyAdminEmails_(cfg); if (!to.length) bad_('No admin e-mail address.'); if (notifyQuota_() < to.length) throw new Error('CONFLICT:Google\'s free daily e-mail quota is used up. Try again tomorrow.');
    try { MailApp.sendEmail({ to: to.join(','), subject: notifySchool_() + ': test notification', body: 'This is a test from the school result system. E-mail notifications are working.', name: 'School Result System' }); } catch (e) { throw new Error('CONFLICT:The test e-mail could not be sent.'); }
    audit_(session.email, 'NOTIFY_TEST', 'Setting', 'notifyConfig', { channel: ch }); return ok_({ sent: to.length });
  }
  if (!notifyDevices_().length) bad_('Turn push on for this device first.');
  if (!notifyServiceAccount_()) throw new Error('CONFLICT:Firebase is not set up on the server (Script Property FCM_SERVICE_ACCOUNT).');
  var r = notifyPush_(notifySchool_(), 'Test notification. Push is working.'); audit_(session.email, 'NOTIFY_TEST', 'Setting', 'notifyConfig', { channel: ch });
  if (r.s !== 'SENT' && r.s !== 'PARTIAL') throw new Error('CONFLICT:' + (r.note || 'Push could not be delivered.'));
  return ok_({ sent: r.n });
}
function notifyRegister_(p, session) {
  var token = vStr_(p.token, 'Device token', 4096, true), label = vStr_(p.label, 'Device name', 40, false) || 'Browser';
  if (token.length < 50 || !/^[A-Za-z0-9_:\-]+$/.test(token)) bad_('Invalid device token.');
  var list = notifyDevices_().filter(function (d) { return d.token !== token; });
  if (list.length >= NOTIFY_MAX_DEVICES) bad_('At most ' + NOTIFY_MAX_DEVICES + ' devices. Remove one first.');
  var id = newId_('dev'); list.push({ id: id, token: token, label: label, addedAt: nowIso_() }); notifyDevicesSave_(list);
  audit_(session.email, 'NOTIFY_DEVICE_ADDED', 'Device', id, {});
  return ok_({ id: id, devices: list.length });
}
function notifyRemoveDevice_(p, session) {
  var id = vId_(p.id, 'Device'), list = notifyDevices_(), keep = list.filter(function (d) { return d.id !== id; });
  if (keep.length === list.length) notFound_('Device not found.');
  notifyDevicesSave_(keep); audit_(session.email, 'NOTIFY_DEVICE_REMOVED', 'Device', id, {}); return ok_({ devices: keep.length });
}
