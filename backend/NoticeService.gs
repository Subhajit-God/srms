/** NoticeService.gs — stage 19: public notices and the school calendar. Plain text only; attachments are not supported. */
var NOTICE_TYPES = ['EXAM', 'RESULT', 'HOLIDAY', 'PARENT_MEETING', 'EVENT', 'DEADLINE'];
function noticeOut_(n) { return { id: n.NoticeId, title: n.title, body: n.body, publishAt: n.publishAt, expiryAt: n.expiryAt, status: n.status, live: noticeLive_(n), updatedAt: n.updatedAt }; }
function noticeLive_(n) { var t = todayIso_(); return n.status === 'PUBLISHED' && (!n.publishAt || n.publishAt <= t) && (!n.expiryAt || n.expiryAt >= t); }
function noticesList_() { return ok_({ notices: dbAll_('Notices').sort(function (a, b) { return a.updatedAt < b.updatedAt ? 1 : -1; }).map(noticeOut_) }); }
function noticesSave_(p, session) {
  var title = vStr_(p.title, 'Title', 120, true), body = vStr_(p.body, 'Notice text', 2000, true), pa = p.publishAt ? vDate_(p.publishAt, 'Publish date', true) : '', ex = p.expiryAt ? vDate_(p.expiryAt, 'Expiry date', true) : '', status = p.status ? vEnum_(p.status, 'Status', ['DRAFT', 'PUBLISHED']) : 'DRAFT';
  if (pa && ex && ex < pa) bad_('Expiry date cannot be before the publish date.');
  if (/[<>]/.test(title + body)) bad_('Notices are plain text; < and > are not allowed.');
  var rec = { title: title, body: body, publishAt: pa, expiryAt: ex, status: status, updatedAt: nowIso_() };
  if (p.id) { vId_(p.id, 'Notice'); if (!dbFind_('Notices', p.id)) notFound_('Notice not found.'); dbUpdate_('Notices', p.id, rec); audit_(session.email, 'NOTICE_UPDATED', 'Notices', p.id, { status: status }); return ok_({ id: p.id }); }
  var id = dbInsert_('Notices', rec, 'ntc').NoticeId; audit_(session.email, 'NOTICE_CREATED', 'Notices', id, { status: status }); return ok_({ id: id });
}
function noticesSetStatus_(p, session) {
  vId_(p.id, 'Notice'); var n = dbFind_('Notices', p.id); if (!n) notFound_('Notice not found.'); var status = vEnum_(p.status, 'Status', ['DRAFT', 'PUBLISHED']);
  dbUpdate_('Notices', n.NoticeId, { status: status, updatedAt: nowIso_() }); audit_(session.email, status === 'PUBLISHED' ? 'NOTICE_PUBLISHED' : 'NOTICE_UNPUBLISHED', 'Notices', n.NoticeId, {}); return ok_({ status: status });
}
function noticesDelete_(p, session) {
  vId_(p.id, 'Notice'); if (!dbFind_('Notices', p.id)) notFound_('Notice not found.'); var m = {}; m[p.id] = true; dbDeleteMany_('Notices', m); audit_(session.email, 'NOTICE_DELETED', 'Notices', p.id, {}); return ok_({});
}
function publicNotices_() {
  return dbAll_('Notices').filter(noticeLive_).sort(function (a, b) { return (b.publishAt || '') < (a.publishAt || '') ? -1 : 1; }).slice(0, 20).map(function (n) { return { title: n.title, body: n.body, publishedOn: n.publishAt || String(n.updatedAt).substring(0, 10) }; });
}

function calendarOut_(e) { return { id: e.EventId, title: e.title, eventType: e.eventType, startDate: e.startDate, endDate: e.endDate, notes: e.notes }; }
function calendarList_(p) {
  var from = p.from ? vDate_(p.from, 'From', true) : '', to = p.to ? vDate_(p.to, 'To', true) : '';
  return ok_({ types: NOTICE_TYPES, events: dbAll_('Calendar_Events').filter(function (e) { var end = e.endDate || e.startDate; return (!from || end >= from) && (!to || e.startDate <= to); }).sort(function (a, b) { return a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0; }).map(calendarOut_) });
}
function calendarSave_(p, session) {
  var title = vStr_(p.title, 'Title', 120, true), type = vEnum_(p.eventType, 'Event type', NOTICE_TYPES), sd = vDate_(p.startDate, 'Start date', true), ed = p.endDate ? vDate_(p.endDate, 'End date', true) : '', notes = p.notes ? vStr_(p.notes, 'Notes', 300, false) : '';
  if (ed && ed < sd) bad_('End date cannot be before the start date.');
  var rec = { title: title, eventType: type, startDate: sd, endDate: ed, notes: notes, updatedAt: nowIso_() };
  if (p.id) { vId_(p.id, 'Event'); if (!dbFind_('Calendar_Events', p.id)) notFound_('Event not found.'); dbUpdate_('Calendar_Events', p.id, rec); audit_(session.email, 'CALENDAR_EVENT_UPDATED', 'Calendar_Events', p.id, { eventType: type }); return ok_({ id: p.id }); }
  var id = dbInsert_('Calendar_Events', rec, 'cal').EventId; audit_(session.email, 'CALENDAR_EVENT_CREATED', 'Calendar_Events', id, { eventType: type }); return ok_({ id: id });
}
function calendarDelete_(p, session) {
  vId_(p.id, 'Event'); if (!dbFind_('Calendar_Events', p.id)) notFound_('Event not found.'); var m = {}; m[p.id] = true; dbDeleteMany_('Calendar_Events', m); audit_(session.email, 'CALENDAR_EVENT_DELETED', 'Calendar_Events', p.id, {}); return ok_({});
}
