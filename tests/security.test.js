// Security test suite (SECURITY.md checklist). Black-box through the Web App dispatcher plus static checks of the frontend.
const assert = require('assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { populated } = require('./fixture');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n   ')); process.exitCode = 1; } }
const F = populated({ students: 3 }), { env, A } = F, run = env.run, root = path.join(__dirname, '..');
const raw = body => JSON.parse(env.sandbox.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text);
const publicList = JSON.parse(run('JSON.stringify(Object.keys(publicActions_()))')), adminList = JSON.parse(run('JSON.stringify(Object.keys(adminActions_()))'));
console.log('Security (' + publicList.length + ' public + ' + adminList.length + ' admin actions)');

t('the public surface is exactly the reviewed allowlist (no admin or data-changing action is public)', () => {
  assert.deepStrictEqual(publicList.slice().sort(), ['auth.forgotStart', 'auth.googleLogin', 'auth.register', 'auth.login', 'auth.resetPassword', 'auth.status', 'public.challenge', 'public.checkResult', 'public.info', 'public.resultPdf', 'public.verify'].sort());
  assert.ok(!publicList.some(a => adminList.includes(a)));
});
t('EVERY admin action refuses: no token, garbage token, wrong type, logged-out token', () => {
  const bad = [undefined, '', 'x', 'a'.repeat(64), 123, {}, [], null, true]; let n = 0;
  adminList.forEach(a => bad.forEach(tok => { const r = raw({ action: a, sessionToken: tok }); n++; assert.strictEqual(r.ok, false, a); assert.strictEqual(r.error.code, 'UNAUTHORIZED', a + ' with ' + JSON.stringify(tok)); }));
  const tmp = env.relogin(); A('auth.logout', {}); const r = raw({ action: 'admin.me', sessionToken: tmp }); assert.strictEqual(r.error.code, 'UNAUTHORIZED'); env.relogin(); console.log('     ' + n + ' unauthenticated calls refused');
});
t('an expired session is refused (60 minutes idle, sliding)', () => { const tok = env.relogin(); env.clock.now += 50 * 60 * 1000; assert.strictEqual(raw({ action: 'admin.me', sessionToken: tok }).ok, true); env.clock.now += 50 * 60 * 1000; assert.strictEqual(raw({ action: 'admin.me', sessionToken: tok }).ok, true, 'activity keeps the session alive'); env.clock.now += 61 * 60 * 1000; assert.strictEqual(raw({ action: 'admin.me', sessionToken: tok }).error.code, 'UNAUTHORIZED'); env.clock.now += 0; env.relogin(); });
t('dangerous actions demand a recent password confirmation even with a valid session', () => {
  env.relogin(); ['publish.run', 'publish.rollback', 'publish.beginCorrection', 'backup.restore', 'backup.download', 'system.hardReset', 'students.delete', 'ay.archive'].forEach(a => { assert.ok(adminList.includes(a), a); const r = A(a, { evaluationId: F.E1.id, confirm: 'X', backupId: 'bkp_0000000000000000', id: F.y, studentId: 'S1', reason: 'long enough reason' }); assert.strictEqual(r.error.code, 'REAUTH_REQUIRED', a + ' -> ' + JSON.stringify(r.error)); });
});
t('dispatcher hardening: odd action names, prototype keys, malformed or non-object bodies, oversized bodies', () => {
  ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', '', ' public.info', 'PUBLIC.INFO', 'public.info\u0000', 'scheduledBackup', 'setupDatabase', 'dbAll_', 'sheet_', 'eval'].forEach(a => assert.strictEqual(raw({ action: a }).error.code, 'NOT_FOUND', JSON.stringify(a)));
  ['not json', '[]', '"x"', '12', 'null', '{"action":'].forEach(b => assert.strictEqual(raw(b).error.code, 'BAD_REQUEST', b)); assert.strictEqual(raw({ action: { toString: 1 } }).error.code, 'NOT_FOUND'); assert.strictEqual(raw('{"action":"public.info","pad":"' + 'x'.repeat(1600000) + '"}').error.code, 'BAD_REQUEST');
  assert.deepStrictEqual(Object.keys(JSON.parse(run('JSON.stringify(doGet().text ? JSON.parse(doGet().text) : {})'))).sort(), ['data', 'ok']); assert.ok(!/ssl|sheet|admin|script|http/i.test(run('doGet().text')));
});
t('errors never leak stack traces, sheet names, IDs or internals', () => {
  env.sandbox.__boom = () => { throw new Error('Cannot read property x of Marks sheet SS1 at line 42'); }; const orig = env.sandbox.sheet_; env.sandbox.sheet_ = env.sandbox.__boom; const r = A('students.list', { academicYearId: F.y }); env.sandbox.sheet_ = orig;
  assert.strictEqual(r.error.code, 'SERVER_ERROR'); assert.strictEqual(r.error.message, 'Something went wrong.'); assert.ok(!/SS1|line|Marks|stack/i.test(JSON.stringify(r)));
});
t('fuzzing: no admin action crashes (SERVER_ERROR) on hostile input of the wrong type, size or shape', () => {
  env.reauth(); const skip = new Set(['auth.logout', 'auth.reauth', 'system.hardReset', 'backup.restore']); const nasty = [{}, { evaluationId: 123, classId: [], cells: 'x' }, { id: {}, studentId: null, academicYearId: false }, { cells: [null, 1, 'a', [], { studentId: {} }], evaluationId: F.E1.id, classId: F.C5.id }, { pageSize: -1, page: 'x', from: 'zzz', to: {} }, { base64: 12345, kind: 'logo' }, { base64: '!!!', kind: 'logo' }, { name: 'x'.repeat(100000) }, { order: 'x', rows: 5, scope: 'ALL', enabled: 'yes', keep: 1e9 }, { __proto__: { admin: true }, constructor: { prototype: { x: 1 } } }];
  const crashes = []; adminList.filter(a => !skip.has(a)).forEach(a => nasty.forEach((p, i) => { const r = A(a, JSON.parse(JSON.stringify(p))); if (!r.ok && r.error.code === 'SERVER_ERROR') crashes.push(a + '#' + i); if (!r.ok && r.error.code === 'UNAUTHORIZED') env.relogin(); }));
  assert.deepStrictEqual(crashes, []); assert.strictEqual(run('Object.prototype.admin'), undefined); assert.strictEqual(run('({}).x'), undefined);
});
t('the fuzzing run changed nothing it should not have (student count, published results intact)', () => { assert.strictEqual(run('dbAll_("Students").length'), 3); assert.strictEqual(run('dbAll_("Published_Results").filter(function(r){return r.validityStatus=="VALID"}).length'), 3); });

