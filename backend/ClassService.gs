/** ClassService.gs — classes, sections, subjects and class–subject assignments. */

function openYearOrThrow_(id) {
  var y = yearOrThrow_(id);
  if (y.status !== 'OPEN') conflict_('This academic year is archived and cannot be changed.');
  return y;
}
function classOrThrow_(id) {
  vId_(id, 'Class');
  var c = dbFind_('Classes', id);
  if (!c) notFound_('Class not found.');
  openYearOrThrow_(c.academicYearId);
  return c;
}
function sameName_(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); }
function activeStudentCount_(field, id) {
  return dbAll_('Students').filter(function (s) { return s[field] === id && s.status === STATUS.ACTIVE; }).length;
}
function checkStatus_(v) { return vEnum_(v, 'Status', [STATUS.ACTIVE, STATUS.ARCHIVED]); }

/* ---------- read ---------- */
function classesList_(p) {
  var y = yearOrThrow_(p.academicYearId), all = !!p.includeArchived;
  var subs = {}; dbAll_('Subjects').forEach(function (s) { subs[s.SubjectId] = s; });
  var secs = dbAll_('Sections'), asg = dbAll_('Class_Subjects');
  var classes = dbAll_('Classes').filter(function (c) { return c.academicYearId === y.AcademicYearId && (all || c.status === STATUS.ACTIVE); })
    .sort(function (a, b) { return a.sortOrder - b.sortOrder; });
  return ok_({ academicYear: { id: y.AcademicYearId, label: y.label, status: y.status }, classes: classes.map(function (c) {
    return { id: c.ClassId, name: c.className, sortOrder: c.sortOrder, status: c.status,
      sections: secs.filter(function (s) { return s.classId === c.ClassId && (all || s.status === STATUS.ACTIVE); })
        .map(function (s) { return { id: s.SectionId, name: s.sectionName, status: s.status }; }),
      subjects: asg.filter(function (a) { return a.classId === c.ClassId && (all || a.status === STATUS.ACTIVE) && subs[a.subjectId]; })
        .sort(function (a, b) { return a.sortOrder - b.sortOrder; })
        .map(function (a) { return { assignmentId: a.AssignmentId, subjectId: a.subjectId, name: subs[a.subjectId].subjectName,
          componentType: a.componentType, sortOrder: a.sortOrder, status: a.status }; }) };
  }) });
}

/* ---------- classes ---------- */
function classesAdd_(p, session) {
  var y = openYearOrThrow_(p.academicYearId), name = vStr_(p.name, 'Class name', 20, true);
  return withLock_(function () {
    var mine = dbAll_('Classes').filter(function (c) { return c.academicYearId === y.AcademicYearId; });
    if (mine.some(function (c) { return sameName_(c.className, name); })) conflict_('Class "' + name + '" already exists in this year.');
    var c = dbInsert_('Classes', { academicYearId: y.AcademicYearId, className: name, sortOrder: mine.length + 1, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() }, 'cls');
    audit_(session.email, 'CLASS_CREATED', 'Classes', c.ClassId, { name: name, year: y.label });
    return ok_({ id: c.ClassId });
  });
}
function classesUpdate_(p, session) {
  var c = classOrThrow_(p.id), name = vStr_(p.name, 'Class name', 20, true);
  return withLock_(function () {
    if (dbAll_('Classes').some(function (o) { return o.academicYearId === c.academicYearId && o.ClassId !== c.ClassId && sameName_(o.className, name); })) conflict_('Class "' + name + '" already exists in this year.');
    dbUpdate_('Classes', c.ClassId, { className: name, updatedAt: nowIso_() });
    audit_(session.email, 'CLASS_RENAMED', 'Classes', c.ClassId, { before: c.className, after: name });
    return ok_({ saved: true });
  });
}
function classesSetStatus_(p, session) {
  var c = classOrThrow_(p.id), st = checkStatus_(p.status);
  return withLock_(function () {
    if (st === STATUS.ARCHIVED && activeStudentCount_('classId', c.ClassId) > 0) conflict_('This class still has active students. Move or archive them first.');
    dbUpdate_('Classes', c.ClassId, { status: st, updatedAt: nowIso_() });
    audit_(session.email, st === STATUS.ARCHIVED ? 'CLASS_ARCHIVED' : 'CLASS_RESTORED', 'Classes', c.ClassId, { name: c.className });
    return ok_({ status: st });
  });
}

