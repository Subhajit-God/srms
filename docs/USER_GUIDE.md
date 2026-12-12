# Administrator guide

Open the admin site, sign in with Google, then enter your password and secret key. The menu on the left is in the order you normally work.

## Once, at the start of a year
1. **School profile** — name, address, logo, signature, stamp. **Academic years** — create the year, set it active. **Classes & subjects** — check sections and subjects. **Evaluation setup** — marks and weighting for each evaluation.
2. **Students** — add one by one, or *Download template → fill → Check file → Import*. Nothing is saved until you confirm the preview.

## During the year
- **Attendance** — pick class and date, mark, save. Blank means "not taken", never "absent".
- **Marks entry** — type marks, or print the **physical entry sheet**, fill by hand, then type in. *Marks Excel* lets you import a filled template. A blank cell is **not zero**. Submit when a class is complete.
- **Results / Ranking** — see totals, grades, ranks and toppers. Ties can be resolved by hand.
- **Missing marks** and the **Result health check** tell you what is incomplete before you publish.
- **Analytics** — grade distribution, attendance vs performance, evaluation comparison, support lists.
- **Remarks** — up to 3 short remarks per student, from a suggested list or your own words.

## Publishing results
**Deployment** → pick the evaluation → read the health check → *Publish results* → type `PUBLISH` and your password. Students can now check results on the public page; marks are locked.
- **Mistake found?** *Open a correction* (give a reason), fix the marks, *Publish corrections*. Students keep seeing the old result until you publish. Old QR codes then say "replaced by a corrected version".
- **Published the wrong thing?** *Rollback* (type `ROLLBACK`). Results disappear from the public page and their QR codes show "withdrawn". Nothing is deleted.
- **Result PDFs** — *Download all result PDFs* (one page per student, with a QR code anyone can scan at `verify.html`). Keep these files private.

## Notices, calendar, audit
- **Notices & Calendar** — plain-text notices (draft until published, optional start and end dates) and the academic calendar.
- **Audit log** — who did what and when. Read-only; export to Excel if needed.

## Backups — please do this
- **Backup & Restore → Create backup now** before publishing and before any bulk change. Turn on **automatic backups**.
- Once a term, **download** one backup, keep it somewhere private, and practise a **restore** on a copy of the project.
- Backups are **not encrypted**: treat the downloaded file like the student register.
- **Restore** shows exactly what will change, makes a safety copy first, and rolls back if anything goes wrong.
- **Hard reset** (end of life or starting over) removes data only after a verified backup, your password and the phrase `RESET ALL DATA`.

## If you are locked out or lose the password
See "First-admin and recovery" in `DEPLOYMENT.md`.

## Examinations (time table, rooms, seating, exam attendance)
1. **Rooms:** add each room with its number of seats.
2. **Time table:** add a paper per class and subject (date, start/end). A class cannot have two papers at the same time or the same subject twice. Download the time table as a PDF.
3. **Seating plans:** tick papers held at the same time, tick rooms, choose *class by class* or *mixed*, press Preview (saves nothing) then Save. The system refuses plans with too few seats. Each paper has its own PDF seating list.
4. **Exam attendance:** mark Present/Absent for a paper. Unmarked students are not treated as absent, and marks are never changed by attendance.

## Answer Scripts
For each class and subject: **Receive** (count) → **Give to teacher** → **Record return** (count) → **Acknowledge**. Counts are checked against the class size; acknowledging needs every script back. **Reset** needs a reason. Every step is in the audit log. A PDF register can be downloaded.

## Teacher Tracker
Assign one teacher per class and subject for an evaluation. The tracker shows marks entered, % complete, submission state, answer-script state and overdue items (after the marks deadline). Subjects without a teacher are listed. Assignments can be copied to another evaluation.

## Notifications
*Notifications* lets you choose, event by event, whether you and students are told by e-mail and push.
- **Where to send:** tick e-mail and/or push for yourself, add up to five extra admin addresses (needs your password), and choose the student e-mail field.
- **Push:** press *Turn on push on this device*, allow notifications, then *Send test push*.
- **What to be told about:** the *Me* column covers every action in the audit log. The *Students* column appears only for the seven events with a student message (results published/corrected, notice, exam time table, seating plan).
- **Recent deliveries** shows what was sent, skipped (no quota, no device, repeated too often) or failed.

## Bengali names in PDFs and the optional CAPTCHA
- Student names, the school name and addresses can be typed in **Bengali** and will print correctly in every PDF. Other scripts (for example Hindi or Urdu) still print as "?" and the download tells you how many characters were replaced.
- If your school turns on the **CAPTCHA** (see DEPLOYMENT.md, Stage 23), students tick a short "I am human" box on the result page before checking a result or downloading the PDF. Nothing changes for you in the admin screens.

## Security tools (Settings → Security)
- **Sign out on all devices** ends every sign-in at once. Use it if you left yourself signed in on a shared computer. Changing the password by the reset link does the same automatically.
- **Run Drive sharing review** lists anything that lets someone other than you open the spreadsheet, backups, PDFs or the files inside them. It only reports; it never changes sharing. Add people who are meant to have access to the Script Property `ALLOWED_DRIVE_USERS`.
- **Parent names on public results** (Settings → Ranking): off by default. Turn on only if your school wants father's and mother's name visible to anyone who passes the student ID + date-of-birth check.
- Backups in Google Drive are **not encrypted**; the passphrase option only protects the file you download.
