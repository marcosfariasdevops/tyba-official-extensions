#!/bin/sh
# why: the Forgejo disk is small, so only the newest releases keep their files (same script as tyba);
# the older releases keep their tag and notes. sh scripts/prune-releases.sh <api-url> <token> [keep, default 3]
set -eu
api=$1 auth="Authorization: token $2" keep=${3:-3}
all=$(mktemp)
page=1
while :; do
  json=$(curl -sf -H "$auth" "$api/releases?limit=50&page=$page")
  rows=$(printf '%s' "$json" | jq -r '.[] | "\(.created_at) \(.id) \(.tag_name)"')
  [ -n "$rows" ] || break
  echo "$rows" >> "$all"
  page=$((page + 1))
done
sort -r "$all" | tail -n +$((keep + 1)) | while read -r _ id tag; do
  assets=$(curl -sf -H "$auth" "$api/releases/$id/assets")
  for asset in $(printf '%s' "$assets" | jq -r '.[].id'); do
    curl -sf -X DELETE -H "$auth" "$api/releases/$id/assets/$asset"
    echo "deleted asset $asset of $tag"
  done
done
rm -f "$all"