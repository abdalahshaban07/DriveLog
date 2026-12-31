#!/usr/bin/env bash
# Builds the website as GitHub Pages serves it, in dist/drivelog/browser.
set -euo pipefail
site=dist/drivelog/browser
node scripts/generate-whats-new.mjs --self-check
node scripts/generate-whats-new.mjs
# Through a script that gives --base-href to `ng build` itself. After `npm run build --` the flag
# would reach the last command of that script instead, and every file would be asked for at the
# root of the domain: the site opens as an empty beige page.
npm run build:pages
grep -q '<base href="/DriveLog/">' "$site/index.html" || {
  echo "::error::index.html base href is not /DriveLog/ - every asset would 404 at the domain root"
  exit 1
}
# The receipt reader's big files stay out of what the site downloads when it is installed.
node scripts/ngsw-lazy-ocr.mjs --self-check
node scripts/ngsw-lazy-ocr.mjs
# GitHub Pages has no fallback for addresses inside the app.
cp "$site/index.html" "$site/404.html"
