/** SchoolService.gs — school profile and official assets (logo, signature, stamp). Assets stay in a private Drive folder. */

var ASSET_KINDS = { logo: 'logoFileId', signature: 'signatureFileId', stamp: 'stampFileId' };
var MAX_ASSET_BYTES = 400 * 1024;

function getProfile_() {
  var rows = dbAll_('School_Profile');
  return rows.length ? rows[0] : null;
}

function assetDataUrl_(fileId) {
  if (!fileId) return null;
  try {
    var f = DriveApp.getFileById(fileId), b = f.getBlob();
    return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
  } catch (e) { return null; }
}

function schoolGet_() {
  var p = getProfile_();
  var out = p ? JSON.parse(JSON.stringify(p)) : {};
  var assets = {};
  if (p) Object.keys(ASSET_KINDS).forEach(function (k) { assets[k] = assetDataUrl_(p[ASSET_KINDS[k]]); });
  ['logoFileId', 'signatureFileId', 'stampFileId'].forEach(function (k) { delete out[k]; });   // Drive IDs never leave the server
  return ok_({ profile: out, assets: assets });
}

function schoolSave_(p, session) {
  var d = {
    schoolName: vStr_(p.schoolName, 'School name', 150, true), address: vStr_(p.address, 'Address', 250, true),
    district: vStr_(p.district, 'District', 60, false), state: vStr_(p.state, 'State', 60, false),
    pinCode: vStr_(p.pinCode, 'PIN code', 6, false), phone: vStr_(p.phone, 'Phone', 20, false),
    email: vEmail_(p.email, 'Email', false), website: vUrl_(p.website, 'Website'),
    schoolCode: vStr_(p.schoolCode, 'School code', 30, false), headName: vStr_(p.headName, 'Headmaster / principal name', 100, false)
  };
  if (d.pinCode && !/^\d{6}$/.test(d.pinCode)) bad_('PIN code must be 6 digits.');
  if (d.phone && !/^[0-9+\-() ]{6,20}$/.test(d.phone)) bad_('Phone may contain digits, spaces, + - ( ) only.');
  return withLock_(function () {
    var cur = getProfile_(), before = cur ? { schoolName: cur.schoolName, address: cur.address } : null;
    d.updatedAt = nowIso_();
    if (cur) dbUpdate_('School_Profile', cur.ProfileId, d);
    else dbInsert_('School_Profile', d, 'prf');
    audit_(session.email, 'SCHOOL_PROFILE_SAVED', 'School_Profile', cur ? cur.ProfileId : 'new', { before: before, after: { schoolName: d.schoolName, address: d.address } });
    return ok_({ saved: true });
  });
}

function sniffImage_(bytes) {
  if (bytes.length > 8 && (bytes[0] & 0xff) === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 3 && (bytes[0] & 0xff) === 0xFF && (bytes[1] & 0xff) === 0xD8 && (bytes[2] & 0xff) === 0xFF) return 'image/jpeg';
  return null;
}

function schoolUploadAsset_(p, session) {
  var kind = vEnum_(p.kind, 'Asset type', Object.keys(ASSET_KINDS));
  if (typeof p.base64 !== 'string' || p.base64.length > MAX_ASSET_BYTES * 1.4) bad_('Image is too large (max 400 KB).');
  var bytes;
  try { bytes = Utilities.base64Decode(p.base64); } catch (e) { bad_('Image data is not valid.'); }
  if (bytes.length > MAX_ASSET_BYTES) bad_('Image is too large (max 400 KB).');
  var mime = sniffImage_(bytes);                    // trust file contents, not the browser-supplied type
  if (!mime) bad_('Only PNG or JPEG images are allowed.');
  return withLock_(function () {
    var prof = getProfile_();
    if (!prof) bad_('Save the school profile first.');
    var folder = DriveApp.getFolderById(props_().getProperty(PROP.FOLDER_PRIVATE));
    var file = folder.createFile(Utilities.newBlob(bytes, mime, 'school_' + kind + '_' + Date.now() + (mime === 'image/png' ? '.png' : '.jpg')));
    var col = ASSET_KINDS[kind], old = prof[col];
    var patch = { updatedAt: nowIso_() }; patch[col] = file.getId();
    dbUpdate_('School_Profile', prof.ProfileId, patch);
    if (old) { try { DriveApp.getFileById(old).setTrashed(true); } catch (e) {} }
    audit_(session.email, 'SCHOOL_ASSET_UPLOADED', 'School_Profile', prof.ProfileId, { kind: kind });
    return ok_({ kind: kind, dataUrl: assetDataUrl_(file.getId()) });
  });
}

function schoolRemoveAsset_(p, session) {
  var kind = vEnum_(p.kind, 'Asset type', Object.keys(ASSET_KINDS));
  return withLock_(function () {
    var prof = getProfile_();
    if (!prof) bad_('Nothing to remove.');
    var col = ASSET_KINDS[kind], old = prof[col];
    var patch = { updatedAt: nowIso_() }; patch[col] = '';
    dbUpdate_('School_Profile', prof.ProfileId, patch);
    if (old) { try { DriveApp.getFileById(old).setTrashed(true); } catch (e) {} }
    audit_(session.email, 'SCHOOL_ASSET_REMOVED', 'School_Profile', prof.ProfileId, { kind: kind });
    return ok_({ removed: true });
  });
}
