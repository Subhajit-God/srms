// Minimal in-memory mock of the Apps Script services used by the backend, for local Node tests.
const crypto = require('crypto');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const zlib = require('zlib');
function crc32(buf) { return zlib.crc32(buf) >>> 0; }
function zipStore(entries) {   // entries: [{name, data:Buffer}] -> Buffer (stored, no compression)
  const locals = [], central = []; let off = 0;
  entries.forEach(e => {
    const nm = Buffer.from(e.name, 'utf8'), crc = crc32(e.data), h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(e.data.length, 18); h.writeUInt32LE(e.data.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt32LE(crc, 16); c.writeUInt32LE(e.data.length, 20); c.writeUInt32LE(e.data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    locals.push(h, nm, e.data); central.push(c, nm); off += 30 + nm.length + e.data.length;
  });
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
function zipRead(buf) {         // -> [{name, data:Buffer}] ; handles stored + deflate
  let eocd = buf.length - 22; while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip');
  const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16); const out = [];
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central dir');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8'), lnl = buf.readUInt16LE(lho + 26), lxl = buf.readUInt16LE(lho + 28), ds = lho + 30 + lnl + lxl;
    const raw = buf.slice(ds, ds + csize); out.push({ name, data: method === 8 ? zlib.inflateRawSync(raw) : raw }); p += 46 + nlen + xlen + clen;
  }
  return out;
}
function mkBlob(data, mime, name) {
  const bytes = Array.isArray(data) ? data : signed(Buffer.from(String(data), 'utf8'));
  return { bytes, mime, name, getBytes: () => bytes, getName: () => name, getContentType: () => mime, getDataAsString: () => Buffer.from(bytes.map(b => b & 0xff)).toString('utf8') };
}
function signed(buf) { return Array.from(buf).map(b => (b > 127 ? b - 256 : b)); }
function toBuf(v) { return Array.isArray(v) ? Buffer.from(v.map(b => b & 0xff)) : Buffer.from(String(v), 'utf8'); }

