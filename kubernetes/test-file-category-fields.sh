#!/usr/bin/env bash
# File categories become website metadata fields with a JSON value: they must stay off the search table and filters.
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
chart="$repository_root/kubernetes/loculus"

rendered=$(helm template loculus "$chart" \
    --show-only templates/loculus-website-config.yaml \
    -f "$chart/values_e2e_and_dev.yaml" --set environment=local --set branch=latest)

file_fields=$(printf '%s\n' "$rendered" | yq -o=json '.data | to_entries | .[] | select(.key | test("json$")) | .value' \
    | jq -c 'fromjson? | .schema?.metadata? // empty | .[] | select(.customDisplay.type == "fileList")')

if [[ -z "$file_fields" ]]; then
    echo "No fileList fields rendered; the test values need an organism with file categories" >&2
    exit 1
fi

bad=$(printf '%s\n' "$file_fields" | jq -c 'select(.notSearchable != true or .hideInSearchResultsTable != true) | .name')
if [[ -n "$bad" ]]; then
    echo "File category fields offered as search fields or columns: $bad" >&2
    exit 1
fi
echo "OK: $(printf '%s\n' "$file_fields" | wc -l | tr -d ' ') file category fields hidden from search"
