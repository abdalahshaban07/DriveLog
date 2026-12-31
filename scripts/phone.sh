#!/usr/bin/env bash
# The phone that the tests in native/e2e use: an emulator on GitHub's machines.
# Installing Android, starting it and opening the first page takes three minutes. That is done
# once: the running phone is saved, and every later test starts from that same moment.
# The saved files are artifacts of the run that made them. GitHub keeps those for 90 days.
# usage: phone.sh get            brings what is saved, and says what is missing
#        phone.sh install        Android itself, the same for every machine
#        phone.sh make           starts a new phone and saves it
#        phone.sh run "<command>" <pictures folder>
set -euo pipefail
SDK=${ANDROID_HOME:?}
IMAGE='system-images;android-36;google_apis;x86_64'
export ANDROID_AVD_HOME=$HOME/.android/avd
AVD=$ANDROID_AVD_HOME/phone.avd
tools=$SDK/cmdline-tools/latest/bin
export PATH=$SDK/platform-tools:$PATH
LOG=${RUNNER_TEMP:-/tmp}/emulator.log
# There is no graphics card here, so drawing is what everything waits for. Half as many pixels
# each way is a quarter of the work, and pages keep the width they have on a Pixel 6.
WIDTH=540 HEIGHT=1200 DENSITY=210
# swangle, not swiftshader_indirect: on that one an emulator in six died while an app opened.
flags=(-avd phone -port 5554 -no-window -gpu swangle -noaudio -no-boot-anim -no-metrics
  -camera-back emulated -no-snapshot-save)

ANDROID=android-36
# A saved phone holds the state of a processor, so each kind of machine has its own. What decides
# how a phone is made is part of its name too.
cpu=$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2)
made=$(sed -n '/^IMAGE=/p; /^WIDTH=/p; /^flags=/,/)$/p; /^  make)/,/;;/p' "$0")
PHONE=phone-$(sha256sum <<< "$made" | cut -c1-12)-$(sha256sum <<< "$cpu" | cut -c1-8)

# The one file in an artifact, which is a zip without compression: what comes after its header.
inside() {
  local n
  read -ra n < <(head -c 30 | od -An -tu1 -j26 -N4)
  head -c $((n[0] + n[1] * 256 + n[2] + n[3] * 256)) > /dev/null
  cat
}

# From the last run that has it, unpacked while it comes in. All the phones ask at the same moment,
# so each takes any of the copies which that run saved.
bring() {
  local copy url
  copy=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$1&per_page=50" --jq '
    [.artifacts[] | select((.expired | not) and .workflow_run.head_branch == "fe-mobile-app")]
    | .[0].workflow_run.id as $last | .[] | select(.workflow_run.id == $last) | .archive_download_url' | shuf -n 1)
  [ -n "$copy" ] || return 1
  url=$(curl -fsS -o /dev/null -w '%{redirect_url}' -H "Authorization: Bearer $GH_TOKEN" "$copy")
  # zstd does not like the end of the zip. What matters is a whole archive, and tar knows that.
  URL=$url node scripts/pour.mjs | inside | { zstd -dcq 2> /dev/null || true; } | tar -xP
  echo "$1 is here after $SECONDS s"
}

pack() {
  mkdir -p "$RUNNER_TEMP/saved"
  tar -cSP "${@:2}" | zstd -T0 -q -o "$RUNNER_TEMP/saved/$1.tar.zst"
  ls -lh "$RUNNER_TEMP/saved"
}

# A saved phone works only with the Android it came from.
builds() {
  cat "$SDK/emulator/source.properties" "$SDK/system-images"/*/*/*/source.properties
}

setting() {
  sed -i "/^${1//./\\.} *=/d" "$AVD/config.ini"
  echo "$1=$2" >> "$AVD/config.ini"
}

