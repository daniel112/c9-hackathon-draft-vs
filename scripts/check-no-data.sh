#!/bin/sh
# Fails if raw GRID data, per-game extracts, caches or secrets are tracked or staged. Run before every push.
# Allowed (see CLAUDE.md): generated/stats.json and generated/positions.json (organizers' ruling) and
# generated/icons/ (Riot's public Data Dragon art, not GRID data) and generated/stats-soloq-{platform}.json
# (aggregated Riot API solo queue counts, not GRID data).
ALLOWED='^generated/((stats|positions)\.json|stats-soloq-[a-z0-9]+\.json|icons/)'
files=$( { git ls-files; git diff --cached --name-only; } | sort -u)
hits=$(echo "$files" \
  | grep -Ei '\.(zst|jsonl|parquet|sqlite|db|duckdb|csv)$|stl-hackathon-2026-grid-starter|^generated/|^team-logos/SOURCES\.tsv$|stats(-[a-z0-9-]+)?\.json$|(^|/)\.env(\.[a-z]+)?$' \
  | grep -v '\.env\.example$' | grep -Ev "$ALLOWED")
if [ -n "$hits" ]; then
  echo "Data or secret files are tracked or staged (never commit raw GRID data, per-game extracts, caches or .env):"
  echo "$hits"
  exit 1
fi
echo "OK: no raw data, extracts, caches or secret files tracked or staged."
