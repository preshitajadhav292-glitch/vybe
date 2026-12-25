#!/usr/bin/env bash
# Builds both modes and runs the two-person click-through against each. Needs `npx supabase start`.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd); tmp=/tmp/vybe-supabase
pkill -f "next-server" || true
rm -rf "$tmp"; mkdir -p "$tmp"
(cd "$root" && tar -c --exclude=./node_modules --exclude=./.next --exclude=./.git --exclude='./.env*' . | tar -x -C "$tmp" && cp -al node_modules "$tmp/node_modules")
eval "$(cd "$root" && npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|PUBLISHABLE_KEY|SECRET_KEY)=')"
printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\nSUPABASE_SECRET_KEY=%s\n' "$API_URL" "$PUBLISHABLE_KEY" "$SECRET_KEY" > "$tmp/.env.local"
(cd "$root" && npx next build > /tmp/build-demo.log 2>&1) || { tail -30 /tmp/build-demo.log; exit 1; }
(cd "$tmp" && npx next build > /tmp/build-sb.log 2>&1) || { tail -30 /tmp/build-sb.log; exit 1; }
(cd "$root" && PORT=3100 nohup npx next start > /tmp/demo.log 2>&1 &)
(cd "$tmp" && PORT=3200 nohup npx next start > /tmp/sb-app.log 2>&1 &)
sleep 4
cd "$root"
timeout 300 node e2e/journey.mjs http://localhost:3100 /tmp/shots-demo > /tmp/e2e-demo.log 2>&1 & d=$!
timeout 300 node e2e/journey.mjs http://localhost:3200 /tmp/shots-sb --two-contexts > /tmp/e2e-sb.log 2>&1 || true
wait $d || true
echo "== DEMO"; cat /tmp/e2e-demo.log; echo "== SUPABASE"; cat /tmp/e2e-sb.log
