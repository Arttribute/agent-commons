#!/bin/sh
set -eu

original=/usr/local/searxng/entrypoint.sh
patched=/tmp/searxng-entrypoint.sh

sed 's/searx\.webapp:app/auth_middleware:app/' "$original" > "$patched"
grep -q 'auth_middleware:app' "$patched"
chmod +x "$patched"
exec "$patched" "$@"
