#!/usr/bin/env bash
#
# Guards the data layer boundary: every network read must go through
# frontend/src/lib/ (api.ts / api-ext.ts / queries.ts) rather than a bare
# fetch() in a panel.
#
# Panels calling fetch() directly is how the app ended up with sixteen
# uncoordinated request sites, no shared cache and duplicate polling. Docking
# mounts several panels at once, which makes that materially worse, so this
# check keeps them from drifting back.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${REPO_ROOT}/frontend/src"

if [ ! -d "$SRC" ]; then
  echo "check-data-layer: no frontend/src at ${SRC}" >&2
  exit 1
fi

if ! command -v rg >/dev/null 2>&1; then
  echo "check-data-layer: ripgrep (rg) not found; skipping" >&2
  exit 0
fi

# Searched from inside src/ so the exclude glob is relative and paths in the
# failure output are readable. lib/ is the transport layer and may call fetch.
violations="$(
  cd "$SRC" && rg --line-number --no-heading \
     --glob '!lib/**' \
     --type-add 'web:*.{ts,tsx}' --type web \
     '\bfetch\(' . || true
)"

if [ -n "$violations" ]; then
  cat >&2 <<'EOF'
check-data-layer: raw fetch() found outside frontend/src/lib/

Route the request through the typed client in lib/api.ts (or lib/api-ext.ts)
and expose it as a hook in lib/queries.ts, so it shares the query cache with
every other panel instead of issuing its own uncoordinated request.

EOF
  echo "$violations" >&2
  exit 1
fi

echo "check-data-layer: ok — no raw fetch() outside lib/"
