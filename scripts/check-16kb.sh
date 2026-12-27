#!/usr/bin/env bash
# Google Play refuses updates without 16 KB page support from 1 February 2027.
# Fails when a 64-bit library inside the APK is linked for smaller pages.
set -euo pipefail
apk=$1
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
unzip -q "$apk" 'lib/*' -d "$dir" || { echo "no native libraries"; exit 0; }
bad=0
while IFS= read -r so; do
  for align in $(readelf -lW "$so" | awk '$1 == "LOAD" { print $NF }'); do
    if (( align < 16384 )); then
      echo "::error::${so#"$dir"/} is aligned to $align, not 16384"
      bad=1
      break
    fi
  done
  echo "checked ${so#"$dir"/}"
done < <(find "$dir" -path '*64*' -name '*.so')
if [[ -n "${ZIPALIGN:-}" ]]; then
  "$ZIPALIGN" -c -P 16 4 "$apk" || { echo "::error::zipalign says the APK is not 16 KB aligned"; bad=1; }
fi
exit "$bad"