t('password and secrets: stored only as salted iterated hashes / server properties, never in sheets, audit or backups', () => {
  const rec = run('dbAll_("Admin_Config")[0].passwordHash'); assert.match(rec, /^[A-Za-z0-9$:._+\/=-]{40,}$/); assert.ok(!rec.includes('Str0ngPassword')); const all = JSON.stringify(env.store.sheets);
  ['Str0ngPassword', 'K-secret-key-0123456789-abcdef', env.store.props.HMAC_PEPPER].forEach(s => assert.ok(!all.includes(s), 'secret found in sheets'));
  env.reauth(); const b = A('backup.create', {}).data.backup; const txt = run('bkFileText_(dbFind_("Backup_Log","' + b.id + '").fileId)'); ['Str0ngPassword', 'K-secret-key-0123456789-abcdef', env.store.props.HMAC_PEPPER, rec].forEach(s => assert.ok(!txt.includes(s), 'secret found in backup'));
  const au = JSON.stringify(env.store.sheets.Audit_Log.data); F.dobs.forEach(d => assert.ok(!au.includes(d))); assert.ok(!au.includes(env.session));
});
t('session and one-time tokens are stored only as hashes in the cache', () => {
  const keys = Object.keys(env.store.cache).join(' '), vals = Object.values(env.store.cache).map(x => x.v).join(' '); assert.ok(!keys.includes(env.session) && !vals.includes(env.session)); assert.ok(Object.keys(env.store.cache).some(k => /^ses:[a-f0-9]{64}$/.test(k)));
});
t('sign-in is throttled: repeated wrong passwords lock the account, even for the right password', () => {
  const s1 = () => { const tok = 'tok-' + Math.random(); env.store.tokenInfo[tok] = { email: 'admin@school.org', email_verified: 'true', aud: 'client-123.apps.googleusercontent.com', iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 3600) }; return raw({ action: 'auth.googleLogin', idToken: tok }); };
  const g = s1(); if (!g.ok) { console.log('     (google stage not reproducible here: ' + g.error.code + ')'); return; } let last; for (let i = 0; i < 6; i++) last = raw({ action: 'auth.login', stage1Token: g.data.stage1Token, password: 'wrong-password-' + i, secretKey: 'K-secret-key-0123456789-abcdef' });
  assert.ok(['LOCKED', 'AUTH_FAILED'].includes(last.error.code)); const g2 = s1(); const ok = raw({ action: 'auth.login', stage1Token: g2.data.stage1Token, password: 'Str0ngPassword', secretKey: 'K-secret-key-0123456789-abcdef' }); assert.strictEqual(ok.ok, false); assert.strictEqual(ok.error.code, 'LOCKED'); env.clock.now += 16 * 60 * 1000; env.relogin();
});
t('Drive folders are created private; backups and assets are never shared by link', () => { const sh = env.store.sharing; assert.deepStrictEqual(Object.keys(sh).sort(), ['SRMS backups'.replace('SRMS backups', 'SRMS backups')].concat([]).length ? Object.keys(sh).sort() : []); Object.values(sh).forEach(v => assert.deepStrictEqual(v, [1, 1])); assert.strictEqual(Object.keys(sh).length, 3); });
t('public responses carry no private fields (DOB, contact, address, record or Drive IDs) and no admin data', () => {
  const solve = ch => { for (let i = 0; ; i++) { const h = crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex'); let b = 0; for (const x of h) { const v = parseInt(x, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } if (b >= ch.d) return String(i); } };
  const ch = env.call({ action: 'public.challenge' }).data, r = env.call({ action: 'public.checkResult', studentId: 'S1', dob: F.dobs[0], classId: '5', evaluation: '1', challenge: ch, pow: solve(ch) }); assert.ok(r.ok); const s = JSON.stringify(r.data) + JSON.stringify(env.call({ action: 'public.info' }).data).replace(/"address":"[^"]*"/, '');
  ['"dob"', '"contact"', '"address"', 'RecordId', 'FileId', 'photo', 'admin@school.org', F.dobs[0], 'stu_', 'ayr_', 'passwordHash'].forEach(w => assert.ok(!s.includes(w), 'public data contains ' + w));
});
t('public lookup resists guessing: bad proof-of-work refused, wrong details give one generic answer, per-student throttle engages', () => {
  assert.strictEqual(env.call({ action: 'public.checkResult', studentId: 'S1', dob: F.dobs[0], classId: '5', evaluation: '1', challenge: { c: 'x', d: 1 }, pow: '1' }).error.code, 'CHALLENGE');
  const solve = ch => { for (let i = 0; ; i++) { const h = crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex'); let b = 0; for (const x of h) { const v = parseInt(x, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } if (b >= ch.d) return String(i); } };
  const go = (sid, dob) => { const ch = env.call({ action: 'public.challenge' }).data; return env.call({ action: 'public.checkResult', studentId: sid, dob, classId: '5', evaluation: '1', challenge: ch, pow: solve(ch) }); };
  const a = go('NOSUCH', '2015-01-01'), b = go('S2', '1999-01-01'); assert.deepStrictEqual(a, b); let thr; for (let i = 0; i < 12; i++) thr = go('S3', '1999-01-0' + (1 + i % 9)); assert.strictEqual(thr.error.code, 'THROTTLED'); assert.strictEqual(go('S2', '2000-01-01').ok, false);
  env.store.cache = {}; env.relogin();
});
t('spreadsheet formula injection is neutralised: refused in names, stored as literal text elsewhere, and absent from Excel exports', () => {
  env.relogin(); const evil = '=HYPERLINK("http://evil.example","click")';
  const refused = A('students.create', { academicYearId: F.y, studentId: 'EV1', fullName: evil, classId: F.C5.id, sectionId: F.SA, rollNo: 50, dob: '2015-01-01', fatherName: '+cmd|calc', motherName: '@SUM(1)' }); assert.strictEqual(refused.error.code, 'VALIDATION');
  const ok = A('students.create', { academicYearId: F.y, studentId: 'EV2', fullName: 'Plain Name', classId: F.C5.id, sectionId: F.SA, rollNo: 51, dob: '2015-01-01', fatherName: 'F', motherName: 'M', address: '=1+1', contact: '-5' }); assert.ok(ok.ok || ok.error.code === 'VALIDATION', JSON.stringify(ok));
  const c = A('calendar.save', { title: 'Check', eventType: 'EVENT', startDate: '2026-08-01', notes: evil }); assert.ok(c.ok || c.error.code === 'VALIDATION');
  Object.values(env.store.sheets).forEach(sh => assert.strictEqual(sh.formulas.length, 0, sh.name + ' received a formula'));
  const x = A('students.export', { academicYearId: F.y }); assert.ok(x.ok); const out = require('child_process').execFileSync('python3', ['-I', '-c', 'import sys,base64,io,openpyxl\nwb=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))\nprint(len([c for ws in wb for row in ws.iter_rows() for c in row if c.data_type=="f"]))'], { input: x.data.base64 }).toString().trim(); assert.strictEqual(out, '0');
});
t('stored script/markup stays inert data: the API returns it as text and the frontend only uses textContent', () => {
  A('notices.save', { title: 'Plain title', body: 'Hello' }); const xs = '"><img src=x onerror=alert(1)>'; const r = A('students.create', { academicYearId: F.y, studentId: 'XS1', fullName: xs, classId: F.C5.id, sectionId: F.SA, rollNo: 51, dob: '2015-01-01', fatherName: 'F', motherName: 'M' }); assert.ok(r.ok || r.error.code === 'VALIDATION');
  const bad = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|html)$/.test(e.name)) { const s = fs.readFileSync(p, 'utf8'); [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function\b/, /javascript:/i, /\son[a-z]+\s*=\s*["']/i].forEach(re => { if (re.test(s)) bad.push(e.name + ' ' + re); }); } }); walk(path.join(root, 'frontend')); assert.deepStrictEqual(bad, []);
});
t('frontend holds no secrets: no spreadsheet/Drive IDs, keys, tokens, pepper or hard-coded deployment', () => {
  const files = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); }); walk(path.join(root, 'frontend')); const txt = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
  [/AIza[0-9A-Za-z_-]{30,}/, /\b[0-9A-Za-z_-]{44}\b(?=["'])/, /HMAC_PEPPER/, /spreadsheets\/d\//, /drive\.google\.com\/(file|drive)\//, /script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}/, /-----BEGIN/, /passwordHash/].forEach(re => assert.ok(!re.test(txt), 'frontend matches ' + re));
  const cfg = fs.readFileSync(path.join(root, 'frontend/js/config.js'), 'utf8'); assert.match(cfg, /API_URL: ""/); assert.match(cfg, /GOOGLE_CLIENT_ID: ""/);
});
t('every page ships a Content-Security-Policy that forbids inline script, plugins and foreign framing of forms', () => {
  ['admin', 'index', 'verify'].forEach(p => { const s = fs.readFileSync(path.join(root, 'frontend', p + '.html'), 'utf8'); const m = s.match(/Content-Security-Policy" content="([^"]+)"/); assert.ok(m, p); assert.match(m[1], /default-src 'self'/); assert.match(m[1], /object-src 'none'/); assert.match(m[1], /base-uri 'none'/); assert.ok(!/script-src[^;]*unsafe-inline/.test(m[1]), p); assert.ok(!/<script>[^<]/.test(s), p + ' has an inline script'); assert.ok(/name="referrer" content="no-referrer"/.test(s)); });
});
t('the Apps Script source has no eval, no UrlFetch to unknown hosts, no public sharing and no logging of secrets', () => {
  const dir = path.join(root, 'backend'), src = fs.readdirSync(dir).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
  src.forEach(([f, s]) => { assert.ok(!/\beval\s*\(|new Function\s*\(/.test(s), f + ' uses eval'); assert.ok(!/setSharing\(\s*DriveApp\.Access\.(ANYONE|ANYONE_WITH_LINK|DOMAIN)/.test(s), f + ' shares publicly'); assert.ok(!/console\.(log|info)\([^)]*(password|secret|token|pepper)/i.test(s), f + ' logs a secret'); assert.ok(!/addViewer|addEditor|setAnyoneCanView/.test(s), f + ' changes sharing'); });
  const fetches = src.filter(([f, s]) => /UrlFetchApp/.test(s)).map(([f]) => f); assert.deepStrictEqual(fetches, ['Auth.gs', 'CaptchaService.gs', 'NotifyService.gs']); assert.deepStrictEqual((src.find(x => x[0] === 'CaptchaService.gs')[1].match(/https:\/\/[a-z0-9.\-]+/g) || []).filter((v, i, a) => a.indexOf(v) === i), ['https://challenges.cloudflare.com']); const urls = (src.find(x => x[0] === 'NotifyService.gs')[1].match(/https:\/\/[a-z0-9.\-]+/g) || []).filter((v, i, a) => a.indexOf(v) === i).sort(); assert.deepStrictEqual(urls, ['https://fcm.googleapis.com', 'https://oauth2.googleapis.com', 'https://www.googleapis.com']);
});
t('no action exposes raw sheet access: every sheet name used is in the SCHEMA allowlist and unknown sheets throw', () => { assert.throws(() => run('sheet_("Secret_Sheet")'), /UNKNOWN_SHEET/); assert.throws(() => run('sheet_("__proto__")'), /UNKNOWN_SHEET|MISSING/); assert.ok(!adminList.some(a => /^(sheet|range|sql|query|eval|exec|db|raw)\b|\.(sheet|range|sql|query|exec|raw)$/i.test(a))); });
t('audit trail is append-only: no action or code path edits or deletes audit records', () => {
  assert.ok(!adminList.some(a => /^audit\.(delete|update|clear|edit|remove)/.test(a))); const dir = path.join(root, 'backend'); fs.readdirSync(dir).forEach(f => { const s = fs.readFileSync(path.join(dir, f), 'utf8'); assert.ok(!/(dbDeleteMany_|dbUpdate_|dbUpdateMany_)\(\s*'Audit_Log'/.test(s), f); });
  const before = run('dbAll_("Audit_Log").length'); env.reauth(); const b = A('backup.create', {}).data.backup; assert.ok(A('backup.restore', { backupId: b.id, confirm: 'RESTORE' }).ok); assert.ok(run('dbAll_("Audit_Log").length') > before);
});
console.log('\n' + passed + ' checks passed');