/* ---------- sections ---------- */
function sectionsAdd_(p, session) {
  var c = classOrThrow_(p.classId), name = vStr_(p.name, 'Section name', 10, true);
  return withLock_(function () {
    if (dbAll_('Sections').some(function (s) { return s.classId === c.ClassId && sameName_(s.sectionName, name); })) conflict_('Section "' + name + '" already exists in this class.');
    var s = dbInsert_('Sections', { classId: c.ClassId, sectionName: name, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() }, 'sec');
    audit_(session.email, 'SECTION_CREATED', 'Sections', s.SectionId, { class: c.className, name: name });
    return ok_({ id: s.SectionId });
  });
}
function sectionOrThrow_(id) {
  vId_(id, 'Section');
  var s = dbFind_('Sections', id);
  if (!s) notFound_('Section not found.');
  return { section: s, cls: classOrThrow_(s.classId) };
}
function sectionsUpdate_(p, session) {
  var r = sectionOrThrow_(p.id), name = vStr_(p.name, 'Section name', 10, true);
  return withLock_(function () {
    if (dbAll_('Sections').some(function (s) { return s.classId === r.cls.ClassId && s.SectionId !== r.section.SectionId && sameName_(s.sectionName, name); })) conflict_('Section "' + name + '" already exists in this class.');
    dbUpdate_('Sections', r.section.SectionId, { sectionName: name, updatedAt: nowIso_() });
    audit_(session.email, 'SECTION_RENAMED', 'Sections', r.section.SectionId, { before: r.section.sectionName, after: name });
    return ok_({ saved: true });
  });
}
function sectionsSetStatus_(p, session) {
  var r = sectionOrThrow_(p.id), st = checkStatus_(p.status);
  return withLock_(function () {
    if (st === STATUS.ARCHIVED && activeStudentCount_('sectionId', r.section.SectionId) > 0) conflict_('This section still has active students.');
    dbUpdate_('Sections', r.section.SectionId, { status: st, updatedAt: nowIso_() });
    audit_(session.email, st === STATUS.ARCHIVED ? 'SECTION_ARCHIVED' : 'SECTION_RESTORED', 'Sections', r.section.SectionId, { name: r.section.sectionName });
    return ok_({ status: st });
  });
}

/* ---------- subjects (master list) ---------- */
function subjectsList_() {
  return ok_({ subjects: dbAll_('Subjects').sort(function (a, b) { return a.subjectName.localeCompare(b.subjectName); })
    .map(function (s) { return { id: s.SubjectId, name: s.subjectName, status: s.status }; }) });
}
function subjectsAdd_(p, session) {
  var name = vStr_(p.name, 'Subject name', 60, true);
  return withLock_(function () {
    if (dbAll_('Subjects').some(function (s) { return sameName_(s.subjectName, name); })) conflict_('Subject "' + name + '" already exists.');
    var s = dbInsert_('Subjects', { subjectName: name, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() }, 'sub');
    audit_(session.email, 'SUBJECT_CREATED', 'Subjects', s.SubjectId, { name: name });
    return ok_({ id: s.SubjectId });
  });
}
function subjectOrThrow_(id) { vId_(id, 'Subject'); var s = dbFind_('Subjects', id); if (!s) notFound_('Subject not found.'); return s; }
function subjectsUpdate_(p, session) {
  var s = subjectOrThrow_(p.id), name = vStr_(p.name, 'Subject name', 60, true);
  return withLock_(function () {
    if (dbAll_('Subjects').some(function (o) { return o.SubjectId !== s.SubjectId && sameName_(o.subjectName, name); })) conflict_('Subject "' + name + '" already exists.');
    dbUpdate_('Subjects', s.SubjectId, { subjectName: name, updatedAt: nowIso_() });
    audit_(session.email, 'SUBJECT_RENAMED', 'Subjects', s.SubjectId, { before: s.subjectName, after: name });
    return ok_({ saved: true });
  });
}
function subjectsSetStatus_(p, session) {
  var s = subjectOrThrow_(p.id), st = checkStatus_(p.status);
  return withLock_(function () {
    if (st === STATUS.ARCHIVED && dbAll_('Class_Subjects').some(function (a) { return a.subjectId === s.SubjectId && a.status === STATUS.ACTIVE; }))
      conflict_('This subject is still assigned to a class. Remove it from those classes first.');
    dbUpdate_('Subjects', s.SubjectId, { status: st, updatedAt: nowIso_() });
    audit_(session.email, st === STATUS.ARCHIVED ? 'SUBJECT_ARCHIVED' : 'SUBJECT_RESTORED', 'Subjects', s.SubjectId, { name: s.subjectName });
    return ok_({ status: st });
  });
}

