/** AcademicYearService.gs — academic years. Historical years are never deleted, only archived. */

function getActiveYear_() {
  var ys = dbAll_('Academic_Years');
  for (var i = 0; i < ys.length; i++) if (ys[i].isActive === 'true' && ys[i].status === 'OPEN') return ys[i];
  return null;
}

function yearOrThrow_(id) {
  vId_(id, 'Academic year');
  var y = dbFind_('Academic_Years', id);
  if (!y) notFound_('Academic year not found.');
  return y;
}

function yearFields_(p, ignoreId) {
  var label = vStr_(p.label, 'Label', 20, true);
  var start = vDate_(p.startDate, 'Start date', true), end = vDate_(p.endDate, 'End date', true);
  if (start >= end) bad_('End date must be after the start date.');
  dbAll_('Academic_Years').forEach(function (y) {
    if (y.AcademicYearId === ignoreId) return;
    if (y.label.toLowerCase() === label.toLowerCase()) conflict_('An academic year labelled "' + label + '" already exists.');
    if (start <= y.endDate && end >= y.startDate) conflict_('These dates overlap the academic year "' + y.label + '".');
  });
  return { label: label, startDate: start, endDate: end };
}

function ayList_() {
  var ys = dbAll_('Academic_Years').sort(function (a, b) { return a.startDate < b.startDate ? 1 : -1; });
  var classes = dbAll_('Classes');
  return ok_({ years: ys.map(function (y) {
    return { id: y.AcademicYearId, label: y.label, startDate: y.startDate, endDate: y.endDate, status: y.status,
             isActive: y.isActive === 'true',
             classCount: classes.filter(function (c) { return c.academicYearId === y.AcademicYearId && c.status === STATUS.ACTIVE; }).length };
  }) });
}

function ayCreate_(p, session) {
  var f = yearFields_(p, null);
  return withLock_(function () {
    f = yearFields_(p, null);                                   // re-check inside the lock
    var first = dbAll_('Academic_Years').length === 0;
    var y = dbInsert_('Academic_Years', { label: f.label, startDate: f.startDate, endDate: f.endDate, status: 'OPEN',
      isActive: first ? 'true' : 'false', createdAt: nowIso_(), updatedAt: nowIso_() }, 'ayr');
    // Exactly three standard evaluations per year.
    dbInsertMany_('Evaluations', EVALUATION_NAMES.map(function (n, i) {
      return { academicYearId: y.AcademicYearId, evaluationName: n, sequence: i + 1, status: 'DRAFT', updatedAt: nowIso_() };
    }), 'evl');
    audit_(session.email, 'ACADEMIC_YEAR_CREATED', 'Academic_Years', y.AcademicYearId, { label: f.label, activated: first });
    return ok_({ id: y.AcademicYearId, activated: first });
  });
}

function ayUpdate_(p, session) {
  var y = yearOrThrow_(p.id);
  if (y.status !== 'OPEN') conflict_('Archived years cannot be edited. Restore it first.');
  var f = yearFields_(p, y.AcademicYearId);
  return withLock_(function () {
    f.updatedAt = nowIso_();
    dbUpdate_('Academic_Years', y.AcademicYearId, f);
    audit_(session.email, 'ACADEMIC_YEAR_UPDATED', 'Academic_Years', y.AcademicYearId, { before: { label: y.label, startDate: y.startDate, endDate: y.endDate }, after: f });
    return ok_({ saved: true });
  });
}

function aySetActive_(p, session) {
  requireRecentReauth_(p.sessionToken);
  var y = yearOrThrow_(p.id);
  if (y.status !== 'OPEN') conflict_('An archived year cannot be activated.');
  return withLock_(function () {
    dbAll_('Academic_Years').forEach(function (o) {
      if (o.isActive === 'true' && o.AcademicYearId !== y.AcademicYearId) dbUpdate_('Academic_Years', o.AcademicYearId, { isActive: 'false', updatedAt: nowIso_() });
    });
    dbUpdate_('Academic_Years', y.AcademicYearId, { isActive: 'true', updatedAt: nowIso_() });
    audit_(session.email, 'ACADEMIC_YEAR_ACTIVATED', 'Academic_Years', y.AcademicYearId, { label: y.label });
    return ok_({ activated: true });
  });
}

function ayArchive_(p, session) {
  requireRecentReauth_(p.sessionToken);
  var y = yearOrThrow_(p.id);
  if (y.isActive === 'true') conflict_('The active year cannot be archived. Activate another year first.');
  return withLock_(function () {
    dbUpdate_('Academic_Years', y.AcademicYearId, { status: 'ARCHIVED', updatedAt: nowIso_() });
    audit_(session.email, 'ACADEMIC_YEAR_ARCHIVED', 'Academic_Years', y.AcademicYearId, { label: y.label });
    return ok_({ archived: true });          // all students, marks, attendance and results are kept
  });
}

function ayRestore_(p, session) {
  var y = yearOrThrow_(p.id);
  return withLock_(function () {
    dbUpdate_('Academic_Years', y.AcademicYearId, { status: 'OPEN', updatedAt: nowIso_() });
    audit_(session.email, 'ACADEMIC_YEAR_RESTORED', 'Academic_Years', y.AcademicYearId, { label: y.label });
    return ok_({ restored: true });
  });
}
