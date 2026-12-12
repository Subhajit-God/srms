/**
 * Api.gs — the ONLY entry point (Web App). Explicit allowlists; no generic sheet/range access.
 *
 * Deployment: Execute as "Me" (owner), access "Anyone" — required so a separately hosted frontend can call it.
 * That is safe ONLY because every action below is allowlisted and admin actions verify a server-side session.
 * Browser sends POST with Content-Type text/plain (avoids CORS preflight) and a JSON body {action, ...params}.
 */

function ok_(data) { return { ok: true, data: data || {} }; }
function fail_(code, message) { return { ok: false, error: { code: code, message: message } }; }

/** Public, read-only, minimal surface. */
function publicActions_() { return {
  'public.info': publicInfo_,
  'public.challenge': publicChallenge_,
  'public.checkResult': publicCheckResult_,
  'public.resultPdf': publicResultPdf_,
  'public.verify': publicVerify_,
  'auth.status': authStatus_,
  'auth.googleLogin': authGoogleLogin_,
  'auth.register': authRegister_,
  'auth.login': authLogin_,
  'auth.forgotStart': authForgotStart_,
  'auth.resetPassword': authResetPassword_
}; }

/** Every entry here receives a verified session as 2nd argument. Registered per stage. */
function adminActions_() { return {
  'admin.me': adminMe_,
  'security.review': securityReviewAction_,
  'auth.logout': authLogout_,
  'auth.logoutAll': authLogoutAll_,
  'auth.reauth': authReauth_,
  'admin.dashboard': adminDashboard_,
  'school.get': schoolGet_, 'school.save': schoolSave_, 'school.uploadAsset': schoolUploadAsset_, 'school.removeAsset': schoolRemoveAsset_,
  'settings.get': settingsGet_, 'settings.save': settingsSave_,
  'ay.list': ayList_, 'ay.create': ayCreate_, 'ay.update': ayUpdate_, 'ay.setActive': aySetActive_, 'ay.archive': ayArchive_, 'ay.restore': ayRestore_,
  'classes.list': classesList_, 'classes.add': classesAdd_, 'classes.update': classesUpdate_, 'classes.setStatus': classesSetStatus_,
  'classes.seedDefaults': classesSeedDefaults_, 'classes.copyFromYear': classesCopyFromYear_,
  'sections.add': sectionsAdd_, 'sections.update': sectionsUpdate_, 'sections.setStatus': sectionsSetStatus_,
  'subjects.list': subjectsList_, 'subjects.add': subjectsAdd_, 'subjects.update': subjectsUpdate_, 'subjects.setStatus': subjectsSetStatus_,
  'evaluations.list': evaluationsList_, 'evaluations.update': evaluationsUpdate_, 'evalConfig.get': evalConfigGet_, 'evalConfig.save': evalConfigSave_,
  'evalConfig.reset': evalConfigReset_, 'evalConfig.copy': evalConfigCopy_,
  'attendance.day': attendanceDay_, 'attendance.save': attendanceSave_, 'attendance.history': attendanceHistory_, 'attendance.summary': attendanceSummary_, 'attendance.register': attendanceRegister_,
  'attendance.export': attendanceExport_, 'attendance.registerPdf': attendanceRegisterPdf_, 'attendance.summaryPdf': attendanceSummaryPdf_,
  'missing.overview': missingOverview_, 'missing.detail': missingDetail_, 'missing.review': missingReview_, 'missing.alerts': missingAlerts_, 'missing.export': missingExport_, 'missing.pdf': missingPdf_,
  'analytics.gradeDistribution': analyticsGradeDistribution_, 'analytics.yearComparison': analyticsYearComparison_, 'analytics.overview': analyticsOverview_, 'analytics.classComparison': analyticsClassComparison_,
  'analytics.evaluationComparison': analyticsEvaluationComparison_, 'analytics.trend': analyticsTrend_, 'analytics.studentHistory': analyticsStudentHistory_, 'analytics.attendancePerformance': analyticsAttendancePerformance_,
  'analytics.whatIf': analyticsWhatIf_, 'analytics.export': analyticsExport_,
  'publish.status': publishStatus_, 'publish.run': publishRun_, 'publish.rollback': publishRollback_, 'publish.beginCorrection': publishBeginCorrection_, 'publish.cancelCorrection': publishCancelCorrection_, 'publish.history': publishHistory_, 'publish.pdf': resultsPdf_,
  'remarks.list': remarksList_, 'remarks.save': remarksSave_, 'remarks.delete': remarksDelete_,
  'notices.list': noticesList_, 'notices.save': noticesSave_, 'notices.setStatus': noticesSetStatus_, 'notices.delete': noticesDelete_,
  'calendar.list': calendarList_, 'calendar.save': calendarSave_, 'calendar.delete': calendarDelete_,
  'audit.list': auditList_, 'audit.export': auditExport_,
  'backup.list': backupList_, 'backup.create': backupCreate_, 'backup.verify': backupVerify_, 'backup.download': backupDownload_, 'backup.preview': backupPreview_, 'backup.restore': backupRestore_, 'backup.schedule': backupSchedule_,
  'rooms.list': roomsList_, 'rooms.save': roomsSave_, 'rooms.delete': roomsDelete_,
  'timetable.list': timetableList_, 'timetable.save': timetableSave_, 'timetable.delete': timetableDelete_, 'timetable.pdf': timetablePdf_,
  'seating.preview': seatingPreview_, 'seating.save': seatingSave_, 'seating.clear': seatingClear_, 'seating.list': seatingList_, 'seating.pdf': seatingPdf_, 'seating.find': seatingFind_,
  'examAttendance.get': examAttGet_, 'examAttendance.save': examAttSave_,
  'scripts.list': scriptsList_, 'scripts.save': scriptsSave_, 'scripts.pdf': scriptsPdf_,
  'teachers.list': teachersList_, 'teachers.save': teachersSave_, 'teachers.delete': teachersDelete_, 'teachers.copy': teachersCopy_, 'teachers.pdf': teachersPdf_,
  'notify.get': notifyGet_, 'notify.save': notifySave_, 'notify.test': notifyTest_, 'notify.registerDevice': notifyRegister_, 'notify.removeDevice': notifyRemoveDevice_,
  'system.resetPreview': systemResetPreview_, 'system.hardReset': systemHardReset_,
  'health.run': healthRun_, 'health.export': healthExport_,
  'ranking.list': rankingList_, 'ranking.resolveTie': rankingResolveTie_, 'ranking.clearResolution': rankingClearResolution_, 'ranking.toppers': rankingToppers_,
  'ranking.overall': rankingOverall_, 'ranking.export': rankingExport_, 'ranking.pdf': rankingPdf_,
  'results.list': resultsList_, 'results.calculate': resultsCalculate_, 'results.student': resultsStudent_,
  'marks.physicalPdf': physicalRegisterPdf_, 'marks.template': marksTemplate_, 'marks.export': marksExport_, 'marks.importPreview': marksImportPreview_,
  'marks.importErrorReport': marksImportErrorReport_, 'marks.import': marksImport_, 'marks.matrix': marksMatrix_, 'marks.save': marksSave_, 'marks.validate': marksValidate_, 'marks.submit': marksSubmit_, 'marks.reopen': marksReopen_, 'marks.history': marksHistory_,
  'students.list': studentsList_, 'students.get': studentsGet_, 'students.create': studentsCreate_, 'students.update': studentsUpdate_,
  'students.setStatus': studentsSetStatus_, 'students.delete': studentsDelete_, 'students.uploadPhoto': studentsUploadPhoto_, 'students.removePhoto': studentsRemovePhoto_,
  'students.template': studentsTemplate_, 'students.export': studentsExport_, 'students.importPreview': studentsImportPreview_,
  'students.importErrorReport': studentsImportErrorReport_, 'students.import': studentsImport_,
  'classSubjects.assign': classSubjectsAssign_, 'classSubjects.update': classSubjectsUpdate_, 'classSubjects.setStatus': classSubjectsSetStatus_
}; }

