import { appleConfigured, developerToken } from "@/lib/server/apple-token";
import { caller } from "@/lib/server/guard";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (!appleConfigured()) return Response.json({ configured: false, problem: "Apple Music isn't set up on this server. Add APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY." });
  const who = await caller(req, "apple-token", 20);
  if (who instanceof Response) return Response.json({ configured: false, problem: "Sign in to use Apple Music." }, { status: who.status });
  try { return Response.json({ configured: true, token: await developerToken() }, { headers: { "cache-control": "private, no-store" } }); }
  catch { return Response.json({ configured: false, problem: "The Apple private key couldn't be read. Check APPLE_PRIVATE_KEY." }, { status: 500 }); }
}
