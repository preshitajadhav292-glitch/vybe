import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { caller } from "@/lib/server/guard";
import { adminSupabase } from "@/lib/server/supabase";
import { developerToken } from "@/lib/server/apple-token";
import { videos, youtubeKey, YouTubeError } from "@/lib/server/youtube";
import { toSongs, type AppleResource } from "@/lib/music/apple-format";
import { audiusSongs, audiusUrl, type AudiusTrack } from "@/lib/music/audius-format";
import { videoId } from "@/lib/music/youtube-format";
import type { Song } from "@/lib/types";

const Id = z.string().regex(/^(apple:\d{1,20}|audius:[A-Za-z0-9]{1,20}|youtube:[A-Za-z0-9_-]{11})$/);
const Body = z.object({ ids: z.array(Id).min(1).max(100), storefront: z.string().regex(/^[a-z]{2}$/).default("us") });

class Failed extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function fromApple(ids: string[], storefront: string): Promise<Song[]> {
  const token = await developerToken();
  if (!token) throw new Failed("Apple Music isn't set up on this server.", 503);
  const res = await fetch(`https://api.music.apple.com/v1/catalog/${storefront}/songs?ids=${ids.map((i) => i.slice(6)).join(",")}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Failed("Apple Music didn't accept the lookup.", 502);
  return toSongs(((await res.json()) as { data: AppleResource[] }).data);
}
async function fromAudius(ids: string[]): Promise<Song[]> {
  const res = await fetch(audiusUrl("/tracks", { id: ids.map((i) => i.slice("audius:".length)) }), { cache: "no-store" }).catch(() => null);
  if (!res?.ok) throw new Failed("Couldn't reach Audius.", 502);
  return audiusSongs(((await res.json()) as { data?: AudiusTrack[] }).data);
}
/** Looks YouTube videos up again. Rows whose video has gone are blanked rather than deleted, so history and playlists survive. */
async function fromYouTube(admin: SupabaseClient, ids: string[]): Promise<Song[]> {
  const songs = await videos(ids.map(videoId));
  const found = new Set(songs.map((s) => s.id)), gone = ids.filter((i) => !found.has(i));
  if (gone.length) await admin.from("songs").update({ title: "Unavailable video", artist_name: "YouTube", artwork_url: null, updated_at: new Date().toISOString() }).in("id", gone);
  return songs;
}

/** Saves song details so they can appear in rooms, playlists and posts. The server fetches them from the source itself. */
export async function POST(req: Request) {
  const who = await caller(req, "catalog-cache", 60);
  if (who instanceof Response) return who;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const admin = adminSupabase();
  if (!admin) return Response.json({ error: "Saving songs needs Supabase with SUPABASE_SECRET_KEY set on the server." }, { status: 503 });
  const of = (p: Song["provider"]) => body.data.ids.filter((i) => i.startsWith(`${p}:`));
  try {
    const songs: Song[] = [];
    if (of("apple").length) songs.push(...(await fromApple(of("apple"), body.data.storefront)));
    if (of("audius").length) songs.push(...(await fromAudius(of("audius"))));
    const youtube = of("youtube").slice(0, 50);
    if (youtube.length) songs.push(...(await fromYouTube(admin, youtube)));
    // YouTube details may only be kept for 30 days, so each save also renews a batch of older ones (1 unit of quota).
    if (youtubeKey()) {
      const old = await admin.from("songs").select("id").eq("provider", "youtube").lt("updated_at", new Date(Date.now() - 29 * 86400000).toISOString()).limit(50);
      if (old.data?.length) songs.push(...(await fromYouTube(admin, old.data.map((r) => r.id as string)).catch(() => [])));
    }
    const unique = [...new Map(songs.map((s) => [s.id, s])).values()];
    if (unique.length) {
      // A song points at its artist, so artists go in first. Existing ones are left as they are.
      const artists = unique.flatMap((s) => (s.artist_id ? [{ id: s.artist_id, provider: s.provider, name: s.artist_name }] : []));
      const saved = artists.length ? await admin.from("artists").upsert(artists, { onConflict: "id", ignoreDuplicates: true }) : { error: null };
      const { error } = saved.error ? saved : await admin.from("songs").upsert(unique.map((s) => ({ ...s, updated_at: new Date().toISOString() })));
      if (error) {
        console.error("catalog-cache:", error.message);
        return Response.json({ error: "Couldn't save the songs." }, { status: 500 });
      }
    }
    const missing = body.data.ids.some((i) => !i.startsWith("youtube:") && !unique.some((s) => s.id === i));
    return missing ? Response.json({ error: "That song isn't available any more." }, { status: 404 }) : Response.json({ saved: unique.length });
  } catch (e) {
    if (e instanceof Failed || e instanceof YouTubeError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
