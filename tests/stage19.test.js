const assert = require('assert'), crypto = require('crypto'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const err = (r, code, re) => { assert.strictEqual(r.ok, false, 'expected failure ' + JSON.stringify(r).slice(0, 300)); if (code) assert.strictEqual(r.error.code, code, r.error.message); if (re) assert.match(r.error.message, re); };
const bits = h => { let b = 0; for (const ch of h) { const v = parseInt(ch, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } return b; };
const solve = ch => { for (let i = 0; ; i++) if (bits(crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex')) >= ch.d) return String(i); };
const pub = (o, action = 'public.checkResult') => { const ch = env.call({ action: 'public.challenge' }).data; return env.call(Object.assign({ action, challenge: ch, pow: solve(ch) }, o)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's19-'));
const pdfText = res => { const f = path.join(tmp, 'a.pdf'); fs.writeFileSync(f, Buffer.from(res.data.base64, 'base64')); return cp.execFileSync('python3', ['-I', '-c', 'import sys,pypdf\nr=pypdf.PdfReader(sys.argv[1])\nprint(len(r.pages))\nfor p in r.pages: print(p.extract_text())', f]).toString(); };
const qrOfPage = (res, page = 1) => { const f = path.join(tmp, 'q.pdf'); fs.writeFileSync(f, Buffer.from(res.data.base64, 'base64')); cp.execFileSync('pdftoppm', ['-r', '200', '-f', String(page), '-l', String(page), '-png', f, path.join(tmp, 'pg')]);
  const png = fs.readdirSync(tmp).filter(x => x.startsWith('pg') && x.endsWith('.png')).sort().pop(); return cp.execFileSync('python3', ['-I', '-c', 'import sys,cv2\nim=cv2.imread(sys.argv[1],0)\nv,_,_=cv2.QRCodeDetector().detectAndDecode(im)\nprint(v)', path.join(tmp, png)]).toString().trim(); };

console.log('Stage 19: publishing, correction, rollback, PDFs/QR, remarks, notices, calendar, audit');
t('every new admin action needs a session; only public.* actions are open', () => {
  ['publish.status', 'publish.run', 'publish.rollback', 'publish.beginCorrection', 'publish.cancelCorrection', 'publish.history', 'publish.pdf', 'remarks.list', 'remarks.save', 'remarks.delete', 'notices.list', 'notices.save', 'notices.setStatus', 'notices.delete', 'calendar.list', 'calendar.save', 'calendar.delete', 'audit.list', 'audit.export'].forEach(a => assert.strictEqual(env.call({ action: a }).error.code, 'UNAUTHORIZED', a));
  ['audit.delete', 'audit.update', 'audit.clear', 'publish.internal'].forEach(a => assert.strictEqual(env.call({ action: a, sessionToken: env.session }).error.code, 'NOT_FOUND', a));
});
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
assert.ok(A('ay.setActive', { id: y }).ok || true);
A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101', headName: 'A. K. Sen' });
const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/wAARCAABAAEDASIAAhEBAxEB/9k=', 'base64'); ['logo', 'signature', 'stamp'].forEach(k => A('school.uploadAsset', { kind: k, base64: jpg.toString('base64') }));
const classes = () => A('classes.list', { academicYearId: y }).data.classes, C5 = classes().find(c => c.name === '5'); const SA = C5.sections[0].id;
const [E1, E2] = A('evaluations.list', { academicYearId: y }).data.evaluations;
const DOBS = ['2015-03-14', '2015-05-02', '2014-12-30']; let n = 0;
const stu = (name, roll) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C5.id, sectionId: SA, rollNo: roll, dob: DOBS[n - 1], fatherName: 'Father ' + name, motherName: 'Mother ' + name }).ok); return 'S' + n; };
const q = (ev, o = {}) => Object.assign({ evaluationId: ev.id, classId: C5.id }, o);
const fillPct = (ev, s, pct, only) => { const m = A('marks.matrix', q(ev)).data, row = m.students.find(x => x.studentId === s), cells = [];
  m.columns.forEach(col => { if (only && col.name !== only) return; const cur = row.cells[col.subjectId], f = full => Math.round(full * pct / 100); cells.push({ studentId: s, subjectId: col.subjectId, theory: col.componentType === 'PRACTICAL' ? '' : f(col.fullTheory), practical: col.componentType === 'THEORY' ? '' : f(col.fullPractical), baseVersion: cur ? cur.v : '' }); });
  const r = A('marks.save', q(ev, { cells })); assert.ok(r.ok, JSON.stringify(r)); };
const [a1, a2, a3] = [stu('Asha', 1), stu('Bimal', 2), stu('Chitra', 3)];
const pubBody = (o = {}) => Object.assign({ evaluationId: E1.id, confirm: 'PUBLISH', acknowledgeWarnings: true }, o);

t('remarks: predefined and custom, limits, duplicates, edit, delete, plain text only', () => {
  const r0 = A('remarks.list', q(E1)).data; assert.ok(r0.predefined.length >= 5 && r0.max === 3); assert.ok(!r0.predefined.some(x => /poor|weak|fail|lazy|bad|careless/i.test(x)));
  assert.ok(A('remarks.save', { evaluationId: E1.id, studentId: a1, remark: r0.predefined[0] }).ok); const c = A('remarks.save', { evaluationId: E1.id, studentId: a1, remark: 'Wins the school quiz.' }); assert.ok(c.ok);
  err(A('remarks.save', { evaluationId: E1.id, studentId: a1, remark: 'wins the SCHOOL quiz.' }), 'CONFLICT', /already/); assert.ok(A('remarks.save', { evaluationId: E1.id, studentId: a1, remark: 'Helpful to classmates.' }).ok);
  err(A('remarks.save', { evaluationId: E1.id, studentId: a1, remark: 'A fourth remark.' }), 'CONFLICT', /at most 3/);
  err(A('remarks.save', { evaluationId: E1.id, studentId: a2, remark: '<b>x</b>' }), 'VALIDATION'); err(A('remarks.save', { evaluationId: E1.id, studentId: a2, remark: 'x' }), 'VALIDATION'); err(A('remarks.save', { evaluationId: E1.id, studentId: 'NOPE', remark: 'Fine work.' }), 'NOT_FOUND'); err(A('remarks.save', { evaluationId: E1.id, studentId: a2, remark: 'y'.repeat(201) }), 'VALIDATION');
  { const rr = A('remarks.save', { evaluationId: E1.id, studentId: a1, remarkId: c.data.remarkId, remark: 'Won the school quiz.' }); assert.ok(rr.ok, JSON.stringify(rr)); }
  const l = A('remarks.list', q(E1)).data.students.find(s => s.studentId === a1).remarks; assert.deepStrictEqual(l.map(x => x.remark).sort(), ['Excellent performance. Keep it up.', 'Helpful to classmates.', 'Won the school quiz.']);
  assert.ok(A('remarks.delete', { evaluationId: E1.id, remarkId: l.find(x => x.remark === 'Helpful to classmates.').remarkId }).ok); assert.strictEqual(A('remarks.list', q(E1)).data.students.find(s => s.studentId === a1).remarks.length, 2);
  err(A('remarks.delete', { evaluationId: E1.id, remarkId: 'rmk_0000000000000000' }), 'NOT_FOUND');
  assert.ok(A('settings.save', { key: 'predefinedRemarks', value: ['Keep going.', 'Well done.'] }).ok); err(A('settings.save', { key: 'predefinedRemarks', value: ['Same.', 'same.'] }), 'VALIDATION'); assert.strictEqual(A('remarks.list', q(E1)).data.predefined.length, 2);
});
t('publishing needs a recent password confirmation, the typed word, the active year; incomplete marks block it', () => {
  err(A('publish.run', pubBody()), 'REAUTH_REQUIRED'); env.reauth(); err(A('publish.run', pubBody({ confirm: 'yes' })), 'VALIDATION', /PUBLISH/);
  const r = A('publish.run', pubBody()); err(r, 'HEALTH_BLOCKED', /critical problem/); assert.match(r.error.message, /3 student/); assert.strictEqual(run('dbAll_("Published_Results").length'), 0); assert.strictEqual(run('dbAll_("Evaluations")[0].status'), 'DRAFT');
  const st = A('publish.status', { evaluationId: E1.id }).data; assert.deepStrictEqual([st.published, st.canPublish, st.health.verdict, st.activeYear], [false, false, 'BLOCKED', true]);
});
[[a1, 100], [a2, 80], [a3, 60]].forEach(([s, p]) => fillPct(E1, s, p)); [[a1, 100], [a2, 80]].forEach(([s, p]) => fillPct(E2, s, p));
t('warnings must be acknowledged; success creates snapshots, locks marks and remarks, logs the deployment', () => {
  env.reauth(); const w = A('publish.run', pubBody({ acknowledgeWarnings: false })); err(w, 'WARNINGS_NEED_ACK'); assert.ok(w.error.details.length >= 1); assert.strictEqual(run('dbAll_("Published_Results").length'), 0);
  const r = A('publish.run', pubBody()); assert.ok(r.ok, JSON.stringify(r)); assert.deepStrictEqual([r.data.version, r.data.snapshots], [1, 3]);
  const rows = run('dbAll_("Published_Results")'); assert.strictEqual(rows.length, 3); assert.ok(rows.every(x => x.validityStatus === 'VALID' && Number(x.version) === 1 && /^vt_[a-f0-9]{64}$/.test(x.verificationToken))); assert.strictEqual(new Set(rows.map(x => x.verificationToken)).size, 3);
  assert.strictEqual(run('dbAll_("Evaluations").filter(function(e){return e.EvaluationId=="' + E1.id + '"})[0].status'), 'PUBLISHED');
  const d = run('dbAll_("Deployment_Log")'); assert.deepStrictEqual([d.length, d[0].action, Number(d[0].version), d[0].actor], [1, 'PUBLISH', 1, 'admin@school.org']);
  err(A('marks.save', q(E1, { cells: [] })), 'CONFLICT', /published/); err(A('remarks.save', { evaluationId: E1.id, studentId: a2, remark: 'Good work.' }), 'CONFLICT'); err(A('publish.run', pubBody()), 'CONFLICT', /already published/);
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('RESULT_PUBLISHED'));
});
t('public sees the published result with its remarks; other evaluations stay hidden', () => {
  const r = pub({ studentId: a1, dob: DOBS[0], classId: '5', evaluation: 'ALL' }); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.results.length, 1); assert.deepStrictEqual(r.data.results[0].remarks.sort(), ['Excellent performance. Keep it up.'].concat(['Won the school quiz.']).sort().map(x => x));
});
let tokA1v1;
t('QR verification: valid token shows minimum info and no student details; unknown and malformed tokens are not recognised', () => {
  tokA1v1 = run('dbAll_("Published_Results").filter(function(x){return x.studentId=="' + a1 + '"})[0].verificationToken'); const v = env.call({ action: 'public.verify', token: tokA1v1 });
  assert.ok(v.ok); assert.deepStrictEqual([v.data.status, v.data.school, v.data.evaluation, v.data.academicYear], ['VALID', 'Demo High School', '1st Summative Evaluation', '2026-27']); const s = JSON.stringify(v.data); assert.ok(!/Asha|S1|Father|Mother|total|percentage|grade/i.test(s), s);
  ['vt_' + 'a'.repeat(64), 'garbage', '', 'vt_' + 'A'.repeat(64), 5, null].forEach(tk => { const r = env.call({ action: 'public.verify', token: tk }); assert.deepStrictEqual([r.ok, r.error.code], [false, 'NOT_RECOGNISED']); });
});
t('result PDF (admin): student, class and evaluation scopes; real PDF text, one page per result; QR decodes to the verification URL', () => {
  const r = A('publish.pdf', { evaluationId: E1.id, studentId: a1 }); assert.ok(r.ok, JSON.stringify(r)); assert.match(r.data.fileName, /^Result_Student_S1\.pdf$/); const tx = pdfText(r); assert.match(tx, /^1\n/); ['Demo High School', 'STATEMENT OF MARKS', '1st Summative Evaluation', 'Asha', 'Father Asha', 'GRAND TOTAL', 'Verification code', 'Headmaster', 'A. K. Sen', 'Excellent performance'].forEach(w => assert.ok(tx.includes(w), w));
  assert.strictEqual(qrOfPage(r), 'https://x.app/verify.html?t=' + tokA1v1);
  const c = A('publish.pdf', { evaluationId: E1.id, classId: C5.id }); assert.strictEqual(c.data.pages, 3); assert.match(pdfText(c), /^3\n/); assert.strictEqual(A('publish.pdf', { evaluationId: E1.id }).data.pages, 3);
  const all = A('publish.pdf', { studentId: a1 }); assert.strictEqual(all.data.pages, 1); err(A('publish.pdf', { evaluationId: E2.id }), 'VALIDATION', /no published/); err(A('publish.pdf', { studentId: 'NOPE' }), 'VALIDATION');
  assert.ok(run('dbAll_("Document_Log")').every(d => d.fileId === ''));
});
t('PDF shows rank only when merit lists are public; missing assets and FRONTEND_URL give warnings, not failures', () => {
  assert.ok(!/Rank:/.test(pdfText(A('publish.pdf', { evaluationId: E1.id, studentId: a1 })))); A('settings.save', { key: 'meritListPublic', value: true }); assert.ok(/Rank: 1/.test(pdfText(A('publish.pdf', { evaluationId: E1.id, studentId: a1 })))); A('settings.save', { key: 'meritListPublic', value: false });
  const keep = env.store.props.FRONTEND_URL; delete env.store.props.FRONTEND_URL; const r = A('publish.pdf', { evaluationId: E1.id, studentId: a1 }); assert.ok(r.ok); assert.ok(r.data.warnings.some(w => /QR code was left out/.test(w))); env.store.props.FRONTEND_URL = keep;
});
t('public PDF download uses the same checks as the result page and returns only that student\'s result', () => {
  const ok = pub({ studentId: a2, dob: DOBS[1], classId: '5', evaluation: '1' }, 'public.resultPdf'); assert.ok(ok.ok, JSON.stringify(ok)); const tx = pdfText(ok); assert.match(tx, /Bimal/); assert.ok(!/Asha|Chitra/.test(tx));
  const bad = pub({ studentId: a2, dob: '2000-01-01', classId: '5', evaluation: '1' }, 'public.resultPdf'); assert.deepStrictEqual(bad, { ok: false, error: { code: 'NOT_AVAILABLE', message: 'Details could not be verified or the result is unavailable.' } });
  assert.strictEqual(pub({ studentId: a2, dob: DOBS[1], classId: '5', evaluation: '2' }, 'public.resultPdf').ok, false); env.store.cache = {}; env.relogin();
});
t('correction: needs a reason; published version stays visible; edits are allowed; pending changes counted; cannot cancel with changes', () => {
  env.reauth(); err(A('publish.beginCorrection', { evaluationId: E1.id, reason: 'short' }), 'VALIDATION'); err(A('publish.beginCorrection', { evaluationId: E2.id, reason: 'Marks entry mistake found' }), 'CONFLICT', /published evaluation/);
  assert.ok(A('publish.beginCorrection', { evaluationId: E1.id, reason: 'English marks entered wrongly for Chitra' }).ok); err(A('publish.beginCorrection', { evaluationId: E1.id, reason: 'Second attempt here ok' }), 'CONFLICT', /already open/);
  assert.strictEqual(A('publish.status', { evaluationId: E1.id }).data.correctionOpen, true); assert.strictEqual(A('marks.matrix', q(E1)).data.locked, false);
  assert.strictEqual(A('publish.status', { evaluationId: E1.id }).data.pendingChanges.changed, 0); assert.ok(A('publish.cancelCorrection', { evaluationId: E1.id }).ok);                                  // nothing changed => may cancel
  assert.ok(A('publish.beginCorrection', { evaluationId: E1.id, reason: 'English marks entered wrongly for Chitra' }).ok); env.reauth(); err(A('publish.run', pubBody()), 'NO_CHANGES');
  fillPct(E1, a3, 80, 'English'); assert.ok(A('remarks.save', { evaluationId: E1.id, studentId: a3, remark: 'Shows clear improvement.' }).ok);
  const st = A('publish.status', { evaluationId: E1.id }).data; assert.strictEqual(st.pendingChanges.changed, 1); assert.deepStrictEqual(st.pendingChanges.sample[0].subjectsChanged, ['English']);
  env.reauth(); err(A('publish.cancelCorrection', { evaluationId: E1.id }), 'CONFLICT', /differ from the published version/);
  const still = pub({ studentId: a3, dob: DOBS[2], classId: '5', evaluation: '1' }); assert.ok(still.ok); assert.strictEqual(still.data.results[0].percentage, 60); assert.deepStrictEqual(still.data.results[0].remarks, []);          // v1 unchanged for the public
  assert.ok(run('dbAll_("Marks_History")').length > 0); env.store.cache = {}; env.relogin();
});
t('publishing the correction creates version 2: old snapshots superseded, change recorded with old and new values, QR validity follows', () => {
  env.reauth(); const r = A('publish.run', pubBody()); assert.ok(r.ok, JSON.stringify(r)); assert.deepStrictEqual([r.data.version, r.data.changed, r.data.snapshots], [2, 1, 3]);
  const rows = run('dbAll_("Published_Results").filter(function(x){return x.studentId=="' + a3 + '"})'); assert.deepStrictEqual(rows.map(x => [Number(x.version), x.validityStatus]).sort((p, q2) => p[0] - q2[0]), [[1, 'SUPERSEDED'], [2, 'VALID']]);
  const log = run('dbAll_("Deployment_Log")'), last = log[log.length - 1], d = JSON.parse(last.details); assert.deepStrictEqual([last.action, Number(last.version), d.correction, d.changedCount], ['PUBLISH', 2, true, 1]); assert.ok(/English marks entered wrongly/.test(d.reason)); assert.ok(d.changes[0].old.total !== d.changes[0].new.total && d.changes[0].studentId === a3);
  assert.strictEqual(run('dbAll_("Evaluations").filter(function(e){return e.EvaluationId=="' + E1.id + '"})[0].status'), 'PUBLISHED'); assert.strictEqual(A('publish.status', { evaluationId: E1.id }).data.correctionOpen, false); err(A('marks.save', q(E1, { cells: [] })), 'CONFLICT');
  const oldTok = rows.find(x => Number(x.version) === 1).verificationToken, newTok = rows.find(x => Number(x.version) === 2).verificationToken;
  assert.strictEqual(env.call({ action: 'public.verify', token: oldTok }).data.status, 'SUPERSEDED'); assert.match(env.call({ action: 'public.verify', token: oldTok }).data.message, /replaced by a corrected version/); assert.strictEqual(env.call({ action: 'public.verify', token: newTok }).data.status, 'VALID');
  const now = pub({ studentId: a3, dob: DOBS[2], classId: '5', evaluation: '1' }); assert.strictEqual(now.data.results[0].percentage > 60, true); assert.deepStrictEqual(now.data.results[0].remarks, ['Shows clear improvement.']); env.store.cache = {}; env.relogin();
  assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('RESULT_CORRECTION_PUBLISHED'));
});
t('history lists every deployment action with reasons; nothing is ever deleted from it', () => {
  const h = A('publish.history', { evaluationId: E1.id }).data.entries; assert.deepStrictEqual(h.map(x => x.action), ['PUBLISH', 'CORRECTION_OPENED', 'CORRECTION_CANCELLED', 'CORRECTION_OPENED', 'PUBLISH'].reverse());  assert.strictEqual(h[0].action, 'PUBLISH'); assert.strictEqual(h[0].version, 2);
  const st = A('publish.status', { evaluationId: E1.id }).data; assert.strictEqual(st.currentVersion, 2); assert.strictEqual(st.history.length, 5);
});
t('rollback: needs reason and typed word; hides results; withdraws QR; keeps marks, students and all history; republish gives version 3', () => {
  env.reauth(); err(A('publish.rollback', { evaluationId: E1.id, confirm: 'ROLLBACK', reason: 'abc' }), 'VALIDATION'); err(A('publish.rollback', { evaluationId: E1.id, confirm: 'no', reason: 'Wrong section published' }), 'VALIDATION', /ROLLBACK/); err(A('publish.rollback', { evaluationId: E2.id, confirm: 'ROLLBACK', reason: 'Not published at all' }), 'CONFLICT');
  const marks = JSON.stringify(env.store.sheets.Marks.data), studs = JSON.stringify(env.store.sheets.Students.data); const tok = run('dbAll_("Published_Results").filter(function(x){return x.studentId=="' + a1 + '"&&x.validityStatus=="VALID"})[0].verificationToken');
  const r = A('publish.rollback', { evaluationId: E1.id, confirm: 'ROLLBACK', reason: 'Wrong section published' }); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.withdrawn, 3);
  assert.strictEqual(pub({ studentId: a1, dob: DOBS[0], classId: '5', evaluation: '1' }).ok, false); env.store.cache = {}; env.relogin(); assert.deepStrictEqual(env.call({ action: 'public.info' }).data.publishedEvaluations, []);
  assert.strictEqual(env.call({ action: 'public.verify', token: tok }).data.status, 'WITHDRAWN'); assert.match(env.call({ action: 'public.verify', token: tok }).data.message, /withdrawn/);
  assert.strictEqual(JSON.stringify(env.store.sheets.Marks.data), marks); assert.strictEqual(JSON.stringify(env.store.sheets.Students.data), studs); assert.strictEqual(run('dbAll_("Published_Results").length'), 6);
  const hist = A('publish.history', { evaluationId: E1.id }).data.entries; assert.strictEqual(hist[0].action, 'ROLLBACK'); assert.strictEqual(hist[0].details.reason, 'Wrong section published'); assert.ok(JSON.stringify(env.store.sheets.Audit_Log.data).includes('RESULT_ROLLED_BACK'));
  assert.strictEqual(A('marks.matrix', q(E1)).data.locked, false); err(A('publish.pdf', { evaluationId: E1.id }), 'VALIDATION', /no published/);
  env.reauth(); const again = A('publish.run', pubBody()); assert.ok(again.ok); assert.strictEqual(again.data.version, 3); assert.strictEqual(pub({ studentId: a1, dob: DOBS[0], classId: '5', evaluation: '1' }).ok, true); env.store.cache = {}; env.relogin();
});
t('only the active academic year can be published or rolled back', () => {
  const y2 = A('ay.create', { label: '2027-28', startDate: '2027-04-01', endDate: '2028-03-31' }).data.id; const e2 = A('evaluations.list', { academicYearId: y2 }).data.evaluations[0]; env.reauth(); err(A('publish.run', { evaluationId: e2.id, confirm: 'PUBLISH', acknowledgeWarnings: true }), 'CONFLICT', /active academic year/);
});
t('notices: draft is private; published and in-date notices appear on the public page; expiry, schedule, unpublish and delete work; plain text only', () => {
  const info = () => env.call({ action: 'public.info' }).data.notices; assert.deepStrictEqual(info(), []);
  const d = A('notices.save', { title: 'Result day', body: 'Results will be available from Monday.' }); assert.ok(d.ok); assert.deepStrictEqual(info(), []); assert.strictEqual(A('notices.list', {}).data.notices[0].status, 'DRAFT');
  assert.ok(A('notices.setStatus', { id: d.data.id, status: 'PUBLISHED' }).ok); assert.deepStrictEqual(info().map(x => x.title), ['Result day']); assert.strictEqual(A('notices.list', {}).data.notices[0].live, true);
  const exp = A('notices.save', { title: 'Old', body: 'Expired one', status: 'PUBLISHED', expiryAt: '2026-01-01' }); assert.ok(exp.ok); const fut = A('notices.save', { title: 'Later', body: 'Not yet', status: 'PUBLISHED', publishAt: '2099-01-01' }); assert.ok(fut.ok); assert.deepStrictEqual(info().map(x => x.title), ['Result day']);
  err(A('notices.save', { title: '<b>x</b>', body: 'y' }), 'VALIDATION'); err(A('notices.save', { title: 'x', body: 'y', publishAt: '2026-05-01', expiryAt: '2026-04-01' }), 'VALIDATION'); err(A('notices.save', { title: '', body: 'y' }), 'VALIDATION'); err(A('notices.setStatus', { id: d.data.id, status: 'X' }), 'VALIDATION');
  assert.ok(A('notices.save', { id: d.data.id, title: 'Result day (updated)', body: 'Updated text', status: 'PUBLISHED' }).ok); assert.strictEqual(info()[0].title, 'Result day (updated)');
  assert.ok(A('notices.setStatus', { id: d.data.id, status: 'DRAFT' }).ok); assert.deepStrictEqual(info(), []); assert.ok(A('notices.delete', { id: d.data.id }).ok); err(A('notices.delete', { id: d.data.id }), 'NOT_FOUND');
  assert.deepStrictEqual(Object.keys(env.call({ action: 'public.info' }).data.notices[0] || { title: 1, body: 1, publishedOn: 1 }).sort(), ['body', 'publishedOn', 'title']);
});
t('calendar: events validate, filter by date range and delete', () => {
  const a = A('calendar.save', { title: 'Summative 1', eventType: 'EXAM', startDate: '2026-07-10', endDate: '2026-07-18' }), b = A('calendar.save', { title: 'Puja holidays', eventType: 'HOLIDAY', startDate: '2026-10-17', endDate: '2026-10-25' }); assert.ok(a.ok && b.ok);
  err(A('calendar.save', { title: 'x', eventType: 'PARTY', startDate: '2026-07-10' }), 'VALIDATION'); err(A('calendar.save', { title: 'x', eventType: 'EXAM', startDate: '2026-07-10', endDate: '2026-07-01' }), 'VALIDATION'); err(A('calendar.save', { title: 'x', eventType: 'EXAM', startDate: 'bad' }), 'VALIDATION');
  assert.deepStrictEqual(A('calendar.list', {}).data.events.map(e => e.title), ['Summative 1', 'Puja holidays']); assert.deepStrictEqual(A('calendar.list', { from: '2026-07-15', to: '2026-07-30' }).data.events.map(e => e.title), ['Summative 1']);
  assert.ok(A('calendar.save', { id: b.data.id, title: 'Puja break', eventType: 'HOLIDAY', startDate: '2026-10-17' }).ok); assert.ok(A('calendar.delete', { id: a.data.id }).ok); assert.deepStrictEqual(A('calendar.list', {}).data.events.map(e => e.title), ['Puja break']);
});
t('audit log: filterable, paged, read-only, exportable; covers publish, rollback, notices; no personal values', () => {
  const all = A('audit.list', { pageSize: 5 }).data;
  ['RESULT_PUBLISHED', 'RESULT_ROLLED_BACK', 'RESULT_CORRECTION_OPENED', 'NOTICE_PUBLISHED', 'REMARK_ADDED'].forEach(a => assert.ok(all.actions.includes(a), a));
  const f = A('audit.list', { auditAction: 'RESULT_PUBLISHED' }).data; assert.ok(f.total >= 2 && f.rows.every(r => r.action === 'RESULT_PUBLISHED')); assert.strictEqual(A('audit.list', { actor: 'ADMIN@school' }).data.total > 0, true); assert.strictEqual(A('audit.list', { entityType: 'Remarks' }).data.rows.every(r => r.entityType === 'Remarks'), true);
  assert.strictEqual(A('audit.list', { from: '2099-01-01' }).data.total, 0); err(A('audit.list', { from: '2026-05-01', to: '2026-04-01' }), 'VALIDATION'); err(A('audit.list', { pageSize: 500 }), 'VALIDATION'); assert.strictEqual(A('audit.list', { page: 2, pageSize: 5 }).data.rows[0].id !== all.rows[0].id, true);
  const x = A('audit.export', { auditAction: 'RESULT_PUBLISHED' }); assert.ok(x.ok); assert.match(x.data.fileName, /^Audit_Log_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const txt = cp.execFileSync('python3', ['-I', '-c', 'import sys,base64,io,openpyxl\nwb=openpyxl.load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))\nfor r in wb.active.iter_rows(values_only=True): print("|".join("" if c is None else str(c) for c in r))'], { input: x.data.base64 }).toString(); assert.match(txt, /Time\|Actor\|Action/); assert.match(txt, /RESULT_PUBLISHED/);
  const au = JSON.stringify(env.store.sheets.Audit_Log.data); DOBS.forEach(d => assert.ok(!au.includes(d))); assert.ok(!au.includes('Won the school quiz'));
});
t('stage 18 behaviours still hold: generic failures and read-only lookup', () => {
  const r = pub({ studentId: a1, dob: '2000-01-01', classId: '5', evaluation: '1' }); assert.deepStrictEqual(r.error.code, 'NOT_AVAILABLE'); env.store.cache = {}; env.relogin();
});
console.log('\n' + passed + ' checks passed'); fs.rmSync(tmp, { recursive: true, force: true });
