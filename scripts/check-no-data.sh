#!/bin/sh
# Fails if any GRID data or derived data is tracked or staged. Run before every push.
hits=$( { git ls-files; git diff --cached --name-only; } | sort -u \
  | grep -Ei '\.(zst|jsonl|parquet|sqlite|db|duckdb|csv)$|stl-hackathon-2026-grid-starter|^generated/|stats\.json$')
if [ -n "$hits" ]; then
  echo "Data files are tracked or staged (license forbids committing them):"
  echo "$hits"
  exit 1
fi
echo "OK: no data files tracked or staged."
