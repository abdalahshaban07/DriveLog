#!/usr/bin/env bash
# One part of the tests in native/e2e, on the emulator that is running. The parts go side by
# side on GitHub, each from a fresh install, so together they take as long as the longest one.
# usage: emulator-part.sh <part>
set -euo pipefail

# The emulator starts while the APK is still being built, so this waits for the build.
fetch() {
  [ -f "$2" ] && return
  for ((i = 0; i < 75; i++)); do
    if gh run download "$GITHUB_RUN_ID" -R "$GITHUB_REPOSITORY" -n "$1" -D apk 2> /dev/null; then return; fi
    if ((i % 4 == 3)); then
      state=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?per_page=50" \
        --jq '.jobs[] | select(.name == "Build the test APK") | .conclusion' || true)
      case "$state" in failure | cancelled | timed_out) echo "::error::the build failed"; exit 1 ;; esac
    fi
    sleep 8
  done
  echo "::error::$1 did not come"
  exit 1
}

run() {
  npx playwright test -c native/playwright.config.ts "$@"
}

# The sample car, without the tests of the tour before it.
quick=(--grep-invert 'a fresh install opens|after every reload')

fetch test-apk apk/app.apk
adb shell dumpsys webviewupdate | head -4 || true
case "$1" in
  records)
    bash scripts/smoke-apk.sh apk/app.apk
    run 01-boot 02-storage 03-backup 09-widget
    ;;
  reminders) run 01-boot 04-reminders 95-restart "${quick[@]}" ;;
  phone) run 01-boot 05-phone "${quick[@]}" ;;
  updates)
    run 01-boot 05-phone --grep 'the sample car|after every reload'
    run 10-live-update
    fetch test-apk-next apk/app-next.apk
    run 90-update
    ;;
  icon) run 01-boot 11-icon "${quick[@]}" ;;
  capture) run 01-boot 06-capture ;;
  screens-ar) run 01-boot 07-screens --grep 'the sample car|in Arabic' ;;
  screens-en) run 01-boot 07-screens --grep 'the sample car|in English' ;;
  *) echo "no part $1"; exit 1 ;;
esac
