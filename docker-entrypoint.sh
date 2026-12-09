#!/bin/sh
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[envelo] Running database migrations..."
  node scripts/migrate.mjs
fi

echo "[envelo] Starting Envelo server on port ${PORT:-3000}..."
exec node server.js
