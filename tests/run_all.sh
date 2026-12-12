#!/bin/bash
# Runs every automated suite and fails (exit 1) if ANY suite fails, crashes, times out, or prints no result line.
# Needs node and python3 (openpyxl, pypdf, opencv, playwright) and poppler's pdftoppm/pdftotext. Summary also goes to tests/last_run.txt.
cd "$(dirname "$0")"
fail=0; summary=""; warn=""
SUITES="${SRMS_SUITES:-auth stages4-6 stages7-8 stage9 stage10 stage11 stage12 stage13 stage14 stage15 stage16 stage17 stage18 stage19 stage20 stage21 stage22 stage23_bengali stage23_captcha stage24 backup_crypto security acceptance perf}"
note() { summary+=$(printf '%-16s %s\n' "$1" "$2")$'\n'; printf '%-16s %s\n' "$1" "$2"; }
command -v node >/dev/null || { echo "ENVIRONMENT ERROR: node is not installed"; exit 2; }
command -v pdftotext >/dev/null || warn+="pdftotext/poppler missing: PDF text checks are skipped"$'\n'
for f in $SUITES; do
  if [ ! -f "$f.test.js" ]; then note "$f" "FAILED (file missing)"; fail=1; continue; fi
  out=$(timeout 600 node "$f.test.js" 2>&1); code=$?
  line=$(echo "$out" | grep -E "checks passed|steps passed" | tail -1)
  if [ $code -ne 0 ]; then note "$f" "FAILED (exit $code)"; echo "$out" | grep -A6 -E "^FAIL|Error" | head -14; fail=1
  elif echo "$out" | grep -q "^FAIL"; then note "$f" "FAILED"; echo "$out" | grep -A6 "^FAIL" | head -14; fail=1
  elif [ -z "$line" ]; then note "$f" "FAILED (no result line: suite did not finish)"; fail=1
  else note "$f" "$line"; fi
done
if [ -n "$SRMS_SKIP_BROWSER" ]; then note browser "SKIPPED (SRMS_SKIP_BROWSER set; self-test only)"; else
if [ -z "$SRMS_SUITES" ]; then out=$(bash runner_selftest.sh 2>&1); code=$?; line=$(echo "$out" | grep "checks passed" | tail -1); if [ $code -ne 0 ] || [ -z "$line" ]; then note runner_selftest "FAILED"; echo "$out" | grep FAIL; fail=1; else note runner_selftest "$line"; fi; fi
# Browser suite: needs python3 + playwright + a Chromium it can launch.
if ! python3 -c "import playwright" 2>/dev/null; then note browser "NOT RUN: python 'playwright' package is missing (pip install playwright && playwright install chromium)"; warn+="browser tests were NOT run"$'\n'; fail=1
else
  out=$(timeout 900 python3 ui_smoke.py 2>&1); code=$?
  line=$(echo "$out" | grep -E "browser checks passed" | tail -1)
  if echo "$out" | grep -qiE "Executable doesn't exist|playwright install|BrowserType.launch"; then note browser "NOT RUN: Chromium for Playwright is missing (playwright install chromium)"; warn+="browser tests were NOT run"$'\n'; fail=1
  elif [ $code -ne 0 ] || echo "$out" | grep -q "FAIL"; then note browser "FAILED (exit $code)"; echo "$out" | grep -E "FAIL|Error|Traceback" | head -12; fail=1
  elif [ -z "$line" ]; then note browser "FAILED (no result line)"; fail=1
  else note browser "$line"; fi
fi
fi
[ -n "$warn" ] && { echo; echo "WARNINGS:"; echo "$warn"; }
{ echo "Run: $(date -u +%FT%TZ)"; echo "$summary"; [ -n "$warn" ] && echo "WARNINGS: $warn"; [ $fail -eq 0 ] && echo "RESULT: ALL PASSED" || echo "RESULT: FAILED"; } > last_run.txt
echo; [ $fail -eq 0 ] && echo "RESULT: ALL PASSED" || echo "RESULT: FAILED"
exit $fail
