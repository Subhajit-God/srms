/**
 * Xlsx.gs — genuine .xlsx (Office Open XML) writer and parser using only Utilities.zip/unzip.
 * Parser is deliberately a small tokenizer, not a general XML engine: it ignores DTDs/external entities (no XXE),
 * rejects cells containing formulas, and enforces size limits. All cell content is untrusted.
 */
var XLSX_MAX_ROWS = 20000, XLSX_MAX_COLS = 100, XLSX_MAX_UNZIPPED = 30 * 1024 * 1024;

function xmlEsc_(s) {
  return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function xmlUnesc_(s) {
  return s.replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCodePoint(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (m, d) { return String.fromCodePoint(parseInt(d, 10)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function colName_(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function colIndex_(letters) { var n = 0; for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n - 1; }

/** Text that a spreadsheet could treat as a formula is prefixed with an apostrophe (export safety). */
function xlsxSafeText_(v) { v = String(v); return /^[=+\-@\t\r]/.test(v) ? "'" + v : v; }

/** sheets: [{name, rows:[[...]], widths:[...], headerRows:1}] -> Blob (.xlsx) */
function xlsxBuild_(sheets, fileName) {
  var parts = [];
  function add(name, xml) { parts.push(Utilities.newBlob(xml, 'application/xml', name)); }
  var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
  sheets.forEach(function (s, i) { ct += '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; });
  add('[Content_Types].xml', ct + '</Types>');
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
  var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
  sheets.forEach(function (s, i) {
    wb += '<sheet name="' + xmlEsc_(String(s.name).replace(/[\[\]:*?\/\\]/g, ' ').substring(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
    rels += '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
  });
  rels += '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  add('xl/workbook.xml', wb + '</sheets></workbook>');
  add('xl/_rels/workbook.xml.rels', rels);
  add('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection locked="0"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  sheets.forEach(function (s, i) {
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    if (s.headerRows) x += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + s.headerRows + '" topLeftCell="A' + (s.headerRows + 1) + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
    if (s.widths) { x += '<cols>'; s.widths.forEach(function (w, c) { x += '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + w + '" customWidth="1"/>'; }); x += '</cols>'; }
    x += '<sheetData>';
    s.rows.forEach(function (row, r) {
      x += '<row r="' + (r + 1) + '">';
      row.forEach(function (v, c) {
        var isHdr = s.headerRows && r < s.headerRows, unl = !isHdr && s.unlocked && s.unlocked.indexOf(c) >= 0;
        if (v === null || v === undefined || v === '') { if (unl) x += '<c r="' + colName_(c) + (r + 1) + '" s="2"/>'; return; }
        var ref = colName_(c) + (r + 1), st = isHdr ? ' s="1"' : (unl ? ' s="2"' : '');
        if (typeof v === 'number' && isFinite(v)) x += '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
        else x += '<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + xmlEsc_(xlsxSafeText_(v)) + '</t></is></c>';
      });
      x += '</row>';
    });
    add('xl/worksheets/sheet' + (i + 1) + '.xml', x + '</sheetData>' + (s.protect ? '<sheetProtection sheet="1" objects="1" scenarios="1" formatColumns="0" formatRows="0"/>' : '') + '</worksheet>');
  });
  return Utilities.zip(parts, fileName);
}

function xlsxAttr_(tag, name) {
  var m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(tag);
  return m ? xmlUnesc_(m[1]) : null;
}
function xlsxTextOf_(xml) {                       // concatenated <t> nodes of a string item, ignoring phonetic runs
  xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  var out = '', re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g, m;
  while ((m = re.exec(xml)) !== null) out += m[1] ? xmlUnesc_(m[1]) : '';
  return out;
}

/** bytes (signed byte array) -> {sheets:[{name, rows:[[null|string|number|{error}]]}]}. Throws VALIDATION on bad files. */
function xlsxParse_(bytes) {
  if (!bytes || bytes.length < 100 || (bytes[0] & 0xff) !== 0x50 || (bytes[1] & 0xff) !== 0x4B) bad_('This is not a valid .xlsx workbook.');
  var blobs;
  try { blobs = Utilities.unzip(Utilities.newBlob(bytes, 'application/zip', 'upload.xlsx')); } catch (e) { bad_('This is not a valid .xlsx workbook.'); }
  if (blobs.length > 300) bad_('The workbook contains too many parts.');
  var files = {}, total = 0;
  blobs.forEach(function (b) { var by = b.getBytes(); total += by.length; if (total > XLSX_MAX_UNZIPPED) bad_('The workbook is too large when unpacked.'); files[b.getName()] = b; });
  if (!files['xl/workbook.xml'] || !files['[Content_Types].xml']) bad_('This is not a valid .xlsx workbook.');
  function text(name) { return files[name] ? files[name].getDataAsString('UTF-8') : null; }
  var wbXml = text('xl/workbook.xml'), relXml = text('xl/_rels/workbook.xml.rels') || '';
  var rels = {}, m, re = /<Relationship\b[^>]*>/g;
  while ((m = re.exec(relXml)) !== null) { var id = xlsxAttr_(m[0], 'Id'), tg = xlsxAttr_(m[0], 'Target'); if (id && tg) rels[id] = tg.replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/'); }
  var shared = [], ss = text('xl/sharedStrings.xml');
  if (ss) { re = /<si\b[^>]*>([\s\S]*?)<\/si>/g; while ((m = re.exec(ss)) !== null) shared.push(xlsxTextOf_(m[1])); }
  var sheets = []; re = /<sheet\b[^>]*>/g;
  while ((m = re.exec(wbXml)) !== null) {
    var name = xlsxAttr_(m[0], 'name'), rid = xlsxAttr_(m[0], 'r:id'), path = rels[rid];
    if (!name || !path || !files[path]) continue;
    sheets.push({ name: name, rows: xlsxParseSheet_(files[path].getDataAsString('UTF-8'), shared) });
  }
  if (!sheets.length) bad_('The workbook has no readable sheets.');
  return { sheets: sheets };
}

function xlsxParseSheet_(xml, shared) {
  var rows = [], rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, rm, seq = 0;
  while ((rm = rowRe.exec(xml)) !== null) {
    seq++;
    var rnum = parseInt(xlsxAttr_(rm[1], 'r'), 10) || seq;
    if (rnum > XLSX_MAX_ROWS) bad_('The sheet has more than ' + XLSX_MAX_ROWS + ' rows.');
    var cells = [], body = rm[2] || '', cre = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm, cseq = -1;
    while ((cm = cre.exec(body)) !== null) {
      var ref = xlsxAttr_(cm[1], 'r'), ci = ++cseq;
      if (ref) { var lm = /^([A-Z]+)/.exec(ref); if (lm) ci = colIndex_(lm[1]); }
      if (ci >= XLSX_MAX_COLS) { if ((cm[2] || '').length) bad_('The sheet has more than ' + XLSX_MAX_COLS + ' columns of data.'); continue; }
      cseq = ci;
      var t = xlsxAttr_(cm[1], 't') || 'n', inner = cm[2] || '', val = null;
      if (/<f\b/.test(inner)) { val = { error: 'formula' }; }
      else if (t === 'inlineStr') { val = xlsxTextOf_((/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner) || [0, ''])[1]); }
      else {
        var vm = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner), raw = vm ? xmlUnesc_(vm[1]) : null;
        if (raw !== null) {
          if (t === 's') val = shared[parseInt(raw, 10)] !== undefined ? shared[parseInt(raw, 10)] : '';
          else if (t === 'str') val = raw;
          else if (t === 'b') val = raw === '1' ? 'TRUE' : 'FALSE';
          else if (t === 'e') val = { error: 'error' };
          else { var n = Number(raw); val = isFinite(n) ? n : raw; }
        }
      }
      cells[ci] = val === '' ? null : val;
    }
    for (var i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = null;
    while (rows.length < rnum - 1) rows.push([]);
    rows[rnum - 1] = cells;
  }
  return rows;
}

/** Display text of a parsed cell (numbers lose a trailing .0 so IDs like 1001 stay 1001). */
function cellText_(c) { if (c === null || c === undefined) return ''; if (typeof c === 'number') return String(c); return String(c).trim(); }

/** Excel serial date -> yyyy-MM-dd */
function excelSerialToIso_(n) {
  if (!(n > 0 && n < 80000)) return null;
  var d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  return d.toISOString().substring(0, 10);
}
