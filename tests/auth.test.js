const assert = require('assert');
const { makeEnv } = require('./gas-mock');

let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + e.message); process.exitCode = 1; } }

const CLIENT = 'client-123.apps.googleusercontent.com';
const KEY = 'K-secret-key-0123456789-abcdef';
const goodTok = (email) => ({ iss: 'https://accounts.google.com', aud: CLIENT, email, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600) });

const env = makeEnv({ tokenInfo: {
  'tok-admin': goodTok('Admin@School.org'), 'tok-other': goodTok('intruder@gmail.com'),
  'tok-wrongaud': { ...goodTok('admin@school.org'), aud: 'evil' }, 'tok-unverified': { ...goodTok('admin@school.org'), email_verified: 'false' },
  'tok-expired': { ...goodTok('admin@school.org'), exp: '1' }
} });
const { call, store, run } = env;

console.log('Stage 2: schema setup');
const setup = run('setupDatabase()');
t('setup creates every schema sheet', () => assert.strictEqual(Object.keys(store.sheets).length, Object.keys(run('SCHEMA')).length));
t('setup writes headers matching schema', () => assert.strictEqual(JSON.stringify(store.sheets.Students.data[0]), JSON.stringify(run('SCHEMA.Students'))));
t('setup is idempotent', () => { run('setupDatabase()'); assert.strictEqual(Object.keys(store.sheets).length, Object.keys(run('SCHEMA')).length); });
t('grade bands seeded and spreadsheet id stored server-side only', () => { assert.strictEqual(run('settingGet_("gradeBands").length'), 7); assert.ok(store.props.SPREADSHEET_ID); });
t('three private folders created', () => assert.ok(store.props.FOLDER_PRIVATE && store.props.FOLDER_GENERATED && store.props.FOLDER_BACKUPS));
t('unknown sheet name rejected', () => assert.throws(() => run('sheet_("Nope")'), /UNKNOWN_SHEET/));
t('record update by stable id, ID column immutable', () => {
  const r = run('dbInsert_("Subjects",{subjectName:"Bengali",status:"ACTIVE"},"sub")');
  run(`dbUpdate_("Subjects","${r.SubjectId}",{subjectName:"English",SubjectId:"hack"})`);
  assert.strictEqual(run(`dbFind_("Subjects","${r.SubjectId}").subjectName`), 'English');
  assert.strictEqual(run('dbAll_("Subjects").length'), 1);
});

console.log('Stage 3: admin authentication');
store.props.GOOGLE_CLIENT_ID = CLIENT; store.props.ADMIN_SECRET_KEY = KEY; store.props.FRONTEND_URL = 'https://srms.example.app';

t('unauthenticated admin call rejected', () => assert.strictEqual(call({ action: 'admin.me' }).error.code, 'UNAUTHORIZED'));
t('forged role/session rejected', () => assert.strictEqual(call({ action: 'admin.dashboard', role: 'admin', sessionToken: 'x'.repeat(64) }).error.code, 'UNAUTHORIZED'));
t('unknown action rejected (no generic dispatcher)', () => { assert.strictEqual(call({ action: 'readSheet', sheet: 'Admin_Config' }).error.code, 'NOT_FOUND'); assert.strictEqual(call({ action: '__proto__' }).error.code, 'NOT_FOUND'); });
t('status shows no admin yet', () => assert.strictEqual(call({ action: 'auth.status' }).data.adminConfigured, false));
t('bad google tokens rejected (aud, unverified, expired, unknown)', () => {
  ['tok-wrongaud', 'tok-unverified', 'tok-expired', 'nope'].forEach(x => assert.strictEqual(call({ action: 'auth.googleLogin', idToken: x }).ok, false));
});

let s1 = call({ action: 'auth.googleLogin', idToken: 'tok-admin' }).data;
t('google login asks for registration when no admin', () => assert.strictEqual(s1.state, 'NEEDS_REGISTRATION'));
t('registration rejects wrong secret key', () => assert.strictEqual(call({ action: 'auth.register', stage1Token: s1.stage1Token, password: 'Str0ngPassword', secretKey: 'bad' }).ok, false));
t('registration rejects weak password', () => assert.strictEqual(call({ action: 'auth.register', stage1Token: s1.stage1Token, password: 'short', secretKey: KEY }).error.code, 'VALIDATION'));
t('registration succeeds with key + strong password', () => assert.strictEqual(call({ action: 'auth.register', stage1Token: s1.stage1Token, password: 'Str0ngPassword', secretKey: KEY }).ok, true));
t('password stored only as salted hash', () => { const h = store.sheets.Admin_Config.data[1][2]; assert.ok(h.startsWith('v1$10000$') && !h.includes('Str0ngPassword')); });
t('email stored lower-cased', () => assert.strictEqual(store.sheets.Admin_Config.data[1][1], 'admin@school.org'));
t('registration closed after first admin (exactly one admin)', () => {
  const o = call({ action: 'auth.googleLogin', idToken: 'tok-other' });
  assert.strictEqual(o.ok, false);
  const again = call({ action: 'auth.googleLogin', idToken: 'tok-admin' }).data;
  assert.strictEqual(again.state, 'NEEDS_PASSWORD');
  assert.strictEqual(call({ action: 'auth.register', stage1Token: again.stage1Token, password: 'Another1Password', secretKey: KEY }).ok, false);
  assert.strictEqual(store.sheets.Admin_Config.getLastRow(), 2);
});

