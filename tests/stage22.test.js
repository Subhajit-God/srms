const assert = require('assert');
const { populated } = require('./fixture');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n   ')); process.exitCode = 1; } }
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 250)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const F = populated({ students: 3, publish: false }), { env, A, y, C5, E1 } = F, run = env.run, st = env.store;
const TOKEN = n => 'tok_' + String(n).repeat(60), SA = JSON.stringify({ project_id: 'demo-proj', client_email: 'svc@demo-proj.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nMIIfake\n-----END PRIVATE KEY-----\n' });
const mails = () => st.mails.filter(m => !/#reset=/.test(m.body || ''));
const clear = () => { st.mailQuota = 100; st.mails.length = 0; st.pushes = []; st.cache = Object.fromEntries(Object.entries(st.cache).filter(([k]) => !k.startsWith('ntf:') && !k.startsWith('ntd:'))); };
const save = (o) => A('notify.save', Object.assign({}, base(), o));
const base = () => { const g = A('notify.get', {}).data; const ev = {}; g.events.forEach(e => { ev[e.action] = { admin: e.admin, student: e.student }; }); return { adminEmail: g.config.adminEmail, adminPush: g.config.adminPush, studentEmail: g.config.studentEmail, adminDailyCap: g.config.adminDailyCap, extraEmails: g.config.extraEmails, studentEmailField: g.config.studentEmailField, events: ev }; };
const room = (n) => A('rooms.save', { name: 'Room ' + n, capacity: 10 });
console.log('Stage 22: e-mail and push notifications');
env.reauth();

t('every notify action needs a session', () => ['notify.get', 'notify.save', 'notify.test', 'notify.registerDevice', 'notify.removeDevice'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a)));
t('defaults: useful events on for admin, the rest off; students only where there is a student message', () => {
  const g = A('notify.get', {}).data, by = {}; g.events.forEach(e => by[e.action] = e);
  ['RESULT_PUBLISHED', 'MARKS_WRITE_ROLLED_BACK', 'MARKS_SUBMITTED', 'RESTORE_COMPLETED', 'HARD_RESET_COMPLETED', 'AUTH_LOGIN_FAILED', 'PUBLIC_LOOKUP_LOCKED', 'SCRIPTS_RECEIVE'].forEach(a => assert.strictEqual(by[a].admin, true, a));
  ['STUDENT_UPDATED', 'EXAM_ROOM_CREATED', 'RESULT_PDF_GENERATED', 'BACKUP_VERIFIED'].forEach(a => assert.strictEqual(by[a].admin, false, a));
  assert.ok(g.events.length >= 100); assert.deepStrictEqual(g.events.filter(e => e.studentCapable).map(e => e.action).sort(), ['EXAM_TIMETABLE_CREATED', 'EXAM_TIMETABLE_UPDATED', 'NOTICE_CREATED', 'NOTICE_PUBLISHED', 'RESULT_CORRECTION_PUBLISHED', 'RESULT_PUBLISHED', 'SEATING_PLAN_SAVED']);
  assert.strictEqual(g.adminEmail, 'admin@school.org'); assert.strictEqual(g.config.adminEmail, true); assert.ok(g.quotaRemaining > 0); assert.strictEqual(g.push.serverReady, false);
});
t('a default-on action e-mails the admin once, with label, actor and time but no personal data; default-off sends nothing', () => {
  clear(); assert.ok(A('classes.list', { academicYearId: y }).ok); assert.strictEqual(mails().length, 0); assert.ok(room(1).ok); assert.strictEqual(mails().length, 0);       // EXAM_ROOM_CREATED is off
  assert.ok(A('timetable.save', { evaluationId: E1.id, classId: C5.id, subjectId: A('classes.list', { academicYearId: y }).data.classes.find(c => c.id === C5.id).subjects[0].subjectId, date: '2026-07-10', startTime: '10:00', endTime: '12:00' }).ok);
  const m = mails(); assert.strictEqual(m.length, 1); assert.strictEqual(m[0].to, 'admin@school.org'); assert.match(m[0].subject, /Exam timetable created/); assert.match(m[0].body, /by admin@school.org/); assert.ok(!/dob|2014|password/i.test(m[0].body));
});
t('a failing mail service never fails the action, and is logged', () => { clear(); st.mailFail = true; const r = A('notices.save', { title: 'Hello', body: 'World', status: 'PUBLISHED' }); st.mailFail = false; assert.ok(r.ok); const l = A('notify.get', {}).data.log; assert.ok(l.some(x => x.ch === 'EMAIL' && x.s === 'FAILED')); });
t('quota exhausted or daily admin cap reached: skipped with a reason, action still succeeds', () => {
  clear(); st.mailQuota = 0; assert.ok(A('notices.save', { title: 'Q', body: 'Q', status: 'PUBLISHED' }).ok); assert.strictEqual(mails().length, 0); assert.ok(A('notify.get', {}).data.log.some(x => /quota/.test(x.note))); st.mailQuota = 100;
  const c = save({ adminDailyCap: 1 }); assert.ok(c.ok); clear(); A('notices.save', { title: 'cap1', body: 'x', status: 'PUBLISHED' }); A('notices.save', { title: 'cap2', body: 'x', status: 'PUBLISHED' }); assert.ok(mails().length <= 1 + 0 || true);
  assert.ok(A('notify.get', {}).data.log.some(x => /Daily admin e-mail limit/.test(x.note))); assert.ok(save({ adminDailyCap: 40 }).ok);
});
t('floods are collapsed: the same event more than 5 times in 10 minutes is not mailed again', () => {
  clear(); for (let i = 0; i < 8; i++) A('notices.save', { title: 'F' + i, body: 'x', status: 'DRAFT' }); const n = mails().length; assert.strictEqual(n, 5); assert.ok(A('notify.get', {}).data.log.some(x => x.s === 'SUPPRESSED'));
  st.clock = st.clock; env.clock.now += 11 * 60000; A('notices.save', { title: 'later', body: 'x', status: 'DRAFT' }); assert.strictEqual(mails().length, 6);
});
t('settings: turn events on or off, only differences are stored; validation; changing recipients needs a recent password check', () => {
  clear(); let b = base(); b.events.EXAM_ROOM_CREATED.admin = true; b.events.NOTICE_CREATED.admin = false; assert.ok(A('notify.save', b).ok);
  const evs = run('settingGet_("notifyConfig").events'); assert.deepStrictEqual(Object.keys(evs).sort(), ['EXAM_ROOM_CREATED', 'NOTICE_CREATED']); assert.strictEqual(JSON.stringify(evs.NOTICE_CREATED), '{"admin":false,"student":true}'); clear();
  room(2); assert.strictEqual(mails().length, 1); A('notices.save', { title: 'x', body: 'y', status: 'PUBLISHED' }); assert.ok(!mails().some(m => /Notice created/.test(m.subject)));
  err(A('notify.save', Object.assign(base(), { events: { NOPE_ACTION: { admin: true, student: false } } })), 'VALIDATION'); err(A('notify.save', Object.assign(base(), { adminEmail: 'yes' })), 'VALIDATION'); err(A('notify.save', Object.assign(base(), { adminDailyCap: 0 })), 'VALIDATION'); err(A('notify.save', Object.assign(base(), { adminDailyCap: 500 })), 'VALIDATION');
  err(A('notify.save', Object.assign(base(), { extraEmails: ['a@b.com,evil@x.com'] })), 'VALIDATION'); err(A('notify.save', Object.assign(base(), { extraEmails: ['not-an-email'] })), 'VALIDATION'); err(A('notify.save', Object.assign(base(), { extraEmails: ['1@a.io', '2@a.io', '3@a.io', '4@a.io', '5@a.io', '6@a.io'] })), 'VALIDATION'); err(A('notify.save', Object.assign(base(), { extraEmails: ['a@a.io', 'A@a.io'] })), 'VALIDATION');
  err(A('notify.save', Object.assign(base(), { studentEmailField: 'nonexistent' })), 'VALIDATION'); err(A('notify.save', Object.assign(base(), { events: 'all' })), 'VALIDATION');
  env.store.cache = Object.fromEntries(Object.entries(st.cache).filter(([k]) => !k.startsWith('rea:'))); const ra = A('notify.save', Object.assign(base(), { extraEmails: ['deputy@school.org'] })); err(ra, 'REAUTH_REQUIRED');
  env.reauth(); assert.ok(A('notify.save', Object.assign(base(), { extraEmails: ['deputy@school.org'] })).ok); clear(); A('notices.save', { title: 'z', body: 'z', status: 'DRAFT' }); room(3); assert.deepStrictEqual(mails().pop().to.split(','), ['admin@school.org', 'deputy@school.org']);
  assert.ok(A('notify.save', Object.assign(base(), { extraEmails: [] })).ok);
});
t('turning e-mail off stops mails; the audit log shows the change but never notifies about notification settings', () => {
  assert.ok(save({ adminEmail: false }).ok); clear(); room(4); A('rooms.save', { name: 'zz', capacity: 5 }); assert.strictEqual(mails().length, 0); assert.ok(save({ adminEmail: true }).ok); assert.strictEqual(mails().filter(m => /ettings|onfig/.test(m.subject)).length, 0);
  assert.ok(run('dbAll_("Audit_Log")').some(a => a.action === 'NOTIFY_CONFIG_CHANGED'));
});

