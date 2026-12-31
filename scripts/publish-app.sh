#!/usr/bin/env bash
# Publishes the app of this commit. Nothing is built here: the APK and the pages are the files
# that the tests of the commit made and tried on fe-mobile-app (.github/workflows/android.yml).
# usage: publish-app.sh <tag> [--check]
#   app-v<version>[.n]  a new APK on the releases page, and the pages for the phones that have it
#   app-web-...         only the pages
# --check looks at everything and changes nothing.
set -euo pipefail

tag=$1
check=${2:-}
sha=${GITHUB_SHA:-$(git rev-parse HEAD)}
export GITHUB_REPOSITORY=${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}
R=$GITHUB_REPOSITORY
files=$(mktemp -d)
trap 'rm -rf "$files"' EXIT

stop() {
  echo "::error::$1"
  exit 1
}

# GitHub's own hiccups: three tries, some seconds apart.
steady() {
  for wait in 5 15 0; do
    if "$@"; then return; fi
    [ "$wait" = 0 ] || sleep "$wait"
  done
  return 1
}

version=$(sed -nE "s/.*APP_VERSION = '([^']+)'.*/\1/p" src/app/core/config.ts)
case "$tag" in
  "app-v$version" | "app-v$version".*) kind=apk ;;
  app-web-*) kind=pages ;;
  *) stop "$tag is neither app-web-... nor a tag of version $version" ;;
esac

git fetch -q origin fe-mobile-app main
git merge-base --is-ancestor "$sha" origin/fe-mobile-app ||
  git merge-base --is-ancestor "$sha" origin/main ||
  stop "the tag is on neither fe-mobile-app nor main"

if [ "$kind" = apk ]; then bash scripts/tests-passed.sh "$sha" all; else bash scripts/tests-passed.sh "$sha"; fi

run=$(steady gh api "repos/$R/actions/workflows/android.yml/runs?branch=fe-mobile-app&event=push&head_sha=$sha" \
  --jq '.workflow_runs[0].id')
steady gh run download "$run" -R "$R" -n signed-pages -D "$files/pages"
note() { node -p "JSON.parse(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).note).$2" "$1/web.json"; }
build=$(note "$files/pages" build)
zip="$files/pages/web-$build.zip"
[ "$(sha256sum < "$zip" | cut -d' ' -f1)" = "$(note "$files/pages" sha256)" ] || stop "the pages of build $build are damaged"

if [ "$kind" = apk ]; then
  steady gh run download "$run" -R "$R" -n signed-apk -D "$files/apk"
  apk="$files/apk/drivelog-$version-$build.apk"
  [ -f "$apk" ] || stop "the APK of build $build is not there"
else
  # Phones take only pages that fit their APK.
  (cd "$files" && bash "$OLDPWD/scripts/last-apk.sh")
  theirs=$(unzip -p "$files/last.apk" assets/public/native-code.txt || true)
  [ "$(note "$files/pages" native)" = "$theirs" ] ||
    stop "this change needs a new APK: use a tag app-v$version.<number>"
fi

if gh release view app-live -R "$R" > /dev/null 2>&1; then
  steady gh release download app-live -R "$R" -p web.json -D "$files/live"
  live=$(note "$files/live" build)
  [ "$build" -ge "$live" ] || stop "phones already have build $live, and this is $build"
fi

echo "ready: $kind, build $build of ${sha:0:7}"
if [ "$check" = --check ]; then exit 0; fi

if [ "$kind" = apk ]; then
  if gh release view "$tag" -R "$R" > /dev/null 2>&1; then
    steady gh release upload "$tag" "$apk" -R "$R" --clobber
  else
    steady gh release create "$tag" "$apk" -R "$R" --verify-tag --prerelease \
      --title "DriveLog Android $version ($build)" --notes-file native/release-notes.md
  fi
fi

gh release view app-live -R "$R" > /dev/null 2>&1 ||
  steady gh release create app-live -R "$R" --prerelease --target "$sha" --title "DriveLog Android: updates inside the app" \
    --notes "The installed app reads these files by itself. To install the app, download the APK from a release named DriveLog Android."
# The note last: from that moment on phones ask for the file it names.
steady gh release upload app-live "$zip" -R "$R" --clobber
steady gh release upload app-live "$files/pages/web.json" -R "$R" --clobber
gh release view app-live -R "$R" --json assets --jq '.assets[].name' | grep '^web-.*zip$' | sort -V | head -n -3 |
  while read -r old; do gh release delete-asset app-live "$old" -R "$R" --yes || true; done
echo "published: $kind, build $build"
