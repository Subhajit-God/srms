// Download encryption helpers from frontend/js/backup.js, run in Node's WebCrypto (same API as browsers).
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(__dirname + '/../frontend/js/backup.js', 'utf8');
const block = src.slice(src.indexOf('const b2s'), src.indexOf('const when'));
const ctx = vm.createContext({ crypto: require('crypto').webcrypto, TextEncoder, atob, btoa, Uint8Array, JSON });
vm.runInContext(block + ';this.api={encryptB64,decryptB64,isEncrypted};', ctx);
(async () => {
  const { encryptB64, decryptB64, isEncrypted } = ctx.api; let n = 0;
  const plain = Buffer.from('{"format":"SRMS_BACKUP","secret":"Rina Das 2014-03-05"}').toString('base64');
  const enc = await encryptB64(plain, 'correct horse'); assert.ok(isEncrypted(enc)); assert.ok(!isEncrypted(plain)); n++;
  assert.ok(!Buffer.from(enc, 'base64').toString().includes('Rina')); n++;
  assert.strictEqual(await decryptB64(enc, 'correct horse'), plain); n++;
  await assert.rejects(decryptB64(enc, 'wrong passphrase')); n++;
  const w = JSON.parse(Buffer.from(enc, 'base64')); w.data = Buffer.from(w.data, 'base64').map((b, i) => i === 3 ? b ^ 1 : b).toString('base64');
  await assert.rejects(decryptB64(Buffer.from(JSON.stringify(w)).toString('base64'), 'correct horse')); n++;
  assert.notStrictEqual(await encryptB64(plain, 'correct horse'), enc); n++;
  console.log(n + ' checks passed');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
