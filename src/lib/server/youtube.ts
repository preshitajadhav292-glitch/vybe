import "server-only";
import { youtubeSongs, type YouTubeVideo } from "@/lib/music/youtube-format";
import type { Song } from "@/lib/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limited } from "./guard";
import { adminSupabase } from "./supabase";

/** Calls to the YouTube Data API. The key stays on the server. */
export const youtubeKey = () => process.env.YOUTUBE_API_KEY || null;
const API = "https://www.googleapis.com/youtube/v3";

export class YouTubeError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function call<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = youtubeKey();
  if (!key) throw new YouTubeError("YouTube isn't set up on this server. Add YOUTUBE_API_KEY.", 503);
  const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, { headers: { "x-goog-api-key": key }, cache: "no-store" }).catch(() => null);
  if (!res) throw new YouTubeError("Couldn't reach YouTube. Try again.", 502);
  if (res.ok) return (await res.json()) as T;
  const reason = String(((await res.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null)?.error?.errors?.[0]?.reason ?? "");
  if (/quota|rateLimit/i.test(reason) || res.status === 429) throw new YouTubeError("Today's YouTube searches are used up. Paste a YouTube link instead, or search Audius.", 429);
  throw new YouTubeError("YouTube didn't accept the request. Check that the key is right and the YouTube Data API v3 is switched on.", 502);
}

export async function videos(ids: string[]): Promise<Song[]> {
  if (!ids.length) return [];
  const data = await call<{ items?: YouTubeVideo[] }>("videos", { part: "snippet,contentDetails,status", id: ids.slice(0, 50).join(",") });
  return youtubeSongs(data.items);
}

async function askYouTube(q: string): Promise<Song[]> {
  const found = await call<{ items?: { id?: { videoId?: string } }[] }>("search", {
    part: "id", type: "video", videoEmbeddable: "true", videoSyndicated: "true", videoCategoryId: "10" /* Music */, maxResults: "12", safeSearch: "moderate", q,
  });
  const ids = (found.items ?? []).flatMap((i) => i.id?.videoId ?? []);
  // Search results don't carry length or embed status, so look those up (1 unit of the separate 10,000).
  const byId = new Map((await videos(ids)).map((s) => [s.id, s]));
  return ids.flatMap((id) => byId.get(`youtube:${id}`) ?? []);
}

/*
 * The whole app shares about 100 searches a day, so the same question is only ever asked once at a time, and its answer
 * is kept: in the database when there is one, otherwise (demo mode) in this server's memory.
 */
const LIMIT = "You've searched YouTube a lot. Paste a link, search Audius, or try again later.";
const TTL = 6 * 3600_000, WAIT = 12_000;
const remembered = new Map<string, { at: number; songs: Song[] }>(), asking = new Map<string, Promise<Song[]>>();

export function search(q: string, userId: string): Promise<Song[]> {
  const term = q.toLowerCase().replace(/\s+/g, " ").trim();
  const already = asking.get(term);
  if (already) return already;
  const sb = adminSupabase(), answer = (sb ? viaDatabase(sb, term, userId) : viaMemory(term, userId)).finally(() => asking.delete(term));
  asking.set(term, answer);
  return answer;
}

/** One person can't take the whole day's searches. */
const tooFast = (userId: string) => { if (limited(`youtube-search:${userId}`, 5, 60_000)) throw new YouTubeError(LIMIT, 429); };

async function viaMemory(term: string, userId: string) {
  const hit = remembered.get(term);
  if (hit && Date.now() - hit.at < TTL) return hit.songs;
  tooFast(userId);
  // Without accounts a person is only known by their address, which can be faked, so everyone together has a limit too.
  if (limited(`youtube-search-day:${userId}`, 25, 86_400_000) || limited("youtube-search-day", 90, 86_400_000)) throw new YouTubeError(LIMIT, 429);
  const songs = await askYouTube(term);
  if (remembered.size > 500) remembered.clear();
  remembered.set(term, { at: Date.now(), songs });
  return songs;
}

async function viaDatabase(sb: SupabaseClient, term: string, userId: string): Promise<Song[]> {
  for (const until = Date.now() + WAIT; Date.now() < until; await new Promise((r) => setTimeout(r, 250))) {
    const { data, error } = await sb.rpc("youtube_search_begin", { p_user: userId, p_q: term });
    if (error) throw new YouTubeError("Couldn't search YouTube right now. Try again.", 503);
    const { state, songs } = data as { state: "hit" | "search" | "wait" | "limit"; songs?: Song[] | null };
    if (state === "hit") return songs!;
    if (state === "wait") continue; // another server is asking the same thing
    if (state === "limit") { if (songs) return songs; throw new YouTubeError(LIMIT, 429); }
    const finish = (p_songs: Song[] | null) => sb.rpc("youtube_search_end", { p_q: term, p_songs });
    try {
      tooFast(userId);
      const fresh = await askYouTube(term);
      await finish(fresh);
      return fresh;
    } catch (e) {
      await finish(null);
      if (songs) return songs; // a week-old answer beats none
      throw e;
    }
  }
  throw new YouTubeError("YouTube is taking too long. Try again.", 504);
}