const fresh = () => call({ action: 'auth.googleLogin', idToken: 'tok-admin' }).data.stage1Token;
t('login fails with wrong password / wrong key, generic message', () => {
  const a = call({ action: 'auth.login', stage1Token: fresh(), password: 'Wrong1Password', secretKey: KEY });
  const b = call({ action: 'auth.login', stage1Token: fresh(), password: 'Str0ngPassword', secretKey: 'wrong' });
  assert.ok(!a.ok && !b.ok && a.error.message === b.error.message);
});
t('lockout after repeated failures, even with correct credentials', () => {
  for (let i = 0; i < 5; i++) call({ action: 'auth.login', stage1Token: fresh(), password: 'nope', secretKey: 'nope' });
  assert.strictEqual(call({ action: 'auth.login', stage1Token: fresh(), password: 'Str0ngPassword', secretKey: KEY }).error.code, 'LOCKED');
});
t('lockout expires', () => { env.clock.now += 16 * 60 * 1000; assert.strictEqual(call({ action: 'auth.login', stage1Token: fresh(), password: 'Str0ngPassword', secretKey: KEY }).ok, true); });

const login = call({ action: 'auth.login', stage1Token: fresh(), password: 'Str0ngPassword', secretKey: KEY });
const S = login.data.sessionToken;
t('valid login yields session; admin calls work', () => { assert.strictEqual(call({ action: 'admin.me', sessionToken: S }).data.email, 'admin@school.org'); });
t('session token stored only hashed in cache', () => assert.ok(!Object.keys(store.cache).some(k => k.includes(S))));
t('stage-1 token is single use', () => { const s = fresh(); call({ action: 'auth.login', stage1Token: s, password: 'Str0ngPassword', secretKey: KEY }); assert.strictEqual(call({ action: 'auth.login', stage1Token: s, password: 'Str0ngPassword', secretKey: KEY }).ok, false); });
t('reauth required flag works', () => {
  assert.throws(() => run(`requireRecentReauth_("${S}")`), /REAUTH_REQUIRED/);
  assert.strictEqual(call({ action: 'auth.reauth', sessionToken: S, password: 'bad' }).ok, false);
  assert.strictEqual(call({ action: 'auth.reauth', sessionToken: S, password: 'Str0ngPassword' }).ok, true);
  run(`requireRecentReauth_("${S}")`);
});
t('session expires', () => { const L = call({ action: 'auth.login', stage1Token: fresh(), password: 'Str0ngPassword', secretKey: KEY }).data.sessionToken; env.clock.now += 7 * 3600 * 1000; assert.strictEqual(call({ action: 'admin.me', sessionToken: L }).error.code, 'UNAUTHORIZED'); });
t('logout revokes session', () => {
  const L = call({ action: 'auth.login', stage1Token: fresh(), password: 'Str0ngPassword', secretKey: KEY }).data.sessionToken;
  assert.ok(call({ action: 'auth.logout', sessionToken: L }).ok);
  assert.strictEqual(call({ action: 'admin.me', sessionToken: L }).error.code, 'UNAUTHORIZED');
});

console.log('Forgot / reset password');
t('reset needs secret key', () => assert.strictEqual(call({ action: 'auth.forgotStart', stage1Token: fresh(), secretKey: 'nope' }).ok, false));
let resetToken;
t('reset emails link to the admin address', () => {
  assert.strictEqual(call({ action: 'auth.forgotStart', stage1Token: fresh(), secretKey: KEY }).ok, true);
  const m = store.mails.filter(x => /#reset=/.test(x.body || '')).pop(); store.mails.length = 0; assert.strictEqual(m.to, 'admin@school.org');
  resetToken = m.body.match(/#reset=([a-f0-9]+)/)[1]; assert.ok(resetToken.length >= 64);
});
t('reset needs matching google session + weak password refused', () => {
  assert.strictEqual(call({ action: 'auth.resetPassword', stage1Token: 'z'.repeat(64), resetToken, newPassword: 'NewStr0ngPass1' }).ok, false);
  assert.strictEqual(call({ action: 'auth.resetPassword', stage1Token: fresh(), resetToken, newPassword: 'weak' }).error.code, 'VALIDATION');
});
t('reset works once, old password dies, key reusable', () => {
  assert.ok(call({ action: 'auth.resetPassword', stage1Token: fresh(), resetToken, newPassword: 'NewStr0ngPass1' }).ok);
  assert.strictEqual(call({ action: 'auth.resetPassword', stage1Token: fresh(), resetToken, newPassword: 'Third1StrongPw' }).ok, false);
  assert.strictEqual(call({ action: 'auth.login', stage1Token: fresh(), password: 'Str0ngPassword', secretKey: KEY }).ok, false);
  assert.strictEqual(call({ action: 'auth.login', stage1Token: fresh(), password: 'NewStr0ngPass1', secretKey: KEY }).ok, true);
  assert.strictEqual(call({ action: 'auth.forgotStart', stage1Token: fresh(), secretKey: KEY }).ok, true);   // key can be used many times
});
t('audit log records auth events without secrets', () => {
  const rows = JSON.stringify(store.sheets.Audit_Log.data);
  ['ADMIN_REGISTERED', 'AUTH_LOGIN', 'AUTH_LOGIN_FAILED', 'AUTH_LOGOUT', 'AUTH_PASSWORD_RESET'].forEach(a => assert.ok(rows.includes(a), a));
  assert.ok(!rows.includes('Str0ngPassword') && !rows.includes(KEY) && !rows.includes(S));
});
t('public info exposes no student data', () => { const r = call({ action: 'public.info' }); assert.deepStrictEqual(Object.keys(r.data).sort(), ['classes', 'notices', 'publishedEvaluations', 'school']); });
t('malformed body handled', () => { const out = JSON.parse(env.sandbox.doPost({ postData: { contents: '{bad' } }).text); assert.strictEqual(out.ok, false); assert.ok(!JSON.stringify(out).includes('SyntaxError')); });

console.log(`\n${passed} checks passed${process.exitCode ? ' (with failures)' : ''}`);
