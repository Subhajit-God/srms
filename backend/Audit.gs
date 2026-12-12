/**
 * Audit.gs — append-only audit trail. No update/delete function exists for Audit_Log.
 * Never pass passwords, tokens, keys or DOB values in `details`.
 */
function audit_(actor, action, entityType, entityId, details) {
  try {
    dbInsert_('Audit_Log', {
      actor: actor || 'system', action: action, entityType: entityType || '',
      entityId: entityId || '', timestamp: nowIso_(),
      details: details ? String(typeof details === 'string' ? details : JSON.stringify(details)).substring(0, 2000) : ''
    }, 'aud');
    try { notifyQueue_(actor, action, entityType, entityId, details); } catch (e2) {}
  } catch (e) {
    console.error('AUDIT_WRITE_FAILED ' + action);   // never swallow silently in logs
  }
}
