#!/usr/bin/env bash
# Publishes the last commit of fe-mobile-app: the app and the website. Run it on a computer.
# usage: bash scripts/publish.sh "Merge branch 'fe-mobile-app': what is new" [--apk] [--check]
#
# Waits for the tests of the commit when they are still running, sends the files that they tried,
# and then looks at what people really get. The app gets a new APK when the change needs one (or
# with --apk, for a commit with [apk] in its message), and only new pages otherwise. main gets the
# merge, which publishes the website.
# --check looks at everything and sends nothing.
set -euo pipefail
cd "$(dirname "$0")/.."

message=${1:?what is new}
options=" ${*:2} "
for option in "${@:2}"; do
  case "$option" in --apk | --check) ;; *) echo "unknown: $option"; exit 1 ;; esac
done
owner=abdalahshaban07
site=https://$owner.github.io/DriveLog/
export GITHUB_REPOSITORY=$owner/DriveLog
stop() {
  echo "$1"
  exit 1
}

[ -z "$(git status --porcelain)" ] || stop "commit your changes first"
git fetch -q origin --tags
head=$(git rev-parse HEAD)
[ "$head" = "$(git rev-parse origin/fe-mobile-app)" ] || stop "push to fe-mobile-app first: its tests decide"

# All that takes time is done while the tests are still running.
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

run=$(bash scripts/tests-passed.sh "$head")
build=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run" --jq .run_number)

# main may hold only a newer fuel-eg.json than the branch. That one is kept.
git fetch -q origin main
main=$(git rev-parse origin/main)
base=$(git merge-base "$main" "$head")
other=$(git diff --name-only "$base" "$main" | grep -v '^fuel-eg.json$' || true)
[ -z "$other" ] || stop "main has other changes: $other"
[ -z "$(git diff --name-only "$base" "$head" -- fuel-eg.json)" ] || stop "both changed fuel-eg.json"
if [[ $options == *' --check '* ]]; then
  # The same script looks at all of this again on GitHub, before it changes anything.
  bash scripts/publish-app.sh "$tag" --check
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
SECONDS=0
echo "$tag and main ${merge:0:7} are on their way"

# What people get, asked from outside: the files of this merge on the website, this build for phones.
app='' web=''
while ((SECONDS < 420)); do
  if [ -z "$app" ]; then
    live=$(gh release download app-live -R "$GITHUB_REPOSITORY" -p web.json -O - 2> /dev/null |
      node -p "JSON.parse(JSON.parse(require('fs').readFileSync(0, 'utf8')).note).build" 2> /dev/null || true)
    if [ "$live" = "$build" ]; then
      app=$SECONDS
      echo "phones get build $build after $app s"
    fi
  fi
  if [ -z "$web" ]; then
    sent=$(gh api "repos/$GITHUB_REPOSITORY/commits/gh-pages" --jq .commit.message 2> /dev/null || true)
    if [[ $sent == *"$merge"* ]]; then
      page=$(gh api "repos/$GITHUB_REPOSITORY/contents/index.html?ref=gh-pages" -H 'Accept: application/vnd.github.raw' 2> /dev/null || true)
      main_js=$(grep -oE 'main-[A-Z0-9]+\.js' <<< "$page" | head -1 || true)
      if [ -n "$main_js" ] && curl -fsS "$site?$SECONDS" 2> /dev/null | grep -q "$main_js" &&
        curl -fsS -o /dev/null "$site$main_js"; then
        web=$SECONDS
        echo "the website has $main_js after $web s"
      fi
    fi
  fi
  if [ -n "$app" ] && [ -n "$web" ]; then
    echo "published: $tag"
    exit 0
  fi
  sleep 3
done
stop "not all of it arrived: look at https://github.com/$GITHUB_REPOSITORY/actions"