function doGet() {
  // No data on GET. Health marker only.
  return json_({ ok: true, data: { service: 'SRMS', schema: SCHEMA_VERSION } });
}

function doPost(e) {
  var res;
  try {
    var body = parseBody_(e);
    var action = typeof body.action === 'string' ? body.action : '';
    // Tables are built per call (not at load) so Apps Script file load order never matters.
    var pub = publicActions_(), adm = adminActions_();
    if (Object.prototype.hasOwnProperty.call(pub, action)) {
      res = pub[action](body);
    } else if (Object.prototype.hasOwnProperty.call(adm, action)) {
      var session = requireAdmin_(body.sessionToken);     // authorisation happens here, server-side, every call
      res = adm[action](body, session);
    } else {
      res = fail_('NOT_FOUND', 'Unknown action.');
    }
  } catch (err) {
    res = mapError_(err);
  }
  notifyFlush_();                                          // e-mail / push for what this request audited; never throws or changes the reply
  return json_(res);
}

function parseBody_(e) {
  var raw = e && e.postData && e.postData.contents;
  if (!raw || raw.length > BACKUP_UPLOAD_MAX + 100000) throw new Error('BAD_REQUEST');
  var b; try { b = JSON.parse(raw); } catch (e) { throw new Error('BAD_REQUEST'); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('BAD_REQUEST');
  if (raw.length > 1500000 && b.action !== 'backup.preview' && b.action !== 'backup.restore') throw new Error('BAD_REQUEST');   // only backup upload may be large
  return b;
}

function mapError_(err) {
  var m = String(err && err.message || '');
  if (m === 'UNAUTHORIZED') return fail_('UNAUTHORIZED', 'Please sign in again.');
  if (m === 'REAUTH_REQUIRED') return fail_('REAUTH_REQUIRED', 'Please confirm your password to continue.');
  if (m === 'BUSY') return fail_('BUSY', 'The system is busy. Please retry.');
  var pre = m.split(':')[0];
  if (pre === 'VALIDATION' || pre === 'NOT_FOUND' || pre === 'CONFLICT') return fail_(pre, m.substring(pre.length + 1));
  if (m === 'BAD_REQUEST') return fail_('BAD_REQUEST', 'Invalid request.');
  if (m === 'NOT_SETUP') return fail_('NOT_SETUP', 'System has not been set up.');
  console.error('Unhandled: ' + m);                     // detail stays in Apps Script logs only
  return fail_('SERVER_ERROR', 'Something went wrong.');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- admin ---------- */
function adminMe_(p, session) { return ok_({ email: session.email }); }

function adminDashboard_(p, session) {
  var y = getActiveYear_(), out = { schemaVersion: settingGet_('schemaVersion', null), adminEmail: session.email, activeYear: null };
  if (y) {
    var st = dbAll_('Students').filter(function (s) { return s.academicYearId === y.AcademicYearId; });
    var cl = dbAll_('Classes').filter(function (c) { return c.academicYearId === y.AcademicYearId && c.status === STATUS.ACTIVE; });
    var ids = {}; cl.forEach(function (c) { ids[c.ClassId] = true; });
    out.activeYear = { id: y.AcademicYearId, label: y.label, activeStudents: st.filter(function (s) { return s.status === STATUS.ACTIVE; }).length,
      archivedStudents: st.filter(function (s) { return s.status === STATUS.ARCHIVED; }).length, classes: cl.length,
      sections: dbAll_('Sections').filter(function (s) { return ids[s.classId] && s.status === STATUS.ACTIVE; }).length };
  }
  return ok_(out);
}
