import "server-only";
import { youtubeSongs, type YouTubeVideo } from "@/lib/music/youtube-format";
import type { Song } from "@/lib/types";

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

// A small in-memory cache, so repeating a search doesn't spend another of the day's 100.
const TTL = 6 * 3600_000;
const searches = new Map<string, { at: number; songs: Song[] }>();
export const cachedSearch = (q: string) => { const hit = searches.get(q.toLowerCase()); return hit && Date.now() - hit.at < TTL ? hit.songs : null; };

export async function videos(ids: string[]): Promise<Song[]> {
  if (!ids.length) return [];
  const data = await call<{ items?: YouTubeVideo[] }>("videos", { part: "snippet,contentDetails,status", id: ids.slice(0, 50).join(",") });
  return youtubeSongs(data.items);
}

export async function search(q: string): Promise<Song[]> {
  const found = await call<{ items?: { id?: { videoId?: string } }[] }>("search", {
    part: "id", type: "video", videoEmbeddable: "true", videoSyndicated: "true", videoCategoryId: "10" /* Music */, maxResults: "12", safeSearch: "moderate", q,
  });
  const ids = (found.items ?? []).flatMap((i) => i.id?.videoId ?? []);
  // Search results don't carry length or embed status, so look those up (1 unit of the separate 10,000).
  const byId = new Map((await videos(ids)).map((s) => [s.id, s]));
  const songs = ids.flatMap((id) => byId.get(`youtube:${id}`) ?? []);
  if (searches.size > 500) searches.clear();
  searches.set(q.toLowerCase(), { at: Date.now(), songs });
  return songs;
}
