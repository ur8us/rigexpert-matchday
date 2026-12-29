#!/bin/sh
set -eu
rm -rf -- dist
mkdir -p dist/src dist/data
cp index.html styles.css favicon.svg dist/
cp src/*.js dist/src/
cp data/releases.json dist/data/
touch dist/.nojekyll