/* ---------- class–subject assignments ---------- */
function componentOk_(v) { return vEnum_(v, 'Marks components', [COMPONENT.THEORY, COMPONENT.PRACTICAL, COMPONENT.BOTH]); }

function classSubjectsAssign_(p, session) {
  var c = classOrThrow_(p.classId), s = subjectOrThrow_(p.subjectId), comp = componentOk_(p.componentType);
  if (s.status !== STATUS.ACTIVE) conflict_('Archived subjects cannot be assigned.');
  return withLock_(function () {
    var mine = dbAll_('Class_Subjects').filter(function (a) { return a.classId === c.ClassId; });
    var dup = mine.filter(function (a) { return a.subjectId === s.SubjectId; })[0];
    if (dup && dup.status === STATUS.ACTIVE) conflict_('"' + s.subjectName + '" is already assigned to this class.');
    var order = mine.filter(function (a) { return a.status === STATUS.ACTIVE; }).length + 1;
    if (dup) { dbUpdate_('Class_Subjects', dup.AssignmentId, { status: STATUS.ACTIVE, componentType: comp, sortOrder: order, updatedAt: nowIso_() }); }
    else dbInsert_('Class_Subjects', { classId: c.ClassId, subjectId: s.SubjectId, componentType: comp, sortOrder: order, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() }, 'asg');
    audit_(session.email, 'SUBJECT_ASSIGNED', 'Class_Subjects', c.ClassId, { class: c.className, subject: s.subjectName, component: comp });
    return ok_({ assigned: true });
  });
}
function assignmentOrThrow_(id) {
  vId_(id, 'Assignment');
  var a = dbFind_('Class_Subjects', id);
  if (!a) notFound_('Assignment not found.');
  classOrThrow_(a.classId);
  return a;
}
function classSubjectsUpdate_(p, session) {
  var a = assignmentOrThrow_(p.assignmentId), patch = { updatedAt: nowIso_() };
  if (p.componentType !== undefined) patch.componentType = componentOk_(p.componentType);
  if (p.sortOrder !== undefined) patch.sortOrder = vInt_(p.sortOrder, 'Order', 1, 99);
  return withLock_(function () {
    dbUpdate_('Class_Subjects', a.AssignmentId, patch);
    audit_(session.email, 'SUBJECT_ASSIGNMENT_UPDATED', 'Class_Subjects', a.AssignmentId, { before: { componentType: a.componentType, sortOrder: a.sortOrder }, after: patch });
    return ok_({ saved: true });
  });
}
function classSubjectsSetStatus_(p, session) {
  var a = assignmentOrThrow_(p.assignmentId), st = checkStatus_(p.status);
  return withLock_(function () {
    dbUpdate_('Class_Subjects', a.AssignmentId, { status: st, updatedAt: nowIso_() });   // historical marks keep their subject reference
    audit_(session.email, st === STATUS.ARCHIVED ? 'SUBJECT_UNASSIGNED' : 'SUBJECT_REASSIGNED', 'Class_Subjects', a.AssignmentId, { classId: a.classId, subjectId: a.subjectId });
    return ok_({ status: st });
  });
}

