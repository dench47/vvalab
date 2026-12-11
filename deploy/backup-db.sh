#!/usr/bin/env bash
# Резервная копия PostgreSQL с ротацией. Без бесконечных архивов.
# daily      — ежедневный снимок, храним 14 последних
# predeploy  — снимок перед каждым деплоем, храним 5 последних
set -euo pipefail

MODE="${1:-daily}"
ROOT="/opt/valschool/backups"
mkdir -p "$ROOT"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$ROOT/$MODE-$STAMP.sql.gz"
TMP="$OUT.tmp"

docker exec valschool-db-1 pg_dump -U valschool -d valschool --no-owner --clean --if-exists | gzip -9 > "$TMP"
test -s "$TMP" || { rm -f "$TMP"; echo "backup failed: empty dump" >&2; exit 1; }
mv "$TMP" "$OUT"
echo "backup: $OUT ($(du -h "$OUT" | cut -f1))"

if [ "$MODE" = "predeploy" ]; then
  # оставляем 5 последних преддеплойных снимков
  ls -1t "$ROOT"/predeploy-*.sql.gz 2>/dev/null | tail -n +6 | xargs -r rm -f
else
  # оставляем 14 последних ежедневных снимков
  ls -1t "$ROOT"/daily-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
fi