function makeEnv(opts = {}) {
  const store = { calls: { read: 0, write: 0 }, triggers: [], files: {}, fileSeq: 0, props: {}, cache: {}, sheets: {}, mails: [], tokenInfo: opts.tokenInfo || {} };
  const clock = { now: Date.now() };

  class Range {
    constructor(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    getValues() {
      store.calls.read++;
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) row.push((this.sh.data[this.r - 1 + i] || [])[this.c - 1 + j] ?? '');
        out.push(row);
      }
      return out;
    }
    failCheck() { const f = store.failWrites; if (f && f.sheet === this.sh.name && f.after-- <= 0) { if (f.once) store.failWrites = null; throw new Error('Service invoked too many times (simulated)'); } }
    clearContent() { store.calls.write++; this.failCheck(); for (let i = 0; i < this.nr; i++) { const row = this.sh.data[this.r - 1 + i]; if (row) for (let j = 0; j < this.nc; j++) row[this.c - 1 + j] = ''; } return this; }
    setValues(v) {
      store.calls.write++;
      this.failCheck();
      for (let i = 0; i < v.length; i++) {
        const rr = this.r - 1 + i;
        this.sh.data[rr] = this.sh.data[rr] || [];
        for (let j = 0; j < v[i].length; j++) {
          let x = v[i][j];
          if (typeof x === 'string' && /^'[=+\-@]/.test(x)) { x = x.slice(1); this.sh.literal.push(x); }   // Sheets consumes the text-marker apostrophe
          else if (typeof x === 'string' && /^[=+\-@]/.test(x)) this.sh.formulas.push(x);              // would have been evaluated as a formula
          this.sh.data[rr][this.c - 1 + j] = x;
        }
      }
      return this;
    }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.data = []; this.formulas = []; this.literal = []; }
    getMaxRows() { return 1000; }
    deleteRow(n) { this.data.splice(n - 1, 1); }
    getLastRow() { let n = 0; this.data.forEach((r, i) => { if (r && r.some(x => x !== '' && x !== undefined)) n = i + 1; }); return n; }
    getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r ? r.length : 0), 0); }
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
    setFrozenRows() {}
  }
  const ss = {
    getId: () => 'SS1', getUrl: () => 'https://sheets/SS1',
    getSheetByName: n => store.sheets[n] || null,
    insertSheet: n => (store.sheets[n] = new Sheet(n)),
    getSheets: () => Object.values(store.sheets),
    deleteSheet: s => delete store.sheets[s.name]
  };

  const sandbox = {
    console,
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, s) => signed(crypto.createHash('sha256').update(toBuf(s)).digest()),
      base64Decode: s => { if (!/^[A-Za-z0-9+/=]*$/.test(s)) throw new Error('bad b64'); return signed(Buffer.from(s, 'base64')); },
      base64EncodeWebSafe: b => Buffer.from(toBuf(b)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      computeRsaSha256Signature: (v, k) => { if (!/BEGIN PRIVATE KEY/.test(k)) throw new Error('bad key'); return signed(Buffer.from('SIG:' + v.length)); },
      base64Encode: b => Buffer.from(toBuf(b)).toString('base64'),
      newBlob: (data, mime, name) => mkBlob(data, mime, name),
      zip: (blobs, name) => mkBlob(signed(zipStore(blobs.map(b => ({ name: b.getName(), data: Buffer.from(b.getBytes().map(x => x & 0xff)) })))), 'application/zip', name),
      unzip: blob => zipRead(Buffer.from(blob.getBytes().map(x => x & 0xff))).map(e => mkBlob(signed(e.data), 'application/xml', e.name)),
      gzip: (blob, name) => mkBlob(signed(require('zlib').gzipSync(Buffer.from(blob.getBytes().map(x => x & 0xff)))), 'application/x-gzip', name || blob.getName()),
      ungzip: blob => mkBlob(signed(require('zlib').gunzipSync(Buffer.from(blob.getBytes().map(x => x & 0xff)))), 'application/octet-stream', blob.getName()),
      formatDate: d => d.toISOString().slice(0, 10),
      computeHmacSha256Signature: (v, k) => signed(crypto.createHmac('sha256', toBuf(k)).update(toBuf(v)).digest())
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => store.props[k] ?? null, setProperty: (k, v) => { store.props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({
      get: k => { const e = store.cache[k]; return e && e.exp > clock.now ? e.v : null; },
      put: (k, v, ttl) => { store.cache[k] = { v, exp: clock.now + ttl * 1000 }; },
      remove: k => { delete store.cache[k]; } }) },
    ScriptApp: { getProjectTriggers: () => store.triggers.slice(), deleteTrigger: t => { store.triggers = store.triggers.filter(x => x !== t); },
      newTrigger: fn => { const t = { getHandlerFunction: () => fn }; const b = { timeBased: () => b, everyDays: () => b, atHour: () => b, create: () => { store.triggers.push(t); return t; } }; return b; } },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    SpreadsheetApp: { create: () => ss, openById: () => ss },
    DriveApp: { Access: { PRIVATE: 1 }, Permission: { NONE: 1 },
      createFolder: n => ({ getId: () => 'F_' + n, setSharing: (a, b) => { (store.sharing = store.sharing || {})[n] = [a, b]; } }),
      getFolderById: id => ({ createFile: blob => { const id2 = 'FILE_' + (++store.fileSeq); store.files[id2] = { blob: { mime: blob.mime, bytes: blob.bytes }, trashed: false }; return { getId: () => id2 }; } }),
      getFileById: id => { const f = store.files[id]; if (!f || f.trashed) throw new Error('not found');
        return { getBlob: () => ({ getContentType: () => f.blob.mime, getBytes: () => f.blob.bytes }), setTrashed: () => { f.trashed = true; } }; } },
    UrlFetchApp: { fetch: (url, opt) => {
      if (url === 'https://oauth2.googleapis.com/token') { store.fcmAuth = (store.fcmAuth || 0) + 1; const bad = store.fcmAuthFail; return { getResponseCode: () => bad ? 401 : 200, getContentText: () => JSON.stringify(bad ? { error: 'invalid_grant' } : { access_token: 'AT_' + store.fcmAuth }) }; }
      if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') { const c = (store.captcha = store.captcha || { calls: [], good: {}, down: false }); c.calls.push({ url, opt }); if (c.down) throw new Error('network'); const tok = opt.payload.response, okTok = c.good[tok] && !c.used?.[tok]; if (okTok) (c.used = c.used || {})[tok] = 1;
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(okTok ? { success: true } : { success: false, 'error-codes': ['invalid-input-response'] }) }; }
      if (url.indexOf('fcm.googleapis.com') >= 0) { const body = JSON.parse(opt.payload), tok = body.message.token; (store.pushes = store.pushes || []).push({ url, headers: opt.headers, message: body.message });
        const code = (store.fcmCodes && store.fcmCodes[tok]) || 200; return { getResponseCode: () => code, getContentText: () => code === 404 ? '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}' : '{}' }; }
      const t = decodeURIComponent(url.split('id_token=')[1]);
      const info = store.tokenInfo[t];
      return { getResponseCode: () => (info ? 200 : 400), getContentText: () => JSON.stringify(info || {}) };
    } },
    MailApp: { sendEmail: (m, subj, body) => { if (store.mailFail) throw new Error('mail down'); const rcpt = x => String(x || '').split(',').filter(Boolean).length; const o = typeof m === 'string' ? { to: m, subject: subj, body } : m; const n = rcpt(o.to) + rcpt(o.bcc) + rcpt(o.cc); store.mailQuota = (store.mailQuota === undefined ? 100 : store.mailQuota); if (n > store.mailQuota) throw new Error('quota'); store.mailQuota -= n; store.mails.push(o); }, getRemainingDailyQuota: () => (store.mailQuota === undefined ? 100 : store.mailQuota) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ text: s, setMimeType() { return this; } }) }
  };
  vm.createContext(sandbox);
  const dir = path.join(__dirname, '..', 'backend');
  fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort().forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sandbox, { filename: f }));
  const call = (body) => JSON.parse(vm.runInContext('doPost', sandbox)({ postData: { contents: JSON.stringify(body) } }).text);
  return { sandbox, store, clock, call, run: code => vm.runInContext(code, sandbox) };
}
module.exports = { makeEnv };

