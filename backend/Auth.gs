/**
 * Auth.gs — single-administrator authentication.
 *
 * Flow (two factors the server checks itself; nothing is trusted from the browser):
 *   1. Google sign-in: browser sends a Google ID token; server verifies it with Google (aud, exp, email_verified)
 *      -> returns a short-lived "stage-1" token bound to that verified email.
 *   2. Second page: password + the reusable secret key (Script Property ADMIN_SECRET_KEY)
 *      -> returns an expiring session token (stored server-side as a hash in CacheService).
 *   First-admin registration requires stage-1 + secret key, is serialised with LockService,
 *   and closes permanently once an admin row exists.
 *   Forgot password: stage-1 + secret key -> one-time reset link emailed to the admin's Google email.
 *
 * Honest limits: CacheService sessions can be evicted early (user just signs in again); password hashing
 * is iterated HMAC-SHA256 with salt + server pepper (Apps Script has no native bcrypt/argon2).
 */

/* ---------- crypto helpers ---------- */
function bytesToHex_(bytes) {
  return bytes.map(function (b) { return ((b & 0xff) + 0x100).toString(16).substring(1); }).join('');
}
function sha256Hex_(s) {
  return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}
function randomToken_() { return (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

function constEq_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function hashPassword_(password, saltHex, iter) {
  var pepper = props_().getProperty(PROP.HMAC_PEPPER);
  var cur = Utilities.computeHmacSha256Signature(saltHex + ':' + password, pepper);
  for (var i = 1; i < iter; i++) cur = Utilities.computeHmacSha256Signature(cur, pepper);
  return bytesToHex_(cur);
}
function makePasswordRecord_(password) {
  var salt = sha256Hex_(randomToken_()).substring(0, 32);
  return 'v1$' + AUTH.PBKDF_ITER + '$' + salt + '$' + hashPassword_(password, salt, AUTH.PBKDF_ITER);
}
function verifyPasswordRecord_(password, record) {
  var parts = String(record || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  return constEq_(hashPassword_(password, parts[2], parseInt(parts[1], 10)), parts[3]);
}
/** True when a stored hash uses an older version or fewer iterations than the current settings; it is then upgraded on the next successful login. */
function passwordNeedsRehash_(record) {
  var parts = String(record || '').split('$');
  return parts.length !== 4 || parts[0] !== 'v1' || parseInt(parts[1], 10) < AUTH.PBKDF_ITER;
}
function passwordPolicyError_(pw) {
  pw = String(pw || '');
  if (pw.length < AUTH.MIN_PASSWORD_LEN) return 'Password must be at least ' + AUTH.MIN_PASSWORD_LEN + ' characters.';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password needs upper-case, lower-case and a digit.';
  return null;
}

/* ---------- cache-backed token store (only hashes are stored) ---------- */
function tokPut_(kind, token, obj, ttl) {
  CacheService.getScriptCache().put(kind + ':' + sha256Hex_(token), JSON.stringify(obj), ttl);
}
function tokGet_(kind, token) {
  if (!token || typeof token !== 'string' || token.length < 32) return null;
  var v = CacheService.getScriptCache().get(kind + ':' + sha256Hex_(token));
  return v ? JSON.parse(v) : null;
}
function tokDel_(kind, token) { CacheService.getScriptCache().remove(kind + ':' + sha256Hex_(token || '')); }

/* ---------- throttling for auth attempts ---------- */
function failKey_(email) { return 'fail:' + sha256Hex_(String(email).toLowerCase()); }
function isLockedOut_(email) {
  var n = parseInt(CacheService.getScriptCache().get(failKey_(email)) || '0', 10);
  return n >= AUTH.MAX_FAILS;
}
function recordFail_(email) {
  var c = CacheService.getScriptCache(), k = failKey_(email);
  var n = parseInt(c.get(k) || '0', 10) + 1;
  c.put(k, String(n), AUTH.LOCKOUT_SEC);
  return n;
}
function clearFails_(email) { CacheService.getScriptCache().remove(failKey_(email)); }

/** Each Google sign-in step (stage-1 token) allows only AUTH.MAX_STAGE1_TRIES password/key attempts; then it is destroyed and Google sign-in must be repeated. */
function stage1TryLimitHit_(token) {
  var c = CacheService.getScriptCache(), k = 's1n:' + sha256Hex_(token), n = parseInt(c.get(k) || '0', 10) + 1;
  c.put(k, String(n), AUTH.STAGE1_TTL_SEC);
  if (n > AUTH.MAX_STAGE1_TRIES) { tokDel_('s1', token); return true; }
  return false;
}
/** Failures across the whole system in the lock-out window: raises an audit alert at set levels (single admin, so no global lock that an outsider could trigger). */
function authGlobalFail_(email) {
  var c = CacheService.getScriptCache(), k = 'authg:' + Math.floor(Date.now() / (AUTH.LOCKOUT_SEC * 1000)), n = parseInt(c.get(k) || '0', 10) + 1;
  c.put(k, String(n), AUTH.LOCKOUT_SEC * 2);
  if (n === 20 || n === 100) audit_('system', 'AUTH_ATTACK_LEVEL', 'Admin', '', { failuresInWindow: n });
  return n;
}

/* ---------- admin record ---------- */
function getAdmin_() {
  var rows = dbAll_('Admin_Config');
  for (var i = 0; i < rows.length; i++) if (rows[i].status === 'ACTIVE') return rows[i];
  return null;
}

/* ---------- Step 1: Google identity ---------- */
/** Verifies a Google ID token through Google's tokeninfo endpoint. Successful checks are cached by SHA-256 digest of the token (never the token itself)
 *  until the token's own expiry, at most AUTH.IDTOKEN_CACHE_SEC; a hit still re-checks expiry and that the configured client ID is unchanged. */
function verifyGoogleIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4096 || !/^[A-Za-z0-9._\-]+$/.test(idToken)) return null;
  var clientId = props_().getProperty(PROP.GOOGLE_CLIENT_ID);
  if (!clientId) return null;
  var cache = CacheService.getScriptCache(), ck = 'gid:' + sha256Hex_(idToken), hit = cache.get(ck);
  if (hit) { try { var h = JSON.parse(hit); if (h.aud === clientId && h.exp > Date.now() && h.email) return h.email; } catch (e0) { /* fall through to a fresh check */ } cache.remove(ck); }
  var minute = 'gidf:' + Math.floor(Date.now() / 60000), bad = parseInt(cache.get(minute) || '0', 10);
  if (bad >= AUTH.MAX_BAD_TOKENS_PER_MIN) return null;                      // flood of junk tokens: stop calling Google (protects the daily UrlFetch quota); recovers next minute
  var bump = function () { cache.put(minute, String(bad + 1), 120); };
  try {
    var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) { bump(); return null; }
    var t = JSON.parse(res.getContentText());
    var okIss = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com', expMs = parseInt(t.exp, 10) * 1000;
    if (!okIss || t.aud !== clientId || String(t.email_verified) !== 'true' || !t.email || !isFinite(expMs) || expMs < Date.now()) { bump(); return null; }
    var email = String(t.email).toLowerCase();
    cache.put(ck, JSON.stringify({ email: email, aud: clientId, exp: expMs }), Math.max(1, Math.min(AUTH.IDTOKEN_CACHE_SEC, Math.floor((expMs - Date.now()) / 1000))));
    return email;
  } catch (e) { bump(); return null; }
}

