/**
 * CaptchaService.gs — optional Cloudflare Turnstile check (free) in front of the public result check.
 * OFF until the Script Property TURNSTILE_SECRET is set. The secret lives only in Script Properties (never in the sheet, backups or frontend);
 * the matching public site key goes in frontend/js/captcha-config.js. A token is verified once, when a challenge is issued, so one
 * verification pays for exactly one signed proof-of-work challenge (which in turn pays for exactly one result check or PDF).
 * If Turnstile cannot be reached the check FAILS CLOSED: remove TURNSTILE_SECRET to switch the layer off in an emergency.
 */
var CAPTCHA_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

function captchaSecret_() { try { var s = PropertiesService.getScriptProperties().getProperty('TURNSTILE_SECRET'); return s && /^[\x21-\x7e]{8,200}$/.test(s) ? s : ''; } catch (e) { return ''; } }
function captchaEnabled_() { return !!captchaSecret_(); }

/** Returns true when the token is valid. Never throws, never logs the token or the secret. */
function captchaVerify_(token) {
  var secret = captchaSecret_(); if (!secret) return true;
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048 || !/^[A-Za-z0-9._\-]+$/.test(token)) return false;
  var key = 'ct_' + sha256Hex_(token).substring(0, 32), cache = pubCache_();
  if (cache.get(key)) return false;                                    // a token can only be used once, even if Cloudflare would accept it twice
  if (pubBump_('cv_' + Math.floor(Date.now() / 60000), 120) > 60) return false;      // protects the daily UrlFetch quota from floods of junk tokens
  try {
    var res = UrlFetchApp.fetch(CAPTCHA_VERIFY_URL, { method: 'post', payload: { secret: secret, response: token }, muteHttpExceptions: true, followRedirects: false });
    if (res.getResponseCode() !== 200) return false;
    var body = JSON.parse(res.getContentText());
    if (!body || body.success !== true) return false;
    cache.put(key, '1', 600); return true;
  } catch (e) { return false; }
}
