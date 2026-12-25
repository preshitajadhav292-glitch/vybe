import { z } from "zod";
import { caller } from "@/lib/server/guard";
import { adminSupabase } from "@/lib/server/supabase";
import { developerToken } from "@/lib/server/apple-token";
import { toSongs, type AppleResource } from "@/lib/music/apple-format";

const Body = z.object({ ids: z.array(z.string().regex(/^apple:\d{1,20}$/)).min(1).max(100), storefront: z.string().regex(/^[a-z]{2}$/) });

/** Saves Apple song metadata so it can appear in rooms, playlists and posts. The server fetches it from Apple itself. */
export async function POST(req: Request) {
  const who = await caller(req, "catalog-cache", 60);
  if (who instanceof Response) return who;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const admin = adminSupabase(), token = await developerToken();
  if (!admin || !token) return Response.json({ error: "Apple Music and Supabase must both be configured (including SUPABASE_SECRET_KEY)." }, { status: 503 });
  const ids = body.data.ids.map((i) => i.slice(6)).join(",");
  const res = await fetch(`https://api.music.apple.com/v1/catalog/${body.data.storefront}/songs?ids=${ids}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) return Response.json({ error: "Apple Music didn't accept the lookup." }, { status: 502 });
  const songs = toSongs(((await res.json()) as { data: AppleResource[] }).data);
  const { error } = await admin.from("songs").upsert(songs.map((s) => ({ ...s, updated_at: new Date().toISOString() })));
  return error ? Response.json({ error: "Couldn't save the songs." }, { status: 500 }) : Response.json({ saved: songs.length });
}
