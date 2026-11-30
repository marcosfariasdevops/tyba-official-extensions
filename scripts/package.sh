#!/bin/sh
# why: the release files the Forgejo release job uploads: one zip per extension for Settings > Extensions > Install from files,
# and the signed repo (serve it and add <url>/index.json in the app) as one zip that also carries those zips under zips/.
# sh scripts/package.sh <key-file> <version> [out-dir, default release]
set -eu
cd "$(dirname "$0")/.."
key=$1 version=$2 out=${3:-release}
rm -rf "$out" && mkdir -p "$out" && out=$(cd "$out" && pwd)
sh scripts/build.sh
repo=$(mktemp -d)
node scripts/sign.mjs "$repo/tyba-official-extensions" "$key" extensions/*/
mkdir "$repo/tyba-official-extensions/zips"
for dir in extensions/*/; do
  ver=$(node -p "require('./$dir/manifest.json').version")
  (cd "$dir" && zip -qX "$out/$(basename "$dir")-$ver.zip" manifest.json dist/index.js)
  cp "$out/$(basename "$dir")-$ver.zip" "$repo/tyba-official-extensions/zips/"
done
(cd "$repo" && zip -qrX "$out/tyba-official-extensions-$version.zip" tyba-official-extensions)
rm -rf "$repo"
ls -1 "$out"
