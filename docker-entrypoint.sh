#!/bin/sh
# Starts as root only to make sure the data folder exists and belongs to the app user
# (host folders created by Docker or by an earlier failed install are often owned by root),
# then drops to the unprivileged "node" user (uid 1000) for the server.
set -e
DATA_DIR="${DATA_DIR:-/data}"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R node:node "$DATA_DIR" || echo "warning: could not chown $DATA_DIR"
  chmod 700 "$DATA_DIR" 2>/dev/null || true
  exec su-exec node "$@"
fi
exec "$@"
