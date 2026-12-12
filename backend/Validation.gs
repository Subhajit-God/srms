/** Validation.gs — shared server-side input validation. Throws Error('VALIDATION:<message>'). */
function bad_(msg) { throw new Error('VALIDATION:' + msg); }
function notFound_(msg) { throw new Error('NOT_FOUND:' + msg); }
function conflict_(msg) { throw new Error('CONFLICT:' + msg); }

function vStr_(v, label, max, required) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') bad_(label + ' must be text.');
  v = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (required && !v) bad_(label + ' is required.');
  if (v.length > max) bad_(label + ' is too long (max ' + max + ').');
  return v;
}
function vEnum_(v, label, allowed) {
  if (allowed.indexOf(v) < 0) bad_(label + ' is not valid.');
  return v;
}
function vInt_(v, label, min, max) {
  var n = Number(v);
  if (v === '' || v === null || typeof v === 'boolean' || !isFinite(n) || Math.floor(n) !== n) bad_(label + ' must be a whole number.');
  if (n < min || n > max) bad_(label + ' must be between ' + min + ' and ' + max + '.');
  return n;
}
function vDate_(v, label, required) {
  v = vStr_(v, label, 10, required);
  if (!v) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) bad_(label + ' must be a date (YYYY-MM-DD).');
  var p = v.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  if (d.getUTCFullYear() !== p[0] || d.getUTCMonth() !== p[1] - 1 || d.getUTCDate() !== p[2]) bad_(label + ' is not a real date.');
  return v;
}
function vEmail_(v, label, required) {
  v = vStr_(v, label, 120, required);
  if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad_(label + ' is not a valid email address.');
  return v;
}
function vUrl_(v, label) {
  v = vStr_(v, label, 200, false);
  if (v && !/^https?:\/\/[^\s]+$/i.test(v)) bad_(label + ' must start with http:// or https://');
  return v;
}
function vId_(v, label) {
  if (typeof v !== 'string' || !/^[a-z]{2,4}_[a-f0-9]{16}$/.test(v)) bad_(label + ' is not valid.');
  return v;
}
function vBool_(v, label) {
  if (typeof v !== 'boolean') bad_(label + ' must be true or false.');
  return v;
}
