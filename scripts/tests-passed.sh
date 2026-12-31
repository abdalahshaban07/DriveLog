#!/usr/bin/env bash
# Waits until the tests of a commit have passed, and fails as soon as one has not. They run
# once, when the commit reaches fe-mobile-app. Publishing builds next to them and asks here
# before anything goes out.
# usage: tests-passed.sh <commit> [all]
# Without "all" only the web tests count: enough for pages, not for a new APK.
set -euo pipefail
sha=$1
short=${sha:0:7}

if [ "${2:-}" = all ]; then
  for ((i = 0; i < 100; i++)); do
    state=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/android.yml/runs?branch=fe-mobile-app&event=push&head_sha=$sha" \
      --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"' || true)
    case "$state" in
      'completed success') echo "all the tests of $short passed"; exit 0 ;;
      completed*) echo "::error::the tests of $short did not pass ($state)"; exit 1 ;;
    esac
    sleep 15
  done
  echo "::error::the tests of $short take too long, or it was never pushed to fe-mobile-app"
  exit 1
fi

# One line for each part. A part that ran more than once has passed when one of its runs has.
parts() {
  gh api "repos/$GITHUB_REPOSITORY/commits/$sha/check-runs?per_page=100" --jq '
    [.check_runs[]
      | select(.name | test("^(Web tests and build$|Browser tests [(][0-9])"))
      | select(.conclusion != "skipped")]
    | group_by(.name)[]
    | (if any(.conclusion == "success") then "passed"
       elif any(.status != "completed") then "running"
       else "failed" end) + "\t" + .[0].name'
}

for ((i = 0; i < 100; i++)); do
  rows=$(parts || true)
  if grep '^failed' <<< "$rows"; then
    echo "::error::the web tests of $short did not pass"
    exit 1
  fi
  if [[ $rows =~ Browser\ tests\ \([0-9]+\ of\ ([0-9]+)\) ]]; then
    passed=$(grep -c '^passed' <<< "$rows" || true)
    if ((passed == BASH_REMATCH[1] + 1)); then
      echo "all $passed parts passed"
      exit 0
    fi
  elif [ -z "$rows" ] && ((i >= 20)); then
    echo "::error::$short has no web tests: push it to fe-mobile-app first"
    exit 1
  fi
  sleep 3
done
echo "::error::the web tests of $short take too long"
exit 1
