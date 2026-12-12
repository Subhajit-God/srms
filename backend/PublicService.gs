/**
 * PublicService.gs — stage 18: public result lookup. No accounts. Student ID + date of birth is a lookup check, not strong authentication.
 * Principles: only VALID snapshots of PUBLISHED evaluations; every failure looks the same; nothing reveals whether a Student ID exists;
 * DOB is never returned; throttling is keyed on the submitted Student ID (existing or not) and globally, because Apps Script cannot see client IPs;
 * a small proof-of-work challenge (no third-party service) raises the cost of automated guessing and gets harder while failures are high.
 */
var PUB_GENERIC = 'Details could not be verified or the result is unavailable.';
var PUB_MAX_FAILS = 5, PUB_LOCK_SECONDS = 900, PUB_WINDOW_SECONDS = 600, PUB_GLOBAL_STOP = 1500;

function pubCache_() { return CacheService.getScriptCache(); }
function pubCount_(k) { return Number(pubCache_().get(k) || 0); }
function pubBump_(k, ttl) { var n = pubCount_(k) + 1; pubCache_().put(k, String(n), ttl); return n; }
function pubKey_() { var p = props_(), k = p.getProperty('PUBLIC_HMAC_KEY'); if (!k) { k = randomToken_(); p.setProperty('PUBLIC_HMAC_KEY', k); } return k; }
function pubDifficulty_() { var f = pubCount_('pg_fail'); return f >= 200 ? 20 : f >= 50 ? 16 : 12; }
function pubSig_(c, e, d) { return bytesToHex_(Utilities.computeHmacSha256Signature(c + '|' + e + '|' + d, pubKey_())); }
function pubZeroBits_(hex) { var bits = 0; for (var i = 0; i < hex.length; i++) { var v = parseInt(hex.charAt(i), 16); if (v === 0) { bits += 4; continue; } bits += Math.clz32(v) - 28; break; } return bits; }

function publicChallenge_(p) {
  if (captchaEnabled_() && !captchaVerify_(p && p.captcha)) { return fail_('CHALLENGE', 'Please complete the verification and try again.'); }
  var c = randomToken_().substring(0, 24), e = Date.now() + 5 * 60 * 1000, d = pubDifficulty_();
  return ok_({ c: c, e: e, d: d, s: pubSig_(c, e, d) });
}
/** Returns true when the proof-of-work is valid, fresh, signed by us, hard enough and unused. */
function pubChallengeOk_(ch, pow) {
  if (!ch || typeof ch !== 'object' || typeof pow !== 'string' && typeof pow !== 'number') return false;
  var c = String(ch.c || ''), e = Number(ch.e), d = Number(ch.d), s = String(ch.s || ''); pow = String(pow);
  if (!/^[a-zA-Z0-9]{24}$/.test(c) || !isFinite(e) || !isFinite(d) || !/^[a-f0-9]{64}$/.test(s) || !/^\d{1,12}$/.test(pow)) return false;
  var now = Date.now(); if (e < now || e - now > 6 * 60 * 1000) return false;
  if (!constEq_(pubSig_(c, e, d), s)) return false;
  if (d < pubDifficulty_()) return false;
  if (pubZeroBits_(sha256Hex_(c + ':' + pow)) < d) return false;
  if (pubCache_().get('pn_' + c)) return false; pubCache_().put('pn_' + c, '1', 600);
  return true;
}

function publicInfo_() {
  var p = getProfile_(), y = getActiveYear_(), classes = [], evs = [];
  if (y) {
    classes = dbAll_('Classes').filter(function (c) { return c.academicYearId === y.AcademicYearId && c.status === STATUS.ACTIVE; }).sort(function (a, b) { return a.sortOrder - b.sortOrder; }).map(function (c) { return { value: c.className, label: 'Class ' + c.className }; });
    evs = dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId && e.status === EVAL_STATUS.PUBLISHED; }).sort(function (a, b) { return a.sequence - b.sequence; }).map(function (e) { return { value: String(e.sequence), label: e.evaluationName }; });
  }
  return ok_({
    school: p ? { name: p.schoolName, address: p.address, district: p.district, state: p.state, pinCode: p.pinCode, phone: p.phone, email: p.email, website: p.website, logo: assetDataUrl_(p.logoFileId) } : null,
    classes: classes, publishedEvaluations: evs, notices: publicNotices_()
  });
}

