# Deployment (stages 1–3)

## 1. Backend (Apps Script)
1. Sign in as the **school's owner Google account** (enable 2-step verification).
2. Create a new Apps Script project; copy every file in `backend/` into it (`.gs` files).
3. Run `setupDatabase()` once and approve permissions. It creates the **private** master spreadsheet and three private Drive folders.
4. Project Settings → Script Properties, add:
   - `GOOGLE_CLIENT_ID` — OAuth *Web* client ID (Google Cloud Console → Credentials). Add your frontend origin to "Authorized JavaScript origins".
   - `ADMIN_SECRET_KEY` — 20+ random characters. This is the reusable secret key asked on the sign-in page.
   - `FRONTEND_URL` — e.g. `https://yourschool.vercel.app` (password-reset links point here).
5. Run `checkConfiguration()`; `missing` must be empty.
6. Deploy → New deployment → Web app → Execute as **Me**, access **Anyone**. Copy the `/exec` URL.
   This is safe only because the dispatcher in `Api.gs` is an explicit allowlist and every admin action checks a server-side session.

## 2. Frontend (Vercel / Netlify / GitHub Pages)
1. Put the `frontend/` folder in a repo and deploy it as a static site (no build step).
2. Edit `js/config.js`: set `API_URL` (the `/exec` URL) and `GOOGLE_CLIENT_ID`.
3. Open `/admin.html` → Google sign-in → create the administrator (needs the secret key) → sign in.

## 3. First-admin and recovery
- Registration only works while no admin exists and requires the secret key; it is serialised with a script lock.
- Forgot password: Google sign-in → enter secret key → "Forgot password" → email link (30 min, single use) → set a new password.
- If the secret key leaks: change `ADMIN_SECRET_KEY` in Script Properties immediately.

## Honest limits (stages 1–3)
- Sessions live in Apps Script CacheService (max 6 h, may be evicted earlier); the token is kept in browser memory only, so a page refresh requires sign-in again. HttpOnly cookies are not possible with a separately hosted frontend calling Apps Script.
- Password hashing is salted, peppered, iterated HMAC-SHA256 (10,000 rounds); Apps Script has no bcrypt/argon2.
- Apps Script web apps cannot see client IPs, so throttling is per account (lockout after 5 failures for 15 min) rather than per IP.
- The mock-based tests prove logic, not Google's services; run the checklist below on the real deployment.

## Live smoke test
Register → sign out → sign in → wrong password ×5 shows lockout → forgot-password email arrives → reset → sign in with new password → open `admin.html` with a different Google account and confirm it is refused.

## Stages 4–6 additions
- Re-run `setupDatabase()` after pasting the new backend files; it only adds missing settings and never touches data.
- Sign in → **Academic Year** → create the first year (it becomes active and gets the three summative evaluations) → **Classes & Subjects** → "Load default classes 5–9" → **Settings → School Profile** (name, address, logo, signature, stamp).
- Activating or archiving a year asks for your password again.

## Tests
`node tests/auth.test.js` (35), `node tests/stages4-6.test.js` (37), and `python3 tests/ui_smoke.py` (13, real Chrome against the same backend code on a mocked Apps Script). These prove logic and UI behaviour, not Google's own services: run the live smoke test on your real deployment.

## Stages 7–8 additions (students, Excel import/export)

- **Re-run `setupDatabase()`** after pasting the new `.gs` files (new: StudentService.gs, Xlsx.gs, StudentImport.gs). Schema version is 2 (Students has `RecordId` + `StudentId`). Setup refuses to change a sheet that already holds rows under an old layout; on a fresh database there is nothing to migrate.
- Frontend: new `js/students.js`; Students page has three tabs (list, import/export, custom fields).
- **Student ID** is the school's ID, stable across years and immutable. Each academic year has its own student record (class, section, roll).
- **Roll numbers** are unique per class + section among ACTIVE students of a year (archiving frees the number; restoring fails if it was taken).
- **Custom fields** (≤15; text/number/date/choice) belong to the person, not the year, and become extra Excel columns.
- **Import**: .xlsx only, ≤5,000 rows, formulas rejected. The *whole* workbook is validated first; any problem means nothing is written. Commit re-validates under a lock, requires confirmation plus the previewed row count, writes in chunks of 500 and rolls back everything inserted if a chunk fails (`importJob` in System_Settings records state).
- **Export / template** are generated on request and **not saved to Drive** (they hold personal data). Cell text starting with `= + - @` is neutralised.
- Delete is permanent: student must be archived, password re-entered, Student ID typed, and no attendance/marks/results may exist.

Limits: Apps Script runs ≤6 min per call; the 1,200-row test runs in ~0.1 s on the local mock, but real Sheets is slower — keep imports to a class or two at a time if you see timeouts. The mock is not real Google Sheets, so please do a trial import in your own deployment.

Tests: `node tests/stages7-8.test.js` (36 checks), plus `auth.test.js` (35), `stages4-6.test.js` (37), `python3 tests/ui_smoke.py` (19, needs Chrome + Playwright).

## Stage 9 addition (evaluation configuration)

- New backend file `EvaluationService.gs`; new frontend `js/evaluations.js` ("Evaluation Setup" in the menu). No schema change. Re-paste the `.gs` files (Config.gs, SettingsService.gs, Api.gs changed) and redeploy a new Web App version.
- Each academic year has exactly three evaluations (created with the year). You can set exam date and marks deadline (must be inside the year; deadline not before the exam).
- **Full marks** are stored per evaluation + class + subject in `Evaluation_Config`. A subject with no stored row uses the evaluation default: 30 / 50 / 70 (editable under "Default full marks", setting `evaluationDefaultMarks`). Theory-only gets the whole default as theory; practical-only as practical; Theory + Practical splits it in half (30 → 15+15).
- Rules: Theory-only needs practical 0, Practical-only needs theory 0, Theory + Practical needs both ≥ 1; whole numbers 0–500; a save is all-or-nothing. Full marks cannot be lowered below marks already entered for that class.
- If a subject's component type is changed later, any stored full marks that no longer fit are ignored (defaults apply) and flagged "Component changed — review".
- Published evaluations are locked; archived years are read-only. Status changes (Draft → Validated → Published) arrive with the result stages; stage 9 only displays status.
- Later stages must call `evalEffective_(evaluationId, classId, subjectId)` for full marks, never hardcode them.
- Tests: `node tests/stage9.test.js` (17 checks); browser test now 23 checks.

