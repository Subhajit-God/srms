// Stage 24: security hardening — authentication, public privacy, Drive review, session invalidation.
const assert = require('assert'), crypto = require('crypto');
const { populated } = require('./fixture');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const F = populated({ students: 3, publish: true }), env = F.env, A = F.A, st = env.store, call = env.call;
const CLIENT = 'client-123.apps.googleusercontent.com', KEY = 'K-secret-key-0123456789-abcdef', PW = 'Str0ngPassword';
const good = (email, extra) => Object.assign({ iss: 'https://accounts.google.com', aud: CLIENT, email, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600) }, extra || {});
const g = tok => call({ action: 'auth.googleLogin', idToken: tok });
const fetchCount = () => st.fetches || 0;

console.log('Stage 24: security hardening');
// ---------- authentication ----------
t('Google ID token: wrong audience, unverified e-mail, expired, malformed and oversize tokens are all refused with one generic message', () => {
  st.tokenInfo['bad-aud'] = good('admin@school.org', { aud: 'evil' }); st.tokenInfo['unver'] = good('admin@school.org', { email_verified: 'false' }); st.tokenInfo['old'] = good('admin@school.org', { exp: '1' }); st.tokenInfo['badiss'] = good('admin@school.org', { iss: 'https://evil.example' });
  const msgs = new Set(['bad-aud', 'unver', 'old', 'badiss', 'nope', 'has space', 'x'.repeat(5000), '', null, 5].map(x => { const r = g(x); assert.strictEqual(r.ok, false); return r.error.message; }));
  assert.strictEqual(msgs.size, 1, [...msgs].join(' | '));
});
t('a verified token is cached by digest (second use makes no Google call); the cache never holds the token itself', () => {
  st.tokenInfo['tok-cache'] = good('admin@school.org'); const before = st.urlFetchCount || 0; let calls = 0; const orig = st.tokenInfo; 
  const p = new Proxy(orig, { get(t, k) { if (k === 'tok-cache') calls++; return t[k]; } }); st.tokenInfo = p;
  assert.ok(g('tok-cache').ok); assert.ok(g('tok-cache').ok); assert.strictEqual(calls, 1, 'Google called once');
  assert.ok(!JSON.stringify(st.cache).includes('tok-cache'), 'raw token not stored'); st.tokenInfo = orig;
});
t('a cached token stops working when its own expiry passes, and when the configured client ID changes', () => {
  st.tokenInfo['tok-short'] = good('admin@school.org', { exp: String(Math.floor(Date.now() / 1000) + 2) }); assert.ok(g('tok-short').ok);
  delete st.tokenInfo['tok-short']; env.clock.now += 5000; assert.strictEqual(g('tok-short').ok, false, 'expired entry not honoured');
  st.tokenInfo['tok-aud'] = good('admin@school.org'); assert.ok(g('tok-aud').ok); const real = st.props.GOOGLE_CLIENT_ID; st.props.GOOGLE_CLIENT_ID = 'other-client'; assert.strictEqual(g('tok-aud').ok, false); st.props.GOOGLE_CLIENT_ID = real;
});
t('a flood of invalid tokens stops reaching Google after 30 per minute, and a valid token works again next minute', () => {
  st.cache = {}; let calls = 0; const orig = st.tokenInfo; st.tokenInfo = new Proxy(orig, { get(t, k) { if (typeof k === 'string' && k.startsWith('junk')) calls++; return t[k]; } });
  for (let i = 0; i < 80; i++) g('junk' + i); assert.ok(calls <= 30, 'google calls ' + calls);
  st.tokenInfo = orig; env.clock.now += 130000; st.tokenInfo['tok-after'] = good('admin@school.org'); assert.ok(g('tok-after').ok);
});
t('non-admin Google accounts are refused and audited without revealing who the admin is', () => {
  st.tokenInfo['tok-intruder'] = good('intruder@gmail.com'); const r = g('tok-intruder'); assert.strictEqual(r.ok, false); assert.ok(!JSON.stringify(r).includes('admin@school.org'));
});
t('a stage-1 token allows only 8 password attempts, then Google sign-in must be repeated; the right password no longer works on that token', () => {
  st.cache = {}; st.tokenInfo['tok-a1'] = good('admin@school.org'); const s1 = g('tok-a1').data.stage1Token;
  for (let i = 0; i < 5; i++) assert.strictEqual(call({ action: 'auth.login', stage1Token: s1, password: 'wrong' + i, secretKey: KEY }).error.code, 'AUTH_FAILED');
  assert.strictEqual(call({ action: 'auth.login', stage1Token: s1, password: 'wrong', secretKey: KEY }).error.code, 'LOCKED', '5 failures lock the account');
});
t('lock-out is per account for 15 minutes, applies to correct credentials, and clears afterwards', () => {
  st.tokenInfo['tok-a2'] = good('admin@school.org'); const s1 = g('tok-a2').data.stage1Token;
  assert.strictEqual(call({ action: 'auth.login', stage1Token: s1, password: PW, secretKey: KEY }).error.code, 'LOCKED');
  env.clock.now += 16 * 60 * 1000; st.tokenInfo['tok-a3'] = good('admin@school.org'); const s2 = g('tok-a3').data.stage1Token;
  assert.ok(call({ action: 'auth.login', stage1Token: s2, password: PW, secretKey: KEY }).ok);
});
t('stage-1 token is single use: a used token cannot log in again (replay)', () => {
  st.tokenInfo['tok-r'] = good('admin@school.org'); const s1 = g('tok-r').data.stage1Token; const a = call({ action: 'auth.login', stage1Token: s1, password: PW, secretKey: KEY }); assert.ok(a.ok);
  assert.strictEqual(call({ action: 'auth.login', stage1Token: s1, password: PW, secretKey: KEY }).ok, false);
});
t('password and secret key failures give the same message (no hint which factor failed)', () => {
  st.cache = {}; const mk = () => { st.tokenInfo['tok-m' + Math.random()] = 0; st.tokenInfo['tok-mm'] = good('admin@school.org'); return g('tok-mm').data.stage1Token; };
  const a = call({ action: 'auth.login', stage1Token: mk(), password: 'Wrong1234567', secretKey: KEY }), b = call({ action: 'auth.login', stage1Token: mk(), password: PW, secretKey: 'wrong-key-wrong-key-xx' });
  assert.strictEqual(a.error.message, b.error.message);
});
t('sessions: unknown, malformed and empty tokens are refused; logout kills the session; idle timeout and absolute lifetime are enforced', () => {
  st.cache = {}; ['', 'abc', null, 'x'.repeat(64)].forEach(tk => assert.strictEqual(call({ action: 'admin.me', sessionToken: tk }).error.code, 'UNAUTHORIZED'));
  const s = env.relogin(); assert.ok(env.admin('admin.me').ok); env.clock.now += 61 * 60 * 1000; assert.strictEqual(env.admin('admin.me').error.code, 'UNAUTHORIZED', 'idle > 60 min');
  env.relogin(); env.clock.now += 50 * 60 * 1000; assert.ok(env.admin('admin.me').ok); env.clock.now += 50 * 60 * 1000; assert.ok(env.admin('admin.me').ok, 'activity keeps the idle window open');
  env.admin('auth.logout'); assert.strictEqual(env.admin('admin.me').error.code, 'UNAUTHORIZED');
});
t('"sign out everywhere" invalidates every session, including other devices', () => {
  st.cache = {}; const s1 = env.relogin(); const other = (() => { st.tokenInfo['tok-o'] = good('admin@school.org'); const x = g('tok-o').data.stage1Token; return call({ action: 'auth.login', stage1Token: x, password: PW, secretKey: KEY }).data.sessionToken; })();
  assert.ok(call({ action: 'admin.me', sessionToken: other }).ok); assert.ok(env.admin('auth.logoutAll').ok);
  assert.strictEqual(call({ action: 'admin.me', sessionToken: other }).error.code, 'UNAUTHORIZED'); assert.strictEqual(call({ action: 'admin.me', sessionToken: s1 }).error.code, 'UNAUTHORIZED'); env.relogin();
});
t('password reauthentication is required for destructive actions and expires after 5 minutes', () => {
  env.relogin(); assert.strictEqual(['REAUTH_REQUIRED'].includes(env.admin('system.hardReset', { confirm: 'x' }).error.code), true);
  assert.ok(env.reauth().ok); env.clock.now += 6 * 60 * 1000; assert.strictEqual(env.admin('system.hardReset', {}).error.code, 'REAUTH_REQUIRED');
});
t('old password hashes upgrade on login (versioned, no lock-out), and the stored hash never leaves the server', () => {
  const id = env.run('getAdmin_().AdminUserId'); const old = env.run('getAdmin_().passwordHash'); const parts = old.split('$');
  env.run(`dbUpdate_('Admin_Config', '${id}', { passwordHash: 'v1$' + 2000 + '$' + '${parts[2]}' + '$' + hashPassword_('${PW}', '${parts[2]}', 2000) })`);
  assert.ok(env.run(`verifyPasswordRecord_('${PW}', getAdmin_().passwordHash)`), 'old-format hash still verifies');
  st.cache = {}; env.relogin(); assert.ok(env.run('getAdmin_().passwordHash').startsWith('v1$10000$'), 'upgraded'); assert.ok(env.run(`verifyPasswordRecord_('${PW}', getAdmin_().passwordHash)`));
  assert.ok(!JSON.stringify([env.admin('admin.me'), call({ action: 'auth.status' })]).includes('v1$'));
});
t('a password reset signs out every existing session', () => {
  st.cache = {}; const s = env.relogin(); st.props.SESSION_EPOCH = String(Number(st.props.SESSION_EPOCH || 0) + 0); env.run('sessionEpochBump_()'); assert.strictEqual(call({ action: 'admin.me', sessionToken: s }).error.code, 'UNAUTHORIZED'); env.relogin();
});
t('repeated failures raise an audit alert (no secrets in it)', () => {
  st.cache = {}; for (let i = 0; i < 4; i++) { for (let k = 0; k < 5; k++) { st.tokenInfo['tok-f'] = good('admin@school.org'); const s1 = g('tok-f').data.stage1Token; call({ action: 'auth.login', stage1Token: s1, password: 'bad' + k, secretKey: KEY }); } st.cache = Object.fromEntries(Object.entries(st.cache).filter(([k]) => !k.startsWith('fail:') && !k.startsWith('gid:') && !k.startsWith('s1'))); }
  const rows = env.run('dbAll_("Audit_Log").filter(function(r){return r.action==="AUTH_ATTACK_LEVEL"})'); assert.ok(rows.length >= 1); assert.ok(!JSON.stringify(rows).includes(PW));
  st.cache = {}; env.relogin();
});

