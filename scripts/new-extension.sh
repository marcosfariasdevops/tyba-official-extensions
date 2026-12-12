#!/bin/sh
# Start an extension from a template: sh scripts/new-extension.sh <id> [starter|webview]
# Copies templates/<kind> to extensions/<id> and renames it. Then change the manifest, the code and the tests, add the extension's
# row to the README table, a page in docs/extensions/ and a line in STATE.md (see docs/writing-an-extension.md).
set -eu
cd "$(dirname "$0")/.."
id=${1:-}
kind=${2:-starter}
case $id in [a-z]*) ;; *) echo "usage: sh scripts/new-extension.sh <id> [starter|webview]   (id: lowercase letters, digits and dashes)" >&2; exit 2 ;; esac
case $id in *[!a-z0-9-]*) echo "bad id: $id (lowercase letters, digits and dashes)" >&2; exit 2 ;; esac
[ -d "templates/$kind" ] || { echo "no template '$kind': $(ls templates | tr '\n' ' ')" >&2; exit 2; }
[ ! -e "extensions/$id" ] || { echo "extensions/$id exists" >&2; exit 1; }
# why: "my-source" reads "My Source" in the name and in error messages; the template's own id and name are swapped for it
name=$(printf '%s' "$id" | awk -F- '{ for (i = 1; i <= NF; i++) printf "%s%s", (i > 1 ? " " : ""), toupper(substr($i, 1, 1)) substr($i, 2) }')
from_id=$(node -p "require('./templates/$kind/manifest.json').id")
from_name=$(node -p "require('./templates/$kind/manifest.json').name")
mkdir -p "extensions/$id"
(cd "templates/$kind" && tar cf - --exclude=dist .) | (cd "extensions/$id" && tar xf -)
find "extensions/$id" -type f | while read -r f; do
  sed -i -e "s/$from_id/$id/g" -e "s/$from_name/$name/g" "$f"
done
echo "created extensions/$id from templates/$kind"
echo "next: edit extensions/$id/manifest.json and src/index.ts, then sh scripts/check.sh"
