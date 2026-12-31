#!/usr/bin/env bash
# Waits until the web tests of a commit have passed, and fails as soon as one has not. They
# run once, when the commit reaches fe-mobile-app. Publishing builds next to them and asks
# here before anything goes out.
# usage: tests-passed.sh <commit>
set -euo pipefail
sha=$1
short=${sha:0:7}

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

for ((i = 0; i < 80; i++)); do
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
  elif [ -z "$rows" ] && ((i >= 18)); then
    echo "::error::$short has no web tests: push it to fe-mobile-app first"
    exit 1
  fi
  sleep 4
done
echo "::error::the web tests of $short take too long"
exit 1