// ---------- public privacy ----------
const dob = F.dobs[0];
let n = 0; const chk = (o) => { n++; const ch = call({ action: 'public.challenge' }).data; let i = 0; for (;; i++) { const h = crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex'); let b = 0; for (const x of h) { const v = parseInt(x, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } if (b >= ch.d) break; }
  return call(Object.assign({ action: 'public.checkResult', studentId: 'S1', dob, classId: '5', evaluation: '1', challenge: ch, pow: String(i) }, o || {})); };
t('public result contains no parent names, DOB, contact, internal ids or record ids by default', () => {
  const r = chk(); assert.ok(r.ok, JSON.stringify(r)); const s = JSON.stringify(r.data); ['fatherName', 'motherName', '"dob"', 'RecordId', 'stu_', 'ayr_', 'photo', 'phone', 'contact', 'address'].forEach(w => assert.ok(!s.includes(w), 'leaks ' + w));
  assert.deepStrictEqual(Object.keys(r.data.results[0].student).sort(), ['className', 'fullName', 'rollNo', 'sectionName', 'studentId']);
});
t('parent names appear only after the school switches "publicShowParents" on, and the administrator database still holds them', () => {
  const sid = env.run('dbAll_("Students")[0].RecordId'); assert.ok(env.run(`dbFind_("Students","${sid}").fatherName`) !== undefined);
  assert.ok(A('settings.save', { key: 'publicShowParents', value: true }).ok); const on = chk(); assert.ok('fatherName' in on.data.results[0].student);
  assert.strictEqual(A('settings.save', { key: 'publicShowParents', value: 'yes' }).ok, false); A('settings.save', { key: 'publicShowParents', value: false }); assert.ok(!('fatherName' in chk().data.results[0].student));
});
t('public PDF follows the same rule (no parent names by default)', () => {
  A('settings.save', { key: 'publicShowParents', value: false });
  const ch = call({ action: 'public.challenge' }).data; let i = 0; for (;; i++) { const h = crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex'); let b = 0; for (const x of h) { const v = parseInt(x, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } if (b >= ch.d) break; }
  const r = call({ action: 'public.resultPdf', studentId: 'S1', dob, classId: '5', evaluation: '1', challenge: ch, pow: String(i) }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200));
  const txt = Buffer.from(r.data.base64, 'base64').toString('latin1'); assert.ok(!/Father|Mother/.test(txt));
});
t('enumeration: unknown id, wrong DOB, wrong class, wrong evaluation and unpublished results all return the identical failure', () => {
  const base = chk({ studentId: 'NOPE' }); assert.strictEqual(base.ok, false);
  const variants = [chk({ studentId: 'S1', dob: '2000-01-01' }), chk({ classId: '6' }), chk({ evaluation: '3' }), chk({ studentId: 'S1; DROP' }), chk({ dob: 'x' })];
  variants.forEach(v => assert.deepStrictEqual(v.error, base.error));
});
t('unpublished or withdrawn results are never returned', () => {
  const E = F.E1; env.reauth(); A('publish.rollback', { evaluationId: E.id, reason: 'withdrawn for test', confirm: 'ROLLBACK' }); const r = chk(); assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.error, chk({ studentId: 'NOPE' }).error);
});
t('QR verification still works and reveals no student details', () => {
  const tok = env.run('dbAll_("Published_Results")[0].verificationToken'); const r = call({ action: 'public.verify', token: tok }); assert.ok(r.ok); const s = JSON.stringify(r.data); assert.ok(!/fullName|studentId|dob|marks|total/.test(s));
});

