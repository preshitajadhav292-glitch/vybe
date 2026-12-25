import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/server/supabase";

export async function GET(req: Request) {
  const url = new URL(req.url), code = url.searchParams.get("code"), next = url.searchParams.get("next") ?? "/home";
  const sb = await serverSupabase();
  const ok = !!code && !!sb && !(await sb.auth.exchangeCodeForSession(code)).error;
  // Only same-site relative paths, so the link can't be turned into an open redirect.
  const safe = next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/home";
  return NextResponse.redirect(new URL(ok ? safe : "/login?error=link", url.origin));
}
