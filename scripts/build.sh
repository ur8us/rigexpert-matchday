#!/bin/sh
set -eu
rm -rf -- dist
mkdir -p dist/src dist/data
cp styles.css favicon.svg dist/
style_version=$(sha256sum styles.css | cut -c1-12)
sed "s|href=\"./styles.css\"|href=\"./styles.css?v=$style_version\"|" index.html > dist/index.html
cp src/*.js dist/src/
cp data/releases.json dist/data/
touch dist/.nojekyll
