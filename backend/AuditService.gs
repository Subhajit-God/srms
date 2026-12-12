/** AuditService.gs — stage 19: read-only audit viewer and export. There is deliberately NO action that edits or deletes audit records. */
var AUDIT_PAGE_MAX = 100, AUDIT_EXPORT_MAX = 5000;
function auditFilter_(p) {
  var from = p.from ? vDate_(p.from, 'From', true) : '', to = p.to ? vDate_(p.to, 'To', true) : '', actor = p.actor ? lc_(vStr_(p.actor, 'Actor', 100, false)) : '', action = p.auditAction ? vStr_(p.auditAction, 'Action', 80, false) : '', et = p.entityType ? vStr_(p.entityType, 'Entity type', 60, false) : '', eid = p.entityId ? lc_(vStr_(p.entityId, 'Record ID', 80, false)) : '';
  if (from && to && from > to) bad_('"From" date cannot be after "To" date.');
  return dbAll_('Audit_Log').filter(function (r) { var d = String(r.timestamp).substring(0, 10); return (!from || d >= from) && (!to || d <= to) && (!actor || lc_(r.actor).indexOf(actor) >= 0) && (!action || r.action === action) && (!et || r.entityType === et) && (!eid || lc_(r.entityId).indexOf(eid) >= 0); }).reverse();
}
function auditOut_(r) { return { id: r.AuditId, timestamp: r.timestamp, actor: r.actor, action: r.action, entityType: r.entityType, entityId: r.entityId, details: r.details }; }
function auditList_(p) {
  var rows = auditFilter_(p), size = p.pageSize ? vInt_(p.pageSize, 'Page size', 1, AUDIT_PAGE_MAX) : 50, page = p.page ? vInt_(p.page, 'Page', 1, 100000) : 1, off = (page - 1) * size;
  var acts = {}, types = {}; dbAll_('Audit_Log').forEach(function (r) { acts[r.action] = true; types[r.entityType] = true; });
  return ok_({ total: rows.length, page: page, pageSize: size, rows: rows.slice(off, off + size).map(auditOut_), actions: Object.keys(acts).sort(), entityTypes: Object.keys(types).sort(), readOnly: true });
}
function auditExport_(p, session) {
  var rows = auditFilter_(p); if (rows.length > AUDIT_EXPORT_MAX) bad_('That is ' + rows.length + ' records; narrow the dates (limit ' + AUDIT_EXPORT_MAX + ' per export).');
  var data = [['Time', 'Actor', 'Action', 'Record type', 'Record ID', 'Details']]; rows.forEach(function (r) { data.push([r.timestamp, r.actor, r.action, r.entityType, r.entityId, r.details]); });
  var blob = xlsxBuild_([{ name: 'Audit log', rows: data, headerRows: 1, widths: [24, 28, 28, 18, 22, 80] }], 'audit.xlsx');
  audit_(session.email, 'AUDIT_EXPORTED', 'Audit_Log', '', { rows: rows.length });
  return ok_({ fileName: 'Audit_Log_' + todayIso_() + '.xlsx', base64: Utilities.base64Encode(blob.getBytes()), count: rows.length });
}
