#!/usr/bin/env sh
# Checks a Tenzi API key without changing anything: lists the tickets of an address that can't exist.
# A valid key answers 200 with []. Needs curl.
#
#   TENZI_URL=https://tickets.example.com TENZI_API_KEY=tkt_… sh check-key.sh
set -eu

# TICKETER_URL and TICKETER_API_KEY, from before Tenzi was renamed, still work.
TENZI_URL="${TENZI_URL:-${TICKETER_URL:-}}"
TENZI_API_KEY="${TENZI_API_KEY:-${TICKETER_API_KEY:-}}"
: "${TENZI_URL:?Set TENZI_URL to the Tenzi address, such as https://tickets.example.com}"
: "${TENZI_API_KEY:?Set TENZI_API_KEY to the app's API key}"

url="${TENZI_URL%/}/api/integrations/v1/tickets?email=key-check%40example.invalid&limit=1"
body=$(mktemp)
trap 'rm -f "$body"' EXIT
status=$(curl -sS -o "$body" -w '%{http_code}' -H "Authorization: Bearer $TENZI_API_KEY" "$url")
message=$(sed -n -E 's/.*"message": *"(([^"\\]|\\.)*)".*/\1/p' "$body" | head -n 1 | sed 's/\\"/"/g')

case "$status" in
  200) echo "OK: the key works (200 $(cat "$body"))." ;;
  401) echo "FAIL 401: the key is missing, wrong or was rotated. Tenzi says: $message"; exit 1 ;;
  403) echo "FAIL 403: the app is turned off. Tenzi says: $message"; exit 1 ;;
  404) echo "FAIL 404: no Tenzi integration API at $TENZI_URL. Check the address."; exit 1 ;;
  *) echo "FAIL $status: ${message:-$(head -c 300 "$body")}"; exit 1 ;;
esac