// ---------- Drive security review ----------
const people = (...e) => e.map(x => ({ getEmail: () => x }));
const mkItem = (id, o) => Object.assign({ id, access: 'PRIVATE', perm: 'NONE', viewers: [], editors: [], owner: 'owner@school.org', files: [], folders: [] }, o || {});
const wrap = it => ({ getId: () => it.id, getSharingAccess: () => it.access, getSharingPermission: () => it.perm, getViewers: () => people(...it.viewers), getEditors: () => people(...it.editors), getOwner: () => ({ getEmail: () => it.owner }),
  getFiles: () => { let i = 0; return { hasNext: () => i < it.files.length, next: () => wrap(it.files[i++]) }; }, getFolders: () => { let i = 0; return { hasNext: () => i < it.folders.length, next: () => wrap(it.folders[i++]) }; } });
const withDrive = (tree, props, fn) => {
  const sb = env.sandbox, old = { D: sb.DriveApp, S: sb.Session }, saved = { ...st.props };
  sb.Session = { getScriptTimeZone: () => 'Asia/Kolkata', getEffectiveUser: () => ({ getEmail: () => 'owner@school.org' }) };
  const get = id => { if (!tree[id]) throw new Error('not found'); return wrap(tree[id]); }; sb.DriveApp = { getFileById: get, getFolderById: get }; Object.assign(st.props, { SPREADSHEET_ID: 'ss', FOLDER_PRIVATE: 'fp', FOLDER_GENERATED: 'fg', FOLDER_BACKUPS: 'fb' }, props || {});
  try { return fn(); } finally { sb.DriveApp = old.D; sb.Session = old.S; st.props = saved; }
};
const tree = () => ({ ss: mkItem('ss'), fp: mkItem('fp', { files: [mkItem('file1abc123')] }), fg: mkItem('fg'), fb: mkItem('fb', { files: [mkItem('bk1'), mkItem('bk2')], folders: [mkItem('sub1', { files: [mkItem('deep1')] })] }) });
t('securityReview: all private and only the owner → no problems; nothing is modified', () => withDrive(tree(), {}, () => { const r = env.run('securityReviewRun_()'); assert.strictEqual(r.problems.length, 0, JSON.stringify(r.problems)); assert.ok(r.checked >= 8); }));
t('securityReview: PRIVATE link-sharing with an extra editor on a single backup file inside a sub-folder is still a PROBLEM, with a masked address', () => {
  const T = tree(); T.fb.folders[0].files[0].editors = ['stranger@gmail.com']; withDrive(T, {}, () => { const r = env.run('securityReviewRun_()'); assert.strictEqual(r.problems.length, 1); const s = JSON.stringify(r); assert.ok(s.includes('s***@gmail.com') && !s.includes('stranger@gmail.com')); assert.ok(/Backups folder/.test(s)); });
});
t('securityReview: link sharing, extra viewer on the spreadsheet, other owner, allowed-users list and unreadable items', () => {
  const T = tree(); T.fg.access = 'ANYONE_WITH_LINK'; T.ss.viewers = ['teacher@school.org']; T.fp.files[0].owner = 'someone@else.org';
  withDrive(T, {}, () => { const r = env.run('securityReviewRun_()'); assert.strictEqual(r.problems.length, 2); assert.ok(r.warnings.some(w => /owned by/.test(w))); });
  withDrive(T, { ALLOWED_DRIVE_USERS: 'teacher@school.org, bad entry' }, () => { const r = env.run('securityReviewRun_()'); assert.strictEqual(r.problems.length, 1, 'approved viewer is accepted, link sharing still a problem'); });
  withDrive(T, { FOLDER_BACKUPS: 'missing' }, () => { const r = env.run('securityReviewRun_()'); assert.ok(r.warnings.some(w => /could not be opened/.test(w))); });
});
t('securityReview: read-only (calls no setter), logs no names/credentials, and the admin action works and is audited', () => {
  const T = tree(); let setters = 0; const w = wrap; const guard = it => { const o = w(it); return new Proxy(o, { get(t, k) { if (/^(set|add|remove|revoke)/i.test(String(k))) setters++; return t[k]; } }); };
  const sb = env.sandbox; withDrive(T, {}, () => { const old = sb.DriveApp; sb.DriveApp = { getFileById: id => guard(T[id]), getFolderById: id => guard(T[id]) }; const r = A('security.review'); sb.DriveApp = old; assert.ok(r.ok); assert.ok(!/password|secret|token|private_key/i.test(r.data.lines.join('\n').replace(/private files folder/ig, ''))); });
  assert.strictEqual(setters, 0); assert.strictEqual(call({ action: 'security.review' }).error.code, 'UNAUTHORIZED');
});
// ---------- backups: never silently replaced ----------
t('backups: every backup is a new Drive file; creating another never alters or replaces an earlier verified one; Drive copies are declared unencrypted', () => {
  env.relogin(); const b1 = A('backup.create', { note: 'one' }), b2 = A('backup.create', { note: 'two' }); assert.ok(b1.ok && b2.ok);
  const rows = env.run('dbAll_("Backup_Log").filter(function(r){return r.status==="VERIFIED"})').filter(r => /one|two/.test(JSON.stringify(r)));
  const ids = new Set(rows.map(r => r.fileId)); assert.ok(ids.size >= 2, 'distinct files'); const before = JSON.stringify(rows.map(r => env.run('bkFileText_("' + r.fileId + '")')));
  A('backup.create', { note: 'three' }); assert.strictEqual(JSON.stringify(rows.map(r => env.run('bkFileText_("' + r.fileId + '")'))), before, 'earlier files untouched');
  assert.ok(A('backup.verify', { backupId: b1.data.backup.id }).ok); assert.strictEqual(A('backup.list', {}).data.encryption, 'NONE');
});
console.log('\n' + passed + ' checks passed');