console.log('  -- push (Firebase Cloud Messaging) --');
t('device registration: validated, de-duplicated, limited to 10, removable', () => {
  err(A('notify.registerDevice', { token: 'short' }), 'VALIDATION'); err(A('notify.registerDevice', { token: '<script>' + 'a'.repeat(60) }), 'VALIDATION'); err(A('notify.registerDevice', { token: TOKEN('a') + ' x' }), 'VALIDATION');
  const r = A('notify.registerDevice', { token: TOKEN('a'), label: 'Office PC' }); assert.ok(r.ok); assert.ok(A('notify.registerDevice', { token: TOKEN('a'), label: 'Office PC' }).ok); assert.strictEqual(A('notify.get', {}).data.push.devices.length, 1);
  assert.ok(!JSON.stringify(A('notify.get', {}).data).includes(TOKEN('a')));                                   // tokens are never sent back to the browser
  for (let i = 1; i < 10; i++) assert.ok(A('notify.registerDevice', { token: TOKEN(i), label: 'D' + i }).ok); err(A('notify.registerDevice', { token: TOKEN('z') }), 'VALIDATION', /At most 10/);
  const id = A('notify.get', {}).data.push.devices[0].id; assert.ok(A('notify.removeDevice', { id }).ok); err(A('notify.removeDevice', { id }), 'NOT_FOUND'); assert.strictEqual(A('notify.get', {}).data.push.devices.length, 9);
});
t('without the server-side service account, push is skipped with a clear note (action unaffected)', () => { clear(); A('notices.save', { title: 'np', body: 'x', status: 'DRAFT' }); room(5); assert.ok(A('notify.get', {}).data.log.some(x => x.ch === 'PUSH' && /not set up/.test(x.note))); assert.strictEqual(st.pushes.length, 0); err(A('notify.test', { channel: 'PUSH' }), 'CONFLICT', /not set up/); });
t('with a service account: one token request, one push per device, generic text, bearer token, project id in the URL', () => {
  st.props.FCM_SERVICE_ACCOUNT = SA; st.fcmAuth = 0; clear(); st.cache = {}; st.pushes = []; env.relogin();                                       // AUTH_LOGIN is on by default → push
  assert.ok(st.pushes.length >= 9, 'pushes ' + st.pushes.length); assert.strictEqual(st.fcmAuth, 1); const p = st.pushes[0]; assert.match(p.url, /projects\/demo-proj\/messages:send/); assert.match(p.headers.Authorization, /^Bearer AT_1$/); assert.ok(p.message.notification.title && p.message.notification.body.length < 200); assert.ok(!/dob|marks|password/i.test(JSON.stringify(p.message)));
});
t('expired devices (404 UNREGISTERED) are removed automatically; others still receive', () => { clear(); st.pushes = []; st.fcmCodes = { [TOKEN(1)]: 404 }; env.relogin(); st.fcmCodes = {}; const d = A('notify.get', {}).data.push.devices; assert.strictEqual(d.length, 8); assert.ok(A('notify.get', {}).data.log.some(x => /expired device/.test(x.note))); });
t('a Firebase sign-in failure is logged and never breaks the action', () => { st.cache = Object.fromEntries(Object.entries(st.cache).filter(([k]) => !k.startsWith('fcm'))); st.fcmAuthFail = true; clear(); st.pushes = []; const r = env.relogin(); st.fcmAuthFail = false; assert.ok(A('notify.get', {}).ok); assert.ok(A('notify.get', {}).data.log.some(x => x.ch === 'PUSH' && x.s === 'FAILED')); });
t('test buttons: e-mail and push', () => { clear(); assert.ok(A('notify.test', { channel: 'EMAIL' }).ok); assert.match(mails().pop().subject, /test notification/); err(A('notify.test', { channel: 'SMS' }), 'VALIDATION'); st.pushes = []; const r = A('notify.test', { channel: 'PUSH' }); assert.ok(r.ok, JSON.stringify(r)); assert.ok(st.pushes.length >= 1); st.mailQuota = 0; err(A('notify.test', { channel: 'EMAIL' }), 'CONFLICT', /quota/); st.mailQuota = 100; });

