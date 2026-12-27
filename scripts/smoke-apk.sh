#!/usr/bin/env bash
# The APK that is about to be published, on a running emulator. It has no page
# debugging, so this looks at it from the outside: installs, opens, does not crash.
# usage: smoke-apk.sh new.apk [previous.apk]
set -euo pipefail
PKG=io.github.abdalahshaban07.drivelog
NEW=$1
OLD=${2:-}
SHOTS=${SHOTS:-test-results/smoke}
mkdir -p "$SHOTS"

open_and_check() {
  adb logcat -c
  adb shell am start -n "$PKG/.MainActivity"
  sleep 25
  adb exec-out screencap -p > "$SHOTS/$1.png"
  adb shell dumpsys activity activities | grep "topResumedActivity=" | grep -q "$PKG" || { echo "::error::the app is not on the screen"; adb logcat -d -b crash; exit 1; }
  adb shell pidof "$PKG" > /dev/null || { echo "::error::the app is not running"; adb logcat -d -b crash; exit 1; }
  if adb logcat -d -b crash | grep -q "$PKG"; then
    echo "::error::the app crashed"
    adb logcat -d -b crash
    exit 1
  fi
}

adb uninstall "$PKG" > /dev/null 2>&1 || true
if [ -n "$OLD" ] && [ -f "$OLD" ]; then
  adb install "$OLD"
  open_and_check previous
fi
# Over the previous one when there is one: Android refuses a different key or an older number.
adb install -r "$NEW"
open_and_check published
adb shell dumpsys package "$PKG" | grep -E "versionCode|versionName" | head -2
