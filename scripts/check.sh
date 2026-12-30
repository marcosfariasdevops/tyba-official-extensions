#!/bin/sh
# Repo gate: typecheck, bundle, replay every recording offline with the tyba harness.
set -eu
cd "$(dirname "$0")/.."
# tyba sits beside the main checkout; a worktree lives elsewhere, so find that checkout through git.
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo "$PWD/.git")")
harness=${TYBA_HARNESS:-$main/../tyba/harness/build/install/tyba-harness/bin/tyba-harness}
[ -x "$harness" ] || { echo "no harness at $harness: run ./gradlew :harness:installDist in tyba, or set TYBA_HARNESS" >&2; exit 1; }
# why: first and cheap: tyba's API moved means the guidance here is out of date, whatever else passes
api=${TYBA_API:-$main/../tyba/extension-api/src/commonMain/kotlin/Api.kt}
node scripts/check-api.mjs "$api"
npx tsc
node --test "lib/*.test.mjs" "extensions/*/tests/*.test.mjs" "templates/*/tests/*.test.mjs"
sh scripts/build.sh
# why: jellyfin and plex send a device id made at random on first run and kept in store; replay starts with an empty store, so it cannot match their requests and their node tests cover them instead
set --
for dir in extensions/*/; do
  for rec in "$dir"tests/*.json; do [ -f "$rec" ] && { set -- "$@" "$dir"; break; }; done
done
[ $# -eq 0 ] && { echo "no recordings to replay"; exit 0; }
"$harness" replay "$@"
