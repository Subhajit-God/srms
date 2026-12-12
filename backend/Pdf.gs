/**
 * Pdf.gs — minimal, dependency-free PDF 1.4 writer (standard Helvetica fonts, lines, text, JPEG/PNG logo).
 * Latin text uses the standard Helvetica fonts. Bengali (U+0980-09FF) is shaped by BengaliShaper.gs and drawn with an embedded
 * FreeSerif subset (BengaliFont.gs). Any other script is replaced by "?" and counted in doc.lost.
 */
var PDF_W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
var PDF_W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
var PDF_CP1252 = { 8217: 146, 8216: 145, 8211: 150, 8212: 151, 8220: 147, 8221: 148, 8226: 149, 8364: 128, 8230: 133 };

function pdfCode_(ch) {
  var c = ch.charCodeAt(0);
  if (c >= 32 && c <= 126) return c;
  if (c >= 160 && c <= 255) return c;
  if (PDF_CP1252[c]) return PDF_CP1252[c];
  return c === 9 || c === 10 ? 32 : 63;                    // '?'
}
var PDF_BN_SCALE = 1.15;          // FreeSerif Bengali has a small x-height next to Helvetica
var PDF_BN_CACHE_ = {}, PDF_BN_N_ = 0;
/** Splits text into Latin and Bengali runs: [{ bn, s }]. */
function pdfRuns_(text) {
  var runs = [], cur = null;
  for (var i = 0; i < text.length; i++) {
    var cp = text.charCodeAt(i), isBn = bnIsBn_(cp);
    if (!isBn && cur && cur.bn && /[  ]/.test(text.charAt(i))) {          // a space between two Bengali words stays inside the run
      var j = i; while (j < text.length && text.charAt(j) === ' ') j++;
      if (j < text.length && bnIsBn_(text.charCodeAt(j))) { cur.s += text.substring(i, j); i = j - 1; continue; }
    }
    if (!cur || cur.bn !== isBn) { cur = { bn: isBn, s: '' }; runs.push(cur); }
    cur.s += text.charAt(i);
  }
  return runs;
}
function pdfBnShape_(s) {
  var c = PDF_BN_CACHE_[s]; if (c) return c;
  var D = bnData_(), glyphs = [], word = '';
  var flush = function () { if (word) { bnShape_(word).forEach(function (g) { glyphs.push(g); }); word = ''; } };
  for (var i = 0; i < s.length; i++) {
    if (s.charAt(i) === ' ') { flush(); glyphs.push({ g: D.cmap[32] || 0, adv: D.adv[D.cmap[32]] || 250, dx: 0, dy: 0, text: ' ', mark: false, joiner: false }); } else word += s.charAt(i);
  }
  flush();
  if (PDF_BN_N_ > 3000) { PDF_BN_CACHE_ = {}; PDF_BN_N_ = 0; }
  PDF_BN_CACHE_[s] = glyphs; PDF_BN_N_++; return glyphs;
}
function pdfWidth_(text, size, bold) {
  text = String(text); var t = bold ? PDF_W_BOLD : PDF_W_REG, w = 0, runs = pdfRuns_(text);
  for (var r = 0; r < runs.length; r++) {
    if (runs[r].bn) { w += bnRunWidth_(pdfBnShape_(runs[r].s)) * 1000 * PDF_BN_SCALE / bnData_().upm; continue; }
    var x = runs[r].s;
    for (var i = 0; i < x.length; i++) { var c = pdfCode_(x.charAt(i)); w += (c >= 32 && c <= 126) ? t[c - 32] : 556; }
  }
  return w * size / 1000;
}
/** Escape for a PDF literal string; counts characters that could not be represented. */
function pdfEnc_(text, doc) {
  var out = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i), c = pdfCode_(ch), orig = ch.charCodeAt(0);
    if (c === 63 && orig !== 63 && orig !== 9 && orig !== 10 && doc) doc.lost++;
    if (c === 40 || c === 41 || c === 92) out += '\\' + String.fromCharCode(c);
    else if (c >= 32 && c <= 126) out += String.fromCharCode(c);
    else out += '\\' + ('00' + c.toString(8)).slice(-3);
  }
  return out;
}
function pdfFit_(text, size, bold, maxW) {
  text = String(text); if (pdfWidth_(text, size, bold) <= maxW) return text;
  while (text.length > 1 && pdfWidth_(text + '...', size, bold) > maxW) text = text.substring(0, text.length - 1);
  return text + '...';
}
function pdfWrap_(text, size, maxW) {
  var words = String(text).split(/\s+/), lines = [], cur = '';
  words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (pdfWidth_(t, size, false) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; });
  if (cur) lines.push(cur); return lines;
}

