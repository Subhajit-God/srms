/**
 * Qr.gs — small QR Code encoder (byte mode, error-correction level M, versions 1-10, up to 213 bytes). No external library.
 * qrEncode_(text) -> { size, modules: [[bool]] } ; throws if the text is too long.
 */
var QR_VER = [ null,
  { n: 1, ecc: 10, g: [[1, 16]], cap: 14, al: [] }, { n: 2, ecc: 16, g: [[1, 28]], cap: 26, al: [6, 18] }, { n: 3, ecc: 26, g: [[1, 44]], cap: 42, al: [6, 22] },
  { n: 4, ecc: 18, g: [[2, 32]], cap: 62, al: [6, 26] }, { n: 5, ecc: 24, g: [[2, 43]], cap: 84, al: [6, 30] }, { n: 6, ecc: 16, g: [[4, 27]], cap: 106, al: [6, 34] },
  { n: 7, ecc: 18, g: [[4, 31]], cap: 122, al: [6, 22, 38] }, { n: 8, ecc: 22, g: [[2, 38], [2, 39]], cap: 152, al: [6, 24, 42] }, { n: 9, ecc: 22, g: [[3, 36], [2, 37]], cap: 180, al: [6, 26, 46] },
  { n: 10, ecc: 26, g: [[4, 43], [1, 44]], cap: 213, al: [6, 28, 50] }];
var QR_EXP = null, QR_LOG = null;
function qrGfInit_() { if (QR_EXP) return; QR_EXP = []; QR_LOG = []; var x = 1; for (var i = 0; i < 255; i++) { QR_EXP[i] = x; QR_LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11D; } for (i = 255; i < 512; i++) QR_EXP[i] = QR_EXP[i - 255]; }
function qrMul_(a, b) { return a && b ? QR_EXP[QR_LOG[a] + QR_LOG[b]] : 0; }
function qrRs_(data, nEcc) {
  qrGfInit_(); var gen = [1], i, j;
  for (i = 0; i < nEcc; i++) { var next = []; for (j = 0; j <= gen.length; j++) next[j] = (j < gen.length ? gen[j] : 0) ^ (j > 0 ? qrMul_(gen[j - 1], QR_EXP[i]) : 0); gen = next; }
  var res = []; for (i = 0; i < nEcc; i++) res[i] = 0;
  data.forEach(function (b) { var f = b ^ res[0]; res.shift(); res.push(0); for (var k = 0; k < nEcc; k++) res[k] ^= qrMul_(gen[k + 1], f); });
  return res;
}
function qrBch_(v, poly, bitsHigh) { var d = v << (bitsHigh); var pl = 0; for (var t = poly; t > 0; t >>= 1) pl++; for (var i = 31; i >= pl - 1; i--) if ((d >> i) & 1) d ^= poly << (i - (pl - 1)); return d; }
function qrUtf8_(s) { var out = []; var e = unescape(encodeURIComponent(String(s))); for (var i = 0; i < e.length; i++) out.push(e.charCodeAt(i)); return out; }

