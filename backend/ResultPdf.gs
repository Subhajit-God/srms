/**
 * ResultPdf.gs — stage 19: A4 portrait result PDFs from PUBLISHED snapshots, with signature, stamp and QR verification code.
 * The QR encodes only <FRONTEND_URL>/verify.html?t=<unguessable token>; it contains no student data.
 */
var RPDF_MAX_PAGES = 300;

function rpdfAsset_(fileId, warn, what) { if (!fileId) return null; try { var img = pdfParseImage_(DriveApp.getFileById(fileId).getBlob().getBytes()); if (!img) warn.push('The ' + what + ' image format is not supported in PDFs (use PNG or JPEG).'); return img; } catch (e) { warn.push('The ' + what + ' could not be read.'); return null; } }
function verifyUrl_(token) { var base = String(props_().getProperty('FRONTEND_URL') || '').replace(/\/+$/, ''); return base ? base + '/verify.html?t=' + token : ''; }

/** snaps: [{ snap (parsed), token, publishedAt, version }]. Returns { bytes, pages, warnings }. */
function resultPdfBuild_(snaps, opts) {
  opts = opts || {}; var prof = getProfile_() || {}, warn = [], doc = pdfNew_(595, 842), M = 36, W = 595 - 2 * M, footer = (settingGet_('pdfSettings', DEFAULT_SETTINGS.pdfSettings).footerText || '');
  var logo = rpdfAsset_(prof.logoFileId, warn, 'school logo'), sign = rpdfAsset_(prof.signatureFileId, warn, 'signature'), stamp = rpdfAsset_(prof.stampFileId, warn, 'school stamp');
  var iLogo = logo ? pdfAddImage_(doc, logo) : -1, iSign = sign ? pdfAddImage_(doc, sign) : -1, iStamp = stamp ? pdfAddImage_(doc, stamp) : -1;
  if (!prof.schoolName) warn.push('School name is not set (Settings → School Profile).'); if (!sign) warn.push('No signature image is set; the signature box is left blank for signing.'); if (!stamp) warn.push('No school stamp image is set.');
  var qrOk = !!props_().getProperty('FRONTEND_URL'); if (!qrOk) warn.push('FRONTEND_URL is not configured, so the QR code was left out.');
  var addr = [prof.address, prof.district, prof.state, prof.pinCode].filter(function (x) { return x; }).join(', ');
  snaps.forEach(function (it, idx) {
    var s = it.snap, st = s.student, pg = pdfPage_(doc), y = M;
    if (logo) { var sc = Math.min(54 / logo.w, 54 / logo.h); pdfImage_(doc, pg, iLogo, M, y + (54 - logo.h * sc) / 2, logo.w * sc, logo.h * sc); }
    pdfText_(doc, pg, M, y + 16, pdfFit_(prof.schoolName || 'School name not set', 17, true, W - 130), 17, true, 'center', W);
    pdfText_(doc, pg, M, y + 31, pdfFit_(addr, 9, false, W - 130), 9, false, 'center', W);
    if (prof.schoolCode) pdfText_(doc, pg, M, y + 43, 'School code: ' + prof.schoolCode, 8.5, false, 'center', W);
    pdfLine_(doc, pg, M, y + 62, M + W, y + 62, 1);
    pdfText_(doc, pg, M, y + 82, 'STATEMENT OF MARKS', 14, true, 'center', W); pdfText_(doc, pg, M, y + 98, pdfFit_(s.evaluation.name + '  |  Academic Year ' + s.academicYear, 10.5, false, W), 10.5, false, 'center', W);
    y += 112;
    var info = [['Student name', st.fullName], ['Student ID', st.studentId], ['Class / Section', st.className + (st.sectionName ? ' / ' + st.sectionName : '')], ['Roll number', st.rollNo]];
    if (st.fatherName !== undefined || st.motherName !== undefined) info.push(["Father's name", st.fatherName || '—'], ["Mother's name", st.motherName || '—']);      // public PDFs omit these rows unless the school enabled publicShowParents
    info.forEach(function (r, i) { var cx = M + (i % 2) * (W / 2), cy = y + Math.floor(i / 2) * 16; pdfText_(doc, pg, cx, cy, r[0] + ':', 9, true); pdfText_(doc, pg, cx + 78, cy, pdfFit_(String(r[1] === null || r[1] === undefined || r[1] === '' ? '—' : r[1]), 9.5, false, W / 2 - 84), 9.5, false); });
    y += 56;
    var cols = [{ h: 'Subject', w: 150, a: 'left' }, { h: 'Theory', w: 68, a: 'center' }, { h: 'Practical', w: 68, a: 'center' }, { h: 'Full marks', w: 56, a: 'center' }, { h: 'Obtained', w: 56, a: 'center' }, { h: '%', w: 50, a: 'center' }, { h: 'Grade', w: 0, a: 'center' }];
    var used = 0; cols.slice(0, 6).forEach(function (c) { used += c.w; }); cols[6].w = W - used;
    var rowH = s.subjects.length > 14 ? 17 : 21, hx = M; cols.forEach(function (c) { pdfRect_(doc, pg, hx, y, c.w, 22, 0.8); pdfText_(doc, pg, hx, y + 14.5, c.h, 9, true, 'center', c.w); hx += c.w; }); y += 22;
    var num = function (v) { return v === null || v === undefined || v === '' ? '—' : String(v); };
    s.subjects.forEach(function (z) {
      var cells = [z.name, z.fullTheory === null ? '—' : num(z.theory) + ' / ' + z.fullTheory, z.fullPractical === null ? '—' : num(z.practical) + ' / ' + z.fullPractical, num(z.full), num(z.obtained), z.percentage === null ? '—' : z.percentage, num(z.grade)], cx = M;
      cols.forEach(function (c, i) { pdfRect_(doc, pg, cx, y, c.w, rowH, 0.5); pdfText_(doc, pg, cx + (i === 0 ? 4 : 0), y + rowH / 2 + 3.2, pdfFit_(String(cells[i]), 9, false, c.w - 6), 9, false, i === 0 ? 'left' : 'center', c.w); cx += c.w; }); y += rowH;
    });
    pdfRect_(doc, pg, M, y, W, 24, 0.9); pdfText_(doc, pg, M + 4, y + 16, 'GRAND TOTAL', 10, true); pdfText_(doc, pg, M + 150 + 68 + 68, y + 16, num(s.fullMarks), 10, true, 'center', 56); pdfText_(doc, pg, M + 150 + 68 + 68 + 56, y + 16, num(s.total), 10, true, 'center', 56);
    pdfText_(doc, pg, M + 150 + 68 + 68 + 112, y + 16, s.percentage === null ? '—' : s.percentage, 10, true, 'center', 50); pdfText_(doc, pg, M + 150 + 68 + 68 + 162, y + 16, num(s.grade), 10, true, 'center', W - 150 - 68 - 68 - 162); y += 40;
    var res = s.status === 'COMPLETE' ? 'Result published' : s.status === 'PASS' ? 'PASS' : s.status === 'FAIL' ? 'FAIL' : s.status;
    pdfText_(doc, pg, M, y, 'Overall percentage: ' + s.percentage + '%     Overall grade: ' + num(s.grade) + '     Result: ' + res + (s.rank ? '     Rank: ' + s.rank + (s.rankIsTie ? ' (shared)' : '') : ''), 10.5, true); y += 16;
    (s.failReasons || []).slice(0, 3).forEach(function (r) { pdfText_(doc, pg, M, y, pdfFit_(r, 9, false, W), 9, false); y += 12; });
    if ((s.remarks || []).length) { pdfText_(doc, pg, M, y + 6, 'Remarks:', 9.5, true); y += 20; s.remarks.slice(0, 3).forEach(function (r) { pdfWrap_(r, 9.5, W - 10).slice(0, 2).forEach(function (ln) { pdfText_(doc, pg, M + 8, y, ln, 9.5, false); y += 12; }); }); }
    // signature, stamp, QR block anchored near the bottom
    var by = 842 - M - 150;
    if (sign) { var ss = Math.min(110 / sign.w, 42 / sign.h); pdfImage_(doc, pg, iSign, M + 20, by + (42 - sign.h * ss), sign.w * ss, sign.h * ss); }
    pdfLine_(doc, pg, M + 10, by + 48, M + 150, by + 48, 0.6); pdfText_(doc, pg, M + 10, by + 60, pdfFit_(prof.headName || 'Headmaster / Principal', 9.5, true, 150), 9.5, true); pdfText_(doc, pg, M + 10, by + 72, 'Headmaster / Principal', 8.5, false);
    if (stamp) { var ts = Math.min(80 / stamp.w, 80 / stamp.h); pdfImage_(doc, pg, iStamp, M + 190, by - 4, stamp.w * ts, stamp.h * ts); } else pdfText_(doc, pg, M + 190, by + 40, '(School stamp)', 8.5, false);
    var url = verifyUrl_(it.token);
    if (url) { var q = qrEncode_(url), mod = 2.6, qz = 4, tot = (q.size + 2 * qz) * mod, qx = M + W - tot, qy = by - 10; pdfRect_(doc, pg, qx, qy, tot, tot, 0.3);
      for (var r = 0; r < q.size; r++) for (var c = 0; c < q.size; c++) if (q.modules[r][c]) pdfFill_(doc, pg, qx + (c + qz) * mod, qy + (r + qz) * mod, mod, mod);
      pdfText_(doc, pg, qx - 20, qy + tot + 10, 'Scan to verify this result', 8, false, 'center', tot + 40); }
    pdfText_(doc, pg, M, 842 - M - 38, pdfFit_('Verification code: ' + String(it.token).substring(0, 19) + '…   Published: ' + String(it.publishedAt).substring(0, 10), 7.5, false, W), 7.5, false);
    pdfText_(doc, pg, M, 842 - M - 27, pdfFit_('This is a computer-generated statement of a published result. Its validity can be confirmed using the QR code or the school\'s result website.', 7.5, false, W), 7.5, false);
    pdfLine_(doc, pg, M, 842 - M - 16, M + W, 842 - M - 16, 0.4); pdfText_(doc, pg, M, 842 - M - 5, pdfFit_(footer, 8, false, W - 100), 8, false); pdfText_(doc, pg, M, 842 - M - 5, 'Page ' + (idx + 1) + ' of ' + snaps.length, 8, false, 'right', W);
  });
  if (doc.lost) warn.push(doc.lost + ' character(s) in a script the PDF fonts do not cover (only Latin and Bengali are supported) were printed as "?".');
  return { bytes: pdfFinish_(doc, opts.title || 'Result'), pages: snaps.length, warnings: warn };
}

