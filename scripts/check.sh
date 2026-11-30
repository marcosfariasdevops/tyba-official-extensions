#!/bin/sh
# Repo gate: typecheck, bundle, replay every recording offline with the tyba harness.
set -eu
cd "$(dirname "$0")/.."
# tyba sits beside the main checkout; a worktree lives elsewhere, so find that checkout through git.
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo "$PWD/.git")")
harness=${TYBA_HARNESS:-$main/../tyba/harness/build/install/tyba-harness/bin/tyba-harness}
[ -x "$harness" ] || { echo "no harness at $harness: run ./gradlew :harness:installDist in tyba, or set TYBA_HARNESS" >&2; exit 1; }
npx tsc
node --test "extensions/*/tests/*.test.mjs"
set -- extensions/*/
[ -d "$1" ] || { echo "no extensions yet"; exit 0; }
sh scripts/build.sh
"$harness" replay "$@"