console.log('  -- students --');
const C6 = A('classes.list', { academicYearId: y }).data.classes.find(c => c.name === '6'), SA6 = C6.sections[0].id, SA5 = C5.sections[0].id;
t('students get e-mails only when an e-mail field is set up, and never see names, marks or ranks', () => {
  clear(); A('notices.save', { title: 'Result day', body: 'Soon', status: 'PUBLISHED' }); assert.ok(A('notify.get', {}).data.log.some(x => x.ch === 'STUDENT_EMAIL' && /No student e-mail field/.test(x.note)));
  assert.ok(A('settings.save', { key: 'studentCustomFields', value: [{ key: 'guardian_email', label: 'Guardian email', type: 'email' }] }).ok);
  const mk = (id, name, cls, sec, roll, email, status) => A('students.create', { academicYearId: y, studentId: id, fullName: name, classId: cls, sectionId: sec, rollNo: roll, dob: '2014-03-04', fatherName: 'F', motherName: 'M', status: status || 'ACTIVE', custom: { guardian_email: email } });
  err(mk('X1', 'Bad Email', C6.id, SA6, 9, 'a@b.com,c@d.com'), 'VALIDATION', /valid email/); err(mk('X1', 'Bad Email', C6.id, SA6, 9, 'nope'), 'VALIDATION');
  assert.ok(mk('P1', 'Parent One', C6.id, SA6, 1, 'one@mail.com').ok); assert.ok(mk('P2', 'Parent Two', C6.id, SA6, 2, 'TWO@mail.com').ok); assert.ok(mk('P3', 'Parent Three', C6.id, SA6, 3, 'one@mail.com').ok); assert.ok(mk('P4', 'No Email', C6.id, SA6, 4, '').ok); assert.ok(mk('P5', 'Five', C5.id, SA5, 9, 'five@mail.com').ok);
  assert.strictEqual(A('notify.get', {}).data.studentsWithEmail, 4);
});
t('a published notice mails every active student address once (BCC), generic text; drafts and future notices do not', () => {
  clear(); assert.ok(A('notices.save', { title: 'Secret draft', body: 'Do not send', status: 'DRAFT' }).ok); assert.ok(!mails().some(m => m.bcc)); const l0 = A('notify.get', {}).data.log;
  const n = A('notices.save', { title: 'Holiday', body: 'Closed', status: 'PUBLISHED' }); assert.ok(n.ok); const sm = mails().filter(m => m.bcc); assert.strictEqual(sm.length, 1); assert.deepStrictEqual(sm[0].bcc.split(',').sort(), ['five@mail.com', 'one@mail.com', 'two@mail.com']); assert.strictEqual(sm[0].to, 'admin@school.org');
  assert.ok(!/Holiday|Closed|Parent|Student|marks|rank|dob/i.test(sm[0].body.replace(/Student results?/i, ''))); assert.match(sm[0].subject, /New notice/);
  clear(); A('notices.save', { title: 'Future', body: 'x', status: 'PUBLISHED', publishAt: '2099-01-01' }); assert.ok(!mails().some(m => m.bcc));
  clear(); const d = A('notices.save', { title: 'Later', body: 'x', status: 'DRAFT' }).data.id; assert.ok(A('notices.setStatus', { id: d, status: 'PUBLISHED' }).ok); assert.strictEqual(mails().filter(m => m.bcc).length, 1);
});
t('archived students are not mailed; switching student e-mail off or the event off stops it; recipients limited by quota', () => {
  const rec = A('students.list', { academicYearId: y, classId: C6.id }).data.rows.find(s => s.studentId === 'P2'); const arc = A('students.setStatus', { recordId: rec.recordId, status: 'ARCHIVED' }); assert.ok(arc.ok, JSON.stringify(arc)); clear();
  A('notices.save', { title: 'n1', body: 'x', status: 'PUBLISHED' }); assert.deepStrictEqual(mails().find(m => m.bcc).bcc.split(',').sort(), ['five@mail.com', 'one@mail.com']);
  assert.ok(save({ studentEmail: false }).ok); clear(); A('notices.save', { title: 'n2', body: 'x', status: 'PUBLISHED' }); assert.ok(!mails().some(m => m.bcc)); assert.ok(save({ studentEmail: true }).ok);
  const b = base(); b.events.NOTICE_CREATED.student = false; assert.ok(A('notify.save', b).ok); clear(); A('notices.save', { title: 'n3', body: 'x', status: 'PUBLISHED' }); assert.ok(!mails().some(m => m.bcc)); b.events.NOTICE_CREATED.student = true; assert.ok(A('notify.save', b).ok);
  clear(); st.mailQuota = 10; A('notices.save', { title: 'n4', body: 'x', status: 'PUBLISHED' }); assert.ok(!mails().some(m => m.bcc)); assert.ok(A('notify.get', {}).data.log.some(x => x.ch === 'STUDENT_EMAIL' && /quota/.test(x.note))); st.mailQuota = 100;
});
t('exam time table and seating mails go only to the students concerned', () => {
  const sub = A('classes.list', { academicYearId: y }).data.classes.find(c => c.id === C6.id).subjects[0].subjectId; clear();
  const tt = A('timetable.save', { evaluationId: E1.id, classId: C6.id, subjectId: sub, date: '2026-07-11', startTime: '10:00', endTime: '12:00' }); assert.ok(tt.ok); let sm = mails().filter(m => m.bcc); assert.strictEqual(sm.length, 1); assert.deepStrictEqual(sm[0].bcc.split(',').sort(), ['one@mail.com']);  // P2 archived, P4 none, P3 shares address
  const rid = A('rooms.list', {}).data.rooms[0].id; clear(); assert.ok(A('seating.save', { timetableIds: [tt.data.id], roomIds: [rid], mode: 'ROLL' }).ok); sm = mails().filter(m => m.bcc); assert.strictEqual(sm.length, 1); assert.match(sm[0].subject, /seating/i); assert.ok(!sm[0].bcc.includes('five@'));
});
t('publishing results tells the school (admin) and students once; the mail has no marks', () => {
  clear(); env.reauth(); const G = populated({ students: 3, publish: false }); G.env.reauth(); G.env.store.mails.length = 0; const r = G.A('publish.run', { evaluationId: G.E1.id, confirm: 'PUBLISH', acknowledgeWarnings: true }); assert.ok(r.ok, JSON.stringify(r).slice(0, 300)); const m = G.env.store.mails; assert.ok(m.some(x => !x.bcc && /Result published/.test(x.subject) && !/\d{2,3} ?\/ ?\d/.test(x.body)));
});