## Stage 10 addition (digital marks entry)

- New backend `MarksService.gs` (also a small `dbUpdateMany_` in Db.gs); new frontend `js/marks.js` ("Marks Entry"). No schema change. Re-paste the `.gs` files and redeploy a new Web App version.
- Pick year, evaluation, class and section (or all). The grid shows every active student of the class and every assigned subject, with separate Theory / Practical boxes where the subject has both. Full marks come from stage 9 (`evalEffective_`).
- **Blank means not entered.** It is never stored or counted as zero; only an explicit `0` is zero. There is no "absent" code yet — a student who missed a paper stays "missing" until the missing-marks stage decides how to treat it.
- Accepted values: numbers 0 to the configured full marks, up to 2 decimals. Text, negative, `1e2`, hex, over-range and marks in a component the subject doesn't have are rejected.
- **Save draft** is all-or-nothing: if any cell is invalid, nothing is saved and the bad cells are highlighted. Each saved cell carries a version; if someone else changed it since you loaded the page, the save is refused and you reload. Changing an already-saved mark writes a before/after row to `Marks_History` (shown with the History button) and the audit log.
- **Submit** works per subject for the whole class (all sections) and only when every active student has every required component. Submitted marks are locked; **Reopen** needs a reason (audited). Submitting never calculates or publishes results.
- Published evaluations and archived years are read-only. A student with marks cannot be deleted (archive instead).
- Concurrency: one admin account and a script lock make this safe; a partial write could only happen if Apps Script itself failed mid-save — reload and save again (saves are idempotent).
- Tests: `node tests/stage10.test.js` (20 checks); browser test now 30 checks. The mock is not real Sheets: try a full class (e.g. 60 students × 9 subjects) in your deployment.

## Stage 11 addition (physical marks-entry register PDF)

