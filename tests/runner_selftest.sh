#!/bin/bash
# Proves run_all.sh really fails when a suite fails, crashes, hangs without a result line, or is missing — and passes when all pass.
cd "$(dirname "$0")"; d=$(mktemp -d); cp run_all.sh "$d/"; bad=0
expect() { # name expected-exit suite-body
  printf '%s' "$3" > "$d/t_$1.test.js"
  SRMS_SUITES="t_$1" SRMS_SKIP_BROWSER=1 bash "$d/run_all.sh" >"$d/out.txt" 2>&1; c=$?
  if [ "$c" -eq "$2" ]; then echo "  ok   runner: $1 -> exit $c"; else echo "FAIL   runner: $1 expected exit $2 got $c"; bad=1; fi; }
expect passing 0 "console.log('3 checks passed')"
expect failing-line 1 "console.log('FAIL  x'); console.log('1 checks passed'); process.exitCode = 1"
expect crash-no-output 1 "throw new Error('boom')"
expect crash-after-ok-lines 1 "console.log('  ok  a'); console.log('2 checks passed'); process.exit(3)"
expect silent-exit-0 1 "console.log('  ok  a')"
SRMS_SUITES="does_not_exist" SRMS_SKIP_BROWSER=1 bash "$d/run_all.sh" >/dev/null 2>&1; [ $? -eq 1 ] && echo "  ok   runner: missing suite -> exit 1" || { echo "FAIL   runner: missing suite"; bad=1; }
grep -q "RESULT: FAILED" "$d/last_run.txt" 2>/dev/null && echo "  ok   runner: summary file written" || { echo "FAIL   runner: no summary file"; bad=1; }
rm -rf "$d"; [ $bad -eq 0 ] && echo "7 checks passed" || exit 1