/* ---------- bulk: defaults and copy ---------- */
function classesSeedDefaults_(p, session) {
  var y = openYearOrThrow_(p.academicYearId);
  return withLock_(function () {
    if (dbAll_('Classes').some(function (c) { return c.academicYearId === y.AcademicYearId; })) conflict_('This year already has classes. Defaults are only loaded into an empty year.');
    // subjects master: add only missing names
    var subjects = dbAll_('Subjects'), byName = {};
    subjects.forEach(function (s) { byName[s.subjectName.toLowerCase()] = s.SubjectId; });
    var newSubs = [];
    DEFAULT_CLASSES.forEach(function (cn) {
      DEFAULT_SUBJECTS_BY_CLASS[cn].forEach(function (n) {
        if (!byName[n.toLowerCase()]) { var o = { SubjectId: newId_('sub'), subjectName: n, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() }; byName[n.toLowerCase()] = o.SubjectId; newSubs.push(o); }
      });
    });
    dbInsertMany_('Subjects', newSubs, 'sub');
    var classes = [], sections = [], assigns = [];
    DEFAULT_CLASSES.forEach(function (cn, i) {
      var cid = newId_('cls');
      classes.push({ ClassId: cid, academicYearId: y.AcademicYearId, className: cn, sortOrder: i + 1, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() });
      sections.push({ SectionId: newId_('sec'), classId: cid, sectionName: 'A', status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() });
      DEFAULT_SUBJECTS_BY_CLASS[cn].forEach(function (n, j) {
        assigns.push({ AssignmentId: newId_('asg'), classId: cid, subjectId: byName[n.toLowerCase()], componentType: defaultComponentFor_(n), sortOrder: j + 1, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() });
      });
    });
    dbInsertMany_('Classes', classes, 'cls'); dbInsertMany_('Sections', sections, 'sec'); dbInsertMany_('Class_Subjects', assigns, 'asg');
    audit_(session.email, 'CLASSES_SEEDED', 'Academic_Years', y.AcademicYearId, { classes: classes.length, assignments: assigns.length });
    return ok_({ classes: classes.length, subjectAssignments: assigns.length });
  });
}

function classesCopyFromYear_(p, session) {
  var from = yearOrThrow_(p.fromYearId), to = openYearOrThrow_(p.toYearId);
  if (from.AcademicYearId === to.AcademicYearId) bad_('Choose two different years.');
  return withLock_(function () {
    if (dbAll_('Classes').some(function (c) { return c.academicYearId === to.AcademicYearId; })) conflict_('The destination year already has classes.');
    var srcClasses = dbAll_('Classes').filter(function (c) { return c.academicYearId === from.AcademicYearId && c.status === STATUS.ACTIVE; });
    if (!srcClasses.length) bad_('The source year has no active classes.');
    var map = {}, classes = [], sections = [], assigns = [];
    var secs = dbAll_('Sections'), asg = dbAll_('Class_Subjects');
    srcClasses.forEach(function (c) {
      var cid = newId_('cls'); map[c.ClassId] = cid;
      classes.push({ ClassId: cid, academicYearId: to.AcademicYearId, className: c.className, sortOrder: c.sortOrder, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() });
      secs.filter(function (s) { return s.classId === c.ClassId && s.status === STATUS.ACTIVE; }).forEach(function (s) {
        sections.push({ SectionId: newId_('sec'), classId: cid, sectionName: s.sectionName, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() }); });
      asg.filter(function (a) { return a.classId === c.ClassId && a.status === STATUS.ACTIVE; }).forEach(function (a) {
        assigns.push({ AssignmentId: newId_('asg'), classId: cid, subjectId: a.subjectId, componentType: a.componentType, sortOrder: a.sortOrder, status: STATUS.ACTIVE, createdAt: nowIso_(), updatedAt: nowIso_() }); });
    });
    dbInsertMany_('Classes', classes, 'cls'); dbInsertMany_('Sections', sections, 'sec'); dbInsertMany_('Class_Subjects', assigns, 'asg');
    audit_(session.email, 'CLASSES_COPIED', 'Academic_Years', to.AcademicYearId, { from: from.label, to: to.label, classes: classes.length });
    return ok_({ classes: classes.length, sections: sections.length, subjectAssignments: assigns.length });
  });
}
