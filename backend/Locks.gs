/** Locks.gs — LockService wrapper for read-modify-write sections. */
function withLock_(fn, timeoutMs) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(timeoutMs || 20000)) throw new Error('BUSY');
  try { return fn(); } finally { lock.releaseLock(); }
}