function authGoogleLogin_(p) {
  var email = verifyGoogleIdToken_(p.idToken);
  if (!email) return fail_('AUTH_FAILED', 'Google sign-in could not be verified.');
  var admin = getAdmin_();
  if (admin && admin.email !== email) {
    audit_(email, 'AUTH_GOOGLE_DENIED', 'Admin', '', 'Non-admin Google account attempted sign-in');
    return fail_('AUTH_FAILED', 'This Google account is not authorised.');
  }
  var stage1 = randomToken_();
  tokPut_('s1', stage1, { email: email }, AUTH.STAGE1_TTL_SEC);
  return ok_({ stage1Token: stage1, state: admin ? 'NEEDS_PASSWORD' : 'NEEDS_REGISTRATION', email: email });
}

/* ---------- Step 2a: first-admin registration ---------- */
function secretKeyOk_(key) {
  var real = props_().getProperty(PROP.SECRET_KEY);
  return !!real && typeof key === 'string' && constEq_(key, real);
}

function authRegister_(p) {
  var s1 = tokGet_('s1', p.stage1Token);
  if (!s1) return fail_('AUTH_FAILED', 'Session expired. Sign in with Google again.');
  var pwErr = passwordPolicyError_(p.password);
  if (pwErr) return fail_('VALIDATION', pwErr);
  if (isLockedOut_(s1.email)) return fail_('LOCKED', 'Too many attempts. Try again later.');
  if (stage1TryLimitHit_(p.stage1Token)) return fail_('AUTH_FAILED', 'Session expired. Sign in with Google again.');
  if (!secretKeyOk_(p.secretKey)) {
    recordFail_(s1.email); authGlobalFail_(s1.email);
    audit_(s1.email, 'AUTH_REGISTER_BAD_KEY', 'Admin', '', '');
    return fail_('AUTH_FAILED', 'Registration could not be completed.');
  }
  return withLock_(function () {
    if (getAdmin_()) return fail_('AUTH_FAILED', 'Registration is closed.');   // race-safe re-check inside lock
    var rec = dbInsert_('Admin_Config', {
      email: s1.email, passwordHash: makePasswordRecord_(p.password), status: 'ACTIVE',
      createdAt: nowIso_(), updatedAt: nowIso_()
    }, 'adm');
    audit_(s1.email, 'ADMIN_REGISTERED', 'Admin', rec.AdminUserId, '');
    tokDel_('s1', p.stage1Token);
    return ok_({ registered: true });
  });
}

