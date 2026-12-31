#!/usr/bin/env bash
# Puts the newest published app in last.apk. Without a published app there is nothing to do.
set -euo pipefail
last=$(gh release list -R "$GITHUB_REPOSITORY" --limit 50 --json tagName,publishedAt \
  --jq '[.[] | select(.tagName | startswith("app-v"))] | sort_by(.publishedAt) | last | .tagName // empty')
[ -n "$last" ] || exit 0
echo "the last app is $last"
gh release download "$last" -R "$GITHUB_REPOSITORY" --pattern 'drivelog-*.apk' --output last.apk --clobber