- New backend `Pdf.gs` (small PDF writer, no external libraries) and `MarksPdf.gs`; button "Download Physical Marks Entry PDF" on the Marks Entry page. No schema change; re-paste `.gs` files and redeploy.
- Choose only the class (year comes from the page). The PDF is A4 landscape, black on white: school logo, name, address, contact, academic year and class; columns Roll No., Student ID, Full Name, 1st/2nd/3rd Summative (heading shows the class's total full marks from Evaluation Setup) and Notes. Only roll, ID and name are filled; every other cell is blank for handwriting. All active students across sections, sorted by roll number. The heading repeats on every page, rows never split, pages are numbered "Page x of y", and the last page has the full-marks-by-subject note plus teacher signature, date and checked-by lines. The footer text from Settings → PDF & Print is used if set.
- Limits: Latin and Bengali text are supported (see Stage 23); any other script prints as "?" and the download reports how many characters were replaced.
- The file is generated on request and not stored in Drive (it lists students); only a Document_Log entry and an audit entry (class, year, count — no names) are written.
- Tests: `node tests/stage11.test.js` (9 checks; a PDF reader library `pypdf` is used if available); browser test is 31 checks.

## Stage 12 addition (marks Excel import / export)

- New backend `MarksImport.gs`; `Xlsx.gs` now supports protected sheets with unlocked input cells; `MarksService.gs` has a shared write routine (`marksWrite_`) that undoes everything if any write fails. No schema change. Re-paste `.gs` files, redeploy.
- On the Marks Entry page: Download template (identity columns + blank mark cells for the chosen class/evaluation/section), Export current marks, and Check file → Preview → Import.
- The "Marks" sheet has a protected identity block (Roll No, Student ID, Full Name, Section) and unlocked mark cells; one column per applicable component with the full marks in the heading, e.g. `Bengali (Theory /30)`. A "Details" sheet carries year, evaluation, class and a template code. Sheet protection has no password — it prevents accidents, not tampering; the server re-checks every identity cell anyway.
- **Whole workbook is validated first; one bad cell means nothing is imported.** Checked: right workbook for this evaluation + class, headings and full marks unchanged since download, student exists/active in the class, roll/name/section match the saved record, duplicate rows, numbers within 0 and full marks (≤2 decimals), no formulas or text, submitted subjects locked.
- Blank cells never change saved marks and are never zero. Replacing already-saved marks needs a tick-box confirmation after the preview (counts must match the preview, else "preview again"). Old values go to the mark history; audit log records preview, import and export. Imported marks are drafts only.
- Template and export files are generated on request and not saved to Drive (unpublished marks, student names). A failed write is rolled back (`WRITE_FAILED` says everything was undone).
- Limits: 2,000 rows and about 850 KB per file; `.xlsx` only. Test with a full class on your real Sheets.
- Tests: `node tests/stage12.test.js` (20 checks, needs python `openpyxl`); browser test is 34 checks.

## Stage 13 addition (result calculation and grading)

- New backend `ResultService.gs`; new frontend `js/results.js` ("Results & Grading") and a "Results" tab in Settings. No schema change (uses the existing `Results` sheet for DRAFT results). Re-paste `.gs` files and redeploy.
- For each active student of a class and evaluation: per-subject theory/practical/obtained/full marks, subject percentage and grade; grand total, grand full marks, overall percentage and grade; result status. Full marks come from Evaluation Setup, grade bands from Settings → Grades.
- **Missing marks are never zero.** A student with any required component missing is `INCOMPLETE`: no total, percentage or grade, and the page lists exactly what is missing. Only a typed `0` is zero. There is deliberately no "treat missing as zero" switch.
- **Pass/fail is off by default** because the specification does not define a pass mark. Without a rule, complete results show `COMPLETE`. Under Settings → Results you can set an overall pass percentage and/or a minimum per subject; results then show `PASS` / `FAIL` with the reasons.
- Percentages are **truncated** to 2 decimals (never rounded up) and grades use the whole-number part, so 89.99% is `A`, not `A+`. Marks arithmetic uses exact integer maths (27.1 + 0.2 = 27.3).
- "Calculate and save draft results" stores `Results` rows (upsert, no duplicates). The list always recalculates live from saved marks and tells you if the saved draft is out of date (marks, full marks, grade bands or rules changed). Drafts are never public; published snapshots, ranking and the public checker come in later stages. Calculating never changes marks, evaluation status or published data.
- Tests: `node tests/stage13.test.js` (18 checks); browser test is 37 checks.

## Stage 14 addition (ranking, toppers, merit lists)

- New backend `RankingService.gs`; new frontend `js/ranking.js` ("Ranking & Merit List"); a "Public merit list" switch in Settings → Ranking. No schema change: manual tie resolutions use the existing `Rankings` and `Rank_Adjustments` sheets. Re-paste `.gs` files and redeploy.
- Ranking is computed live from saved marks and is **draft-based**; published-snapshot ranking comes with publication (stage 19). Only students with every mark entered are ranked; the rest are counted as "not ranked".
- Highest total is rank 1. **Equal totals share a rank (1, 2, 2, 2, 5) and are flagged; they are never ordered arbitrarily.** Scope is whole class (default) or class + section, from Settings or the page.
- **Manual tie resolution** needs your password again, the full tied group in the order you choose, and a reason (min 5 characters). Ranks become consecutive (2, 3, 4); other students do not move. Every change is in `Rank_Adjustments` (old rank, new rank, reason, who, when) and the Audit Log; a resolution can be removed (also with a reason and audit). If marks later change so the tied group is different, the old resolution is not applied and the tie is flagged again.
- Also: class topper, section toppers, subject toppers, evaluation-wise toppers (tied toppers are all listed); academic-year merit list (total of all three evaluations, only students complete in all three; ties flagged, manual resolution is for single evaluations); overall merit across classes, which compares only students with the **same grand full marks** (classes with different full marks form separate lists).
- Failing students (if a pass rule is set) are still ranked and show their status; there is no rule excluding them.
- Printable merit-list PDF (A4 landscape, school header, tie legend, signature lines, repeated headings, page numbers; same font limits as the register PDF) and Excel export; neither is stored in Drive.
- **Merit lists are private.** The Settings switch only records the school's decision; nothing is public until the public result stage uses it.
- Tests: `node tests/stage14.test.js` (15 checks); browser test is 40 checks.

## Stage 15 addition (attendance)

- New backend `AttendanceService.gs` (+ a generic table-PDF writer `pdfReport_` in `Pdf.gs`); new frontend `js/attendance.js` ("Attendance"). No schema change: it uses the existing `Attendance` and `Attendance_Corrections` sheets. Re-paste `.gs` files and redeploy.
- **Daily entry:** choose year, class (and optional section) and date; every active student starts as "not marked". Status codes and labels come from Settings → Attendance (default P/A/L/E). One record per student per date (session is always `DAY`). Dates outside the academic year or in the future are refused.
- **A date with no record is never an absence.** Blank cells stay blank, and the day is shown as Not recorded / Partly recorded / Complete.
- Saving is **all-or-nothing**: any unknown student or status, or a student listed twice, rejects the whole save. A failed write is undone (`WRITE_FAILED`).
- "Mark the rest as…" fills only students with no record yet, needs you to pick the status and confirm; it never overwrites saved records.
- **Changing a saved status needs a reason** (min 5 characters). Old and new status, reason, user and time go to `Attendance_Corrections` and the audit log. Each record carries a version; if someone else changed it since you loaded the page, your save is refused.
- Archived years are read-only. Students who have attendance cannot be deleted.
- **Percentage** = days with a "counted as present" status ÷ days with a "counted in total" status (Settings decides; e.g. Excused can be left out of the total). Unrecorded dates are never counted. No percentage is shown until a student has at least the configured minimum counted days (default 10). Students below the threshold (default 75%) are listed as "For staff review" only; the wording is deliberately not disciplinary.
- Views: monthly register (students × days), summary for any date range with class average, per-student history with corrections.
- Exports: Excel (register or summary; keep private), a **blank printable register PDF** for a month (names and roll numbers printed, empty day boxes, P/A totals, signature lines) and an attendance summary PDF. PDFs and Excel files are generated on request and not stored in Drive. PDF fonts are Latin-only (Bengali names print as `?`; a warning is shown).
- Limits: 600 entries per save; build a very large class day in sections. Test with a full class on your real Sheets.
- Tests: `node tests/stage15.test.js` (20 checks, needs python `openpyxl` and `pypdf`); browser test is 46 checks.

## Stage 16 addition (missing-marks alerts and result health check)

- New backend `MissingService.gs`; new frontend `js/missing.js` ("Missing Marks" and "Result Health Check" pages) and a "Marks alerts" card on the Dashboard. No schema change (review flag and follow-up note use the existing `reviewed` and `note` columns of `Marks_Submission_Status`). Re-paste `.gs` files and redeploy.
- **Missing marks monitor** (read-only; recalculated every time you open it, so it updates after any correction or import). Counts for an evaluation, per class and overall: students expected / complete / incomplete, overall completion % (entered required components ÷ expected), subject records with no marks row, missing theory components, missing practical components, subjects awaiting submission, and whether the marks deadline has passed. Subjects not assigned to a class are never counted; practical-only subjects never expect theory marks. Blank is never zero.
- Details per class with filters: section, subject, submission status. Lists each student/subject with exactly what is missing (and whether there is no record at all or it is partly entered).
- Actions: **Reviewed** tick and a **follow-up note** (max 300 characters) per class-subject (audited; the note text itself is not copied into the audit log); Excel export; printable **pending-marks register** PDF with a tick column. Files are generated on request and not stored in Drive. Note: submitting a subject resets its Reviewed flag; re-opening a subject overwrites its note with the reopen reason (existing stage 10 behaviour).
- Dashboard alerts: for the active year's unpublished evaluations. CRITICAL = marks deadline passed and marks incomplete; WARNING = incomplete but deadline not reached (or none set); INFO = complete but not all subjects submitted.
- **Result Health Check** (read-only, audited with counts only). Severity levels:
  - Critical (blocks publication): missing marks; marks negative, non-numeric or above full marks; marks in a component a subject does not have; duplicate marks records; duplicate Student IDs; students without name, roll number or a valid section; duplicate roll numbers within a section; saved full marks that do not fit the subject's components; zero full marks; class with students but no subjects; grade bands that leave a percentage 0–100 without a grade; calculation self-check failures (totals, percentage, grade); no active students.
  - Warning: students without date of birth or parent names; subjects complete but not submitted; saved draft results out of date; unresolved tied ranks; outdated tie resolutions; marks for subjects no longer assigned; deadline passed with incomplete marks; ranking could not be checked.
  - Information: draft results never calculated; students not ranked (incomplete); no deadline set; saved full marks for unassigned subjects; evaluation already published.
  - Verdict: `BLOCKED` (any critical), `REVIEW` (warnings only), `READY`. Also shows students checked and students with critical problems, with up to 5 examples per problem; Excel export.
- **No exception policy is configured**: the specification allows a "documented, authorised exception", but none is defined, so critical problems always block. Stage 19 (publication) will re-run this check and refuse to publish while it is `BLOCKED`.
- Not in this stage: remarks management (it belongs with published results, stage 19); filtering by assigned teacher (teacher assignment is part of the later teacher-tracking module).
- Tests: `node tests/stage16.test.js` (16 checks, needs `openpyxl` and `pypdf`); browser test is 53 checks.

## Stage 17 addition (analytics)

- New backend `AnalyticsService.gs`; new frontend `js/analytics.js` ("Analytics", six tabs, inline SVG charts, every chart beside a table). No schema change. Re-paste `.gs` files and redeploy. Everything is read-only and calculated live from **saved marks (draft basis)**; published-snapshot analytics follow publication (stage 19).
- **Grade distribution:** counts and percentages for every configured grade band (in band order, zero counts shown), for the class or one section, per section, per subject, and across academic years (same class name and evaluation number). **The denominator is always stated**: only students with every mark entered are included; students with incomplete marks are excluded and shown separately (subject-wise tables exclude students missing that subject). Result-status distribution is shown too (PASS/FAIL appear only if a pass rule is set in Settings → Results).
- **Class overview:** class average (mean of student percentages, truncated), highest/lowest total and percentage, class topper(s) (ties all listed), per-subject entered/missing counts, average, highest, lowest and topper(s).
- **"Students who may benefit from additional support":** overall or any subject percentage below a threshold (default: the pass percentage if set, otherwise 40; adjustable on the page, not stored). Shown as a prompt for teacher review in neutral wording, only for students with complete marks.
- **Comparisons:** class vs class (one evaluation), evaluation vs evaluation (one class, optional section). Classes and evaluations have different full marks, so the page says to treat percentage comparisons as a guide.
- **Trends:** percentage in each evaluation per student, change (latest complete minus earliest complete, in percentage points), "Higher/Lower/Same" labels, and most-improved students (top 10, ties at the cut-off all shown). Students with fewer than two complete evaluations are not compared. Click a name for the student's performance history (per evaluation and subject).
- **Attendance vs academic performance:** per student: counted/present/absent/excluded days, attendance %, total, marks %, grade, class rank (ties marked). Default attendance period is the year start to the evaluation's exam date (if set and not in the future), otherwise to today; you can change it. Shown clearly: period, instructional days, sample size, exclusions. Students with incomplete marks, or fewer than the configured minimum counted attendance days, are **left out of the comparison, not guessed**. Descriptive results: scatter plot, bands (below threshold / threshold to 90% / 90% and above) with average marks, and a correlation coefficient only when at least 5 students qualify, labelled weak/moderate/strong *association* with the reminder that it does not show cause. Rows get a neutral "for staff review" note when attendance is below the threshold (and below class average); nothing is penalised or labelled. Unrecorded days are never absences. Individual attendance is admin-only (not available to the public checker).
- **What-if calculator:** pick a student, type hypothetical marks (validated against full marks and applicable components), see total, percentage, grade and estimated rank beside the saved result. Plainly labelled HYPOTHETICAL; nothing is written to marks, results or rankings (tested). Estimated rank compares with other students' saved totals; equal totals share a rank.
- Excel exports for grade distribution and attendance-vs-performance (private files; generated on request, not stored in Drive; audited).
- Limits: each analytics call recomputes from the sheets, so very large schools may approach the Apps Script time limit (stage 20 covers performance testing). PDF versions of analytics are not provided.
- Tests: `node tests/stage17.test.js` (14 checks, needs `openpyxl`); browser test is 59 checks.

## Stage 18 addition (public result checker)

- New backend `PublicService.gs` and `ResultSnapshot.gs`; the public page (`index.html`, `js/public.js`) now shows results. New public actions: `public.challenge`, `public.checkResult` (`public.info` now lists published evaluations). Re-paste `.gs` files, redeploy, and re-upload the frontend.
- **What the public sees:** after entering Student ID, date of birth and class (and optionally one evaluation or "All"), the visitor sees each published evaluation as a separate result: student name, ID, class, section, roll, parents' names, academic year, subject-wise theory/practical marks, full marks, obtained marks, grade, grand total, percentage, overall grade, status and remarks. A "Print Result" button prints a clean page. **Download Result PDF and the QR verification page arrive in stage 19.** The date of birth is never sent back.
- **Only published data is ever shown:** the checker reads *published snapshots* (`Published_Results`, validity `VALID`) of evaluations whose status is `PUBLISHED`, for the **active academic year** and **active** students only. Draft marks, unpublished evaluations, withdrawn or superseded snapshots are invisible. A snapshot is a frozen copy: later edits to marks never change what the public sees until the school publishes again (version +1; the old version becomes `SUPERSEDED`). Before anything is published the form is disabled with a clear message.
- **Important:** the administrator "Publish" workflow (health-check gate, confirmation, versioning, rollback, PDFs, QR) is **stage 19**. In this stage no admin screen can publish yet, so the public page will show nothing on a real deployment until then. The publishing building block (`snapshotPublishInternal_`) exists and is tested, but is deliberately not reachable from any API action.
- **Generic failures:** a wrong ID, wrong date of birth, wrong class, unknown ID, inactive student, malformed input, or a result that is not published all return the same message and response shape ("Details could not be verified or the result is unavailable."). Student IDs are matched ignoring case and spaces; DOB and class must match exactly.
- **Abuse protection** (Apps Script cannot see visitor IP addresses, so protection is keyed differently):
  1. *Per submitted Student ID* (whether or not it exists): 5 failed tries lock that ID for 15 minutes with the same "Too many attempts" message for real and made-up IDs. A success resets the count. Side effect: someone can briefly lock a real student out by guessing wrong; this protects against guessing and leaks nothing.
  2. *Global*: after 50 failures in 10 minutes the proof-of-work gets harder, after 200 harder again, and after 1500 the checker answers "busy" until the window passes. Audit entries record lock-outs and abuse levels (hashed key, no ID, DOB or names).
  3. *Proof of work instead of CAPTCHA:* each lookup needs a small computation (a signed, single-use, 5-minute challenge) done automatically by the browser in a moment; it costs automated guessers far more. No third-party service is used. This is "equivalent abuse protection", not a human test; add a real CAPTCHA later if abuse appears.
  - Counters live in Apps Script's cache, so they are best-effort (they can be evicted early); the limits slow guessing but are not a guarantee. Student ID + DOB is a lookup check, not strong authentication.
- **Rank** is shown in a student's result only when Settings → "Public merit list" is on (default off), using the rank frozen in the snapshot.
- The `Published_Results` columns used: `studentId, evaluationId, version, publishedAt, validityStatus (VALID/SUPERSEDED/WITHDRAWN), verificationToken (vt_ + 64 hex, unguessable), snapshotJson`.
- Tests: `node tests/stage18.test.js` (16 checks); the browser test (64 checks) includes the real in-browser proof-of-work, a wrong-DOB attempt, a published result and a check that DOB is not on the page. The browser test uses a test-only seeding endpoint that exists only in `tests/ui-server.js`.

## Stage 19 — Publishing, result PDFs, QR verification, notices, calendar, audit log

**Set before use:** Script Property `FRONTEND_URL` (the public site address, no trailing slash). Result PDFs include a QR code that points to `FRONTEND_URL/verify.html?t=<code>`. Without it the PDF is still produced but the QR code is left out, with a warning. Redeploy the Web App after updating the backend.

**Publishing (Admin → Deployment).**
- Only the active academic year can be published or rolled back.
- Publishing needs a recent password confirmation and the typed word `PUBLISH`.
- The Result Health Check runs first. Any critical problem blocks publishing. Warnings must be acknowledged by ticking the box.
- Publishing creates an immutable snapshot per student with its own QR verification code, locks marks and remarks, and appends to the Deployment Log. Students only ever see published snapshots, never live marks.
- The public page shows the school's notices (title and text) and a **Download Result PDF** button. It uses the same checks as the result page.

**Corrections.** *Open a correction* (reason of at least 10 characters) keeps the published version visible while marks and remarks are edited. The page lists the pending changes. *Publish corrections* creates the next version. Old QR codes then say "replaced by a corrected version". A correction with no changes cannot be published, and one with changes cannot be cancelled.

**Rollback.** Needs the typed word `ROLLBACK` and a reason of at least 5 characters. Results leave the public page and their QR codes show "withdrawn". Marks, students and history are kept. Publishing again creates the next version.

**Remarks.** Up to 3 per student per evaluation, plain text. Pick from the suggested list (Settings key `predefinedRemarks`) or write your own. Remarks lock when published and unlock during a correction.

**Result PDFs.** Admin → Deployment → *Download all result PDFs*, or `publish.pdf` by student, class or evaluation (maximum 300 pages per file). Rank is printed only when the merit list is public. Generated files are not stored in Drive; only a Document_Log entry is kept.

**Notices and calendar.** Notices are plain text, with optional show-from and hide-after dates. Only published, in-date notices appear publicly. Calendar events have a type, start date and optional end date.

**Audit log.** Admin → Audit Log is read-only. There is no action that edits or deletes entries. It can be filtered by date, person, action and record type, and exported to Excel (maximum 5,000 rows). Entries record what happened and which record, never student dates of birth or remark text.

**Known limits.** PDFs support Latin and Bengali; other scripts print as "?". Apps Script's 6-minute limit applies to very large PDF batches. Notices have no attachments. QR codes work up to 213 bytes (about 10 QR versions), which is enough for the verification address.

## Stage 20 — Backup, restore, hard reset, performance, security and final acceptance

### Backups (Admin → Backup & Restore)
- A backup is one `.json` file in the private **backups** Drive folder: every data sheet, a SHA-256 checksum and an HMAC signature. It is stored, read back from Drive and re-checked before it counts as **VERIFIED**. A backup that fails read-back is marked FAILED and removed. The screen never says "success" for an unverified copy.
- **Backups are NOT encrypted.** Apps Script has no maintained encryption library and this system does not invent one. Protection is the private Drive folder, plus the signature, which makes a file that was edited or came from another deployment unrestorable. Downloaded copies contain student data and must be kept private (download needs a fresh password confirmation).
- Never in a backup: the administrator password hash, secrets and the backup history. The audit log is included but is never overwritten by a restore. Files in Drive (logo, signature, stamp, photos) are not included; only their IDs are, and the preview warns if a file can no longer be read.
- **Automatic backups:** *Save schedule* installs a daily timer (needs the Apps Script `script.scriptapp` permission, approved the first time). It makes a backup when one is due, keeps the newest N automatic copies and removes older automatic copies only. Manual and safety copies are never removed. A failed automatic backup sends a plain e-mail to the administrator (no data in it).

### Restore
1. Pick a verified backup (or upload a downloaded file) and read the preview: per-sheet records added / removed / changed, plus warnings (orphaned records, missing Drive files).
2. Type `RESTORE`, confirm the password. The system first makes a verified **safety backup** (`PRE_RESTORE`) and stops if it cannot.
3. Sheets are written one at a time, then every sheet is read back and compared with the backup. Any failure puts the safety backup back automatically.
4. The administrator account, sessions and the audit log are untouched. Restoring across schema versions is refused.
- To move to a new deployment, copy the Script Property `HMAC_PEPPER` too; without it the signature check refuses the file.
- If both the restore and its automatic rollback fail (for example Apps Script is cut off mid-way), the audit log names the safety backup. Restore that one first.

### Hard reset
*Backup & Restore → Hard reset.* Two scopes: **Student and result data only** (keeps classes, subjects, evaluations, settings; all evaluations return to Draft) or **Everything except** school profile, settings, audit log, backup history and your account. It shows exactly what will be removed, makes a verified `PRE_RESET` backup, then needs the typed phrase `RESET ALL DATA` and a fresh password. A failed reset is rolled back. To undo a reset, restore the `PRE_RESET` backup.

### Security (SECURITY.md §14 checklist → `docs/SECURITY_CHECKLIST.md`)
- Run `securityReview()` from the Apps Script editor after deployment. It lists who can open the spreadsheet and each Drive folder and flags anything that is not private.
- **Idle sign-out:** a session ends after 60 minutes without a request (absolute limit 6 hours). Unsaved typing is lost if the session ends, so save marks regularly.
- **Frontend hosting:** each page carries a Content-Security-Policy (no inline scripts, no plugins, only Google sign-in and Apps Script may be contacted). `frontend/vercel.json` and `frontend/_headers` add the headers a `<meta>` tag cannot (`frame-ancestors`, HSTS, nosniff). GitHub Pages cannot set headers: prefer Vercel, Netlify or Cloudflare Pages for the admin site.
- Web App deployment: *Execute as* **you**, *Who has access* **Anyone** (the app authorises every admin call itself; there is no per-user Google check at this layer).
- Request size: 1.5 MB for all actions except backup preview/restore, which allow up to 20 MB.

### Performance (`node tests/perf.test.js`, `perfProbe()`)
The test uses 1,000 students, 5 classes, two evaluations, ~15,600 mark rows. The mock has no network delay, so the figures that matter are **spreadsheet calls**: on real Google Sheets each costs roughly 0.1–1 s. Run `perfProbe()` in the editor to measure your own spreadsheet and see the estimate.

| Operation | Sheet calls | Note |
|---|---|---|
| Open marks page (class of 200) | 27 | |
| Save 300 marks | 33 | scattered rows are written as one block |
| Results / ranking, one class | 29 / 30 | |
| Health check, whole evaluation | 196 | |
| Publish 1,000 students | 390 | includes the health check |
| Public result lookup | 6 | |
| Result PDFs, one class of ~200 | 9 | file ≈ 5.7 MB |
| Backup / verify / restore (incl. safety copy) | 21 / 7 / 90 | file ≈ 4.2 MB |

At 0.5 s per call, publishing 1,000 students would take about 3 minutes. Apps Script stops a request at 6 minutes, so a school well beyond ~2,000 students should publish and generate PDFs class by class. This was **not measured on real Sheets** (the build environment has no access to Google); treat the table as an estimate and run `perfProbe()`.

Performance fixes found by this testing: publishing no longer re-reads the academic year for every student (1,386 → 390 calls), and saving scattered marks no longer needs two calls per run of rows (129 → 33).

### Final acceptance
`node tests/acceptance.test.js` runs one school year end to end (19 steps, listed in `docs/TEST_RESULTS.md`). The whole suite: `tests/run_all.sh`.

## Stage 21 — Examinations, answer scripts, teacher tracker, and fixes

**New sheets used** (already in the schema; nothing to migrate): `Exam_Timetable`, `Exam_Rooms`, `Seating_Allocations`, `Exam_Attendance`, `Answer_Scripts`, `Teacher_Assignments`. Redeploy the Apps Script project (new files `ExamService.gs`, `ScriptService.gs`) and the frontend (`js/exams.js`).

**Backups are now gzip-compressed** in Drive (`*.json.gz`). Older plain `.json` backups and uploads of either kind still restore. Read-back verification runs on the decompressed content. If `Utilities.gzip` ever misbehaves in your account, create a backup and check that its status is VERIFIED before relying on it.

**Encrypted downloads:** type a passphrase in *Backup & Restore → Download encryption* before pressing Download. The file is encrypted in the browser (AES-256-GCM, PBKDF2-SHA256, 250,000 rounds) and named `*.enc.json`. To restore it, choose the file and type the same passphrase. The passphrase is never sent to the server and cannot be recovered. The copy kept in Drive is **not** encrypted.

**Unsaved marks safety copy:** typed-but-unsaved marks are kept in the browser tab's session storage (student IDs and values only). After the page is reloaded or the session expires you are offered *Restore them / Discard*. It is cleared when the tab closes, when marks are saved, or on sign-out.

### Known limits (not changed in this stage)
- **Publishing very large schools** is still one run; it was measured at 1,000 students. Run `perfProbe()` on your own deployment.
- **Stage 17 intermittent failure:** not reproduced in 27 further runs; no cause found.
- Real-Google checks (`securityReview()`, `perfProbe()`, a restore drill) must still be run by you.

## Stage 22 — E-mail and Firebase push notifications (all free)

**What it does:** every audited action (about 150 kinds) can notify the admin by e-mail and by browser push. Chosen events can also e-mail students. Everything is switched per event under *Notifications*; at first only the useful ones are on (security alerts, publishing, marks submitted/reopened, backups and restores, failures, imports, deletions, exam timetable/seating, answer scripts, notices).

**E-mail (no setup beyond authorising):** uses Google's `MailApp` from Apps Script. Redeploy the web app as a **new version** and run any function once from the editor so Google asks you to authorise sending e-mail and external requests. Free limits: about **100 recipients/day on a personal Google account, 1,500 on Google Workspace**. The system keeps a reserve, caps admin e-mails per day (default 40, changeable), collapses floods (the same event more than 5 times in 10 minutes is not sent again) and says in the delivery log when the quota stopped something.

**Student e-mails:** in *Students → Custom fields* add a field of type **E-mail** (for example “Guardian e-mail”), then fill it for students. Students are mailed only for: results published or corrected, a published notice, exam time table added/changed for their class, and a seating plan for their paper. Mail is sent in BCC groups, is generic (no name, marks, rank or date of birth) and never goes to archived students. Drafts and future-dated notices are not announced.

**Browser push with Firebase Cloud Messaging (free Spark plan):**
1. Firebase console → *Add project* (no billing needed).
2. *Project settings → General → Your apps → Web (</>)* → register an app → copy the config into `frontend/js/firebase-config.js` (these values are public). Then *Project settings → Cloud Messaging → Web Push certificates → Generate key pair* and put it in `vapidKey`.
3. *Project settings → Service accounts → Generate new private key*. Open the downloaded JSON, copy **all** of it into Apps Script → Project Settings → Script Properties → `FCM_SERVICE_ACCOUNT`. Never commit or share this file.
4. Redeploy the frontend (new files: `firebase-messaging-sw.js`, `js/firebase-config.js`, `js/notify.js`) and the Apps Script web app.
5. Open *Notifications* → **Turn on push on this device** → allow notifications → **Send test push**. Repeat on each device (max 10). On iPhone/iPad, web push only works after “Add to Home Screen” (iOS 16.4+).

**Security notes:** push messages carry only a generic title and the event name. Device tokens and the delivery log are kept in Script Properties, not in the database or backups; the service account never leaves the server. The page loads Firebase's SDK from `www.gstatic.com` (allowed in the CSP of `admin.html` only). Adding extra admin e-mail addresses needs a recent password check. A failing or exhausted e-mail/push service never fails or slows the action beyond the send itself.

**Limits:** push needs the browser to be able to receive messages (Chrome, Edge, Firefox, Safari 16.4+). It cannot be tested outside Google, so the mock tests prove the request format and handling, not delivery: use *Send test push* on the real deployment. Scheduled backups send their alerts when the trigger runs. SMS and WhatsApp are not included (not free).

## Stage 23 — Bengali in PDFs, and optional CAPTCHA (Cloudflare Turnstile)

### Bengali text in every PDF
- Names, school name, address and any other text in **Bengali (U+0980–09FF)** now print correctly in all PDFs (result, merit list, registers, timetable, seating, attendance). Latin text still uses Helvetica; the Bengali font is embedded only in PDFs that contain Bengali, so other PDFs do not grow (the font adds about 80 KB).
- Apps Script has no text shaper, so `BengaliShaper.gs` implements Bengali OpenType shaping itself (conjuncts, reph, ya-phala, vowel signs placed before the consonant, nukta, marks) using the font's own GSUB/GPOS tables. The font is **FreeSerif** (GNU GPLv3 with the font-embedding exception, so embedding it in a PDF is allowed; keep this note if you redistribute the source). `tools/build_bengali.py` regenerates `BengaliFont.gs` from the font file.
- Copying text from the PDF or searching it gives the original Bengali (ActualText is stored).
- Bengali is drawn about 15% larger than Latin to look balanced. Text cut off at a cell edge may end between a consonant and its vowel sign.
- **Verified:** the shaper's output was compared glyph-by-glyph with Chromium's (HarfBuzz) rendering of the same font on 82 words and conjuncts (average overlap 0.94, none below 0.90; run `tests/bengali_visual.py` after `tools/build_bengali.py`). PDFs were rendered and text-extracted with poppler. **Not verified:** other viewers (some old mobile PDF apps), and very rare conjuncts outside the test list; report a wrongly joined word and it can be added to the list.

### Optional CAPTCHA on the public result check (free)
It is **off** until you set it up; the signed proof-of-work, per-student throttling and generic failure messages stay on either way.
1. Sign in at dash.cloudflare.com (free) → Turnstile → Add widget. Domain: your frontend host (for example `yourname.github.io`). Mode: Managed. Copy the **Site key** and the **Secret key**.
2. Put the site key in `frontend/js/captcha-config.js` (`window.TURNSTILE_SITE_KEY = "…"`) and redeploy the frontend. The site key is public by design.
3. In Apps Script → Project Settings → Script Properties add `TURNSTILE_SECRET` = the secret key. Never put it in the frontend, the sheet or the repository.
4. Open the public page: the Turnstile box appears above the message line. Each result check or PDF download needs a fresh pass (it resets automatically).
- **Emergency off switch:** delete the `TURNSTILE_SECRET` property. If Cloudflare is unreachable, checks fail closed (students see "Please complete the verification and try again") until you remove the secret.
- Limits: at most 60 verifications per minute are sent to Cloudflare (protects the free UrlFetch quota). The secret key must be 8–200 printable characters without spaces or the layer stays off. Tested against a simulated Turnstile, not against Cloudflare itself.

## Stage 24 — Security hardening and production readiness

### What the security architecture is now
- **Sign-in has three factors:** a Google account that matches the registered administrator (ID token verified server-side with Google: issuer, audience = your OAuth client ID, verified e-mail, expiry), the administrator password, and the secret key (Script Property `ADMIN_SECRET_KEY`).
- **Passwords** are stored as `v1$<iterations>$<salt>$<hash>`: salted, iterated HMAC-SHA256 with a server-side pepper (`HMAC_PEPPER`). Apps Script has no PBKDF2/bcrypt/argon2, so this is the strongest practical construction there, but it is weaker against offline guessing than a memory-hard hash if both the spreadsheet *and* the pepper leak. Use a long password. Hashes with an older version or lower iteration count are upgraded on the next successful login; nobody is locked out.
- **Brute-force protection:** 5 wrong attempts lock that account for 15 minutes (correct credentials are refused during the lock); each Google sign-in step allows only 8 password/key attempts and is then destroyed; a stage-1 token can be used once; failures across the system raise audit alerts (`AUTH_ATTACK_LEVEL`) at 20 and 100 per 15 minutes; more than 30 invalid Google tokens per minute stop calls to Google until the next minute (protects the daily URL-fetch quota).
- **ID-token cache:** a successfully verified token is remembered for at most 5 minutes (never longer than its own expiry), keyed by its SHA-256 digest; the raw token is never stored, and a cache hit still re-checks expiry and the configured client ID.
- **Sessions:** random 256-bit tokens held only as hashes in the script cache; 60-minute idle timeout, 6-hour absolute limit (the Apps Script cache maximum), password re-entry (valid 5 minutes) for destructive actions. **Sign out everywhere** (Settings → Security) and a password reset both invalidate every session at once.
- **Per-source throttling is not possible** in an Apps Script web app: Google does not tell the script the caller's IP address. Throttling is therefore per account, per student ID (public check), per sign-in step and global.
- **Public result page** returns only: student ID, name, class, section, roll number, marks, grades, status and (if the school allowed it) rank. Parent names are **off by default** (Settings → Ranking → "Parent names on public results"); date of birth, contact details, internal record IDs and Drive IDs are never returned. Every unsuccessful lookup (unknown ID, wrong DOB, wrong class, unpublished, withdrawn, malformed) gives the identical reply; unpublished results cannot be reached. QR verification is unchanged and shows no student details.
- **Drive sharing review** (Settings → Security → *Run Drive sharing review*, or run `securityReview` in the Apps Script editor): read-only. Checks the master spreadsheet, the private-files, generated-files (PDFs, exports) and backups folders **and every file and sub-folder inside them (first 400 items per folder)**. A finding is raised for link/public/domain sharing, for **any individual viewer or editor** who is not the script owner or listed in the optional Script Property `ALLOWED_DRIVE_USERS` (comma-separated e-mails), and a warning for items owned by someone else. Output shows masked e-mails (`a***@gmail.com`) and the last six characters of file IDs; it never changes a permission or removes anyone. It cannot see access through shared drives or Google Groups, and cannot check the Web App deployment settings.

### Google OAuth configuration (unchanged, re-stated)
Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web). Authorised JavaScript origins: your frontend URL. Copy the client ID into the Script Property `GOOGLE_CLIENT_ID` and into `frontend/js/config.js`. No client secret is used or needed.

