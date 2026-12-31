#!/usr/bin/env bash
# Publishes the last commit of fe-mobile-app: the app and the website. Run it on a computer.
# usage: bash scripts/publish.sh "Merge branch 'fe-mobile-app': what is new" [--apk] [--check]
#
# Everything is checked before anything goes out. The app gets a new APK when the change needs one
# (or with --apk), and only new pages otherwise. main gets the merge, which publishes the website.
# An emulator test that is still running holds an APK, but not new pages.
# --check looks at everything and sends nothing.
set -euo pipefail
cd "$(dirname "$0")/.."

message=${1:?what is new}
options=" ${*:2} "
for option in "${@:2}"; do
  case "$option" in --apk | --check) ;; *) echo "unknown: $option"; exit 1 ;; esac
done
owner=abdalahshaban07
export GITHUB_REPOSITORY=$owner/DriveLog
stop() {
  echo "$1"
  exit 1
}

[ -z "$(git status --porcelain)" ] || stop "commit your changes first"
git fetch -q origin --tags
head=$(git rev-parse HEAD)
[ "$head" = "$(git rev-parse origin/fe-mobile-app)" ] || stop "push to fe-mobile-app first: its tests decide"

# main may hold only a newer fuel-eg.json than the branch. That one is kept.
main=$(git rev-parse origin/main)
base=$(git merge-base "$main" "$head")
other=$(git diff --name-only "$base" "$main" | grep -v '^fuel-eg.json$' || true)
[ -z "$other" ] || stop "main has other changes: $other"
[ -z "$(git diff --name-only "$base" "$head" -- fuel-eg.json)" ] || stop "both changed fuel-eg.json"

state=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/android.yml/runs?branch=fe-mobile-app&event=push&head_sha=$head" \
  --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"')
case "$state" in
  'completed success' | in_progress* | queued*) ;;
  *) stop "the tests of ${head:0:7}: $state" ;;
esac

version=$(sed -nE "s/.*APP_VERSION = '([^']+)'.*/\1/p" src/app/core/config.ts)
bash scripts/last-apk.sh
theirs=$(unzip -p last.apk assets/public/native-code.txt || true)
rm -f last.apk
if [[ $options == *' --apk '* ]] || [ "$(node scripts/native-code.mjs --print)" != "$theirs" ]; then
  prefix="app-v$version."
else
  prefix="app-web-$(date -u +%Y-%m-%d)-"
fi
n=1
while git rev-parse -q --verify "refs/tags/$prefix$n" > /dev/null; do n=$((n + 1)); done
tag=$prefix$n
bash scripts/publish-app.sh "$tag" --check
if [[ $options == *' --check '* ]]; then
  echo "$tag and main would go out. Nothing was sent"
  exit 0
fi

index=$(mktemp -u)
GIT_INDEX_FILE=$index git read-tree "$head"
GIT_INDEX_FILE=$index git update-index --cacheinfo "100644,$(git rev-parse "$main:fuel-eg.json"),fuel-eg.json"
tree=$(GIT_INDEX_FILE=$index git write-tree)
rm -f "$index"
name=(-c "user.name=$owner" -c "user.email=$owner@users.noreply.github.com")
merge=$(git "${name[@]}" commit-tree "$tree" -p "$main" -p "$head" -m "$message")

before=$(gh api user --jq .login)
trap 'gh auth switch -u "$before" > /dev/null 2>&1 || true' EXIT
gh auth switch -u "$owner" > /dev/null 2>&1 || true
# Both or neither.
git push -q --atomic origin "$head:refs/tags/$tag" "$merge:refs/heads/main"
echo "$tag and main ${merge:0:7} are on their way"
