# Test results and known limitations

Run everything with `tests/run_all.sh` (needs node, python3 with openpyxl, pypdf, opencv-python, playwright, and poppler).

## Results at hand-over
| Suite | Checks |
|---|---|
| Auth (stages 1–3) | 35 |
| Stages 4–6 (profile, years, classes) | 37 |
| Stages 7–8 (students, Excel) | 36 |
| Stage 9 evaluation setup | 17 |
| Stage 10 marks entry | 20 |
| Stage 11 physical marks PDF | 9 |
| Stage 12 marks Excel | 20 |
| Stage 13 results | 18 |
| Stage 14 ranking | 15 |
| Stage 15 attendance | 20 |
| Stage 16 missing marks + health check | 16 |
| Stage 17 analytics | 14 |
| Stage 18 public checker | 16 |
| Stage 19 publish / PDFs / QR / notices / audit | 18 |
| Stage 20 backup / restore / reset | 18 |
| Security | 21 |
| Final acceptance journey | 19 steps |
| Performance (1,000 students) | 10 |
| Browser (Playwright) | 82 |

Also validated: QR codes (24 sizes) decode with OpenCV and the result PDF's QR decodes to the verification URL.

## Final acceptance journey (`acceptance.test.js`)
1 administrator access · 2 student management · 3 student Excel template/preview/import/export · 4 attendance · 5 physical marks PDF · 6 digital marks · 7 marks Excel import/export · 8 results and grading · 9 ranking and toppers · 10 missing-marks and health check (blocks, then passes) · 11 analytics · 12 unpublished results invisible · 13 publish · 14 public checker · 15 result PDF + QR verify · 16 correction (v2) · 17 rollback · 18 audit · 19 full wipe → restore → identical data, public page working again.

## Known limitations (honest list)
**Testing**
- Tests run against a mock of Apps Script/Sheets/Drive, not Google itself. Calls, locking, quotas, trigger permissions and real latency must be checked on your deployment (`securityReview()`, `perfProbe()`, then restore-test one backup).
- One unexplained single failure of the stage 17 suite occurred once during development in a combined run and never again in 27 reruns.

**Product**
- Not built (shown disabled in the menu): ID cards and a general documents module. Exam timetable, seating, answer scripts and the teacher tracker are built (stage 21).
- PDFs support Latin and Bengali only; other scripts print as "?".
- The public page shows the active academic year and active students only.
- Publishing and PDF generation are limited by Apps Script's 6-minute request limit (see the performance table); very large schools should work class by class.
- Notices have no attachments; result PDFs are never stored in Drive (generated on demand).
- Backups are not encrypted (see SECURITY_CHECKLIST.md).
- Idle sign-out after 60 minutes loses unsaved typing.


## Stage 21 additions
| Suite | Checks |
|---|---|
| stage21 (rooms, timetable, seating, exam attendance, answer scripts, teacher tracker, backup/reset coverage) | 20 |
| backup_crypto (AES-GCM download encryption: round trip, wrong passphrase, tampering) | 6 |
| stage20 (now with gzip backups) | 18 |
| browser | 93 |

Everything else is unchanged and still passes (see `tests/run_all.sh`). These runs use a simulated Google environment, not real Google.

## Stage 22 additions
| Suite | Checks |
|---|---|
| stage22 (events, defaults, e-mail, quota and flood limits, Firebase push, devices, students, backups, hostile input) | 23 |
| browser (notifications page added) | 98 |

## Stage 23 additions
| Suite | Checks |
|---|---|
| stage23_bengali (embedded font, ToUnicode/ActualText extraction, shaping basics, hostile sequences, performance) | 7 |
| stage23_captcha (off by default, bad/used/valid tokens, fail-closed, flood cap, secret never leaks, CSP) | 9 |
| stage11 (unsupported scripts report; Bengali no longer replaced) | 9 |
| bengali_visual.py (manual: shaper vs Chromium, 82 words, mean overlap 0.94) | not in run_all |

Full run: all suites pass (browser 98). Simulated Google and Cloudflare, not the real services.

## Stage 24 additions
| Suite | Checks |
|---|---|
| stage24 (ID-token checks and cache, flood cap, lock-out, attempt cap, replay, sessions, sign-out-everywhere, hash upgrade, attack alerts, public privacy and enumeration, withdrawn results, QR, Drive review, backups never overwritten) | 26 |
| runner_selftest (run_all.sh fails on failing, crashing, silent and missing suites) | 7 |
| browser (settings switch, Drive review, Pixel 5 layout, unauthorised visitor, sign out everywhere) | 104 |
| stage18 (public result no longer carries parent names by default) | 16 |

Every number is from a run in the simulated Google environment, not real Google. See `tests/last_run.txt` for the latest full summary and `docs/PERFORMANCE.md` for timings.
