/** SettingsService.gs — validated, allowlisted application settings. */

function validateGradeBands_(bands) {
  if (!Array.isArray(bands) || bands.length < 2 || bands.length > 15) bad_('Provide between 2 and 15 grade bands.');
  var seen = {};
  var clean = bands.map(function (b) {
    if (!b || typeof b !== 'object') bad_('Each grade band must have a grade, minimum and maximum.');
    var g = vStr_(b.grade, 'Grade name', 6, true);
    if (seen[g.toLowerCase()]) bad_('Grade "' + g + '" appears more than once.');
    seen[g.toLowerCase()] = true;
    var min = vInt_(b.min, 'Minimum for ' + g, 0, 100), max = vInt_(b.max, 'Maximum for ' + g, 0, 100);
    if (min > max) bad_('Minimum is higher than maximum for ' + g + '.');
    return { grade: g, min: min, max: max };
  });
  clean.sort(function (a, b) { return a.min - b.min; });
  if (clean[0].min !== 0) bad_('The lowest band must start at 0.');
  if (clean[clean.length - 1].max !== 100) bad_('The highest band must end at 100.');
  for (var i = 1; i < clean.length; i++) {
    if (clean[i].min <= clean[i - 1].max) bad_('Bands "' + clean[i - 1].grade + '" and "' + clean[i].grade + '" overlap.');
    if (clean[i].min !== clean[i - 1].max + 1) bad_('There is a gap between "' + clean[i - 1].grade + '" and "' + clean[i].grade + '".');
  }
  return clean.reverse();   // highest first
}

/** Percentage -> grade. Uses the whole-number part (89.9 is in the 80–89 band); used by the result engine later. */
function gradeFor_(percentage, bands) {
  var p = Math.floor(Number(percentage));
  if (!isFinite(p)) return null;
  p = Math.max(0, Math.min(100, p));
  for (var i = 0; i < bands.length; i++) if (p >= bands[i].min && p <= bands[i].max) return bands[i].grade;
  return null;
}

function validateAttendanceConfig_(c) {
  if (!c || !Array.isArray(c.statuses) || c.statuses.length < 2 || c.statuses.length > 10) bad_('Provide between 2 and 10 attendance statuses.');
  var codes = {}, labels = {};
  var statuses = c.statuses.map(function (s) {
    var code = vStr_(s.code, 'Status code', 3, true).toUpperCase(), label = vStr_(s.label, 'Status label', 20, true);
    if (codes[code] || labels[label.toLowerCase()]) bad_('Attendance status codes and labels must be unique.');
    codes[code] = labels[label.toLowerCase()] = true;
    var num = vBool_(s.inNumerator, 'Counts as present'), den = vBool_(s.inDenominator, 'Counts in total days');
    if (num && !den) bad_('Status "' + label + '" cannot count as present without counting in total days.');
    return { code: code, label: label, inNumerator: num, inDenominator: den };
  });
  if (!statuses.some(function (s) { return s.inNumerator; })) bad_('At least one status must count as present.');
  if (!statuses.some(function (s) { return s.inDenominator && !s.inNumerator; })) bad_('At least one status must count as absent.');
  return { statuses: statuses, warnThresholdPct: vInt_(c.warnThresholdPct, 'Warning threshold', 0, 100),
           minRecordedDays: vInt_(c.minRecordedDays, 'Minimum recorded days', 1, 365) };
}

var CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'choice', 'email'];
function validateCustomFields_(list) {
  if (!Array.isArray(list) || list.length > 15) bad_('You can define at most 15 custom student fields.');
  var keys = {}, labels = {};
  return list.map(function (f) {
    var key = vStr_(f && f.key, 'Field key', 30, true), label = vStr_(f.label, 'Field label', 40, true);
    if (!/^[a-z][a-z0-9_]{0,29}$/.test(key)) bad_('Field key "' + key + '" must be lower-case letters, digits or _ and start with a letter.');
    if (keys[key] || labels[label.toLowerCase()]) bad_('Custom field keys and labels must be unique.');
    keys[key] = labels[label.toLowerCase()] = true;
    var type = vEnum_(f.type, 'Field type', CUSTOM_FIELD_TYPES), options = [];
    if (type === 'choice') {
      if (!Array.isArray(f.options) || f.options.length < 2 || f.options.length > 20) bad_('Choice field "' + label + '" needs 2 to 20 options.');
      options = f.options.map(function (o) { return vStr_(o, 'Option', 40, true); });
      if (new Set(options.map(function (o) { return o.toLowerCase(); })).size !== options.length) bad_('Options of "' + label + '" must be unique.');
    }
    return { key: key, label: label, type: type, options: options, required: f.required === true };
  });
}

var SETTING_VALIDATORS = {
  studentCustomFields: validateCustomFields_,
  resultRules: validateResultRules_,
  predefinedRemarks: function (v) {
    if (!Array.isArray(v) || v.length > 30) bad_('Predefined remarks must be a list of at most 30 items.');
    var seen = {}; return v.map(function (x) { var t = remarkText_(x); if (seen[lc_(t)]) bad_('Duplicate predefined remark.'); seen[lc_(t)] = true; return t; });
  },
  meritListPublic: function (v) { return vBool_(v, 'Public merit list'); },
  publicShowParents: function (v) { return vBool_(v, 'Show parent names on public results'); },
  evaluationDefaultMarks: function (v) {
    if (!Array.isArray(v) || v.length !== 3) bad_('Provide default full marks for exactly three evaluations.');
    return v.map(function (x, i) { return vInt_(x, 'Evaluation ' + (i + 1) + ' default full marks', 1, 500); });
  },
  gradeBands: validateGradeBands_,
  rankingScope: function (v) { return vEnum_(v, 'Ranking scope', ['CLASS', 'SECTION']); },
  attendanceConfig: validateAttendanceConfig_,
  pdfSettings: function (v) {
    return { defaultOrientation: vEnum_(v && v.defaultOrientation, 'Orientation', ['landscape', 'portrait']),
             footerText: vStr_(v && v.footerText, 'Footer text', 150, false) };
  },
  backupSettings: function (v) {
    return { autoBackup: vBool_(v && v.autoBackup, 'Automatic backup'), everyDays: vInt_(v && v.everyDays, 'Backup interval (days)', 1, 30),
             keep: vInt_(v && v.keep, 'Backups to keep', 1, 60) };
  },
  appearance: function (v) { return { theme: vEnum_(v && v.theme, 'Theme', ['auto', 'light', 'dark']) }; }
};

function settingsGetAll_() {
  var out = {};
  Object.keys(SETTING_VALIDATORS).forEach(function (k) { out[k] = settingGet_(k, DEFAULT_SETTINGS[k]); });
  return out;
}

function settingsGet_() { return ok_({ settings: settingsGetAll_(), defaults: DEFAULT_SETTINGS }); }

function settingsSave_(p, session) {
  var key = vStr_(p.key, 'Setting', 40, true);
  if (!Object.prototype.hasOwnProperty.call(SETTING_VALIDATORS, key)) bad_('Unknown setting.');
  var clean = SETTING_VALIDATORS[key](p.value);
  return withLock_(function () {
    var before = settingGet_(key, DEFAULT_SETTINGS[key]);
    settingSet_(key, clean);
    audit_(session.email, 'SETTING_CHANGED', 'Setting', key, { before: before, after: clean });
    return ok_({ key: key, value: clean });
  });
}
