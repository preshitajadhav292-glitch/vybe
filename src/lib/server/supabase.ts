import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";

export async function serverSupabase() {
  if (!publicEnv.supabase) return null;
  const store = await cookies();
  return createServerClient(publicEnv.supabase.url, publicEnv.supabase.key, {
    cookies: { getAll: () => store.getAll(), setAll: (list) => { try { list.forEach((c) => store.set(c.name, c.value, c.options)); } catch { /* read-only context */ } } },
  });
}
/** Bypasses row level security. Only for writing verified catalogue data. */
export function adminSupabase() {
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  return publicEnv.supabase && key ? createClient(publicEnv.supabase.url, key, { auth: { persistSession: false } }) : null;
}
