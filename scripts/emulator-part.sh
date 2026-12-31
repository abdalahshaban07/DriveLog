#!/usr/bin/env bash
# One part of the tests in native/e2e, on the phone that is on. The parts go side by side on
# GitHub, each from a fresh install, so together they take as long as the longest one.
# usage: emulator-part.sh <part>
set -euo pipefail

# The phone is on before the APK is there, so this waits for the build.
fetch() {
  [ -f apk/app.apk ] && return
  for ((i = 0; i < 80; i++)); do
    if gh run download "$GITHUB_RUN_ID" -R "$GITHUB_REPOSITORY" -n test-apk -D apk 2> /dev/null; then return; fi
    if ((i % 5 == 4)); then
      state=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?per_page=50" \
        --jq '.jobs[] | select(.name == "Build the app") | .conclusion' || true)
      case "$state" in failure | cancelled | timed_out)
        echo "::error::the build failed"
        exit 1
        ;;
      esac
    fi
    # Close together at first. A new Android side takes minutes, and GitHub counts the questions.
    if ((i < 12)); then sleep 4; else sleep 10; fi
  done
  echo "::error::the APK did not come"
  exit 1
}

run() {
  PATH="$PWD/native/node_modules/.bin:$PWD/node_modules/.bin:$PATH" \
    playwright test -c native/playwright.config.ts "$@"
}

# The sample car, without the tests of the tour before it.
quick=(--grep-invert 'a fresh install opens|after every reload')
# The tests of 05-phone that go to other phones. Every other one stays in the part "phone".
outside='stations nearby|directions open|email opens'
text='copying puts|the keyboard|large text'
moving='moving between pages'

fetch
adb shell dumpsys webviewupdate | head -4 || true
case "$1" in
  start)
    bash scripts/smoke-apk.sh apk/app.apk
    run 01-boot 09-widget
    ;;
  records) run 01-boot 02-storage 03-backup "${quick[@]}" ;;
  reminders) run 01-boot 04-reminders "${quick[@]}" ;;
  restart) run 01-boot 04-reminders 90-update 95-restart --grep 'the sample car|turning reminders on|newer build installs|survive a restart' ;;
  phone) RELOADS=5 run 01-boot 05-phone --grep-invert "a fresh install opens|$outside|$text|$moving" ;;
  phone-outside) run 01-boot 05-phone --grep "the sample car|$outside" ;;
  phone-text) run 01-boot 05-phone --grep "the sample car|$text" ;;
  reloads) RELOADS=20 run 01-boot 05-phone --grep "the sample car|after every reload|$moving" ;;
  updates) run 01-boot 10-live-update "${quick[@]}" ;;
  icon) run 01-boot 11-icon "${quick[@]}" ;;
  capture) run 01-boot 06-capture "${quick[@]}" ;;
  screens-*) PAGES=${1#screens-}/3 run 01-boot 07-screens "${quick[@]}" ;;
  *)
    echo "no part $1"
    exit 1
    ;;
esac