// Convenience: a fully set-up environment with a registered admin and a live session.
function loggedInEnv() {
  const CLIENT = 'client-123.apps.googleusercontent.com', KEY = 'K-secret-key-0123456789-abcdef', PW = 'Str0ngPassword';
  const tok = { iss: 'https://accounts.google.com', aud: CLIENT, email: 'admin@school.org', email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600) };
  const env = makeEnv({ tokenInfo: { 'tok-admin': tok } });
  env.run('setupDatabase()');
  Object.assign(env.store.props, { GOOGLE_CLIENT_ID: CLIENT, ADMIN_SECRET_KEY: KEY, FRONTEND_URL: 'https://x.app' });
  const s1 = () => env.call({ action: 'auth.googleLogin', idToken: 'tok-admin' }).data.stage1Token;
  env.call({ action: 'auth.register', stage1Token: s1(), password: PW, secretKey: KEY });
  env.session = env.call({ action: 'auth.login', stage1Token: s1(), password: PW, secretKey: KEY }).data.sessionToken;
  env.admin = (action, p) => env.call(Object.assign({ action, sessionToken: env.session }, p || {}));
  env.reauth = () => env.admin('auth.reauth', { password: PW });
  env.relogin = () => { env.session = env.call({ action: 'auth.login', stage1Token: s1(), password: PW, secretKey: KEY }).data.sessionToken; return env.session; };
  return env;
}
module.exports.loggedInEnv = loggedInEnv;