### Backups — what is and is not encrypted
- **Google Drive backups (manual and scheduled) are NOT encrypted by this system.** They are gzip files, checksummed and HMAC-signed (tampering is detected), stored in the private backups folder. Anyone who can open that folder or the Google account can read them.
- **Optional browser downloads can be encrypted:** type a passphrase before pressing Download (AES-256-GCM, PBKDF2-SHA256, 250,000 rounds, done in your browser). The passphrase is never sent to the server and cannot be recovered.
- A new backup is always a new Drive file; an existing verified backup is never overwritten. Only *scheduled* backups beyond the keep-count are moved to trash, and only after newer verified ones exist. A restore first takes a verified safety backup and rolls back automatically if it fails part-way; hard reset needs the password, a typed phrase and a verified backup.

### Running the tests
```
bash tests/run_all.sh          # every suite; exit status 0 only if ALL pass; summary in tests/last_run.txt
node tests/stage24.test.js     # one suite
```
Needs `node` ≥ 18, `python3` with `openpyxl pypdf opencv-python playwright`, Chromium for Playwright (`playwright install chromium`) and poppler (`pdftotext`, `pdftoppm`). `run_all.sh` returns non-zero when a suite fails, crashes, is missing or prints no result line, and says **NOT RUN** (and fails) if Playwright or Chromium is missing — it never reports a skipped browser suite as passed. `bash tests/runner_selftest.sh` proves this behaviour. All tests run against a **simulated** Google (Sheets, Drive, Mail, Cache, Properties, Cloudflare, FCM), so they prove the logic, not Google's services: always finish with the live smoke test on your real deployment.

