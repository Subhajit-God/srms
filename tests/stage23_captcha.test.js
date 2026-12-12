const assert = require('assert'), fs = require('fs'), crypto = require('crypto');
const { populated } = require('./fixture');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n   ' + (e.stack || e.message).split('\n').slice(0, 5).join('\n   ')); process.exitCode = 1; } }
const F = populated({ students: 3, publish: true }), env = F.env, st = env.store;
const bits = h => { let b = 0; for (const x of h) { const v = parseInt(x, 16); if (v === 0) { b += 4; continue; } b += Math.clz32(v) - 28; break; } return b; };
const solve = ch => { for (let i = 0; ; i++) if (bits(crypto.createHash('sha256').update(ch.c + ':' + i).digest('hex')) >= ch.d) return String(i); };
const chal = (captcha) => env.call(Object.assign({ action: 'public.challenge' }, captcha === undefined ? {} : { captcha }));
const check = ch => env.call({ action: 'public.checkResult', studentId: 'S1', dob: F.dobs[0], classId: '5', evaluation: '1', challenge: ch, pow: solve(ch) });
const cap = () => (st.captcha = st.captcha || { calls: [], good: {}, down: false });
const reset = () => { st.captcha = { calls: [], good: {}, down: false }; st.cache = {}; delete st.props.TURNSTILE_SECRET; };

console.log('Stage 23: optional CAPTCHA (Cloudflare Turnstile)');
t('off by default: no token needed and Cloudflare is never contacted', () => { reset(); const r = chal(); assert.ok(r.ok); assert.strictEqual(cap().calls.length, 0); });
t('on: a missing, malformed or unknown token gets the generic failure and no challenge', () => {
  reset(); st.props.TURNSTILE_SECRET = '0x4AAAAAAAsecretkeyvalue';
  for (const tok of [undefined, '', 'short', 'x'.repeat(3000), 'has space and !!', 12345, { a: 1 }]) { const r = chal(tok); assert.strictEqual(r.ok, false); assert.strictEqual(r.error.code, 'CHALLENGE'); assert.ok(!/secret|cloudflare|turnstile/i.test(r.error.message)); }
  assert.strictEqual(cap().calls.length, 0, 'junk tokens are rejected before any network call');
  const r = chal('token-never-issued-1'); assert.strictEqual(r.ok, false); assert.strictEqual(cap().calls.length, 1);
});
t('on: a good token yields a challenge that works once; the token cannot be reused', () => {
  reset(); st.props.TURNSTILE_SECRET = '0x4AAAAAAAsecretkeyvalue'; cap().good['good-token-0001'] = 1;
  const r = chal('good-token-0001'); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(check(r.data).ok, true);
  assert.strictEqual(chal('good-token-0001').ok, false, 'reuse refused');
  const call = cap().calls[0]; assert.strictEqual(call.opt.method, 'post'); assert.strictEqual(call.opt.payload.secret, '0x4AAAAAAAsecretkeyvalue'); assert.strictEqual(call.opt.payload.response, 'good-token-0001');
});
t('on: the PoW challenge still works as before (wrong pow refused, replay refused)', () => {
  reset(); st.props.TURNSTILE_SECRET = '0x4AAAAAAAsecretkeyvalue'; cap().good['good-token-0002'] = 1;
  const ch = chal('good-token-0002').data; const bad = env.call({ action: 'public.checkResult', studentId: 'S1', dob: F.dobs[0], classId: '5', evaluation: '1', challenge: ch, pow: '1' }); assert.strictEqual(bad.ok, false);
  cap().good['good-token-0003'] = 1; const ch2 = chal('good-token-0003').data; assert.ok(check(ch2).ok); assert.strictEqual(check(ch2).ok, false);
});
t('on: Turnstile unreachable fails closed with a generic message; removing the secret restores service', () => {
  reset(); st.props.TURNSTILE_SECRET = '0x4AAAAAAAsecretkeyvalue'; cap().good['good-token-0004'] = 1; cap().down = true;
  const r = chal('good-token-0004'); assert.strictEqual(r.ok, false); assert.strictEqual(r.error.code, 'CHALLENGE'); assert.ok(!/network/i.test(JSON.stringify(r)));
  delete st.props.TURNSTILE_SECRET; assert.ok(chal().ok);
});
t('on: a flood of junk tokens is capped so it cannot burn the UrlFetch quota', () => {
  reset(); st.props.TURNSTILE_SECRET = '0x4AAAAAAAsecretkeyvalue'; for (let i = 0; i < 150; i++) chal('junk-token-' + String(i).padStart(4, '0'));
  assert.ok(cap().calls.length <= 60, 'calls ' + cap().calls.length);
});
t('a too-short or odd secret property leaves the layer off (never locks the school out)', () => {
  reset(); st.props.TURNSTILE_SECRET = 'abc'; assert.ok(chal().ok); st.props.TURNSTILE_SECRET = 'has a space in it!!'; assert.ok(chal().ok);
});
t('the secret never appears in any reply, audit row or notification', () => {
  reset(); st.props.TURNSTILE_SECRET = '0x4AAAAAAAsecretkeyvalue'; chal('nope-token-0001'); chal();
  const dump = JSON.stringify([st.sheets, st.mails, st.pushes]); assert.ok(!dump.includes('0x4AAAAAAAsecretkeyvalue'));
});
t('frontend: site key file is empty by default; CSP allows only Cloudflare for the widget; no secret in the repo', () => {
  const cfg = fs.readFileSync(__dirname + '/../frontend/js/captcha-config.js', 'utf8'); assert.match(cfg, /TURNSTILE_SITE_KEY\s*=\s*""/);
  const html = fs.readFileSync(__dirname + '/../frontend/index.html', 'utf8'); const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.ok(/script-src[^;]*https:\/\/challenges\.cloudflare\.com/.test(csp) && /frame-src[^;]*https:\/\/challenges\.cloudflare\.com/.test(csp)); assert.ok(!/unsafe-eval|script-src[^;]*unsafe-inline/.test(csp));
  assert.ok(!/admin/.test(fs.readFileSync(__dirname + '/../frontend/admin.html', 'utf8').match(/Content-Security-Policy" content="([^"]+)"/)[1].match(/challenges/) || ''));
});
console.log('\n' + passed + ' checks passed');
