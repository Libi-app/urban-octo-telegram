#!/usr/bin/env bash
# Runs Libi's test suites against this checkout (used by .github/workflows/tests.yml; also works on a developer machine).
#   bash tests/run.sh [suite ...]          default: every suite
#   LIBI_CHANNEL=msedge bash tests/run.sh  run the suites in Microsoft Edge instead of Chromium
# Needs: python3 with playwright, node, git. Uses ports 8765 (Libi), 8771 and 8772 (two addresses for the library-move test).
set -u
cd "$(dirname "$0")/.."
ROOT=$(pwd)
export LIBI_ROOT="$ROOT" LIBI_FIX="${LIBI_FIX:-$ROOT/.fixtures}"
python3 tests/fixtures.py "$LIBI_FIX" || { echo "could not build the test files"; exit 1; }

# a copy of Libi where the "old" and "new" addresses are two local ports, for the library-move test
MV=$(mktemp -d)
git ls-files -z | xargs -0 -I{} cp --parents {} "$MV"/
sed -i "s#const LIBI_OLD = '[^']*', LIBI_NEW = '[^']*';#const LIBI_OLD = 'http://localhost:8771/', LIBI_NEW = 'http://127.0.0.1:8772/';#" "$MV/index.html"
(cd "$MV" && node tools/seal.mjs >/dev/null) || { echo "could not prepare the move-test copy"; exit 1; }

python3 -m http.server 8765 -d "$ROOT" >/dev/null 2>&1 & S1=$!
python3 -m http.server 8771 -d "$MV" >/dev/null 2>&1 & S2=$!
python3 -m http.server 8772 -d "$MV" >/dev/null 2>&1 & S3=$!
trap 'kill $S1 $S2 $S3 2>/dev/null; rm -rf "$MV"' EXIT
sleep 1

SUITES=${*:-smoke mobile zoom foldertex exportex security imports zips integrity protect storage versions licence tidy explode section artist textures backdrop vdiff compose scenelook turntable variants batch shadows complight bdmine libcomps touchcam comp42 export44 view45 link linkspeed scan devices relayed move fixes undo cmdk lgui welcome sweep fmts}
FAILED=(); SUMMARY="| Suite | Result |\n|---|---|\n"
for s in $SUITES; do
  echo "::group::$s"
  LOG=$(mktemp); timeout 1500 python3 "tests/$s.py" >"$LOG" 2>&1; rc=$?
  cat "$LOG"; echo "::endgroup::"
  pass=$(grep -c -E '(^|[[:space:]])PASS[[:space:]]' "$LOG"); fail=$(grep -c -E '(^|[[:space:]])FAIL[[:space:]]' "$LOG")
  if [ $rc -ne 0 ] || [ "$fail" -gt 0 ]; then FAILED+=("$s"); r="FAILED ($pass passed, $fail failed, exit $rc)"; grep -E '(^|[[:space:]])FAIL[[:space:]]' "$LOG" | head -5; else r="passed${pass:+ ($pass checks)}"; fi
  echo "== $s: $r"; SUMMARY+="| $s | $r |\n"; rm -f "$LOG"
done
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && printf "### Tests (%s)\n$SUMMARY" "${LIBI_CHANNEL:-chromium}" >> "$GITHUB_STEP_SUMMARY"
if [ ${#FAILED[@]} -gt 0 ]; then echo "FAILED: ${FAILED[*]}"; exit 1; fi
echo "all suites passed"
