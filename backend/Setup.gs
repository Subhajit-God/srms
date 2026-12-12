/**
 * Setup.gs — run setupDatabase() ONCE from the Apps Script editor (as the school owner account).
 * Creates the private spreadsheet, the three restricted Drive folders and the server-side pepper.
 * Idempotent: re-running adds missing sheets/columns checks but never deletes data.
 */
function setupDatabase() {
  return withLock_(function () {
    var p = props_();
    var ss;
    if (p.getProperty(PROP.SPREADSHEET_ID)) {
      ss = SpreadsheetApp.openById(p.getProperty(PROP.SPREADSHEET_ID));
    } else {
      ss = SpreadsheetApp.create('SRMS Master Database (PRIVATE - do not share)');
      p.setProperty(PROP.SPREADSHEET_ID, ss.getId());
    }
    var created = [];
    Object.keys(SCHEMA).forEach(function (name) {
      var sh = ss.getSheetByName(name);
      var headers = SCHEMA[name];
      if (!sh) {
        sh = ss.insertSheet(name);
        created.push(name);
      }
      var existing = sh.getLastColumn() ? sh.getRange(1, 1, 1, headers.length).getValues()[0] : [];
      var match = headers.every(function (h, i) { return existing[i] === h; });
      if (!match) {
        if (sh.getLastRow() > 1) throw new Error('SCHEMA_MISMATCH:' + name + ' (migrate manually)');
        sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
        sh.setFrozenRows(1);
        // Plain-text everywhere except genuinely numeric columns (protects IDs, PINs, phones, ISO dates).
        sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
        headers.forEach(function (h, i) {
          if (NUMERIC_COLS.indexOf(h) >= 0) sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('General');
        });
      }
    });
    var def = ss.getSheetByName('Sheet1');
    if (def && ss.getSheets().length > 1) ss.deleteSheet(def);

    ['FOLDER_PRIVATE', 'FOLDER_GENERATED', 'FOLDER_BACKUPS'].forEach(function (k) {
      if (!p.getProperty(PROP[k])) {
        var f = DriveApp.createFolder('SRMS ' + k.replace('FOLDER_', '').toLowerCase());
        f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
        p.setProperty(PROP[k], f.getId());
      }
    });

    if (!p.getProperty(PROP.HMAC_PEPPER)) {
      p.setProperty(PROP.HMAC_PEPPER, Utilities.getUuid() + Utilities.getUuid());
    }

    settingSet_('schemaVersion', SCHEMA_VERSION);   // setup refuses to touch sheets that already hold data under an old layout
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      if (settingGet_(k, null) === null) settingSet_(k, DEFAULT_SETTINGS[k]);
    });

    audit_('system', 'SETUP_DATABASE', 'System', '', { createdSheets: created.length });
    return { ok: true, spreadsheetUrl: ss.getUrl(), createdSheets: created,
      next: 'Set GOOGLE_CLIENT_ID, ADMIN_SECRET_KEY and FRONTEND_URL in Project Settings > Script Properties, then deploy as Web App.' };
  }, 60000);
}

/** Read-only check you can run from the editor to review configuration completeness. */
function checkConfiguration() {
  var p = props_(), missing = [];
  [PROP.SPREADSHEET_ID, PROP.FOLDER_PRIVATE, PROP.FOLDER_GENERATED, PROP.FOLDER_BACKUPS, PROP.HMAC_PEPPER,
   PROP.GOOGLE_CLIENT_ID, PROP.SECRET_KEY, PROP.FRONTEND_URL].forEach(function (k) {
    if (!p.getProperty(k)) missing.push(k);
  });
  var key = p.getProperty(PROP.SECRET_KEY);
  var warnings = [];
  if (key && key.length < 20) warnings.push('ADMIN_SECRET_KEY should be at least 20 random characters.');
  return { missing: missing, warnings: warnings };
}

/** Editor function. Read-only Drive sharing audit (see SecurityReview.gs). Run it from the Apps Script editor; the log shows the result. */
function securityReview() { var r = securityReviewRun_(); Logger.log(r.lines.join('\n')); return r.lines; }
/** Editor function. Measures this spreadsheet's real read speed and estimates the cost of big operations. Read-only. */
function perfProbe() {
  var times = [], names = ['Students', 'Marks', 'Published_Results'];
  names.forEach(function (n) { var t0 = Date.now(), k = 0; for (var i = 0; i < 3; i++) { sheet_(n).getRange(1, 1, Math.max(1, Math.min(sheet_(n).getLastRow(), 500)), SCHEMA[n].length).getValues(); k++; } times.push((Date.now() - t0) / k); });
  var avg = times.reduce(function (a, b) { return a + b; }, 0) / times.length, calls = { 'Publish 1000 students': 390, 'Backup of a 1000-student school': 21, 'Restore (includes safety backup)': 90, 'Results PDF for one class of 200': 9 };
  var out = ['Average time per spreadsheet call here: ' + Math.round(avg) + ' ms (each call also includes the sheet lookup).', 'Approximate call counts measured by the test-suite at 1000 students, and the time they would take here:'];
  Object.keys(calls).forEach(function (k) { out.push('  ' + k + ': ~' + calls[k] + ' calls ≈ ' + Math.round(calls[k] * avg / 1000) + ' s (Apps Script stops a request at 360 s)'); });
  out.push(avg * 390 > 240000 ? 'WARNING: publishing 1000 students may come close to the 6 minute limit on this spreadsheet. Publish fewer classes or ask for a batched publish.' : 'Publishing 1000 students should fit comfortably.'); Logger.log(out.join('\n')); return out;
}