### Production deployment checklist
1. Deploy the backend as a Web App (Execute as: **Me**, Who has access: **Anyone**). Set all Script Properties listed in SCHEMA.md that apply.
2. Run `setupDatabase` once, then `securityReview` and fix every PROBLEM it prints.
3. Deploy the frontend on HTTPS with the security headers from stage 20; set `frontend/js/config.js` (and `firebase-config.js` / `captcha-config.js` if used).
4. Register the administrator, create and verify a manual backup, enable the scheduled backup, and test one restore preview.
5. Run `perfProbe` in the editor on your real spreadsheet before publishing a large school.
6. Repeat the Drive sharing review after anyone is added to the Drive folders.

### Performance (what was measured and what was not)
See `docs/PERFORMANCE.md`. All timings there are from the **simulated** Apps Script environment on one developer machine; the stable, meaningful number is the **count of spreadsheet calls**, which does not grow with the number of students (batch reads/writes). Real Apps Script speed depends on Google (typically 50–300 ms per spreadsheet call); run `perfProbe` for your own numbers.

### Remaining known limits
- Passwords use iterated HMAC-SHA256, not a memory-hard function (not available in Apps Script).
- No per-IP throttling (Apps Script cannot see IPs).
- Sessions live in the script cache; Google may evict cache entries early, which signs the administrator out (safe direction).
- Public result lookups read the full results sheet; very large schools (many thousands of published results) should keep publishing per evaluation and check `perfProbe`.
- Drive review cannot see Google Group / shared-drive access; Drive backups are unencrypted (see above).
- Not run against real Google, real Cloudflare or real Firebase from this environment.