/* ---------- Step 2b: login ---------- */
function authLogin_(p) {
  var s1 = tokGet_('s1', p.stage1Token);
  if (!s1) return fail_('AUTH_FAILED', 'Session expired. Sign in with Google again.');
  if (isLockedOut_(s1.email)) return fail_('LOCKED', 'Too many attempts. Try again later.');
  if (stage1TryLimitHit_(p.stage1Token)) return fail_('AUTH_FAILED', 'Session expired. Sign in with Google again.');
  var admin = getAdmin_();
  // Evaluate both factors unconditionally so timing does not reveal which one failed.
  var pwGood = !!admin && verifyPasswordRecord_(String(p.password || ''), admin.passwordHash);
  var keyGood = secretKeyOk_(p.secretKey);
  var good = !!admin && admin.email === s1.email && pwGood && keyGood;
  if (!good) {
    var n = recordFail_(s1.email); authGlobalFail_(s1.email);
    audit_(s1.email, 'AUTH_LOGIN_FAILED', 'Admin', '', 'attempt ' + n);
    return fail_('AUTH_FAILED', 'Password or secret key is incorrect.');
  }
  clearFails_(s1.email);
  tokDel_('s1', p.stage1Token);
  if (passwordNeedsRehash_(admin.passwordHash)) { try { dbUpdate_('Admin_Config', admin.AdminUserId, { passwordHash: makePasswordRecord_(String(p.password)), updatedAt: nowIso_() }); } catch (e) { /* login still succeeds; upgrade retried next time */ } }
  var session = randomToken_();
  tokPut_('ses', session, { email: admin.email, adminId: admin.AdminUserId, createdAt: Date.now(), epoch: sessionEpoch_() }, AUTH.SESSION_TTL_SEC);
  tokPut_('idl', session, { t: 1 }, AUTH.IDLE_SEC);
  audit_(admin.email, 'AUTH_LOGIN', 'Admin', admin.AdminUserId, '');
  return ok_({ sessionToken: session, expiresInSec: AUTH.SESSION_TTL_SEC });
}

/* ---------- forgot password ---------- */
function authForgotStart_(p) {
  var s1 = tokGet_('s1', p.stage1Token);
  if (!s1) return fail_('AUTH_FAILED', 'Session expired. Sign in with Google again.');
  if (isLockedOut_(s1.email)) return fail_('LOCKED', 'Too many attempts. Try again later.');
  var admin = getAdmin_();
  if (!secretKeyOk_(p.secretKey) || !admin || admin.email !== s1.email) {
    recordFail_(s1.email);
    audit_(s1.email, 'AUTH_RESET_DENIED', 'Admin', '', '');
    return fail_('AUTH_FAILED', 'Reset could not be started.');
  }
  var frontend = props_().getProperty(PROP.FRONTEND_URL);
  if (!frontend) return fail_('CONFIG', 'Server is not fully configured (FRONTEND_URL).');
  var token = randomToken_();
  tokPut_('rst', token, { email: admin.email }, AUTH.RESET_TTL_SEC);
  var link = frontend.replace(/\/$/, '') + '/admin.html#reset=' + token;
  MailApp.sendEmail({
    to: admin.email, subject: 'SRMS password reset',
    body: 'A password reset was requested for the School Result Management System.\n\n' +
          'Open this link within 30 minutes (single use):\n' + link + '\n\n' +
          'If you did not request this, ignore this email and consider rotating ADMIN_SECRET_KEY.'
  });
  audit_(admin.email, 'AUTH_RESET_REQUESTED', 'Admin', admin.AdminUserId, '');
  return ok_({ emailed: true });
}

