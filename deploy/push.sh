#!/usr/bin/env bash
# Ship the local working tree to the server and run deploy.sh there.
#
#   DEPLOY_HOST=root@1.2.3.4 DEPLOY_DIR=/var/www/guruh-boost-bot bash deploy/push.sh
#
# Server-only files are never touched: .env, node_modules, backups/.
set -euo pipefail

: "${DEPLOY_HOST:?set DEPLOY_HOST, e.g. root@1.2.3.4}"
: "${DEPLOY_DIR:?set DEPLOY_DIR, e.g. /var/www/guruh-boost-bot}"
[[ "$DEPLOY_DIR" =~ ^/var/www/[a-z0-9][a-z0-9_-]+$ ]] || { echo "DEPLOY_DIR must be /var/www/<name>"; exit 1; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# rsync --delete must only ever run against a fresh dir (nothing but .env, prepared on first
# install) or a previous copy of THIS project.
ssh "$DEPLOY_HOST" "d='$DEPLOY_DIR'; [ ! -e \"\$d\" ] \
  || [ -z \"\$(find \"\$d\" -mindepth 1 ! -path \"\$d/.env\" | head -1)\" ] \
  || grep -q '\"name\": \"guruh-boost-bot\"' \"\$d/package.json\"" \
  || { echo "Refusing: $DEPLOY_DIR exists and is not this project"; exit 1; }

rsync -az --delete \
  --exclude node_modules --exclude dist --exclude .git --exclude '.env' \
  --exclude '*.log' --exclude .DS_Store --exclude 'backups/' \
  "$ROOT/" "$DEPLOY_HOST:$DEPLOY_DIR/"

ssh "$DEPLOY_HOST" "cd '$DEPLOY_DIR' && bash deploy/deploy.sh"
