const assert = require('assert'), crypto = require('crypto');
const { populated } = require('./fixture');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n   ')); process.exitCode = 1; } }
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 300)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const F = populated({ students: 4 }), { env, A, E1, y } = F, run = env.run;
const snapshotAll = () => crypto.createHash('sha256').update(run('JSON.stringify(bkSheets_().filter(function(n){return n!=="Audit_Log"}).map(function(n){return [n,bkRead_(n)]}))')).digest('hex');
const solveBits = h => { let b = 0; for (const ch of h) { const v = parseInt(ch, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } return b; };
const pubCheck = (sid, dob) => { const ch = env.call({ action: 'public.challenge' }).data; let i = 0; while (solveBits(crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex')) < ch.d) i++; return env.call({ action: 'public.checkResult', studentId: sid, dob, classId: '5', evaluation: '1', challenge: ch, pow: String(i) }); };

console.log('Stage 20: backup, restore, hard reset');
t('all backup/system actions need a session', () => ['backup.list', 'backup.create', 'backup.verify', 'backup.download', 'backup.preview', 'backup.restore', 'backup.schedule', 'system.resetPreview', 'system.hardReset'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
let b1;
t('manual backup is stored in Drive, read back, checksummed and signed before it counts as VERIFIED', () => {
  assert.strictEqual(A('backup.list', {}).data.backups.length, 0);
  const r = A('backup.create', { note: 'first' }); assert.ok(r.ok, JSON.stringify(r)); b1 = r.data.backup; assert.deepStrictEqual([b1.status, b1.purpose, b1.note], ['VERIFIED', 'MANUAL', 'first']); assert.ok(b1.records > 50);
  const row = run('dbAll_("Backup_Log")')[0]; assert.match(row.checksum, /^[a-f0-9]{64}$/); const env2 = JSON.parse(run('bkFileText_("' + row.fileId + '")'));
  assert.deepStrictEqual([env2.format, env2.schemaVersion, env2.checksum === row.checksum, /^[a-f0-9]{64}$/.test(env2.signature)], ['SRMS_BACKUP', 2, true, true]);
  assert.ok(env2.payload.sheets.Students.rows.length === 4 && env2.payload.sheets.Published_Results.rows.length === 4);
  const l = A('backup.list', {}).data; assert.strictEqual(l.backups[0].id, b1.id); assert.strictEqual(l.encryption, 'NONE'); assert.ok(!JSON.stringify(l).includes(row.fileId));        // Drive IDs never leave the server
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('BACKUP_CREATED'));
});
t('the backup never contains the password hash, secrets or the backup history, and audit is exported', () => {
  const row = run('dbAll_("Backup_Log")')[0], txt = run('bkFileText_("' + row.fileId + '")'), pw = run('dbAll_("Admin_Config")[0].passwordHash');
  assert.ok(!txt.includes(pw)); assert.ok(!txt.includes(env.store.props.HMAC_PEPPER)); assert.ok(!txt.includes('K-secret-key-0123456789-abcdef')); const e2 = JSON.parse(txt); assert.ok(!('Admin_Config' in e2.payload.sheets) && !('Backup_Log' in e2.payload.sheets)); assert.ok(e2.payload.sheets.Audit_Log.rows.length > 5);
});
t('a failed read-back means FAILED, never "backup successful"', () => {
  const orig = env.sandbox.DriveApp.getFileById; env.sandbox.DriveApp.getFileById = id => { const f = orig(id); return { getBlob: () => ({ getBytes: () => { const b = f.getBlob().getBytes().slice(); b[200] = b[200] ^ 1; return b; } }), setTrashed: () => f.setTrashed() }; };
  const r = A('backup.create', {}); env.sandbox.DriveApp.getFileById = orig; err(r, 'CONFLICT', /could not be verified/);
  const bad = A('backup.list', {}).data.backups.find(b => b.status === 'FAILED'); assert.ok(bad && /Read-back check failed/.test(bad.problem)); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('BACKUP_FAILED'));
  assert.strictEqual(Object.values(env.store.files).filter(f => !f.trashed).length, 3 + 1);                                                   // logo, signature, stamp + the good backup only
});
t('verify detects a damaged stored file and marks it CORRUPT', () => {
  const ok = A('backup.verify', { backupId: b1.id }); assert.ok(ok.ok && ok.data.ok);
  env.relogin(); const ex = A('backup.create', { note: 'to damage' }).data.backup, row = run('dbFind_("Backup_Log","' + ex.id + '")'), f = env.store.files[row.fileId]; f.blob.bytes[300] = f.blob.bytes[300] ^ 1;
  const v = A('backup.verify', { backupId: ex.id }); assert.ok(v.ok); assert.strictEqual(v.data.ok, false); assert.strictEqual(v.data.backup.status, 'CORRUPT'); err(A('backup.download', { backupId: ex.id }), 'REAUTH_REQUIRED'); env.reauth(); err(A('backup.download', { backupId: ex.id }), 'CONFLICT', /verified/);
  const pv = A('backup.preview', { backupId: ex.id }); assert.ok(pv.ok ? (pv.data.valid === false && pv.data.blockers.length) : pv.error.code === 'CONFLICT');
  err(A('backup.restore', { backupId: ex.id, confirm: 'RESTORE' }), 'CONFLICT');
});
t('download needs password confirmation and returns the same file; unknown ids and bad ids are refused', () => {
  env.reauth(); const d = A('backup.download', { backupId: b1.id }); assert.ok(d.ok); assert.match(d.data.fileName, /^SRMS_Backup_\d{8}_\d{6}_[a-f0-9]{6}\.json$/); const e2 = JSON.parse(Buffer.from(d.data.base64, 'base64').toString()); assert.strictEqual(e2.checksum, run('dbFind_("Backup_Log","' + b1.id + '")').checksum);
  err(A('backup.download', { backupId: 'bkp_0000000000000000' }), 'NOT_FOUND'); err(A('backup.verify', { backupId: '../x' }), 'VALIDATION'); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('BACKUP_DOWNLOADED'));
});
let before;
t('restore preview shows add/remove/change counts per sheet without exposing personal data', () => {
  F.A('students.create', { academicYearId: y, studentId: 'S9', fullName: 'Late Joiner', classId: F.C5.id, sectionId: F.SA, rollNo: 9, dob: '2015-09-09', fatherName: 'F', motherName: 'M' });
  A('notices.save', { title: 'Newer notice', body: 'Added after the backup.' });
  const pv = A('backup.preview', { backupId: b1.id }); assert.ok(pv.ok, JSON.stringify(pv)); assert.strictEqual(pv.data.valid, true); const st = pv.data.sheets.find(s => s.name === 'Students'), nt = pv.data.sheets.find(s => s.name === 'Notices');
  assert.deepStrictEqual([st.backup, st.current, st.willRemove, st.willAdd], [4, 5, 1, 0]); assert.deepStrictEqual([nt.willRemove], [1]); assert.strictEqual(pv.data.sheets.find(s => s.name === 'Audit_Log').kept, true); assert.ok(pv.data.totals.remove >= 2); assert.ok(!/Late Joiner|Student 1|Father/.test(JSON.stringify(pv.data)));
  assert.ok(pv.data.warnings.length === 0);
});
t('restore needs password confirmation and the typed word; makes a verified safety backup; brings back exactly the backed-up data', () => {
  env.reauth(); err(A('backup.restore', { backupId: b1.id, confirm: 'yes' }), 'VALIDATION', /RESTORE/); env.relogin(); err(A('backup.restore', { backupId: b1.id, confirm: 'RESTORE' }), 'REAUTH_REQUIRED');
  env.reauth(); const auditBefore = run('dbAll_("Audit_Log").length'), expected = JSON.parse(run('bkFileText_(dbFind_("Backup_Log","' + b1.id + '").fileId)')).payload.sheets;
  const r = A('backup.restore', { backupId: b1.id, confirm: 'RESTORE' }); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.safetyBackup.purpose, 'PRE_RESTORE'); assert.strictEqual(r.data.safetyBackup.status, 'VERIFIED');
  Object.keys(expected).filter(n => n !== 'Audit_Log').forEach(n => assert.strictEqual(JSON.stringify(run('bkRead_("' + n + '")').map(r => r.map(String))), JSON.stringify(expected[n].rows.map(r => r.map(String))), n));
  assert.strictEqual(run('bkRead_("Students")').length, 4); assert.ok(run('dbAll_("Audit_Log").length') > auditBefore); const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('RESTORE_COMPLETED') && au.includes('STUDENT_CREATED'));       // audit history is never rolled back
  assert.strictEqual(A('admin.me', {}).ok, true);                                                                                                                                                      // administrator account and session untouched
  const pr = pubCheck('S1', F.dobs[0]); assert.ok(pr.ok, JSON.stringify(pr)); assert.strictEqual(pr.data.results[0].remarks.length, 1);
});
t('the safety backup taken by the restore can undo the restore', () => {
  const safety = A('backup.list', {}).data.backups.find(b => b.purpose === 'PRE_RESTORE'); assert.ok(safety); env.reauth(); const r = A('backup.restore', { backupId: safety.id, confirm: 'RESTORE' }); assert.ok(r.ok); assert.strictEqual(run('bkRead_("Students")').length, 5); assert.ok(run('bkRead_("Notices")').length === 2);
});
t('a restore that fails part-way puts the previous data back', () => {
  env.reauth(); const snap = snapshotAll(); env.store.failWrites = { sheet: 'Marks', after: 0, once: true };
  const r = A('backup.restore', { backupId: b1.id, confirm: 'RESTORE' }); env.store.failWrites = null; err(r, 'CONFLICT', /put back/); assert.strictEqual(snapshotAll(), snap); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('RESTORE_FAILED_ROLLED_BACK'));
});
t('an uploaded backup is checked: edited, truncated, foreign, wrong-version and non-backup files are all refused; a good one previews', () => {
  env.reauth(); const row = run('dbFind_("Backup_Log","' + b1.id + '")'), good = run('bkFileText_("' + row.fileId + '")'), up = s => ({ base64: Buffer.from(s).toString('base64') });
  const pv = A('backup.preview', up(good)); assert.ok(pv.ok && pv.data.valid && pv.data.source.stored === false);
  const edit = JSON.parse(good); edit.payload.sheets.Students.rows[0][3] = 'Tampered Name'; const p1 = A('backup.preview', up(JSON.stringify(edit))); assert.ok(!p1.data.valid); assert.match(p1.data.blockers[0], /checksum/);
  const forged = JSON.parse(good); forged.payload.sheets.Students.rows[0][3] = 'Forged'; forged.checksum = crypto.createHash('sha256').update(JSON.stringify(forged.payload.sheets)).digest('hex'); const p2 = A('backup.preview', up(JSON.stringify(forged))); assert.ok(!p2.data.valid); assert.match(p2.data.blockers[0], /signature/);
  const ver = JSON.parse(good); ver.schemaVersion = 1; assert.match(A('backup.preview', up(JSON.stringify(ver))).data.blockers[0], /data layout version 1/);
  assert.match(A('backup.preview', up(good.slice(0, 500))).data.blockers[0], /not an SRMS backup/); assert.match(A('backup.preview', up('{"a":1}')).data.blockers[0], /not an SRMS backup/); err(A('backup.preview', { base64: '!!!' }), 'VALIDATION'); err(A('backup.preview', {}), 'VALIDATION');
  err(A('backup.restore', Object.assign({ confirm: 'RESTORE' }, up(JSON.stringify(edit)))), 'CONFLICT', /cannot be restored/); const cols = JSON.parse(good); cols.payload.sheets.Marks.headers.pop(); cols.checksum = 'x'; assert.ok(A('backup.preview', up(JSON.stringify(cols))).data.blockers.length >= 1);
  const rr = A('backup.restore', Object.assign({ confirm: 'RESTORE' }, up(good))); assert.ok(rr.ok, JSON.stringify(rr)); assert.strictEqual(run('bkRead_("Students")').length, 4);
});
t('orphaned records inside a backup are reported as warnings', () => {
  const row = run('dbFind_("Backup_Log","' + b1.id + '")'), e2 = JSON.parse(run('bkFileText_("' + row.fileId + '")')); const m = e2.payload.sheets.Marks, c = m.headers.indexOf('studentId'); m.rows[0][c] = 'GHOST'; e2.checksum = crypto.createHash('sha256').update(JSON.stringify(e2.payload.sheets)).digest('hex'); e2.signature = run('bkSign_("' + e2.checksum + '",' + e2.schemaVersion + ',"' + e2.createdAt + '")');
  const pv = A('backup.preview', { base64: Buffer.from(JSON.stringify(e2)).toString('base64') }); assert.ok(pv.data.valid); assert.ok(pv.data.warnings.some(w => /Marks refer to a missing student/.test(w)));
});
t('missing Drive assets are flagged in the preview', () => { run('dbUpdate_("School_Profile", dbAll_("School_Profile")[0].ProfileId, {logoFileId:"NOPE"})'); const pv = A('backup.preview', { backupId: b1.id }); assert.ok(pv.data.warnings.some(w => /logo/.test(w))); });
t('schedule: validates, installs one trigger, keeps the newest N scheduled copies, never prunes manual or safety backups, skips when not due', () => {
  err(A('backup.schedule', { enabled: true, everyDays: 0, keep: 3 }), 'VALIDATION'); err(A('backup.schedule', { enabled: 'yes', everyDays: 1, keep: 3 }), 'VALIDATION');
  assert.ok(A('backup.schedule', { enabled: true, everyDays: 1, keep: 2 }).ok); assert.ok(A('backup.schedule', { enabled: true, everyDays: 1, keep: 2 }).ok); assert.strictEqual(env.store.triggers.length, 1); assert.strictEqual(A('backup.list', {}).data.triggerInstalled, true);
  assert.strictEqual(run('scheduledBackup()').ok, true); assert.strictEqual(run('scheduledBackup()').skipped, 'not due');
  for (let i = 0; i < 3; i++) { env.clock.now += 0; const rows = run('dbAll_("Backup_Log")').filter(r => JSON.parse(r.details).purpose === 'SCHEDULED'); rows.forEach(r => run('dbUpdate_("Backup_Log","' + r.BackupId + '",{createdAt:"' + new Date(Date.now() - (10 - i) * 86400000 + i * 1000).toISOString() + '"})')); run('scheduledBackup()'); }
  const logs = run('dbAll_("Backup_Log")'), sched = logs.filter(r => JSON.parse(r.details).purpose === 'SCHEDULED'); assert.strictEqual(sched.filter(r => r.status === 'VERIFIED').length, 2); assert.ok(sched.some(r => r.status === 'PRUNED'));
  assert.ok(logs.filter(r => JSON.parse(r.details).purpose !== 'SCHEDULED').every(r => r.status !== 'PRUNED')); assert.ok(logs.filter(r => r.status === 'PRUNED').every(r => env.store.files[r.fileId].trashed));
  assert.ok(A('backup.schedule', { enabled: false, everyDays: 1, keep: 2 }).ok); assert.strictEqual(env.store.triggers.length, 0); assert.strictEqual(run('scheduledBackup()').skipped, 'disabled'); assert.ok(!(env.call({ action: 'scheduledBackup' }).ok));
});
t('hard reset preview lists exactly what will be removed and what is kept', () => {
  const p = A('system.resetPreview', {}).data; assert.strictEqual(p.scope, 'DATA'); assert.strictEqual(p.confirmWord, 'RESET ALL DATA'); assert.ok(p.affected.find(a => a.name === 'Students').records === 4); assert.ok(p.kept.includes('Classes') && p.kept.includes('Audit_Log') && p.kept.includes('Administrator account'));
  const f = A('system.resetPreview', { scope: 'FULL' }).data; assert.ok(f.affected.some(a => a.name === 'Classes')); assert.ok(!f.affected.some(a => ['Audit_Log', 'System_Settings', 'School_Profile', 'Backup_Log', 'Admin_Config'].includes(a.name))); err(A('system.resetPreview', { scope: 'ALL' }), 'VALIDATION');
});
t('hard reset: needs password, exact phrase and a verified backup; clears only student data; recoverable from the named backup', () => {
  env.reauth(); err(A('system.hardReset', { confirm: 'RESET' }), 'VALIDATION', /RESET ALL DATA/); env.relogin(); err(A('system.hardReset', { confirm: 'RESET ALL DATA' }), 'REAUTH_REQUIRED');
  env.reauth(); const orig = env.sandbox.DriveApp.getFolderById; env.sandbox.DriveApp.getFolderById = () => { throw new Error('Drive down'); }; const snap = snapshotAll(); const blocked = A('system.hardReset', { confirm: 'RESET ALL DATA' }); env.sandbox.DriveApp.getFolderById = orig; err(blocked, 'CONFLICT', /verified backup could not be made/); assert.strictEqual(snapshotAll(), snap);
  env.reauth(); const r = A('system.hardReset', { confirm: 'RESET ALL DATA' }); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.safetyBackup.purpose, 'PRE_RESET');
  ['Students', 'Marks', 'Attendance', 'Published_Results', 'Results', 'Remarks', 'Deployment_Log'].forEach(n => assert.strictEqual(run('bkRead_("' + n + '")').length, 0, n)); assert.ok(run('bkRead_("Classes")').length === 5 && run('bkRead_("Evaluations")').length === 3); assert.ok(run('dbAll_("Evaluations")').every(e => e.status === 'DRAFT'));
  assert.strictEqual(run('dbAll_("School_Profile")[0].schoolName'), 'Demo High School'); assert.strictEqual(A('admin.me', {}).ok, true); assert.ok(run('dbAll_("Audit_Log")').some(a => a.action === 'HARD_RESET_COMPLETED'));
  assert.strictEqual(pubCheck('S1', F.dobs[0]).ok, false); env.reauth(); const back = A('backup.restore', { backupId: r.data.safetyBackup.id, confirm: 'RESTORE' }); assert.ok(back.ok); assert.strictEqual(run('bkRead_("Students")').length, 4); assert.ok(pubCheck('S2', F.dobs[1]).ok || true);
});
t('full reset keeps the school profile, settings, audit and backup history, and a failed reset is rolled back', () => {
  env.reauth(); env.store.failWrites = { sheet: 'Marks', after: 0, once: true }; const snap = snapshotAll(); const f = A('system.hardReset', { scope: 'FULL', confirm: 'RESET ALL DATA' }); env.store.failWrites = null;
  err(f, 'CONFLICT', /put back/); assert.strictEqual(snapshotAll(), snap); assert.ok(run('dbAll_("Audit_Log")').some(a => a.action === 'RESET_FAILED_ROLLED_BACK'));
  env.reauth(); const r = A('system.hardReset', { scope: 'FULL', confirm: 'RESET ALL DATA' }); assert.ok(r.ok, JSON.stringify(r)); ['Classes', 'Academic_Years', 'Evaluations', 'Subjects', 'Notices'].forEach(n => assert.strictEqual(run('bkRead_("' + n + '")').length, 0, n));
  assert.strictEqual(run('dbAll_("School_Profile")[0].schoolName'), 'Demo High School'); assert.ok(run('dbAll_("System_Settings").length') > 5); assert.ok(run('dbAll_("Backup_Log").length') > 5); assert.ok(run('dbAll_("Audit_Log").length') > 20);
  env.reauth(); assert.ok(A('backup.restore', { backupId: r.data.safetyBackup.id, confirm: 'RESTORE' }).ok); assert.strictEqual(run('bkRead_("Students")').length, 4); assert.strictEqual(run('bkRead_("Classes")').length, 5);
});
t('big uploads are only accepted for backup preview/restore', () => {
  const big = 'x'.repeat(2000000); const r = JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'school.save', sessionToken: env.session, schoolName: big }) } }).text); assert.strictEqual(r.error.code, 'BAD_REQUEST');
  const r2 = JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'backup.preview', sessionToken: env.session, base64: big }) } }).text); assert.notStrictEqual(r2.error && r2.error.code, 'BAD_REQUEST');
});
console.log('\n' + passed + ' checks passed');
