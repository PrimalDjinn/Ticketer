#!/bin/sh
# Loads Docker/Compose secrets (/run/secrets/<name>) into the environment, checks required settings, then starts the
# server. Database migrations are applied by the server itself on boot (server/plugins/migrations.ts).
set -eu

required_vars="NUXT_APP_SECRET"

if [ -d /run/secrets ]; then
  for f in /run/secrets/*; do
    [ -f "$f" ] || continue
    name="$(basename "$f" | tr '[:lower:]' '[:upper:]')"
    case "$name" in
      ''|*[!A-Z0-9_]*)
        echo "Skipping secret with invalid name: $name" >&2
        continue
        ;;
    esac
    value="$(cat "$f")"
    [ -n "$value" ] || continue
    export "$name=$value"
  done
fi

for name in $required_vars; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "Missing required setting: $name (generate one with: openssl rand -base64 32)" >&2
    exit 1
  fi
done

# Where the visitor's address comes from decides who sign-in limits lock out, so it's a choice, not a default.
case "$(printf '%s' "${NUXT_TRUST_PROXY:-}" | tr '[:upper:]' '[:lower:]')" in
  none|0|false|no|off|cloudflare|true|yes|on|[1-9]|10) ;;
  '')
    echo "Missing required setting: NUXT_TRUST_PROXY. Set it to none (people connect to the port directly), 1 (one reverse proxy such as Caddy, nginx or Traefik), 2 (two proxies in a row) or cloudflare (Cloudflare Tunnel or proxied DNS)." >&2
    exit 1
    ;;
  *)
    echo "NUXT_TRUST_PROXY must be none, a number of proxies (1-10) or cloudflare, not: $NUXT_TRUST_PROXY" >&2
    exit 1
    ;;
esac

mkdir -p /app/.data/db /app/.data/blob
exec "$@"