/** Public view of a snapshot: only what is needed to show and verify a result. Parent names are removed unless the school enabled "publicShowParents". */
function pubStudent_(st, showParents) {
  var o = { studentId: st.studentId, fullName: st.fullName, className: st.className, sectionName: st.sectionName, rollNo: st.rollNo };
  if (showParents) { o.fatherName = st.fatherName || ''; o.motherName = st.motherName || ''; }
  return o;
}
function pubLookupRows_(sid, dob, className, evalWanted) {
  var y = getActiveYear_(); if (!y) return null;
  var st = dbAll_('Students').filter(function (s) { return s.academicYearId === y.AcademicYearId && s.status === STATUS.ACTIVE && lc_(s.StudentId) === lc_(sid); })[0];
  if (!st || String(st.dob) !== dob) return null;
  var cls = dbFind_('Classes', st.classId); if (!cls || cls.className !== className) return null;
  var pubEvs = {}; dbAll_('Evaluations').forEach(function (e) { if (e.academicYearId === y.AcademicYearId && e.status === EVAL_STATUS.PUBLISHED && (evalWanted === 'ALL' || String(e.sequence) === evalWanted)) pubEvs[e.EvaluationId] = e; });
  var best = {};
  dbAll_('Published_Results').forEach(function (p) { if (pubEvs[p.evaluationId] && lc_(p.studentId) === lc_(st.StudentId) && p.validityStatus === SNAP_VALID && (!best[p.evaluationId] || Number(p.version) > Number(best[p.evaluationId].version))) best[p.evaluationId] = p; });
  var rows = Object.keys(best).map(function (k) { return best[k]; });
  return rows.length ? rows : null;
}
function pubLookup_(sid, dob, className, evalWanted) {
  var rows = pubLookupRows_(sid, dob, className, evalWanted); if (!rows) return null;
  var rankPublic = settingGet_('meritListPublic', false) === true, out = [];
  rows.forEach(function (r) {
    var snap; try { snap = JSON.parse(r.snapshotJson); } catch (e) { return; }
    out.push({ evaluation: snap.evaluation, academicYear: snap.academicYear, student: pubStudent_(snap.student || {}, settingGet_('publicShowParents', false) === true), subjects: snap.subjects, total: snap.total, fullMarks: snap.fullMarks, percentage: snap.percentage, grade: snap.grade, status: snap.status, failReasons: snap.failReasons || [],
      rank: rankPublic ? snap.rank : null, rankIsTie: rankPublic ? snap.rankIsTie : false, remarks: snap.remarks || [], publishedAt: r.publishedAt });
  });
  out.sort(function (a, b) { return a.evaluation.sequence - b.evaluation.sequence; });
  return out.length ? out : null;
}