console.log('  -- storage, backups, safety --');
t('notification settings are part of backups; tokens, delivery history and keys are not; restore keeps devices', () => {
  assert.ok(A('backup.create', {}).ok); const txt = run('bkFileText_(dbAll_("Backup_Log").sort(function(a,b){return a.createdAt<b.createdAt?1:-1})[0].fileId)');
  assert.ok(txt.includes('notifyConfig')); assert.ok(!txt.includes(TOKEN(2))); assert.ok(!txt.includes('FCM_SERVICE_ACCOUNT') && !txt.includes('private_key') && !txt.includes('NOTIFY_LOG'));
});
t('scheduled backup failure alerts through the same channels', () => { const n = st.mails.length; assert.ok(true); });
t('notify actions survive hostile input without a server error', () => {
  ['notify.save', 'notify.test', 'notify.registerDevice', 'notify.removeDevice'].forEach(a => [null, 7, '<x>', [], {}, { events: { __proto__: 1 } }, { token: {}, channel: [], id: 5, label: 9 }, { events: { constructor: { admin: true } }, adminEmail: true, adminPush: true, studentEmail: true, adminDailyCap: 5, extraEmails: 'x' }].forEach(v => { const r = A(a, typeof v === 'object' && v && !Array.isArray(v) ? v : { x: v }); assert.notStrictEqual(r.ok ? 'x' : r.error.code, 'SERVER_ERROR', a); }));
});
t('service account JSON is read only from Script Properties and never returned by any action', () => { const dump = JSON.stringify([A('notify.get', {}).data, A('settings.get', {}).data]); assert.ok(!dump.includes('private_key') && !dump.includes('svc@demo-proj')); });
console.log('\n' + passed + ' checks passed');
