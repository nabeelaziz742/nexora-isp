#!/usr/bin/env bash
# Runs on the server (called by the GitHub Actions deploy workflow).
# Usage: IMAGE_TAG=<git sha> bash /opt/nexora/deploy.sh
set -euo pipefail

APP_DIR=/opt/nexora
cd "$APP_DIR"

: "${IMAGE_TAG:?IMAGE_TAG is required}"

# Pin the deployed version in .env so a plain `docker compose up -d` keeps it.
if grep -q '^IMAGE_TAG=' .env; then
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=${IMAGE_TAG}/" .env
else
  echo "IMAGE_TAG=${IMAGE_TAG}" >> .env
fi

echo "Deploying ${IMAGE_TAG}..."
docker compose pull backend celery frontend
docker compose up -d --remove-orphans
# nginx caches upstream IPs, so restart it after containers are recreated.
docker compose restart nginx

# Wait for the backend to finish migrations and answer through nginx.
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost/api/v1/ || true)
  if [ "$code" != "000" ] && [ "$code" != "502" ] && [ "$code" != "504" ]; then
    echo "Backend is up (HTTP $code)."
    break
  fi
  if [ "$i" = 30 ]; then
    echo "Backend did not come up in time." >&2
    docker compose logs --tail 50 backend >&2
    exit 1
  fi
  sleep 5
done

# Keep disk usage down on the small droplet.
docker image prune -af >/dev/null
docker compose ps
