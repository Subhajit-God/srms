# Performance (stage 24)

**Read this first.** Every number below was measured in the *simulated* Apps Script environment (`tests/perf.test.js`, Node, one developer machine, `PERF_STUDENTS=100|500|1000`). It is **not** a measurement of real Google Apps Script. Milliseconds here only show our own computation; real runs add Google's latency per spreadsheet call (typically 50–300 ms, varies by day). The **sheet-call count** is the dependable figure: it is what real time is proportional to.

| Operation | 100 students: ms / sheet calls | 500: ms / calls | 1000: ms / calls |
|---|---|---|---|
| marks.matrix (1 class) | 13 / 27 | 26 / 27 | 35 / 27 |
| marks.save (all) | 10 / 36 | 23 / 36 | 40 / 36 |
| results.calculate (1 class) | 6 / 29 | 28 / 29 | 35 / 29 |
| ranking.list (1 class) | 5 / 30 | 23 / 30 | 36 / 30 |
| health.run (all classes) | 58 / 199 | 279 / 199 | 420 / 199 |
| publish.status (pending diff) | 60 / 201 | 355 / 201 | 411 / 201 |
| publish.run (all) | 88 / 395 | 683 / 395 | 741 / 395 |
| public.checkResult | 1 / 7 | 12 / 7 | 5 / 7 |
| publish.pdf (1 class) | 215 / 12 | 756 / 12 | 1382 / 12 |
| analytics.overview (1 class) | 7 / 29 | 19 / 29 | 39 / 29 |
| backup.create | 88 / 24 | 403 / 24 | 793 / 24 |
| backup.verify | 38 / 10 | 169 / 10 | 343 / 10 |
| backup.restore (incl. safety backup) | 181 / 78 | 836 / 84 | 1470 / 94 |

## What it shows
- Spreadsheet calls per operation are **constant** as the school grows from 100 to 1000 students: every operation reads or writes whole ranges in one call per sheet instead of looping over rows. Only our own CPU time grows (PDF generation, backup compression and restore grow roughly linearly).
- At 1000 students the heaviest operations are publishing (~395 calls) and restore (~94 calls), health check / publish status (~200 calls). At 100 ms per call that is about 40 s, 20 s and 10 s: inside the 6-minute Apps Script limit with wide margin, but at 300 ms per call publishing 1000 students is about 2 minutes. Run `perfProbe` in the Apps Script editor for your own spreadsheet's figure before publishing everything at once.
- Public lookups cost 7 calls; the full results sheet is read each time. This is fine at the tested size; for several thousand published results see the limits in DEPLOYMENT.md.
- Stage 24 changed no calculation. Its only performance-related change is the 5-minute Google ID-token digest cache, which removes the Google round trip from repeat sign-in steps, and a cap on junk-token calls that protects the daily URL-fetch quota.
- Not measured: real Apps Script execution time, real Drive file I/O time, real e-mail/Firebase delivery.