function qrEncode_(text) {
  var bytes = qrUtf8_(text), V = null, v;
  for (v = 1; v <= 10; v++) if (bytes.length <= QR_VER[v].cap) { V = QR_VER[v]; break; }
  if (!V) throw new Error('QR text too long');
  var dataCw = 0; V.g.forEach(function (g) { dataCw += g[0] * g[1]; });
  var bits = []; var put = function (val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(bytes.length, V.n <= 9 ? 8 : 16); bytes.forEach(function (b) { put(b, 8); });
  var cap = dataCw * 8; for (var t = 0; t < 4 && bits.length < cap; t++) bits.push(0); while (bits.length % 8) bits.push(0);
  var cw = []; for (var i = 0; i < bits.length; i += 8) { var b = 0; for (var k = 0; k < 8; k++) b = (b << 1) | bits[i + k]; cw.push(b); }
  for (var pad = 0xEC; cw.length < dataCw; pad ^= 0xEC ^ 0x11) cw.push(pad);
  // split into blocks, compute ECC, interleave
  var blocks = [], pos = 0; V.g.forEach(function (g) { for (var n = 0; n < g[0]; n++) { var d = cw.slice(pos, pos + g[1]); pos += g[1]; blocks.push({ d: d, e: qrRs_(d, V.ecc) }); } });
  var inter = [], maxD = 0; blocks.forEach(function (bl) { maxD = Math.max(maxD, bl.d.length); });
  for (i = 0; i < maxD; i++) blocks.forEach(function (bl) { if (i < bl.d.length) inter.push(bl.d[i]); });
  for (i = 0; i < V.ecc; i++) blocks.forEach(function (bl) { inter.push(bl.e[i]); });
  var dbits = []; inter.forEach(function (c) { for (var k = 7; k >= 0; k--) dbits.push((c >> k) & 1); });
  var size = 17 + 4 * V.n, mod = [], fn = []; for (i = 0; i < size; i++) { mod.push([]); fn.push([]); for (var j = 0; j < size; j++) { mod[i].push(false); fn[i].push(false); } }
  var setF = function (x, y, dark) { if (x < 0 || y < 0 || x >= size || y >= size) return; mod[y][x] = dark; fn[y][x] = true; };
  var finder = function (cx, cy) { for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) { var d = Math.max(Math.abs(dx), Math.abs(dy)); setF(cx + dx, cy + dy, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  for (i = 8; i < size - 8; i++) { setF(i, 6, i % 2 === 0); setF(6, i, i % 2 === 0); }
  V.al.forEach(function (ax) { V.al.forEach(function (ay) { if ((ax === 6 && ay === 6) || (ax === 6 && ay === V.al[V.al.length - 1]) || (ay === 6 && ax === V.al[V.al.length - 1])) return;
    for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) setF(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }); });
  // reserve format areas (set later) and dark module
  for (i = 0; i < 9; i++) { fn[8][i] = true; fn[i][8] = true; } for (i = 0; i < 8; i++) { fn[8][size - 1 - i] = true; fn[size - 1 - i][8] = true; }
  setF(8, size - 8, true);
  if (V.n >= 7) { var vi = (V.n << 12) | qrBch_(V.n, 0x1F25, 12); for (i = 0; i < 18; i++) { var bit = ((vi >> i) & 1) === 1, a = size - 11 + (i % 3), bb = Math.floor(i / 3); setF(a, bb, bit); setF(bb, a, bit); } }
  // place data
  var bi = 0; for (var right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (var vert = 0; vert < size; vert++) for (var j2 = 0; j2 < 2; j2++) { var x = right - j2, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert; if (!fn[y][x] && bi < dbits.length) { mod[y][x] = dbits[bi] === 1; bi++; } } }
  var best = null, bestPen = 1e9;
  for (var m = 0; m < 8; m++) {
    var mm = mod.map(function (r) { return r.slice(); });
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (!fn[y][x]) { var inv; switch (m) { case 0: inv = (x + y) % 2 === 0; break; case 1: inv = y % 2 === 0; break; case 2: inv = x % 3 === 0; break; case 3: inv = (x + y) % 3 === 0; break;
      case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break; case 5: inv = (x * y) % 2 + (x * y) % 3 === 0; break; case 6: inv = ((x * y) % 2 + (x * y) % 3) % 2 === 0; break; default: inv = ((x + y) % 2 + (x * y) % 3) % 2 === 0; } if (inv) mm[y][x] = !mm[y][x]; }
    qrFormat_(mm, size, m);
    var pen = qrPenalty_(mm, size); if (pen < bestPen) { bestPen = pen; best = mm; }
  }
  return { size: size, modules: best };
}
function qrFormat_(mm, size, mask) {
  var data = (0 << 3) | mask, bitsF = ((data << 10) | qrBch_(data, 0x537, 10)) ^ 0x5412, i, g = function (k) { return ((bitsF >> k) & 1) === 1; };
  for (i = 0; i <= 5; i++) mm[i][8] = g(i); mm[7][8] = g(6); mm[8][8] = g(7); mm[8][7] = g(8); for (i = 9; i < 15; i++) mm[8][14 - i] = g(i);
  for (i = 0; i < 8; i++) mm[8][size - 1 - i] = g(i); for (i = 8; i < 15; i++) mm[size - 15 + i][8] = g(i); mm[size - 8][8] = true;
}
function qrPenalty_(mm, size) {
  var p = 0, x, y, run, dark = 0;
  for (y = 0; y < size; y++) { run = 1; for (x = 1; x <= size; x++) { if (x < size && mm[y][x] === mm[y][x - 1]) run++; else { if (run >= 5) p += run - 2; run = 1; } } }
  for (x = 0; x < size; x++) { run = 1; for (y = 1; y <= size; y++) { if (y < size && mm[y][x] === mm[y - 1][x]) run++; else { if (run >= 5) p += run - 2; run = 1; } } }
  for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) { var c = mm[y][x]; if (c === mm[y][x + 1] && c === mm[y + 1][x] && c === mm[y + 1][x + 1]) p += 3; }
  var pat1 = [true, false, true, true, true, false, true, false, false, false, false], pat2 = pat1.slice().reverse();
  var match = function (get, n, pt) { for (var i = 0; i < n; i++) if (get(i) !== pt[i]) return false; return true; };
  for (y = 0; y < size; y++) for (x = 0; x <= size - 11; x++) { if (match(function (i) { return mm[y][x + i]; }, 11, pat1) || match(function (i) { return mm[y][x + i]; }, 11, pat2)) p += 40; }
  for (x = 0; x < size; x++) for (y = 0; y <= size - 11; y++) { if (match(function (i) { return mm[y + i][x]; }, 11, pat1) || match(function (i) { return mm[y + i][x]; }, 11, pat2)) p += 40; }
  for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (mm[y][x]) dark++;
  var k = Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)); return p + k * 10;
}
