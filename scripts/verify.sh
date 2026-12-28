#!/usr/bin/env bash
# Builds both modes and runs the two-person click-through against each. Needs `npx supabase start`.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd); tmp=/tmp/vybe-supabase
rm -rf "$tmp"; mkdir -p "$tmp"
(cd "$root" && tar -c --exclude=./node_modules --exclude=./.next --exclude=./.git --exclude='./.env*' . | tar -x -C "$tmp" && cp -al node_modules "$tmp/node_modules")
eval "$(cd "$root" && npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|PUBLISHABLE_KEY|SECRET_KEY)=')"
printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\nSUPABASE_SECRET_KEY=%s\nNEXT_PUBLIC_TURNSTILE_SITE_KEY=test-site-key\n' "$API_URL" "$PUBLISHABLE_KEY" "$SECRET_KEY" > "$tmp/.env.local"
(cd "$root" && npx next build > /tmp/build-demo.log 2>&1) || { tail -30 /tmp/build-demo.log; exit 1; }
(cd "$tmp" && npx next build > /tmp/build-sb.log 2>&1) || { tail -30 /tmp/build-sb.log; exit 1; }
# The test servers talk to stand-ins for Audius and YouTube, and are stopped when this script ends.
fake="--require $root/e2e/fake-sources.cjs"
pids=""
trap 'kill $pids 2>/dev/null || true' EXIT
serve() { # <folder> <port> <log>
  if curl -s -o /dev/null "http://localhost:$2"; then echo "Port $2 is in use. Stop what's on it and run this again."; exit 1; fi
  (cd "$1" && YOUTUBE_API_KEY=test NODE_OPTIONS="$fake" exec ./node_modules/.bin/next start -p "$2") > "$3" 2>&1 &
  pids="$pids $!"
}
serve "$root" 3100 /tmp/demo.log
serve "$tmp" 3200 /tmp/sb-app.log
sleep 4
cd "$root"
failed=0
timeout 300 node e2e/journey.mjs http://localhost:3100 /tmp/shots-demo > /tmp/e2e-demo.log 2>&1 & d=$!
timeout 300 node e2e/journey.mjs http://localhost:3200 /tmp/shots-sb --two-contexts > /tmp/e2e-sb.log 2>&1 || failed=1
wait $d || failed=1
echo "== DEMO"; cat /tmp/e2e-demo.log; echo "== SUPABASE"; cat /tmp/e2e-sb.log
exit $failed
