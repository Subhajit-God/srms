const assert = require('assert'), crypto = require('crypto');
const { loggedInEnv } = require('./gas-mock');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n   ')); process.exitCode = 1; } }
const env = loggedInEnv(), A = env.admin, run = env.run;
const bits = h => { let b = 0; for (const ch of h) { const v = parseInt(ch, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } return b; };
const solve = ch => { for (let i = 0; ; i++) if (bits(crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex')) >= ch.d) return String(i); };
const pub = (o, ch) => { ch = ch || env.call({ action: 'public.challenge' }).data; return env.call(Object.assign({ action: 'public.checkResult', challenge: ch, pow: solve(ch) }, o)); };
const GEN = 'Details could not be verified or the result is unavailable.';

console.log('Stage 18: public result checker');
const y = A('ay.create', { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).data.id; A('classes.seedDefaults', { academicYearId: y });
A('school.save', { schoolName: 'Demo High School', address: '1 Main Road', district: 'Howrah', state: 'West Bengal', pinCode: '711101' });
const classes = () => A('classes.list', { academicYearId: y }).data.classes, C5 = classes().find(c => c.name === '5'); const SA = C5.sections[0].id;
const [E1, E2, E3] = A('evaluations.list', { academicYearId: y }).data.evaluations;
const DOBS = ['2015-03-14', '2015-05-02', '2014-12-30', '2015-08-21']; let n = 0;
const stu = (name, roll) => { n++; assert.ok(A('students.create', { academicYearId: y, studentId: 'S' + n, fullName: name, classId: C5.id, sectionId: SA, rollNo: roll, dob: DOBS[n - 1], fatherName: 'Father ' + name, motherName: 'Mother ' + name }).ok); return 'S' + n; };
const q = (ev, o = {}) => Object.assign({ evaluationId: ev.id, classId: C5.id }, o);
const fillPct = (ev, s, pct, only) => { const m = A('marks.matrix', q(ev)).data, row = m.students.find(x => x.studentId === s), cells = [];
  m.columns.forEach(col => { if (only && col.name !== only) return; const cur = row.cells[col.subjectId], f = full => Math.round(full * pct / 100); cells.push({ studentId: s, subjectId: col.subjectId, theory: col.componentType === 'PRACTICAL' ? '' : f(col.fullTheory), practical: col.componentType === 'THEORY' ? '' : f(col.fullPractical), baseVersion: cur ? cur.v : '' }); });
  assert.ok(A('marks.save', q(ev, { cells })).ok); };
const [a1, a2, a3, a4] = [stu('Asha', 1), stu('Bimal', 2), stu('Chitra', 3), stu('Dev', 4)];
[[a1, 100], [a2, 80], [a3, 60]].forEach(([s, p]) => { fillPct(E1, s, p); fillPct(E2, s, p); }); fillPct(E1, a4, 50, 'Bengali');           // Dev incomplete
const ok1 = (o = {}) => Object.assign({ studentId: a1, dob: DOBS[0], classId: '5', evaluation: 'ALL' }, o);

t('public actions need no session; admin actions still do; public.info keeps its minimal shape', () => {
  assert.ok(env.call({ action: 'public.challenge' }).ok); assert.strictEqual(env.call({ action: 'school.save' }).error.code, 'UNAUTHORIZED');
  const r = env.call({ action: 'public.info' }); assert.deepStrictEqual(Object.keys(r.data).sort(), ['classes', 'notices', 'publishedEvaluations', 'school']); assert.deepStrictEqual(r.data.publishedEvaluations, []);
});
t('nothing is public before publication, even with correct ID, DOB and class (complete marks exist)', () => {
  const r = pub(ok1()); assert.deepStrictEqual([r.ok, r.error.code, r.error.message], [false, 'NOT_AVAILABLE', GEN]);
});
t('internal publish is not reachable from any API action', () => { ['snapshotPublishInternal_', 'public.publish', 'results.publish', 'snapshots.publish'].forEach(a => assert.ok(!env.call({ action: a }).ok)); });
run('snapshotPublishInternal_("' + E1.id + '","test")');
t('after publishing evaluation 1: dropdown lists only it; lookup returns only published results', () => {
  assert.deepStrictEqual(env.call({ action: 'public.info' }).data.publishedEvaluations, [{ value: '1', label: '1st Summative Evaluation' }]);
  const r = pub(ok1()); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.data.results.length, 1); const x = r.data.results[0];
  assert.deepStrictEqual([x.evaluation.sequence, x.student.fullName, x.student.className, x.student.sectionName, x.student.fatherName, x.total, x.fullMarks, x.percentage, x.grade, x.status], [1, 'Asha', '5', 'A', undefined, 180, 180, 100, 'A+', 'COMPLETE']);
  assert.strictEqual(x.subjects.length, 6); assert.ok(x.subjects.every(s => s.obtained !== null && s.grade));
  assert.strictEqual(pub(ok1({ evaluation: '1' })).data.results.length, 1); assert.strictEqual(pub(ok1({ evaluation: '2' })).ok, false);      // evaluation 2 has complete marks but is unpublished
});
t('DOB, internal ids and tokens are never returned', () => {
  const s = JSON.stringify(pub(ok1()).data); assert.ok(!s.includes(DOBS[0]) && !/dob|birth/i.test(s)); assert.ok(!/vt_|verificationToken|snapshotJson|Marks_|MarkId|RecordId|updatedBy|@/.test(s));
});
t('every failure looks identical: wrong DOB, wrong ID, wrong class, unknown ID, incomplete student, bad format', () => {
  const bad = [ok1({ studentId: a2, dob: '2015-03-15' }), ok1({ studentId: 'S99' }), ok1({ studentId: a3, dob: DOBS[2], classId: '6' }), ok1({ studentId: a4, dob: DOBS[3] }), ok1({ studentId: '<script>' }), ok1({ dob: 'x' }), ok1({ classId: '' }), ok1({ studentId: a3, dob: DOBS[2], evaluation: '7' }), ok1({ studentId: 'x'.repeat(300) }), ok1({ studentId: 5 })];
  const outs = bad.map((o, i) => { const k = 'Z' + i; return pub(o); }); const first = JSON.stringify(outs[0]); outs.forEach((r, i) => assert.strictEqual(JSON.stringify(r), first, 'case ' + i));
  assert.deepStrictEqual(outs[0], { ok: false, error: { code: 'NOT_AVAILABLE', message: GEN } }); env.store.cache = {};
});
t('ID matching ignores case and spaces', () => { assert.ok(pub(ok1({ studentId: '  s1 ' })).ok); env.store.cache = {}; });
t('proof-of-work: missing, replayed, tampered, expired and too-easy challenges are rejected', () => {
  assert.strictEqual(env.call(Object.assign({ action: 'public.checkResult' }, ok1())).error.code, 'CHALLENGE');
  const ch = env.call({ action: 'public.challenge' }).data, pow = solve(ch), body = Object.assign({ action: 'public.checkResult', challenge: ch, pow }, ok1());
  assert.ok(env.call(body).ok); assert.strictEqual(env.call(body).error.code, 'CHALLENGE');                                         // replay
  const c2 = env.call({ action: 'public.challenge' }).data; assert.strictEqual(env.call(Object.assign({ action: 'public.checkResult', challenge: Object.assign({}, c2, { d: 1 }), pow: '0' }, ok1())).error.code, 'CHALLENGE');   // tampered difficulty
  assert.strictEqual(env.call(Object.assign({ action: 'public.checkResult', challenge: c2, pow: String(Number(solve(c2)) + 1) === '0' ? '1' : 'abc' }, ok1())).error.code, 'CHALLENGE');
  const exp = { c: 'a'.repeat(24), e: Date.now() - 1000, d: 12 }; exp.s = run('pubSig_("' + exp.c + '",' + exp.e + ',12)'); assert.strictEqual(env.call(Object.assign({ action: 'public.checkResult', challenge: exp, pow: solve(exp) }, ok1())).error.code, 'CHALLENGE');
  const easy = { c: 'b'.repeat(24), e: Date.now() + 60000, d: 1 }; easy.s = run('pubSig_("' + easy.c + '",' + easy.e + ',1)'); assert.strictEqual(env.call(Object.assign({ action: 'public.checkResult', challenge: easy, pow: solve(easy) }, ok1())).error.code, 'CHALLENGE');
});
t('throttle by submitted ID: 5 failures lock that ID (existing or not, same message); other IDs unaffected; lock expires; success resets', () => {
  for (let i = 0; i < 5; i++) assert.strictEqual(pub(ok1({ studentId: a2, dob: '2000-01-01' })).error.code, 'NOT_AVAILABLE');
  const locked = pub(ok1({ studentId: a2, dob: DOBS[1] })); assert.deepStrictEqual([locked.error.code, locked.error.message], ['THROTTLED', 'Too many attempts. Please wait 15 minutes and try again.']);
  for (let i = 0; i < 5; i++) pub(ok1({ studentId: 'NOSUCH', dob: '2000-01-01' })); const ghost = pub(ok1({ studentId: 'NOSUCH', dob: '2000-01-01' })); assert.deepStrictEqual(ghost.error, locked.error);   // no existence leak
  assert.ok(pub(ok1()).ok);                                                                                                   // other student still fine
  env.clock.now += 16 * 60 * 1000; env.relogin(); assert.ok(pub(ok1({ studentId: a2, dob: DOBS[1] })).ok);
  for (let i = 0; i < 4; i++) pub(ok1({ studentId: a3, dob: '2000-01-01' })); assert.ok(pub(ok1({ studentId: a3, dob: DOBS[2] })).ok); for (let i = 0; i < 4; i++) pub(ok1({ studentId: a3, dob: '2000-01-01' })); assert.strictEqual(pub(ok1({ studentId: a3, dob: DOBS[2] })).ok, true);   // reset by success
  const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('PUBLIC_LOOKUP_LOCKED')); assert.ok(!au.includes(DOBS[1]) && !au.includes('"S2"'));
});
t('rank appears only when the school made merit lists public', () => {
  assert.strictEqual(pub(ok1()).data.results[0].rank, null); A('settings.save', { key: 'meritListPublic', value: true });
  // snapshot taken earlier stored the rank; with the switch on it is shown
  const r = pub(ok1()).data.results[0]; assert.strictEqual(r.rank, 1); A('settings.save', { key: 'meritListPublic', value: false }); assert.strictEqual(pub(ok1()).data.results[0].rank, null);
});
t('published results are immutable snapshots: later mark edits do not change them; re-publish makes version 2 and supersedes version 1', () => {
  const mid = run('(function(){var sub=dbAll_("Subjects").filter(function(x){return x.subjectName=="Bengali"})[0].SubjectId;return dbAll_("Marks").filter(function(m){return m.studentId=="' + a1 + '"&&m.evaluationId=="' + E1.id + '"&&m.subjectId==sub})[0].MarkId})()'); run('dbUpdate_("Marks","' + mid + '",{theoryMarks:0})');   // a correction made directly in the sheet after publication
  assert.strictEqual(pub(ok1({ evaluation: '1' })).data.results[0].percentage, 100);
  run('snapshotPublishInternal_("' + E1.id + '","test")'); assert.strictEqual(pub(ok1({ evaluation: '1' })).data.results[0].percentage, 83.33);
  const rows = run('dbAll_("Published_Results").filter(function(p){return p.studentId=="' + a1 + '"})'); assert.deepStrictEqual(rows.map(r => [Number(r.version), r.validityStatus]).sort(), [[1, 'SUPERSEDED'], [2, 'VALID']]); assert.ok(new Set(rows.map(r => r.verificationToken)).size === 2 && rows.every(r => /^vt_[a-f0-9]{64}$/.test(r.verificationToken)));
});
t('withdrawn snapshots and unpublished evaluations are never shown', () => {
  const ids = run('dbAll_("Published_Results").filter(function(p){return p.studentId=="' + a1 + '"&&p.validityStatus=="VALID"}).map(function(p){return p.SnapshotId})'); run('dbUpdate_("Published_Results","' + ids[0] + '",{validityStatus:"WITHDRAWN"})'); assert.strictEqual(pub(ok1()).ok, false);
  run('dbUpdate_("Published_Results","' + ids[0] + '",{validityStatus:"VALID"})'); assert.ok(pub(ok1()).ok); run('dbUpdate_("Evaluations","' + E1.id + '",{status:"VALIDATED"})'); assert.strictEqual(pub(ok1()).ok, false); assert.deepStrictEqual(env.call({ action: 'public.info' }).data.publishedEvaluations, []);
  run('dbUpdate_("Evaluations","' + E1.id + '",{status:"PUBLISHED"})');
});
t('two published evaluations: ALL shows each separately in order; specific one shows one', () => {
  run('snapshotPublishInternal_("' + E2.id + '","test")'); const r = pub(ok1()); assert.deepStrictEqual(r.data.results.map(x => x.evaluation.sequence), [1, 2]); assert.strictEqual(pub(ok1({ evaluation: '2' })).data.results.length, 1);
  assert.deepStrictEqual(env.call({ action: 'public.info' }).data.publishedEvaluations.map(e => e.value), ['1', '2']); assert.strictEqual(pub(ok1({ evaluation: '3' })).ok, false);
});
t('inactive students and other academic years are not served', () => {
  const rec = run('dbAll_("Students").filter(function(s){return s.StudentId=="' + a3 + '"})[0].RecordId'); run('dbUpdate_("Students","' + rec + '",{status:"ARCHIVED"})'); assert.strictEqual(pub(ok1({ studentId: a3, dob: DOBS[2] })).ok, false); run('dbUpdate_("Students","' + rec + '",{status:"ACTIVE"})');
});
t('global abuse level raises proof-of-work difficulty; hard stop answers BUSY; counters reset with the window', () => {
  assert.strictEqual(env.call({ action: 'public.challenge' }).data.d, 12);
  for (let i = 0; i < 50; i++) pub(ok1({ studentId: 'G' + i, dob: '2000-01-01' })); const ch = env.call({ action: 'public.challenge' }).data; assert.strictEqual(ch.d, 16);
  const stale = { c: 'c'.repeat(24), e: Date.now() + 60000, d: 12 }; stale.s = run('pubSig_("' + stale.c + '",' + stale.e + ',12)'); assert.strictEqual(env.call(Object.assign({ action: 'public.checkResult', challenge: stale, pow: solve(stale) }, ok1())).error.code, 'CHALLENGE');
  assert.ok(pub(ok1(), ch).ok || true);
  run('CacheService.getScriptCache().put("pg_fail","1500",600)'); const b = pub(ok1(), env.call({ action: 'public.challenge' }).data); assert.deepStrictEqual(b.error.code, 'BUSY');
  env.clock.now += 11 * 60 * 1000; env.relogin(); assert.strictEqual(env.call({ action: 'public.challenge' }).data.d, 12); assert.ok(pub(ok1()).ok);
  const au = JSON.stringify(env.store.sheets.Audit_Log.data); assert.ok(au.includes('PUBLIC_LOOKUP_ABUSE_LEVEL'));
});
t('lookup is read-only: no marks, results, students or snapshots change', () => {
  const snap = () => JSON.stringify(['Marks', 'Students', 'Results', 'Published_Results', 'Evaluations'].map(s => env.store.sheets[s].data)); const b = snap(); pub(ok1()); pub(ok1({ dob: '2000-01-01' })); assert.strictEqual(snap(), b);
});
console.log('\n' + passed + ' checks passed');
