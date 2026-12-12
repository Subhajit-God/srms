/**
 * ExamService.gs — exam rooms, exam timetable, seating plans and exam-day attendance (stage 21).
 * Seating never decides marks. Attendance here records who sat the paper; a student marked absent is not given marks automatically.
 */
var EXAM_ATT = ['PRESENT', 'ABSENT'];
function vTime_(v, label) { v = vStr_(v, label, 5, true); var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v); if (!m) bad_(label + ' must be a time (HH:MM, 24-hour).'); return v; }
function dayName_(iso) { return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(iso + 'T00:00:00Z').getUTCDay()]; }
function overlap_(a, b) { return a.date === b.date && a.startTime < b.endTime && b.startTime < a.endTime; }

/** Deletes many rows with one read and one write (dbDeleteMany_ costs a call per row, too slow for seating plans). */
function bulkDeleteIds_(name, idMap) { var rows = bkRead_(name), keep = rows.filter(function (r) { return !idMap[r[0]]; }); if (keep.length !== rows.length) bkWrite_(name, keep); return rows.length - keep.length; }

/* ---------- rooms ---------- */
function roomsList_(p) {
  var used = {}; dbAll_('Seating_Allocations').forEach(function (a) { used[a.roomId] = (used[a.roomId] || 0) + 1; });
  return ok_({ rooms: dbAll_('Exam_Rooms').sort(function (a, b) { return a.roomName.localeCompare(b.roomName); }).map(function (r) { return { id: r.RoomId, name: r.roomName, capacity: Number(r.capacity), status: r.status, allocations: used[r.RoomId] || 0 }; }) });
}
function roomsSave_(p, session) {
  var name = vStr_(p.name, 'Room name', 40, true), cap = vInt_(p.capacity, 'Capacity', 1, 500), status = p.status ? vEnum_(p.status, 'Status', [STATUS.ACTIVE, STATUS.ARCHIVED]) : STATUS.ACTIVE;
  if (/[<>]/.test(name)) bad_('Room name cannot contain < or >.');
  return withLock_(function () {
    var all = dbAll_('Exam_Rooms'), dup = all.filter(function (r) { return lc_(r.roomName) === lc_(name) && r.RoomId !== p.id; });
    if (dup.length) conflict_('A room with this name already exists.');
    if (p.id) { vId_(p.id, 'Room'); var r = dbFind_('Exam_Rooms', p.id); if (!r) notFound_('Room not found.');
      var seated = dbAll_('Seating_Allocations').filter(function (a) { return a.roomId === r.RoomId; }); var byPaper = {}; seated.forEach(function (a) { byPaper[a.timetableId] = (byPaper[a.timetableId] || 0) + 1; });
      var most = 0; Object.keys(byPaper).forEach(function (k) { most = Math.max(most, byPaper[k]); }); if (cap < most) conflict_('Seating plans already place ' + most + ' students in this room. Remove those plans before reducing the capacity.');
      dbUpdate_('Exam_Rooms', r.RoomId, { roomName: name, capacity: cap, status: status }); audit_(session.email, 'EXAM_ROOM_UPDATED', 'Exam_Rooms', r.RoomId, { capacity: cap }); return ok_({ id: r.RoomId }); }
    var row = dbInsert_('Exam_Rooms', { roomName: name, capacity: cap, status: status }, 'rom'); audit_(session.email, 'EXAM_ROOM_CREATED', 'Exam_Rooms', row.RoomId, { capacity: cap }); return ok_({ id: row.RoomId });
  });
}
function roomsDelete_(p, session) {
  vId_(p.id, 'Room'); var r = dbFind_('Exam_Rooms', p.id); if (!r) notFound_('Room not found.');
  if (dbAll_('Seating_Allocations').some(function (a) { return a.roomId === r.RoomId; })) conflict_('This room has seating plans. Make it inactive instead, or remove the plans first.');
  var m = {}; m[r.RoomId] = true; dbDeleteMany_('Exam_Rooms', m); audit_(session.email, 'EXAM_ROOM_DELETED', 'Exam_Rooms', r.RoomId, {}); return ok_({ deleted: true });
}