/** Shared by checkResult and resultPdf: challenge, throttling, strict input checks, generic failure. Returns { rows } or { fail }. */
function pubAuthorise_(b) {
  b = b || {};
  if (!pubChallengeOk_(b.challenge, b.pow)) return { fail: fail_('CHALLENGE', 'Please refresh the page and try again.') };
  if (pubCount_('pg_fail') >= PUB_GLOBAL_STOP) return { fail: fail_('BUSY', 'Result checking is temporarily busy. Please try again later.') };
  var sid = typeof b.studentId === 'string' ? b.studentId.trim() : '', idKey = /^[A-Za-z0-9._\/-]{1,40}$/.test(sid) ? 'pf_' + sha256Hex_(lc_(sid)).substring(0, 20) : 'pf_invalid';
  if (pubCount_(idKey) >= PUB_MAX_FAILS) return { fail: fail_('THROTTLED', 'Too many attempts. Please wait 15 minutes and try again.') };
  var dob = typeof b.dob === 'string' ? b.dob.trim() : '', cls = typeof b.classId === 'string' ? b.classId.trim() : '', ev = typeof b.evaluation === 'string' ? b.evaluation.trim() : 'ALL', rows = null;
  var shapeOk = idKey !== 'pf_invalid' && /^\d{4}-\d{2}-\d{2}$/.test(dob) && cls.length > 0 && cls.length <= 20 && /^(ALL|[1-9])$/.test(ev);
  if (shapeOk) rows = pubLookupRows_(sid, dob, cls, ev);
  if (!rows) {
    var n = pubBump_(idKey, PUB_LOCK_SECONDS), g = pubBump_('pg_fail', PUB_WINDOW_SECONDS);
    if (n === PUB_MAX_FAILS) audit_('public', 'PUBLIC_LOOKUP_LOCKED', 'Public', idKey, { reason: 'repeated failures' });
    if (g === 50 || g === 200 || g === PUB_GLOBAL_STOP) audit_('public', 'PUBLIC_LOOKUP_ABUSE_LEVEL', 'Public', 'global', { failuresInWindow: g });
    return { fail: fail_('NOT_AVAILABLE', PUB_GENERIC) };
  }
  pubCache_().remove(idKey); return { rows: rows };
}
function publicCheckResult_(b) {
  var a = pubAuthorise_(b); if (a.fail) return a.fail;
  var rankPublic = settingGet_('meritListPublic', false) === true, out = [];
  a.rows.forEach(function (r) { var snap; try { snap = JSON.parse(r.snapshotJson); } catch (e) { return; }
    out.push({ evaluation: snap.evaluation, academicYear: snap.academicYear, student: pubStudent_(snap.student || {}, settingGet_('publicShowParents', false) === true), subjects: snap.subjects, total: snap.total, fullMarks: snap.fullMarks, percentage: snap.percentage, grade: snap.grade, status: snap.status, failReasons: snap.failReasons || [],
      rank: rankPublic ? snap.rank : null, rankIsTie: rankPublic ? snap.rankIsTie : false, remarks: snap.remarks || [], publishedAt: r.publishedAt }); });
  out.sort(function (a2, b2) { return a2.evaluation.sequence - b2.evaluation.sequence; });
  return ok_({ results: out });
}
function publicResultPdf_(b) {
  var a = pubAuthorise_(b); if (a.fail) return a.fail;
  var showP = settingGet_('publicShowParents', false) === true, items = rpdfApplyRank_(rpdfSnaps_(a.rows)).map(function (it) { it.snap.student = pubStudent_(it.snap.student || {}, showP); return it; }).sort(function (x, y) { return x.snap.evaluation.sequence - y.snap.evaluation.sequence; }), out = resultPdfBuild_(items, { title: 'Result' });
  return ok_({ fileName: 'Result_' + String(items[0].snap.student.studentId).replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', base64: Utilities.base64Encode(out.bytes), pages: out.pages });
}

/** QR verification: minimum authenticity information, no student details. */
function publicVerify_(b) {
  var t = b && typeof b.token === 'string' ? b.token.trim() : '', unknown = fail_('NOT_RECOGNISED', 'This verification code is not recognised.');
  if (!/^vt_[a-f0-9]{64}$/.test(t)) return unknown;
  var row = dbAll_('Published_Results').filter(function (r) { return constEq_(r.verificationToken, t); })[0]; if (!row) return unknown;
  var e = dbFind_('Evaluations', row.evaluationId), p = getProfile_(), snap = {}; try { snap = JSON.parse(row.snapshotJson); } catch (er) { snap = {}; }
  var status = row.validityStatus === SNAP_VALID && e && e.status === EVAL_STATUS.PUBLISHED ? 'VALID' : row.validityStatus === SNAP_SUPERSEDED ? 'SUPERSEDED' : 'WITHDRAWN';
  return ok_({ status: status, school: p ? p.schoolName : '', evaluation: e ? e.evaluationName : '', academicYear: snap.academicYear || '', publishedOn: String(row.publishedAt).substring(0, 10),
    message: status === 'VALID' ? 'This is a genuine result currently published by the school.' : status === 'SUPERSEDED' ? 'This result has been replaced by a corrected version. Please check the school\'s result website for the current result.' : 'This result has been withdrawn by the school and is not valid.' });
}
