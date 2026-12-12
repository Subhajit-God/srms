# Security acceptance checklist (SECURITY.md §14)

"Tested" means an automated test in this repository checks it (mock Apps Script, not a live Google account). "Manual" means you must check it on your own deployment.

| # | Item | Status | Evidence / what to do |
|---|---|---|---|
| 1 | Master spreadsheet is private | **Manual** | Run `securityReview()` in the Apps Script editor. It could not be run in the build environment (needs real Drive). |
| 2 | Drive source and backup folders are restricted | Tested + **manual** | Setup creates the three folders with private sharing (`security.test.js`). Confirm with `securityReview()`. |
| 3 | Exactly one administrator can be active | Tested | `auth.test.js` (registration closes after the first administrator; one row in Admin_Config). |
| 4 | Every admin endpoint performs server-side authorisation | Tested | `security.test.js`: all 127 admin actions × 9 kinds of missing/forged tokens (1,143 calls) are refused; idle sessions expire after 60 min; dangerous actions need a fresh password. |
| 5 | Public endpoint cannot list students or read arbitrary sheets | Tested | Public allowlist is exactly 11 actions; no raw sheet/query action exists; unknown sheet names (including `__proto__`) are refused. |
| 6 | Public endpoint returns only the requested published result | Tested | `stage18`, `stage19`, `security`: one student only, no DOB/contact/address/internal IDs; drafts and withdrawn results invisible. |
| 7 | Generic lookup failures and abuse controls | Tested | One identical failure for every wrong input; proof-of-work; per-student and global throttle. **Limit:** no IP visibility in Apps Script, so throttling is by submitted ID and global; proof-of-work stands in for a CAPTCHA. |
| 8 | Marks and attendance validation is server-side | Tested | `stage10`, `stage15`; fuzz test sends hostile input to every admin action: no crashes. |
| 9 | Imports are validated before writes | Tested | `stages7-8`, `stage12`: preview writes nothing; all-or-nothing commit. |
| 10 | Published snapshots cannot be silently edited | Tested | `stage19`: immutable snapshots, marks locked, corrections create a new version and keep the old one as SUPERSEDED. |
| 11 | Audit events are recorded | Tested | `stage19`, `security`: append-only (no edit/delete action or code path), no personal values or secrets inside. |
| 12 | Backup integrity and restore have been tested | Tested | `stage20`: read-back verification, tamper/forgery/version checks, restore, rollback on failure, hard reset recovery. Also **restore-test a backup yourself** before relying on it (see DEPLOYMENT.md). |
| 13 | No secrets or service credentials in frontend code | Tested | `security.test.js` scans every frontend file (no keys, IDs, pepper, inline script, `innerHTML`, `eval`). `config.js` ships empty. |
| 14 | Deployment access settings reviewed | **Manual** | Web App: Execute as *you*, access *Anyone*. Host the frontend where `vercel.json` / `_headers` headers apply. |
| 15 | Security limitations and residual risks documented | Done | Below. |

## Residual risks and limitations (read these)
- **Backups are not encrypted.** They are signed and checksummed, stored in a private Drive folder. Anyone with access to the Google account or a downloaded copy can read them.
- **Everything depends on one Google account.** If it is compromised, the data is. Use a dedicated account with 2-step verification.
- **Google Sheets is not a transactional database.** Writes are locked and verified, and restore/reset roll back, but a runtime cut-off mid-operation can leave a partial state; the audit log names the recovery backup.
- **No IP-level controls** for the public page (Apps Script does not expose client IPs). A determined attacker with many valid student IDs and the ability to solve proof-of-work can still guess dates of birth slowly; the global throttle limits the damage and generic failures reveal nothing about which IDs exist.
- **The administrator secret key and password** are the only credentials after Google sign-in. Rotate the key in Script Properties if it leaks.
- **PDFs support Latin and Bengali only**; other scripts print as "?".
- **Not security-tested against a live Google environment.** The tests use a faithful mock of the Apps Script services; behaviours specific to Google (quota errors, trigger permissions, sharing defaults) need your own check.

## Stage 21
- [ ] Backups in Drive are gzip files; Drive folder stays private (not encrypted at rest beyond Google's own).
- [ ] If backups are downloaded, use a passphrase (≥ 8 characters) and store it separately.
- [ ] Marks drafts live only in the browser tab's session storage; sign out on shared computers.
- [ ] New admin actions all require a session (checked by tests/stage21.test.js and the security fuzz suite).
- [ ] `FCM_SERVICE_ACCOUNT` exists only in Script Properties; the Firebase key is not in the frontend or the repo.
- [ ] Only the admin page's CSP allows `www.gstatic.com` and Firebase endpoints; public pages are unchanged.
- [ ] Student e-mails contain no names, marks, ranks or dates of birth.

## Stage 23
| Item | Status | Notes |
|---|---|---|
| Optional Turnstile CAPTCHA | Tested (simulated Cloudflare) | Off until `TURNSTILE_SECRET` is set; token verified once per challenge, single-use, rate-capped, fails closed; secret only in Script Properties; CSP allows only challenges.cloudflare.com |
| UrlFetch allowlist | Tested | Auth.gs, NotifyService.gs, CaptchaService.gs, each limited to its own Google/Cloudflare hosts |
| Bengali font in PDFs | Tested | Static font data and code only; no new input path beyond text already printed |

## Stage 24 (security hardening)
| Item | Status | Evidence / note |
|---|---|---|
| Google ID token: issuer, audience, verified e-mail, expiry; digest cache ≤5 min | Tested (simulated Google) | tests/stage24.test.js |
| Login: account lock, per-sign-in-step attempt cap, single-use stage-1 token, same message for password/key failure | Tested | stage24, auth |
| Junk-token flood stops Google calls (30/min) | Tested | stage24 |
| Attack-level audit alerts | Tested | stage24 |
| Sessions: idle 60 min, absolute 6 h, logout, **sign out everywhere**, password reset invalidates all | Tested | stage24 |
| Password hash versioning and silent upgrade | Tested | stage24 |
| Per-IP throttling | **Not possible** in Apps Script | documented |
| Public result: no parents (default), DOB, contact or internal IDs; identical failures; unpublished never served; QR unchanged | Tested | stage24, stage18 |
| Drive review: link sharing, individual viewers/editors, owners, every file in backup/private/generated folders, masked output, read-only | Tested (fake Drive) | stage24 — **not run against real Drive** |
| Test runner fails on any failure/crash/missing suite/missing browser | Tested | runner_selftest.sh |
| Drive backups unencrypted (declared); downloads optionally AES-GCM | Tested | stage20, backup_crypto, stage24 |
| Backups never overwritten; restore rollback; reset protection | Tested | stage20, stage24 |
