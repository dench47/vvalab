#!/usr/bin/env bash
# Откат на предыдущий (синий/зелёный) контейнер. Не трогает БД.
# Если в БД уже применена несовместимая миграция, сначала восстановите дамп.
set -euo pipefail
cd /opt/valschool
ACTIVE=$(tr -d '[:space:]' < state/upstream)
if [ "$ACTIVE" = "app-green" ]; then OLD=app-blue; else OLD=app-green; fi
docker start "valschool-$OLD" >/dev/null 2>&1 || {
  echo "контейнер valschool-$OLD не найден. Доступные:"
  docker ps -a --format '{{.Names}}' | grep valschool || true
  exit 1
}
STATE=""
for _ in $(seq 1 30); do
  STATE=$(docker inspect -f '{{.State.Health.Status}}' "valschool-$OLD" 2>/dev/null || true)
  [ "$STATE" = "healthy" ] && break
  sleep 1
done
if [ "$STATE" != "healthy" ]; then echo "valschool-$OLD не healthy (state=$STATE)"; exit 1; fi
printf '%s' "$OLD" > state/upstream.tmp
mv state/upstream.tmp state/upstream
sleep 1
curl -fsS --max-time 10 https://vvalab.com/api/healthz >/dev/null
echo "rollback ok: traffic -> $OLD (было $ACTIVE)"