function pdfNew_(width, height) { return { w: width, h: height, pages: [], images: [], lost: 0 }; }
function pdfPage_(doc) { var pg = { ops: [], imgs: {} }; doc.pages.push(pg); return pg; }
function pdfNum_(n) { return (Math.round(n * 100) / 100).toString(); }
/** y is measured from the TOP of the page. */
function pdfText_(doc, pg, x, y, text, size, bold, align, boxW) {
  text = String(text); var w = pdfWidth_(text, size, bold), px = x, runs = pdfRuns_(text), base = doc.h - y;
  if (align === 'center') px = x + (boxW - w) / 2; else if (align === 'right') px = x + boxW - w;
  runs.forEach(function (r) {
    if (!r.bn) {
      pg.ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + pdfNum_(px) + ' ' + pdfNum_(base) + ' Td (' + pdfEnc_(r.s, doc) + ') Tj ET');
      px += pdfWidth_(r.s, size, bold); return;
    }
    var D = bnData_(), sc = size * PDF_BN_SCALE / D.upm, gl = pdfBnShape_(r.s), ops = [], cx = px;
    doc.bn = doc.bn || {};
    gl.forEach(function (g) {
      if (!g.joiner && g.g) {
        ops.push('1 0 0 1 ' + pdfNum_(cx + g.dx * sc) + ' ' + pdfNum_(base + g.dy * sc) + ' Tm <' + ('0000' + g.g.toString(16)).slice(-4) + '> Tj');
        if (!doc.bn[g.g]) doc.bn[g.g] = g.text;
      } else if (!g.joiner) doc.lost++;
      cx += g.adv * sc;
    });
    if (ops.length) {
      var at = ''; for (var qi = 0; qi < r.s.length; qi++) at += ('0000' + r.s.charCodeAt(qi).toString(16)).slice(-4);       // logical text for copy/search/screen readers
      pg.ops.push('/Span << /ActualText <FEFF' + at + '> >> BDC ' + (bold ? 'q 2 Tr ' + pdfNum_(size / 45) + ' w ' : '') + 'BT /F3 ' + pdfNum_(size * PDF_BN_SCALE) + ' Tf ' + ops.join(' ') + ' ET' + (bold ? ' Q' : '') + ' EMC');
    }
    px = cx;
  });
}
function pdfLine_(doc, pg, x1, y1, x2, y2, width) { pg.ops.push(pdfNum_(width || 0.7) + ' w ' + pdfNum_(x1) + ' ' + pdfNum_(doc.h - y1) + ' m ' + pdfNum_(x2) + ' ' + pdfNum_(doc.h - y2) + ' l S'); }
function pdfRect_(doc, pg, x, y, w, h, width) { pg.ops.push(pdfNum_(width || 0.7) + ' w ' + pdfNum_(x) + ' ' + pdfNum_(doc.h - y - h) + ' ' + pdfNum_(w) + ' ' + pdfNum_(h) + ' re S'); }
function pdfImage_(doc, pg, imgIdx, x, y, w, h) { pg.imgs['Im' + imgIdx] = imgIdx; pg.ops.push('q ' + pdfNum_(w) + ' 0 0 ' + pdfNum_(h) + ' ' + pdfNum_(x) + ' ' + pdfNum_(doc.h - y - h) + ' cm /Im' + imgIdx + ' Do Q'); }

