// Renders QR codes produced by Qr.gs to PNGs so OpenCV can decode them (run by qr_check.py).
const vm = require('vm'), fs = require('fs'), path = require('path');
const ctx = { unescape, encodeURIComponent, Math, Error }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'backend', 'Qr.gs'), 'utf8'), ctx);
const out = []; const rnd = n => Array.from({ length: n }, (_, i) => String.fromCharCode(33 + ((i * 7 + n * 13) % 90))).join('');
[1, 10, 14, 15, 26, 27, 42, 43, 62, 63, 84, 85, 100, 106, 107, 122, 123, 152, 153, 180, 181, 213].forEach(n => out.push(rnd(n)));
out.push('https://example.github.io/srms/verify.html?t=vt_' + 'a1b2c3d4'.repeat(8)); out.push('Bengali বাংলা ✓');
const r = out.map(t => { const q = ctx.qrEncode_(t); return { t, size: q.size, rows: q.modules.map(row => row.map(b => b ? 1 : 0).join('')) }; });
let threw = false; try { ctx.qrEncode_('x'.repeat(214)); } catch (e) { threw = true; }
fs.writeFileSync(process.argv[2], JSON.stringify({ items: r, tooLongThrows: threw }));