/* ---------- timetable ---------- */
function ttEval_(id) { var e = evalLoad_(id); return e; }
function ttOut_(t, names) { return { id: t.TimetableId, evaluationId: t.evaluationId, classId: t.classId, className: names.cls[t.classId] || '', subjectId: t.subjectId, subject: names.sub[t.subjectId] || '', date: t.date, day: dayName_(t.date), startTime: t.startTime, endTime: t.endTime, room: t.room, instructions: t.instructions }; }
function ttNames_() { var n = { cls: {}, sub: {} }; dbAll_('Classes').forEach(function (c) { n.cls[c.ClassId] = c.className; }); dbAll_('Subjects').forEach(function (s) { n.sub[s.SubjectId] = s.subjectName; }); return n; }
function ttRows_(evaluationId, classId) { return dbAll_('Exam_Timetable').filter(function (t) { return t.evaluationId === evaluationId && (!classId || t.classId === classId); }).sort(function (a, b) { return a.date === b.date ? (a.startTime < b.startTime ? -1 : 1) : (a.date < b.date ? -1 : 1); }); }
function timetableList_(p) {
  var e = ttEval_(p.evaluationId), classId = p.classId ? (vId_(p.classId, 'Class'), p.classId) : '', names = ttNames_(), rows = ttRows_(e.EvaluationId, classId);
  var issues = []; rows.forEach(function (a, i) { for (var j = i + 1; j < rows.length; j++) { var b = rows[j]; if (a.classId === b.classId && overlap_(a, b)) issues.push('Class ' + (names.cls[a.classId] || '') + ' has two papers at the same time on ' + a.date + '.'); } });
  var classes = dbAll_('Classes').filter(function (c) { return c.academicYearId === e.academicYearId && c.status === STATUS.ACTIVE; }), missing = [];
  classes.forEach(function (c) { var have = {}; rows.forEach(function (t) { if (t.classId === c.ClassId) have[t.subjectId] = true; }); dbAll_('Class_Subjects').forEach(function (a) { if (a.classId === c.ClassId && a.status === STATUS.ACTIVE && !have[a.subjectId]) missing.push({ className: c.className, subject: names.sub[a.subjectId] || '' }); }); });
  return ok_({ evaluation: { id: e.EvaluationId, name: e.evaluationName }, entries: rows.map(function (t) { return ttOut_(t, names); }), issues: issues, subjectsWithoutPaper: missing.slice(0, 200) });
}
function timetableSave_(p, session) {
  var e = ttEval_(p.evaluationId); vId_(p.classId, 'Class'); vId_(p.subjectId, 'Subject'); var cls = dbFind_('Classes', p.classId); if (!cls || cls.academicYearId !== e.academicYearId) bad_('Class is not valid for this evaluation.');
  if (!dbAll_('Class_Subjects').some(function (a) { return a.classId === cls.ClassId && a.subjectId === p.subjectId && a.status === STATUS.ACTIVE; })) bad_('This subject is not taught in this class.');
  var date = vDate_(p.date, 'Date', true), st = vTime_(p.startTime, 'Start time'), en = vTime_(p.endTime, 'End time'), room = vStr_(p.room, 'Room', 40, false), ins = vStr_(p.instructions, 'Instructions', 300, false);
  if (en <= st) bad_('End time must be after the start time.'); if (/[<>]/.test(room + ins)) bad_('Text cannot contain < or >.');
  var y = yearOrThrow_(e.academicYearId); if (date < y.startDate || date > y.endDate) bad_('The date is outside the academic year.');
  return withLock_(function () {
    var cur = null; if (p.id) { vId_(p.id, 'Timetable entry'); cur = dbFind_('Exam_Timetable', p.id); if (!cur || cur.evaluationId !== e.EvaluationId) notFound_('Timetable entry not found.'); }
    var mine = { date: date, startTime: st, endTime: en }, rows = ttRows_(e.EvaluationId, '');
    if (rows.some(function (t) { return (!cur || t.TimetableId !== cur.TimetableId) && t.classId === cls.ClassId && t.subjectId === p.subjectId; })) conflict_('This subject already has a paper for this class in this evaluation.');
    var clash = rows.filter(function (t) { return (!cur || t.TimetableId !== cur.TimetableId) && t.classId === cls.ClassId && overlap_(t, mine); }); if (clash.length) conflict_('This class already has a paper at that time on ' + date + '.');
    var rec = { evaluationId: e.EvaluationId, classId: cls.ClassId, subjectId: p.subjectId, date: date, startTime: st, endTime: en, room: room, instructions: ins };
    if (cur) {
      var timeMoved = cur.date !== date || cur.startTime !== st || cur.endTime !== en, seated = dbAll_('Seating_Allocations').some(function (a) { return a.timetableId === cur.TimetableId; });
      dbUpdate_('Exam_Timetable', cur.TimetableId, rec); var note = '';
      if (timeMoved && seated) { var del = {}; dbAll_('Seating_Allocations').forEach(function (a) { if (a.timetableId === cur.TimetableId) del[a.AllocationId] = true; }); bulkDeleteIds_('Seating_Allocations', del); note = 'The paper moved, so its seating plan was removed. Generate it again.'; }
      audit_(session.email, 'EXAM_TIMETABLE_UPDATED', 'Exam_Timetable', cur.TimetableId, { date: date }); return ok_({ id: cur.TimetableId, note: note });
    }
    var row = dbInsert_('Exam_Timetable', rec, 'ttb'); audit_(session.email, 'EXAM_TIMETABLE_CREATED', 'Exam_Timetable', row.TimetableId, { date: date }); return ok_({ id: row.TimetableId });
  });
}
function timetableDelete_(p, session) {
  vId_(p.id, 'Timetable entry'); var t = dbFind_('Exam_Timetable', p.id); if (!t) notFound_('Timetable entry not found.');
  return withLock_(function () {
    var a = {}, x = {}, m = {}; dbAll_('Seating_Allocations').forEach(function (r) { if (r.timetableId === t.TimetableId) a[r.AllocationId] = true; }); dbAll_('Exam_Attendance').forEach(function (r) { if (r.timetableId === t.TimetableId) x[r.ExamAttendanceId] = true; });
    bulkDeleteIds_('Seating_Allocations', a); bulkDeleteIds_('Exam_Attendance', x); m[t.TimetableId] = true; dbDeleteMany_('Exam_Timetable', m); audit_(session.email, 'EXAM_TIMETABLE_DELETED', 'Exam_Timetable', t.TimetableId, { seats: Object.keys(a).length });
    return ok_({ deleted: true, seatingRemoved: Object.keys(a).length });
  });
}
function timetablePdf_(p, session) {
  var e = ttEval_(p.evaluationId), classId = p.classId ? (vId_(p.classId, 'Class'), p.classId) : '', names = ttNames_(), rows = ttRows_(e.EvaluationId, classId); if (!rows.length) bad_('There are no papers to print.');
  var cols = [{ h: 'Date', w: 76 }, { h: 'Day', w: 74 }, { h: 'Time', w: 90 }, { h: 'Class', w: 56, a: 'center' }, { h: 'Subject', w: 150 }, { h: 'Room', w: 80 }, { h: 'Instructions', w: 244 }];
  var list = rows.map(function (t) { return [t.date, dayName_(t.date), t.startTime + ' – ' + t.endTime, names.cls[t.classId] || '', names.sub[t.subjectId] || '', t.room, t.instructions]; });
  var built = attPdfSpec_(null, 'EXAMINATION TIME TABLE', [e.evaluationName + (classId ? '     Class: ' + (names.cls[classId] || '') : '     All classes')], cols, list, ['Students must be seated 15 minutes before the start time.'], ['Examination in-charge', 'Head of institution']);
  return attPdfOut_(session, built, 'Exam_Timetable_' + String(e.evaluationName).replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', 'EXAM_TIMETABLE_PDF', { id: classId || e.EvaluationId, name: classId ? names.cls[classId] : 'all' }, list.length);
}

/* ---------- seating ---------- */
function seatCtx_(p) {
  var ids = p.timetableIds; if (!Array.isArray(ids) || !ids.length || ids.length > 30) bad_('Choose between 1 and 30 papers.');
  var seen = {}, papers = ids.map(function (id) { vId_(id, 'Timetable entry'); if (seen[id]) bad_('A paper was chosen twice.'); seen[id] = true; var t = dbFind_('Exam_Timetable', id); if (!t) notFound_('Timetable entry not found.'); return t; });
  var first = papers[0]; papers.forEach(function (t) { if (t.evaluationId !== first.evaluationId) bad_('All papers must belong to the same evaluation.'); if (t.date !== first.date || !overlap_(first, t)) bad_('Papers sharing rooms must be on the same date and overlap in time.'); });
  var cls = {}; papers.forEach(function (t) { if (cls[t.classId]) bad_('Two papers belong to the same class.'); cls[t.classId] = true; });
  return { papers: papers, first: first, e: evalLoad_(first.evaluationId) };
}
function seatStudents_(c, t) {
  var secs = {}; dbAll_('Sections').forEach(function (s) { secs[s.SectionId] = s.sectionName; });
  return dbAll_('Students').filter(function (s) { return s.academicYearId === c.e.academicYearId && s.classId === t.classId && s.status === STATUS.ACTIVE; }).sort(function (a, b) { var x = String(secs[a.sectionId]).localeCompare(String(secs[b.sectionId])); return x || (Number(a.rollNo) - Number(b.rollNo)); });
}
/** Builds a seating plan in memory. mode ROLL = one class after another; MIXED = classes interleaved so neighbours differ. */
function seatBuild_(p) {
  var c = seatCtx_(p), mode = vEnum_(p.mode || 'ROLL', 'Mode', ['ROLL', 'MIXED']), rids = p.roomIds; if (!Array.isArray(rids) || !rids.length || rids.length > 40) bad_('Choose between 1 and 40 rooms.');
  var seenR = {}, rooms = rids.map(function (id) { vId_(id, 'Room'); if (seenR[id]) bad_('A room was chosen twice.'); seenR[id] = true; var r = dbFind_('Exam_Rooms', id); if (!r) notFound_('Room not found.'); if (r.status !== STATUS.ACTIVE) bad_('Room ' + r.roomName + ' is inactive.'); return r; });
  var mineIds = {}; c.papers.forEach(function (t) { mineIds[t.TimetableId] = true; });
  var others = dbAll_('Exam_Timetable').filter(function (t) { return !mineIds[t.TimetableId] && overlap_(t, c.first); }), otherIds = {}; others.forEach(function (t) { otherIds[t.TimetableId] = true; });
  var taken = {}; dbAll_('Seating_Allocations').forEach(function (a) { if (otherIds[a.timetableId]) taken[a.roomId] = (taken[a.roomId] || 0) + 1; });
  var lists = c.papers.map(function (t) { return { paper: t, students: seatStudents_(c, t) }; }), total = lists.reduce(function (n, l) { return n + l.students.length; }, 0), free = rooms.map(function (r) { return Math.max(0, Number(r.capacity) - (taken[r.RoomId] || 0)); }), cap = free.reduce(function (a, b) { return a + b; }, 0);
  if (!total) bad_('There are no active students in these classes.'); if (total > cap) bad_('Not enough seats: ' + total + ' students but only ' + cap + ' free seats in the chosen rooms (some may be used by other papers at the same time).');
  var order = []; if (mode === 'MIXED' && lists.length > 1) { var i = 0, more = true; while (more) { more = false; lists.forEach(function (l) { if (i < l.students.length) { order.push({ s: l.students[i], t: l.paper }); more = true; } }); i++; } } else lists.forEach(function (l) { l.students.forEach(function (s) { order.push({ s: s, t: l.paper }); }); });
  var out = [], ri = 0, seat = 0; order.forEach(function (o) { while (ri < rooms.length && seat >= free[ri]) { ri++; seat = 0; } seat++; out.push({ timetableId: o.t.TimetableId, roomId: rooms[ri].RoomId, studentId: o.s.StudentId, seatNo: seat }); });
  return { c: c, rooms: rooms, plan: out, total: total, mode: mode, free: free };
}
function seatSummary_(b) {
  var byRoom = {}; b.plan.forEach(function (a) { byRoom[a.roomId] = (byRoom[a.roomId] || 0) + 1; });
  return { students: b.total, mode: b.mode, rooms: b.rooms.map(function (r, i) { return { id: r.RoomId, name: r.roomName, capacity: Number(r.capacity), freeBefore: b.free[i], seated: byRoom[r.RoomId] || 0 }; }).filter(function (r) { return r.seated; }) };
}
function seatingPreview_(p) { var b = seatBuild_(p); return ok_(seatSummary_(b)); }
function seatingSave_(p, session) {
  return withLock_(function () {
    var b = seatBuild_(p), mine = {}; b.c.papers.forEach(function (t) { mine[t.TimetableId] = true; });
    var old = {}; dbAll_('Seating_Allocations').forEach(function (a) { if (mine[a.timetableId]) old[a.AllocationId] = true; });
    bulkDeleteIds_('Seating_Allocations', old); dbInsertMany_('Seating_Allocations', b.plan, 'seat');
    audit_(session.email, 'SEATING_PLAN_SAVED', 'Exam_Timetable', b.c.first.TimetableId, { papers: b.c.papers.length, students: b.total, rooms: seatSummary_(b).rooms.length, mode: b.mode });
    return ok_(seatSummary_(b));
  });
}
function seatingClear_(p, session) {
  vId_(p.timetableId, 'Timetable entry'); if (!dbFind_('Exam_Timetable', p.timetableId)) notFound_('Timetable entry not found.'); var d = {}; dbAll_('Seating_Allocations').forEach(function (a) { if (a.timetableId === p.timetableId) d[a.AllocationId] = true; });
  bulkDeleteIds_('Seating_Allocations', d); audit_(session.email, 'SEATING_PLAN_CLEARED', 'Exam_Timetable', p.timetableId, { seats: Object.keys(d).length }); return ok_({ removed: Object.keys(d).length });
}
function seatingRows_(p) {
  vId_(p.timetableId, 'Timetable entry'); var t = dbFind_('Exam_Timetable', p.timetableId); if (!t) notFound_('Timetable entry not found.'); var names = ttNames_(), stu = {}, secs = {}; dbAll_('Sections').forEach(function (s) { secs[s.SectionId] = s.sectionName; }); dbAll_('Students').forEach(function (s) { stu[s.StudentId] = s; });
  var rooms = {}; dbAll_('Exam_Rooms').forEach(function (r) { rooms[r.RoomId] = r.roomName; });
  var rows = dbAll_('Seating_Allocations').filter(function (a) { return a.timetableId === t.TimetableId; }).map(function (a) { var s = stu[a.studentId] || {}; return { roomId: a.roomId, room: rooms[a.roomId] || '', seatNo: Number(a.seatNo), studentId: a.studentId, fullName: s.fullName || '', className: names.cls[s.classId] || '', section: secs[s.sectionId] || '', rollNo: s.rollNo }; }).sort(function (a, b) { return a.room === b.room ? a.seatNo - b.seatNo : a.room.localeCompare(b.room); });
  return { t: t, rows: rows, names: names };
}
/** The seating chart of everything running at the same time as this paper: what an invigilator needs per room. */
function seatingList_(p) {
  var d = seatingRows_(p), t = d.t, peers = dbAll_('Exam_Timetable').filter(function (x) { return x.evaluationId === t.evaluationId && overlap_(x, t); }), rows = [];
  peers.forEach(function (x) { seatingRows_({ timetableId: x.TimetableId }).rows.forEach(function (r) { r.subject = d.names.sub[x.subjectId] || ''; rows.push(r); }); });
  rows.sort(function (a, b) { return a.room === b.room ? a.seatNo - b.seatNo : a.room.localeCompare(b.room); });
  return ok_({ paper: ttOut_(t, d.names), seated: d.rows.length, rows: rows });
}
function seatingPdf_(p, session) {
  var l = seatingList_(p).data, rows = l.rows; if (!rows.length) bad_('There is no seating plan to print for this paper.');
  var cols = [{ h: 'Room', w: 90 }, { h: 'Seat', w: 40, a: 'center' }, { h: 'Student ID', w: 90 }, { h: 'Full Name', w: 190 }, { h: 'Class', w: 50, a: 'center' }, { h: 'Sec', w: 40, a: 'center' }, { h: 'Roll', w: 40, a: 'center' }, { h: 'Subject', w: 110 }, { h: 'Sign', w: 120 }];
  var list = rows.map(function (r) { return [r.room, r.seatNo, r.studentId, r.fullName, r.className, r.section, r.rollNo, r.subject, '']; });
  var built = attPdfSpec_(null, 'SEATING PLAN', [l.paper.date + ' (' + l.paper.day + ')  ' + l.paper.startTime + ' – ' + l.paper.endTime + '     Seated: ' + rows.length], cols, list, ['Students sit only in the seat shown. Invigilators sign beside absent students.'], ['Invigilator', 'Examination in-charge']);
  return attPdfOut_(session, built, 'Seating_Plan_' + l.paper.date + '_' + String(l.paper.startTime).replace(':', '') + '.pdf', 'SEATING_PLAN_PDF', { id: l.paper.id, name: l.paper.className }, list.length);
}
function seatingFind_(p) {
  vId_(p.timetableId, 'Timetable entry'); var sid = vStr_(p.studentId, 'Student ID', 40, true), a = dbAll_('Seating_Allocations').filter(function (x) { return x.timetableId === p.timetableId && lc_(x.studentId) === lc_(sid); })[0];
  if (!a) notFound_('That student has no seat for this paper.'); var r = dbFind_('Exam_Rooms', a.roomId); return ok_({ studentId: a.studentId, room: r ? r.roomName : '', seatNo: Number(a.seatNo) });
}

/* ---------- exam-day attendance ---------- */
function examAttGet_(p) {
  vId_(p.timetableId, 'Timetable entry'); var t = dbFind_('Exam_Timetable', p.timetableId); if (!t) notFound_('Timetable entry not found.'); var c = { e: evalLoad_(t.evaluationId) }, mark = {}; dbAll_('Exam_Attendance').forEach(function (a) { if (a.timetableId === t.TimetableId) mark[lc_(a.studentId)] = a.status; });
  var secs = {}; dbAll_('Sections').forEach(function (s) { secs[s.SectionId] = s.sectionName; }); var rows = seatStudents_(c, t).map(function (s) { return { studentId: s.StudentId, fullName: s.fullName, rollNo: s.rollNo, section: secs[s.sectionId] || '', status: mark[lc_(s.StudentId)] || '' }; });
  return ok_({ paper: ttOut_(t, ttNames_()), rows: rows, marked: rows.filter(function (r) { return r.status; }).length, absent: rows.filter(function (r) { return r.status === 'ABSENT'; }).length, statuses: EXAM_ATT });
}
function examAttSave_(p, session) {
  vId_(p.timetableId, 'Timetable entry'); var t = dbFind_('Exam_Timetable', p.timetableId); if (!t) notFound_('Timetable entry not found.'); var es = p.entries; if (!Array.isArray(es) || !es.length || es.length > 1000) bad_('Send between 1 and 1000 attendance entries.');
  var c = { e: evalLoad_(t.evaluationId) }, valid = {}; seatStudents_(c, t).forEach(function (s) { valid[lc_(s.StudentId)] = s.StudentId; });
  return withLock_(function () {
    var cur = {}; dbAll_('Exam_Attendance').forEach(function (a) { if (a.timetableId === t.TimetableId) cur[lc_(a.studentId)] = a; }); var ins = [], patch = {}, seen = {};
    es.forEach(function (e, i) { if (!e || typeof e !== 'object') bad_('Entry ' + (i + 1) + ' is not valid.'); var k = lc_(vStr_(e.studentId, 'Student ID', 40, true)); if (!valid[k]) bad_('Entry ' + (i + 1) + ': student is not in this class.'); if (seen[k]) bad_('A student appears twice.'); seen[k] = true;
      var st = vEnum_(e.status, 'Status', EXAM_ATT); if (cur[k]) { if (cur[k].status !== st) patch[cur[k].ExamAttendanceId] = { status: st, updatedAt: nowIso_() }; } else ins.push({ studentId: valid[k], timetableId: t.TimetableId, status: st, updatedAt: nowIso_() }); });
    if (ins.length) dbInsertMany_('Exam_Attendance', ins, 'exa'); dbUpdateMany_('Exam_Attendance', patch);
    audit_(session.email, 'EXAM_ATTENDANCE_SAVED', 'Exam_Timetable', t.TimetableId, { added: ins.length, changed: Object.keys(patch).length }); return ok_({ added: ins.length, changed: Object.keys(patch).length });
  });
}
