/**
 * Db.gs — thin data-access layer over the private master spreadsheet.
 * Only server code calls this. Nothing here is reachable from the browser directly.
 * Rows are identified by stable IDs (column A), never by row number.
 */

function props_() { return PropertiesService.getScriptProperties(); }

function getSpreadsheet_() {
  var id = props_().getProperty(PROP.SPREADSHEET_ID);
  if (!id) throw new Error('NOT_SETUP');
  return SpreadsheetApp.openById(id);
}

function newId_(prefix) {
  return prefix + '_' + Utilities.getUuid().replace(/-/g, '').substring(0, 16);
}

function nowIso_() { return new Date().toISOString(); }

function sheet_(name) {
  if (!Object.prototype.hasOwnProperty.call(SCHEMA, name)) throw new Error('UNKNOWN_SHEET');   // only allowlisted schema sheets
  var sh = getSpreadsheet_().getSheetByName(name);
  if (!sh) throw new Error('MISSING_SHEET:' + name);
  return sh;
}

/** Read every record as an array of objects (one batch read). */
function dbAll_(name) {
  var sh = sheet_(name), headers = SCHEMA[name];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, headers.length).getValues();
  return vals.map(function (r) {
    var o = {};
    for (var i = 0; i < headers.length; i++) o[headers[i]] = readCell_(r[i]);
    return o;
  });
}

/** Defensive: if Sheets ever hands back a Date, normalise to yyyy-MM-dd text. */
function readCell_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return v;
}

/** Neutralise spreadsheet formula injection: text starting with = + - @ would be evaluated by Sheets. */
function writeCell_(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function dbFind_(name, id) {
  var all = dbAll_(name), key = SCHEMA[name][0];
  for (var i = 0; i < all.length; i++) if (all[i][key] === id) return all[i];
  return null;
}

/** Append many records in one write. Fills the ID column when empty. */
function dbInsertMany_(name, objs, idPrefix) {
  if (!objs.length) return [];
  var sh = sheet_(name), headers = SCHEMA[name], idKey = headers[0];
  var rows = objs.map(function (o) {
    if (!o[idKey]) o[idKey] = newId_(idPrefix || name.substring(0, 3).toLowerCase());
    return headers.map(function (h) { return o[h] === undefined ? '' : writeCell_(o[h]); });
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
  return objs;
}

function dbInsert_(name, obj, idPrefix) { return dbInsertMany_(name, [obj], idPrefix)[0]; }

/** Update fields of one record located by its stable ID. */
function dbUpdate_(name, id, patch) {
  var sh = sheet_(name), headers = SCHEMA[name];
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (ids[i][0] === id) {
      var range = sh.getRange(i + 2, 1, 1, headers.length);
      var row = range.getValues()[0];
      for (var k in patch) {
        var c = headers.indexOf(k);
        if (c > 0) row[c] = writeCell_(patch[k]);      // column 0 (ID) is immutable
      }
      range.setValues([row]);
      return true;
    }
  }
  return false;
}

/** Settings helpers (System_Settings sheet; values JSON-encoded). */
function settingGet_(key, fallback) {
  var all = dbAll_('System_Settings');
  for (var i = 0; i < all.length; i++) {
    if (all[i].SettingKey === key) {
      try { return JSON.parse(all[i].SettingValue); } catch (e) { return fallback; }
    }
  }
  return fallback;
}

function settingSet_(key, value) {
  var json = JSON.stringify(value);
  if (!dbUpdate_('System_Settings', key, { SettingValue: json, updatedAt: nowIso_() })) {
    dbInsert_('System_Settings', { SettingKey: key, SettingValue: json, updatedAt: nowIso_() });
  }
}

/** Delete records by stable ID (idMap: {id:true}). Used only for controlled deletion and import rollback. */
function dbDeleteMany_(name, idMap) {
  var sh = sheet_(name), last = sh.getLastRow();
  if (last < 2) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  for (var i = ids.length - 1; i >= 0; i--) {
    if (idMap[ids[i][0]]) { sh.deleteRow(i + 2); n++; }
  }
  return n;
}

/** Patch many records (idPatch: {id: {col: value}}) with one ID read and one read/write per run of adjacent rows. */
function dbUpdateMany_(name, idPatch) {
  var sh = sheet_(name), headers = SCHEMA[name], last = sh.getLastRow();
  if (last < 2) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues(), rows = [];
  for (var i = 0; i < ids.length; i++) if (idPatch[ids[i][0]]) rows.push(i + 2);
  var n = 0, s = 0, runs = 0; for (var q = 0; q < rows.length; q++) if (q === 0 || rows[q] !== rows[q - 1] + 1) runs++;
  if (runs > 8) {   // scattered rows: one read and one write of the covered span instead of two calls per run (each call is slow on real Sheets). Every cell is re-escaped so stored text can never become a formula.
    var first = rows[0], lastRow = rows[rows.length - 1], span = sh.getRange(first, 1, lastRow - first + 1, headers.length), all = span.getValues();
    for (var k2 = 0; k2 < all.length; k2++) { var pt = idPatch[all[k2][0]]; if (pt) { for (var col2 in pt) { var c2 = headers.indexOf(col2); if (c2 > 0) all[k2][c2] = pt[col2]; } n++; } }
    span.setValues(all.map(function (r) { return r.map(function (v) { return writeCell_(readCell_(v)); }); })); return n;
  }
  while (s < rows.length) {
    var e = s; while (e + 1 < rows.length && rows[e + 1] === rows[e] + 1) e++;
    var range = sh.getRange(rows[s], 1, e - s + 1, headers.length), vals = range.getValues();
    for (var k = 0; k < vals.length; k++) {
      var patch = idPatch[vals[k][0]];
      for (var col in patch) { var c = headers.indexOf(col); if (c > 0) vals[k][c] = writeCell_(patch[col]); }
      n++;
    }
    range.setValues(vals); s = e + 1;
  }
  return n;
}
