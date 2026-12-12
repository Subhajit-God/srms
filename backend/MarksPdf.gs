/** MarksPdf.gs — stage 11: physical marks-entry register (A4 landscape, black & white, blank cells for handwriting). */

function physicalRegisterPdf_(p, session) {
  var y = yearOrThrow_(p.academicYearId); vId_(p.classId, 'Class');
  var cls = dbFind_('Classes', p.classId);
  if (!cls || cls.academicYearId !== y.AcademicYearId) bad_('Class is not valid for this academic year.');
  var secs = {}; dbAll_('Sections').forEach(function (s) { if (s.classId === cls.ClassId) secs[s.SectionId] = s.sectionName; });
  var students = dbAll_('Students').filter(function (s) { return s.academicYearId === y.AcademicYearId && s.classId === cls.ClassId && s.status === STATUS.ACTIVE; })
    .sort(function (a, b) { return (Number(a.rollNo) - Number(b.rollNo)) || String(secs[a.sectionId]).localeCompare(String(secs[b.sectionId])) || String(a.fullName).localeCompare(String(b.fullName)); });
  if (!students.length) bad_('This class has no active students, so there is nothing to print.');
  var evs = dbAll_('Evaluations').filter(function (e) { return e.academicYearId === y.AcademicYearId; }).sort(function (a, b) { return a.sequence - b.sequence; });
  var perEval = evs.map(function (e) {
    var c = evalConfigGet_({ evaluationId: e.EvaluationId }).data.classes.filter(function (x) { return x.id === cls.ClassId; })[0];
    return { name: e.evaluationName, total: c ? c.totalFullMarks : 0, subjects: c ? c.subjects : [] };
  });
  var prof = getProfile_() || {}, pdfCfg = settingGet_('pdfSettings', DEFAULT_SETTINGS.pdfSettings);
  var doc = pdfNew_(842, 595), warnings = [];

  // logo (JPEG, or PNG without transparency); anything else is skipped with a warning
  var logoIdx = -1;
  if (prof.logoFileId) {
    try {
      var img = pdfParseImage_(DriveApp.getFileById(prof.logoFileId).getBlob().getBytes());
      if (img) logoIdx = pdfAddImage_(doc, img); else warnings.push('The school logo uses a format that cannot be placed in the PDF (use a JPEG or a PNG without transparency). The register was made without it.');
    } catch (e) { warnings.push('The school logo could not be read, so the register was made without it.'); }
  }
  var logoDims = logoIdx >= 0 ? doc.images[logoIdx] : null;

  var M = 36, W = 842 - 2 * M, ROW = 28, THEAD = 34, FOOT = 26;
  var cols = [{ k: 'roll', w: 44 }, { k: 'sid', w: 92 }, { k: 'name', w: 206 }, { k: 'e0', w: 74 }, { k: 'e1', w: 74 }, { k: 'e2', w: 74 }];
  var used = 0; cols.forEach(function (c) { used += c.w; }); cols.push({ k: 'notes', w: W - used });
  var contactBits = [];
  if (prof.phone) contactBits.push('Phone: ' + prof.phone); if (prof.email) contactBits.push('Email: ' + prof.email); if (prof.website) contactBits.push('Website: ' + prof.website);
  var addr = [prof.address, prof.district, prof.state, prof.pinCode].filter(function (x) { return x; }).join(', ');
  var schoolName = prof.schoolName || 'School name not set';
  if (!prof.schoolName) warnings.push('School name is not set. Fill in School Profile in Settings and download again.');

  // footnote: full marks by subject (only needed because full marks can differ by subject)
  var foot = [];
  perEval.forEach(function (e) { pdfWrap_(e.name + ' — full marks by subject: ' + e.subjects.map(function (s) { return s.name + ' ' + s.total; }).join(', ') + '.', 7.5, W).forEach(function (l) { foot.push(l); }); });
  var SIG = 62 + foot.length * 10;

  var firstTop = 36 + (logoDims ? 0 : 0), hdr1 = 104, hdrN = 42, avail = function (first) { return 595 - 2 * M - FOOT - (first ? hdr1 : hdrN) - THEAD; };
  var pages = [], i = 0;
  while (i < students.length || !pages.length) {
    var cap = Math.max(1, Math.floor(avail(!pages.length) / ROW)); pages.push(students.slice(i, i + cap)); i += cap;
  }
  var last = pages[pages.length - 1], usedLast = last.length * ROW, availLast = avail(pages.length === 1);
  if (availLast - usedLast < SIG) pages.push([]);                 // signature block would not fit: put it on its own page

  var totalPages = pages.length;
  pages.forEach(function (rows, pi) {
    var pg = pdfPage_(doc), top = M, first = pi === 0;
    if (first) {
      var textX = M, textW = W;
      if (logoDims) { var bx = 54, sc = Math.min(bx / logoDims.w, bx / logoDims.h), lw = logoDims.w * sc, lh = logoDims.h * sc; pdfImage_(doc, pg, logoIdx, M, top + (bx - lh) / 2, lw, lh); }
      pdfText_(doc, pg, textX, top + 14, pdfFit_(schoolName, 16, true, textW - 130), 16, true, 'center', textW);
      pdfText_(doc, pg, textX, top + 28, pdfFit_(addr, 9, false, textW - 130), 9, false, 'center', textW);
      if (contactBits.length) pdfText_(doc, pg, textX, top + 40, pdfFit_(contactBits.join('   |   '), 9, false, textW - 130), 9, false, 'center', textW);
      pdfText_(doc, pg, textX, top + 62, 'PHYSICAL MARKS ENTRY REGISTER', 12, true, 'center', textW);
      pdfText_(doc, pg, textX, top + 80, 'Academic Year: ' + y.label + '        Class: ' + cls.className + '        Students: ' + students.length, 10, false, 'center', textW);
      top += hdr1;
    } else {
      pdfText_(doc, pg, M, top + 12, pdfFit_(schoolName, 10, true, W / 2), 10, true);
      pdfText_(doc, pg, M, top + 12, 'Physical Marks Entry Register  |  Academic Year ' + y.label + '  |  Class ' + cls.className, 9, false, 'right', W);
      pdfLine_(doc, pg, M, top + 20, M + W, top + 20, 0.5);
      top += hdrN;
    }
    // table heading (repeated on every page)
    var x = M, heads = ['Roll No.', 'Student ID', 'Full Name'].concat(perEval.map(function (e) { return e.name.replace(' Evaluation', ''); })).concat(['Notes']);
    cols.forEach(function (c, ci) {
      pdfRect_(doc, pg, x, top, c.w, THEAD, 0.8);
      var cx = x, hd = heads[ci];
      if (c.k.charAt(0) === 'e') { pdfText_(doc, pg, cx, top + 14, pdfFit_(hd, 8.5, true, c.w - 4), 8.5, true, 'center', c.w); pdfText_(doc, pg, cx, top + 27, '(Max ' + perEval[Number(c.k.charAt(1))].total + ')', 8, false, 'center', c.w); }
      else pdfText_(doc, pg, cx, top + 21, hd, 9, true, 'center', c.w);
      x += c.w;
    });
    var ry = top + THEAD;
    rows.forEach(function (s) {                                       // each row is one rectangle row; rows never split across pages
      var cx = M;
      cols.forEach(function (c) {
        pdfRect_(doc, pg, cx, ry, c.w, ROW, 0.6);
        if (c.k === 'roll') pdfText_(doc, pg, cx, ry + 18, String(s.rollNo), 10, false, 'center', c.w);
        else if (c.k === 'sid') pdfText_(doc, pg, cx + 4, ry + 18, pdfFit_(s.StudentId, 9.5, false, c.w - 8), 9.5, false);
        else if (c.k === 'name') pdfText_(doc, pg, cx + 4, ry + 18, pdfFit_(s.fullName, 10, false, c.w - 8), 10, false);
        cx += c.w;
      });
      ry += ROW;
    });
    if (pi === totalPages - 1) {                                     // final page: footnote + signature and date
      var sy = Math.max(ry + 12, ry);
      foot.forEach(function (l, k) { pdfText_(doc, pg, M, sy + 8 + k * 10, l, 7.5, false); });
      var by = sy + 8 + foot.length * 10 + 30;
      pdfText_(doc, pg, M, by, 'Teacher\'s signature: ____________________________', 10, false);
      pdfText_(doc, pg, M + 330, by, 'Date: ______________', 10, false);
      pdfText_(doc, pg, M + 500, by, 'Checked by: ____________________', 10, false);
    }
    pdfLine_(doc, pg, M, 595 - M - 14, M + W, 595 - M - 14, 0.4);
    pdfText_(doc, pg, M, 595 - M - 3, pdfFit_(pdfCfg.footerText || '', 8, false, W - 140), 8, false);
    pdfText_(doc, pg, M, 595 - M - 3, 'Page ' + (pi + 1) + ' of ' + totalPages, 8, false, 'right', W);
  });
  if (doc.lost) warnings.push(doc.lost + ' character(s) in a script the PDF fonts do not cover (only Latin and Bengali are supported) were printed as "?".');
  var bytes = pdfFinish_(doc, 'Physical Marks Entry Register - Class ' + cls.className + ' - ' + y.label);
  var name = 'Physical_Marks_Register_Class_' + cls.className.replace(/[^A-Za-z0-9_-]/g, '_') + '_' + y.label.replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf';
  dbInsert_('Document_Log', { docType: 'PHYSICAL_MARKS_REGISTER', fileId: '', params: JSON.stringify({ year: y.label, class: cls.className, students: students.length }), createdAt: nowIso_(), actor: session.email }, 'doc');
  audit_(session.email, 'PHYSICAL_MARKS_PDF_GENERATED', 'Classes', cls.ClassId, { year: y.label, students: students.length, pages: totalPages });
  return ok_({ fileName: name, base64: Utilities.base64Encode(bytes), pages: totalPages, students: students.length, warnings: warnings });
}