function rpdfSnaps_(rows) { return rows.map(function (r) { return { snap: JSON.parse(r.snapshotJson), token: r.verificationToken, publishedAt: r.publishedAt, version: Number(r.version) }; }); }
function rpdfApplyRank_(items) { var rp = settingGet_('meritListPublic', false) === true; if (!rp) items.forEach(function (it) { it.snap.rank = null; it.snap.rankIsTie = false; }); return items; }

/** Admin: student (one or all published evaluations), a class, or a whole evaluation. */
function resultsPdf_(p, session) {
  var rows = dbAll_('Published_Results').filter(function (r) { return r.validityStatus === SNAP_VALID; }), evs = {}; dbAll_('Evaluations').forEach(function (e) { evs[e.EvaluationId] = e; });
  rows = rows.filter(function (r) { return evs[r.evaluationId] && evs[r.evaluationId].status === EVAL_STATUS.PUBLISHED; });
  var label;
  if (p.studentId) { var sid = vStr_(p.studentId, 'Student ID', 30, true); rows = rows.filter(function (r) { return lc_(r.studentId) === lc_(sid); }); if (p.evaluationId) rows = rows.filter(function (r) { return r.evaluationId === vId_(p.evaluationId, 'Evaluation'); }); label = 'Student_' + sid; }
  else { vId_(p.evaluationId, 'Evaluation'); rows = rows.filter(function (r) { return r.evaluationId === p.evaluationId; }); label = 'Evaluation_' + evs[p.evaluationId].sequence;
    if (p.classId) { vId_(p.classId, 'Class'); var cl = dbFind_('Classes', p.classId); if (!cl) bad_('Class is not valid.'); rows = rows.filter(function (r) { var s = JSON.parse(r.snapshotJson).student; return s.className === cl.className; }); label += '_Class_' + cl.className; } }
  if (!rows.length) bad_('There are no published results for this selection.');
  if (rows.length > RPDF_MAX_PAGES) bad_('That is ' + rows.length + ' results; choose a class or a single student (limit ' + RPDF_MAX_PAGES + ' per file).');
  var items = rpdfApplyRank_(rpdfSnaps_(rows)).sort(function (a, b) { return a.snap.evaluation.sequence - b.snap.evaluation.sequence || String(a.snap.student.className).localeCompare(String(b.snap.student.className)) || String(a.snap.student.sectionName).localeCompare(String(b.snap.student.sectionName)) || Number(a.snap.student.rollNo) - Number(b.snap.student.rollNo); });
  var out = resultPdfBuild_(items, { title: 'Result' });
  dbInsert_('Document_Log', { docType: 'RESULT_PDF', fileId: '', params: JSON.stringify({ scope: label, pages: out.pages }), createdAt: nowIso_(), actor: session.email }, 'doc');
  audit_(session.email, 'RESULT_PDF_GENERATED', 'Evaluations', p.evaluationId || '', { scope: p.studentId ? 'student' : p.classId ? 'class' : 'evaluation', pages: out.pages });
  return ok_({ fileName: 'Result_' + label.replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf', base64: Utilities.base64Encode(out.bytes), pages: out.pages, warnings: out.warnings });
}