ready() {
  local end=$((SECONDS + $1))
  while ((SECONDS < end)); do
    kill -0 "$emulator" 2> /dev/null || return 1
    if [ "$(timeout 10 adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ] &&
      timeout 20 adb shell pm path android > /dev/null 2>&1; then return; fi
    sleep 1
  done
  return 1
}

start() {
  # Before the phone, which tells adb about itself when it starts.
  adb start-server > /dev/null 2>&1
  "$SDK/emulator/emulator" "${flags[@]}" "$@" > "$LOG" 2>&1 &
  emulator=$!
}

stop() {
  adb emu kill > /dev/null 2>&1 || true
  for ((i = 0; i < 60; i++)); do
    kill -0 "$emulator" 2> /dev/null || return 0
    sleep 1
  done
  kill -9 "$emulator" 2> /dev/null || true
}

gone() {
  tail -40 "$LOG"
  adb devices -l
  echo "::error::the phone does not start"
  exit 1
}

# From the saved moment. A phone that does not come back that way starts from the beginning.
wake() {
  local from=$SECONDS
  start -snapshot ready
  if ! ready 60; then
    tail -20 "$LOG"
    stop
    start -no-snapshot-load
    ready 200 || gone
  fi
  adb shell "su 0 date @$(date +%s)" > /dev/null
  grep -iE 'snapshot|boot completed' "$LOG" || true
  echo "the phone is on after $((SECONDS - from)) s"
}

case "$1" in
  get)
    echo "machine:$cpu"
    rm -rf "$SDK/emulator" "$SDK/system-images" "$HOME/.android"
    bring "$ANDROID" & android=$!
    bring "$PHONE" & phone=$!
    # The only package that the tests need.
    version=$(node -p "require('./package-lock.json').packages['node_modules/@playwright/test'].version")
    npm install --prefix native --no-save --no-audit --no-fund --silent "@playwright/test@$version" & playwright=$!
    has_android=true has_phone=true
    wait $android || has_android=false
    wait $phone || has_phone=false
    wait $playwright
    if [ $has_android = false ] || ! builds | cmp -s - "$HOME/.android/came-from"; then has_phone=false; fi
    echo "Android: $has_android, a phone for this machine: $has_phone"
    printf '%s\n' "android=$has_android" "phone=$has_phone" "android_name=$ANDROID" "phone_name=$PHONE" >> "$GITHUB_OUTPUT"
    ;;

  install)
    rm -rf "$SDK/emulator" "$SDK/system-images"
    (yes 2> /dev/null || true) | "$tools/sdkmanager" --licenses > /dev/null 2>&1 || true
    "$tools/sdkmanager" --install emulator "$IMAGE" > /dev/null
    pack "$ANDROID" "$SDK/emulator" "$SDK/system-images"
    ;;

  make)
    rm -rf "$HOME/.android"
    mkdir -p "$ANDROID_AVD_HOME"
    builds > "$HOME/.android/came-from"
    echo no | "$tools/avdmanager" create avd --force -n phone -k "$IMAGE" -d pixel_6
    setting hw.ramSize 4096
    setting hw.cpu.ncore 4
    setting hw.lcd.width $WIDTH
    setting hw.lcd.height $HEIGHT
    setting hw.lcd.density $DENSITY
    setting skin.name ${WIDTH}x$HEIGHT
    setting skin.path ${WIDTH}x$HEIGHT
    setting showDeviceFrame no
    start -no-snapshot-load
    ready 200 || gone
    echo "started after $SECONDS s"
    if [[ $(adb shell wm density) != *" $DENSITY"* ]]; then
      # Android's own bars keep the old sizes until Android starts again.
      adb shell "wm density $DENSITY"
      adb shell "su 0 stop; su 0 setprop sys.boot_completed 0; su 0 start"
      ready 200
    fi
    adb shell "wm size; wm density"
    adb shell "input keyevent 82
      settings put global window_animation_scale 0
      settings put global transition_animation_scale 0
      settings put global animator_duration_scale 0
      settings put global verifier_verify_adb_installs 0"
    # The first page after a start takes half a minute. This is that first page: the published app.
    adb shell "cmd package compile -m speed -f com.google.android.webview" || true
    if bash scripts/last-apk.sh && [ -f last.apk ]; then
      app=io.github.abdalahshaban07.drivelog
      adb install last.apk
      adb shell "am start -W -n $app/.MainActivity"
      sleep 30
      adb shell "input keyevent KEYCODE_HOME; am force-stop $app; rm -rf /sdcard/Documents/DriveLog"
      adb uninstall $app
      rm last.apk
    fi
    # Free memory is full of what was there before, and zeros take no room in the saved phone.
    adb shell "am kill-all; su 0 sh -c 'sync; echo 3 > /proc/sys/vm/drop_caches'"
    free=$(($(adb shell "grep MemFree /proc/meminfo" | tr -dc 0-9) / 1024 - 300))
    echo "$free MB of memory are free"
    adb shell "su 0 sh -c 'dd if=/dev/zero of=/dev/zeros bs=1048576 count=$((free / 2)); dd if=/dev/zero of=/mnt/zeros bs=1048576 count=$((free / 2)); rm /dev/zeros /mnt/zeros'" || true
    # By then Android has done all that it does after a start (native/e2e/app.ts asks for that).
    adb shell "while [ \$(cut -d. -f1 /proc/uptime) -lt 95 ]; do sleep 1; done"
    adb emu avd snapshot save ready
    adb emu avd snapshot list
    stop
    du -h "$AVD"/* | sort -rh | head -5
    pack "$PHONE" "$HOME/.android"
    ;;

  run)
    shots=$3
    wake
    if ! bash -c "$2"; then
      # A real fault fails twice. What passes only the second time is named, so it can be mended.
      names=$(cd "$shots" 2> /dev/null && ls | sed -n 's/^failed-\(.*\)\.txt$/\1/p' | paste -sd' ' || true)
      echo "::warning title=A second try was needed::${names:-the phone itself}"
      if [ -d "$shots" ]; then
        mv "$shots" "$shots-first"
        mkdir -p "$shots"
        mv "$shots-first" "$shots/first-try"
      fi
      stop
      wake
      bash -c "$2"
    fi
    ;;

  *)
    echo "no $1"
    exit 1
    ;;
esac
