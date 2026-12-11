#!/usr/bin/env bash
# Blue-green деплой из готовых бинарников .deploy/ (без компиляции на VPS).
set -euo pipefail

cd /opt/valschool
LOG=/root/deploy.log
exec > >(tee -a "$LOG") 2>&1
echo "=== $(date '+%F %T') deploy start ==="

exec 9>/run/vvalschool-deploy.lock
flock -n 9 || { echo "уже идёт другой деплой"; exit 1; }

[ -f .deploy/valschool ] || { echo "нет .deploy/valschool — сначала build-and-upload"; exit 1; }

# снимок БД перед деплоем: если что-то пойдёт не так — есть куда вернуться
if [ -x scripts/backup-db.sh ]; then
  scripts/backup-db.sh predeploy || { echo "backup перед деплоем не удался — деплой остановлен"; exit 1; }
fi
chmod +x .deploy/valschool .deploy/create-teacher

mkdir -p state
ACTIVE=$(tr -d '[:space:]' < state/upstream 2>/dev/null || true)
if [ "$ACTIVE" = "app-green" ]; then
  NEXT=app-blue; PROFILE=blue; OLD=app-green
else
  ACTIVE=app-blue; NEXT=app-green; PROFILE=green; OLD=app-blue
fi
echo "active=$ACTIVE next=$NEXT"

docker build -f backend/Dockerfile.prebuilt --build-arg BASE="valschool-app:${ACTIVE#app-}" -t "valschool-app:${NEXT#app-}" . || { echo "build failed"; exit 1; }
docker compose --profile "$PROFILE" up -d --no-deps "$NEXT"

STATE=""
for _ in $(seq 1 60); do
  STATE=$(docker inspect -f '{{.State.Health.Status}}' "valschool-$NEXT" 2>/dev/null || true)
  [ "$STATE" = "healthy" ] && break
  sleep 1
done
if [ "$STATE" != "healthy" ]; then
  echo "новый контейнер не стал healthy (state=$STATE)"
  docker logs --tail 60 "valschool-$NEXT" 2>&1 || true
  docker compose --profile "$PROFILE" rm -sf "$NEXT" >/dev/null 2>&1 || true
  exit 1
fi
echo "new container healthy"

printf '%s' "$NEXT" > state/upstream.tmp
mv state/upstream.tmp state/upstream
sleep 1
if ! curl -fsS --max-time 10 "https://vvalab.com/api/healthz" >/dev/null; then
  echo "публичный healthcheck не прошёл — возвращаю $ACTIVE"
  printf '%s' "$ACTIVE" > state/upstream.tmp
  mv state/upstream.tmp state/upstream
  exit 1
fi
echo "public health ok, traffic -> $NEXT"

# старый контейнер останавливаем напрямую по имени: compose с профилями
# иногда не видит «выключенный» профиль
docker stop "valschool-$OLD" >/dev/null 2>&1 || true
echo "=== $(date '+%F %T') deploy done: active=$NEXT ==="
