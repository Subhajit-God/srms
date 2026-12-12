/**
 * SecurityReview.gs — read-only Drive/sharing audit. Never changes a permission and never removes a user.
 * PRIVATE link-sharing alone is NOT treated as proof of safety: every item's individual viewers and editors are compared with the
 * owner (the account running the script) plus the optional Script Property ALLOWED_DRIVE_USERS (comma-separated e-mails you approved),
 * and every file inside the backup / private / generated folders (including sub-folders, up to SECREV_MAX_ITEMS) is checked too.
 * Output contains masked e-mail addresses and short file-id suffixes only: no file names, no credentials.
 */
var SECREV_MAX_ITEMS = 400;

function secrevMask_(email) { email = String(email || ''); var i = email.indexOf('@'); return i < 1 ? '(unknown)' : email.charAt(0) + '***' + email.substring(i); }
function secrevEmail_(u) { try { return u ? String(u.getEmail() || '').toLowerCase() : ''; } catch (e) { return ''; } }
function secrevAllowed_() {
  var me = ''; try { me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (e) { me = ''; }
  var set = {}; if (me) set[me] = 1;
  String(props_().getProperty('ALLOWED_DRIVE_USERS') || '').split(',').forEach(function (x) { x = x.trim().toLowerCase(); if (/^[^\s@,;]+@[^\s@,;]+$/.test(x)) set[x] = 1; });
  return { me: me, set: set };
}
/** Inspects one file or folder; pushes findings into r. Returns nothing. */
function secrevInspect_(r, label, item, allowed) {
  var access, perm, viewers, editors, owner;
  try { access = String(item.getSharingAccess()); perm = String(item.getSharingPermission()); } catch (e) { r.warnings.push(label + ': sharing could not be read.'); return; }
  try { viewers = item.getViewers().map(secrevEmail_); } catch (e2) { viewers = null; }
  try { editors = item.getEditors().map(secrevEmail_); } catch (e3) { editors = null; }
  try { owner = secrevEmail_(item.getOwner()); } catch (e4) { owner = ''; }
  var bad = false;
  if (access !== 'PRIVATE') { r.problems.push(label + ': link/public sharing is ON (' + access + ', ' + perm + '). Set it to Restricted.'); bad = true; }
  if (viewers === null || editors === null) r.warnings.push(label + ': the list of people with access could not be read, so it is not verified.');
  var extra = [];
  (viewers || []).forEach(function (e) { if (e && !allowed.set[e]) extra.push(secrevMask_(e) + ' (viewer)'); });
  (editors || []).forEach(function (e) { if (e && !allowed.set[e]) extra.push(secrevMask_(e) + ' (editor)'); });
  if (extra.length) { r.problems.push(label + ': ' + extra.length + ' unexpected person/people have access: ' + extra.slice(0, 5).join(', ') + (extra.length > 5 ? ', …' : '') + '. Remove them in Drive, or add them to ALLOWED_DRIVE_USERS if intended.'); bad = true; }
  if (owner && allowed.me && owner !== allowed.me) { r.warnings.push(label + ': owned by ' + secrevMask_(owner) + ', not by the account running this script.'); bad = true; }
  if (!bad) r.okCount++;
}
function secrevWalk_(r, label, folder, allowed, state) {
  var files = folder.getFiles();
  while (files.hasNext()) {
    if (state.n >= SECREV_MAX_ITEMS) { state.capped = true; return; }
    var f = files.next(), id = ''; try { id = String(f.getId()); } catch (e) { id = ''; } state.n++;
    secrevInspect_(r, label + ' › file …' + id.slice(-6), f, allowed);
  }
  var subs = folder.getFolders();
  while (subs.hasNext()) {
    if (state.n >= SECREV_MAX_ITEMS) { state.capped = true; return; }
    var sf = subs.next(), sid = ''; try { sid = String(sf.getId()); } catch (e2) { sid = ''; } state.n++;
    secrevInspect_(r, label + ' › sub-folder …' + sid.slice(-6), sf, allowed); secrevWalk_(r, label, sf, allowed, state);
  }
}
/** Returns { problems, warnings, okCount, checked, capped, lines }. Read-only. */
function securityReviewRun_() {
  var p = props_(), allowed = secrevAllowed_(), r = { problems: [], warnings: [], okCount: 0, checked: 0, capped: false, lines: [] };
  var one = function (label, getter, id) { if (!id) { r.warnings.push(label + ': not configured.'); return null; } try { return getter(id); } catch (e) { r.warnings.push(label + ': could not be opened (' + String(e.message || e).substring(0, 80) + ').'); return null; } };
  var ss = one('Master spreadsheet', function (id) { return DriveApp.getFileById(id); }, p.getProperty(PROP.SPREADSHEET_ID)); if (ss) { r.checked++; secrevInspect_(r, 'Master spreadsheet', ss, allowed); }
  [['Private files folder (imports, logos, photos)', PROP.FOLDER_PRIVATE], ['Generated files folder (PDFs, exports)', PROP.FOLDER_GENERATED], ['Backups folder', PROP.FOLDER_BACKUPS]].forEach(function (x) {
    var fo = one(x[0], function (id) { return DriveApp.getFolderById(id); }, p.getProperty(x[1])); if (!fo) return;
    r.checked++; secrevInspect_(r, x[0], fo, allowed);
    var st = { n: 0, capped: false }; try { secrevWalk_(r, x[0], fo, allowed, st); } catch (e) { r.warnings.push(x[0] + ': contents could not be listed (' + String(e.message || e).substring(0, 80) + ').'); } r.checked += st.n; if (st.capped) { r.capped = true; r.warnings.push(x[0] + ': only the first ' + SECREV_MAX_ITEMS + ' items were inspected; run this again after tidying old files.'); }
  });
  var trig = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  r.lines.push('Account running this script: ' + secrevMask_(allowed.me) + '; extra approved people: ' + Math.max(0, Object.keys(allowed.set).length - (allowed.me ? 1 : 0)));
  r.lines.push('Inspected ' + r.checked + ' item(s); ' + r.okCount + ' with no finding.');
  r.problems.forEach(function (x) { r.lines.push('PROBLEM  ' + x); }); r.warnings.forEach(function (x) { r.lines.push('WARNING  ' + x); });
  r.lines.push('Installed triggers: ' + (trig.length ? trig.join(', ') : 'none'));
  r.lines.push(r.problems.length ? r.problems.length + ' PROBLEM(S). Nothing was changed; fix them in Drive sharing and run this again.' : 'No sharing problems found among the inspected items.');
  r.lines.push('This review cannot see: access granted through a shared drive or Google Group membership, other Google accounts you own, or the Web App deployment settings. Check by hand: "Who has access" = Anyone (the app authorises every call itself), "Execute as" = you; and the frontend host must send security headers (docs/DEPLOYMENT.md).');
  return r;
}
function securityReviewAction_(p, session) { var r = securityReviewRun_(); audit_(session.email, 'SECURITY_REVIEW_RUN', 'System', '', { problems: r.problems.length, warnings: r.warnings.length }); return ok_({ problems: r.problems, warnings: r.warnings, checked: r.checked, lines: r.lines }); }