/** Parse JPEG/PNG bytes (signed Apps Script bytes) into an embeddable image, or null when unsupported. */
function pdfParseImage_(bytes) {
  var b = function (i) { return bytes[i] & 0xff; };
  if (bytes.length > 4 && b(0) === 0xFF && b(1) === 0xD8) {
    var i = 2;
    while (i + 9 < bytes.length) {
      if (b(i) !== 0xFF) { i++; continue; }
      var m = b(i + 1);
      if (m === 0xC0 || m === 0xC1 || m === 0xC2) {
        var comps = b(i + 9), hgt = b(i + 5) * 256 + b(i + 6), wid = b(i + 7) * 256 + b(i + 8);
        if (comps !== 1 && comps !== 3) return null;
        return { w: wid, h: hgt, filter: '/DCTDecode', cs: comps === 1 ? '/DeviceGray' : '/DeviceRGB', parms: '', data: bytes };
      }
      if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
      i += 2 + b(i + 2) * 256 + b(i + 3);
    }
    return null;
  }
  if (bytes.length > 33 && b(0) === 0x89 && b(1) === 0x50) {
    var p = 8, w = 0, h = 0, depth = 0, ct = -1, inter = 1, idat = [];
    while (p + 8 <= bytes.length) {
      var len = ((b(p) * 256 + b(p + 1)) * 256 + b(p + 2)) * 256 + b(p + 3), type = String.fromCharCode(b(p + 4), b(p + 5), b(p + 6), b(p + 7));
      if (type === 'IHDR') { w = ((b(p + 8) * 256 + b(p + 9)) * 256 + b(p + 10)) * 256 + b(p + 11); h = ((b(p + 12) * 256 + b(p + 13)) * 256 + b(p + 14)) * 256 + b(p + 15); depth = b(p + 16); ct = b(p + 17); inter = b(p + 20); }
      else if (type === 'IDAT') { for (var k = 0; k < len; k++) idat.push(bytes[p + 8 + k]); }
      else if (type === 'IEND') break;
      p += 12 + len;
    }
    if (depth !== 8 || inter !== 0 || (ct !== 0 && ct !== 2) || !idat.length) return null;     // palette / alpha / 16-bit not supported
    var colors = ct === 0 ? 1 : 3;
    return { w: w, h: h, filter: '/FlateDecode', cs: colors === 1 ? '/DeviceGray' : '/DeviceRGB', parms: '/DecodeParms << /Predictor 15 /Colors ' + colors + ' /BitsPerComponent 8 /Columns ' + w + ' >>', data: idat };
  }
  return null;
}
function pdfAddImage_(doc, img) { doc.images.push(img); return doc.images.length - 1; }

