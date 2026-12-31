#!/usr/bin/env bash
# Waits until all the tests of a commit have passed, and fails when they have not. They run once,
# when the commit reaches fe-mobile-app. Publishing asks here before anything goes out.
# usage: tests-passed.sh <commit>
# Prints the number of the run, whose files are the ones that were tried.
set -euo pipefail
sha=$1
short=${sha:0:7}

for ((i = 0; i < 400; i++)); do
  state=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/android.yml/runs?branch=fe-mobile-app&event=push&head_sha=$sha" \
    --jq '.workflow_runs[0] | "\(.status) \(.conclusion) \(.id)"' || true)
  case "$state" in
    'completed success '*)
      echo "all the tests of $short passed" >&2
      echo "${state##* }"
      exit 0
      ;;
    completed*)
      echo "::error::the tests of $short did not pass ($state)" >&2
      exit 1
      ;;
    null*)
      if ((i >= 10)); then
        echo "::error::$short has no tests: push it to fe-mobile-app first" >&2
        exit 1
      fi
      ;;
  esac
  sleep 4
done
echo "::error::the tests of $short take too long" >&2
exit 1
