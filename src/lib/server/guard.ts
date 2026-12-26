import "server-only";
import { serverSupabase } from "./supabase";

// Per-instance sliding window. For several server instances, move this to a shared store (see README).
const hits = new Map<string, number[]>();
export function limited(key: string, max: number, windowMs: number) {
  const now = Date.now(), list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return true; }
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return false;
}
/** Returns the caller's id, or a Response to send back. In demo mode there are no server accounts, so requests are keyed by address. */
export async function caller(req: Request, scope: string, max: number, windowMs = 60_000): Promise<{ id: string } | Response> {
  const origin = req.headers.get("origin");
  // Sandboxed pages send the word "null", which isn't an address.
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.get("host"))) return Response.json({ error: "Cross-origin requests aren't allowed." }, { status: 403 });
  const sb = await serverSupabase();
  let id = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (sb) {
    const { data } = await sb.auth.getUser();
    if (!data.user) return Response.json({ error: "Sign in first." }, { status: 401 });
    id = data.user.id;
  }
  return limited(`${scope}:${id}`, max, windowMs) ? Response.json({ error: "You're doing that too fast. Try again in a moment." }, { status: 429 }) : { id };
}