/** Serialise to signed bytes. */
function pdfFinish_(doc, title) {
  var out = [], offsets = [];
  var put = function (s) { for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i) & 0xff; out.push(c > 127 ? c - 256 : c); } };
  var putBytes = function (arr) { for (var i = 0; i < arr.length; i++) out.push(arr[i]); };
  var nPages = doc.pages.length, nImg = doc.images.length;
  // object numbers: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then images, then (page, content) pairs
  var imgBase = 6, pageBase = imgBase + nImg, bnBase = pageBase + nPages * 2;
  var begin = function (n) { offsets[n] = out.length; put(n + ' 0 obj\n'); };
  put('%PDF-1.4\n%âãÏÓ\n');
  begin(1); put('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  var kids = []; for (var i = 0; i < nPages; i++) kids.push((pageBase + i * 2) + ' 0 R');
  begin(2); put('<< /Type /Pages /Count ' + nPages + ' /Kids [' + kids.join(' ') + '] >>\nendobj\n');
  begin(3); put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
  begin(4); put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');
  begin(5); put('<< /Title (' + pdfEnc_(title, null) + ') /Creator (School Result Management System) /Producer (SRMS) >>\nendobj\n');
  doc.images.forEach(function (im, k) {
    begin(imgBase + k);
    put('<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace ' + im.cs + ' /BitsPerComponent 8 /Filter ' + im.filter + ' ' + im.parms + ' /Length ' + im.data.length + ' >>\nstream\n');
    putBytes(im.data); put('\nendstream\nendobj\n');
  });
  doc.pages.forEach(function (pg, i) {
    var pn = pageBase + i * 2, cn = pn + 1, content = pg.ops.join('\n');
    var xo = Object.keys(pg.imgs).map(function (k) { return '/' + k + ' ' + (imgBase + pg.imgs[k]) + ' 0 R'; }).join(' ');
    begin(pn); put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + doc.w + ' ' + doc.h + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R' + (doc.bn ? ' /F3 ' + bnBase + ' 0 R' : '') + ' >>' + (xo ? ' /XObject << ' + xo + ' >>' : '') + ' >> /Contents ' + cn + ' 0 R >>\nendobj\n');
    begin(cn); put('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream\nendobj\n');
  });
  var total = pageBase + nPages * 2;
  if (doc.bn) {
    var D = bnData_(), k = 1000 / D.upm, adv = [], maxG = 0, key;
    for (key in D.adv) if (Number(key) > maxG) maxG = Number(key);
    for (var gi = 0; gi <= maxG; gi++) adv.push(Math.round((D.adv[gi] || 0) * k));
    var used = Object.keys(doc.bn).map(Number).sort(function (a, b) { return a - b; }), cm = '';
    for (var u = 0; u < used.length; u += 100) {
      var part = used.slice(u, u + 100).filter(function (g) { return doc.bn[g]; });
      cm += part.length + ' beginbfchar\n' + part.map(function (g) {
        var hex = ''; for (var q = 0; q < doc.bn[g].length; q++) hex += ('0000' + doc.bn[g].charCodeAt(q).toString(16)).slice(-4);
        return '<' + ('0000' + g.toString(16)).slice(-4) + '> <' + hex + '>';
      }).join('\n') + '\nendbfchar\n';
    }
    var tu = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n' + cm + 'endcmap CMapName currentdict /CMap defineresource pop end end';
    var fontBytes = Utilities.base64Decode(BN_FONT_B64);
    begin(bnBase); put('<< /Type /Font /Subtype /Type0 /BaseFont /FreeSerifBengali /Encoding /Identity-H /DescendantFonts [' + (bnBase + 1) + ' 0 R] /ToUnicode ' + (bnBase + 4) + ' 0 R >>\nendobj\n');
    begin(bnBase + 1); put('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /FreeSerifBengali /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ' + (bnBase + 2) + ' 0 R /CIDToGIDMap /Identity /DW 0 /W [0 [' + adv.join(' ') + ']] >>\nendobj\n');
    begin(bnBase + 2); put('<< /Type /FontDescriptor /FontName /FreeSerifBengali /Flags 4 /FontBBox [-200 -400 1300 1100] /ItalicAngle 0 /Ascent 900 /Descent -300 /CapHeight 700 /StemV 80 /FontFile2 ' + (bnBase + 3) + ' 0 R >>\nendobj\n');
    begin(bnBase + 3); put('<< /Length ' + fontBytes.length + ' /Length1 ' + fontBytes.length + ' >>\nstream\n'); putBytes(fontBytes); put('\nendstream\nendobj\n');
    begin(bnBase + 4); put('<< /Length ' + tu.length + ' >>\nstream\n' + tu + '\nendstream\nendobj\n');
    total += 5;
  }
  var xref = out.length;
  put('xref\n0 ' + total + '\n0000000000 65535 f \n');
  for (var n = 1; n < total; n++) put(('0000000000' + offsets[n]).slice(-10) + ' 00000 n \n');
  put('trailer\n<< /Size ' + total + ' /Root 1 0 R /Info 5 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return out;
}

/**
 * Generic A4-landscape table report (used by attendance PDFs).
 * spec: { title, lines:[...], cols:[{h,w,a}], rows:[[cells]], rowH, headH, notes:[...], sign:[labels], schoolName, address, footerText, logoBytes, pdfTitle }
 * Heading repeats on every page, rows never split, "Page x of y". Returns { bytes, pages, lost }.
 */
function pdfReport_(spec) {
  var doc = pdfNew_(842, 595), M = 36, W = 842 - 2 * M, ROW = spec.rowH || 20, THEAD = spec.headH || 24, FOOT = 26;
  var logoIdx = -1, logo = null;
  if (spec.logoBytes) { var img = pdfParseImage_(spec.logoBytes); if (img) { logoIdx = pdfAddImage_(doc, img); logo = img; } }
  var hdr1 = 70 + spec.lines.length * 14, hdrN = 40, avail = function (first) { return 595 - 2 * M - FOOT - (first ? hdr1 : hdrN) - THEAD; };
  var notes = spec.notes || [], sig = 20 + notes.length * 11 + ((spec.sign || []).length ? 40 : 0);
  var pages = [], i = 0;
  while (i < spec.rows.length || !pages.length) { var cap = Math.max(1, Math.floor(avail(!pages.length) / ROW)); pages.push(spec.rows.slice(i, i + cap)); i += cap; }
  if (avail(pages.length === 1) - pages[pages.length - 1].length * ROW < sig) pages.push([]);
  pages.forEach(function (rows, pi) {
    var pg = pdfPage_(doc), top = M;
    if (pi === 0) {
      if (logo) { var sc = Math.min(50 / logo.w, 50 / logo.h); pdfImage_(doc, pg, logoIdx, M, top + (50 - logo.h * sc) / 2, logo.w * sc, logo.h * sc); }
      pdfText_(doc, pg, M, top + 14, pdfFit_(spec.schoolName || 'School name not set', 16, true, W - 130), 16, true, 'center', W);
      pdfText_(doc, pg, M, top + 28, pdfFit_(spec.address || '', 9, false, W - 130), 9, false, 'center', W);
      pdfText_(doc, pg, M, top + 50, spec.title, 12, true, 'center', W);
      spec.lines.forEach(function (l, k) { pdfText_(doc, pg, M, top + 66 + k * 14, pdfFit_(l, 9.5, false, W), 9.5, false, 'center', W); });
      top += hdr1;
    } else {
      pdfText_(doc, pg, M, top + 12, pdfFit_(spec.schoolName || '', 10, true, W / 2), 10, true); pdfText_(doc, pg, M, top + 12, pdfFit_(spec.title, 9, false, W / 2), 9, false, 'right', W); pdfLine_(doc, pg, M, top + 20, M + W, top + 20, 0.5); top += hdrN;
    }
    var x = M; spec.cols.forEach(function (c) { pdfRect_(doc, pg, x, top, c.w, THEAD, 0.8); pdfText_(doc, pg, x, top + THEAD / 2 + 3, pdfFit_(c.h, c.hs || 8.5, true, c.w - 2), c.hs || 8.5, true, 'center', c.w); x += c.w; });
    var ry = top + THEAD;
    rows.forEach(function (r) {
      var cx = M; spec.cols.forEach(function (c, ci) { pdfRect_(doc, pg, cx, ry, c.w, ROW, 0.5); var v = r[ci]; if (v !== '' && v !== null && v !== undefined) pdfText_(doc, pg, cx + (c.a ? 0 : 3), ry + ROW / 2 + 3, pdfFit_(String(v), 9, false, c.w - 6), 9, false, c.a || 'left', c.w - (c.a === 'right' ? 3 : 0)); cx += c.w; });
      ry += ROW;
    });
    if (pi === pages.length - 1) {
      var by = ry + 14; notes.forEach(function (l) { pdfText_(doc, pg, M, by, pdfFit_(l, 8, false, W), 8, false); by += 11; });
      if ((spec.sign || []).length) { by += 22; spec.sign.forEach(function (s, k) { pdfText_(doc, pg, M + k * 260, by, s + ': ______________________', 10, false); }); }
    }
    pdfLine_(doc, pg, M, 595 - M - 14, M + W, 595 - M - 14, 0.4); pdfText_(doc, pg, M, 595 - M - 3, pdfFit_(spec.footerText || '', 8, false, W - 140), 8, false); pdfText_(doc, pg, M, 595 - M - 3, 'Page ' + (pi + 1) + ' of ' + pages.length, 8, false, 'right', W);
  });
  return { bytes: pdfFinish_(doc, spec.pdfTitle || spec.title), pages: pages.length, lost: doc.lost };
}

/** Filled black rectangle (used for QR modules). y is measured from the TOP of the page. */
function pdfFill_(doc, pg, x, y, w, h) { pg.ops.push('0 g ' + pdfNum_(x) + ' ' + pdfNum_(doc.h - y - h) + ' ' + pdfNum_(w) + ' ' + pdfNum_(h) + ' re f'); }
