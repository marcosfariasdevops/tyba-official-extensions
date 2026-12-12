#!/bin/sh
# Bundle each extensions/<name>/src/index.ts into extensions/<name>/dist/index.js (a plain script, ADR 0002).
# The templates under templates/ are bundled the same way, so the gate proves they still build.
set -eu
cd "$(dirname "$0")/.."
for src in extensions/*/src/index.ts templates/*/src/index.ts; do
  [ -f "$src" ] || continue
  dir=${src%/src/index.ts}
  npx esbuild "$src" --bundle --format=iife --target=es2023 --log-level=warning --outfile="$dir/dist/index.js"
done