function authResetPassword_(p) {
  var s1 = tokGet_('s1', p.stage1Token);
  var rst = tokGet_('rst', p.resetToken);
  if (!s1 || !rst || s1.email !== rst.email) return fail_('AUTH_FAILED', 'Reset link is invalid or expired.');
  var pwErr = passwordPolicyError_(p.newPassword);
  if (pwErr) return fail_('VALIDATION', pwErr);
  return withLock_(function () {
    var admin = getAdmin_();
    if (!admin || admin.email !== rst.email) return fail_('AUTH_FAILED', 'Reset link is invalid or expired.');
    dbUpdate_('Admin_Config', admin.AdminUserId, { passwordHash: makePasswordRecord_(p.newPassword), updatedAt: nowIso_() });
    sessionEpochBump_();                   // a password reset signs out every existing session
    tokDel_('rst', p.resetToken);          // single use
    tokDel_('s1', p.stage1Token);
    audit_(admin.email, 'AUTH_PASSWORD_RESET', 'Admin', admin.AdminUserId, '');
    return ok_({ reset: true });
  });
}

/* ---------- sessions ---------- */
/** Bumping the epoch (password reset, "sign out everywhere") invalidates every existing session at once, even though sessions live only in the cache. */
function sessionEpoch_() { return props_().getProperty('SESSION_EPOCH') || '0'; }
function sessionEpochBump_() { props_().setProperty('SESSION_EPOCH', String(parseInt(sessionEpoch_(), 10) + 1)); }
/** Call at the top of EVERY privileged function. Returns session object or throws. */
function requireAdmin_(sessionToken) {
  var s = tokGet_('ses', sessionToken);
  if (!s) throw new Error('UNAUTHORIZED');
  if (String(s.epoch || '0') !== sessionEpoch_()) { tokDel_('ses', sessionToken); tokDel_('idl', sessionToken); tokDel_('rea', sessionToken); throw new Error('UNAUTHORIZED'); }
  if (!tokGet_('idl', sessionToken)) { tokDel_('ses', sessionToken); tokDel_('rea', sessionToken); throw new Error('UNAUTHORIZED'); }   // idle too long
  var admin = getAdmin_();
  if (!admin || admin.email !== s.email) { tokDel_('ses', sessionToken); throw new Error('UNAUTHORIZED'); }
  tokPut_('idl', sessionToken, { t: 1 }, AUTH.IDLE_SEC);   // sliding idle window
  return s;
}

/** Destructive actions call this too: password re-entered recently. */
function requireRecentReauth_(sessionToken) {
  var s = requireAdmin_(sessionToken);
  if (!tokGet_('rea', sessionToken)) throw new Error('REAUTH_REQUIRED');
  return s;
}

function authReauth_(p, session) {
  var admin = getAdmin_();
  if (isLockedOut_(session.email)) return fail_('LOCKED', 'Too many attempts. Try again later.');
  if (!verifyPasswordRecord_(String(p.password || ''), admin.passwordHash)) {
    recordFail_(session.email); authGlobalFail_(session.email);
    audit_(session.email, 'AUTH_REAUTH_FAILED', 'Admin', '', '');
    return fail_('AUTH_FAILED', 'Password is incorrect.');
  }
  tokPut_('rea', p.sessionToken, { t: Date.now() }, AUTH.REAUTH_TTL_SEC);
  return ok_({ reauthUntilSec: AUTH.REAUTH_TTL_SEC });
}

function authLogout_(p, session) {
  tokDel_('ses', p.sessionToken);
  tokDel_('idl', p.sessionToken);
  tokDel_('rea', p.sessionToken);
  audit_(session.email, 'AUTH_LOGOUT', 'Admin', session.adminId, '');
  return ok_({ loggedOut: true });
}

/** Signs out every session of the administrator, including this one. */
function authLogoutAll_(p, session) {
  sessionEpochBump_(); tokDel_('ses', p.sessionToken); tokDel_('idl', p.sessionToken); tokDel_('rea', p.sessionToken);
  audit_(session.email, 'AUTH_LOGOUT_ALL', 'Admin', session.adminId, '');
  return ok_({ loggedOut: true });
}

function authStatus_() {
  return ok_({ adminConfigured: !!getAdmin_() });
}
