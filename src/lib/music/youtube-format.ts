import type { Song } from "@/lib/types";

export type YouTubeVideo = {
  id: string;
  snippet?: { title?: string; channelTitle?: string; liveBroadcastContent?: string; thumbnails?: Record<string, { url?: string } | undefined> };
  contentDetails?: { duration?: string };
  status?: { embeddable?: boolean; madeForKids?: boolean; privacyStatus?: string };
};

const ID = /^[A-Za-z0-9_-]{11}$/;
export const videoId = (songId: string) => songId.slice("youtube:".length);
export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** Reads the video id out of a pasted YouTube or YouTube Music link. Anything else is treated as a search. */
export function parseVideoLink(input: string): string | null {
  let u: URL;
  try { u = new URL(/^(https?:)?\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, "").toLowerCase(), path = u.pathname.split("/").filter(Boolean);
  const id = host === "youtu.be" ? path[0] : host === "youtube.com" ? (u.searchParams.get("v") ?? (["shorts", "embed", "live"].includes(path[0]) ? path[1] : null)) : null;
  return id && ID.test(id) ? id : null;
}

/** "PT1H2M3S" to milliseconds. */
export function isoDurationMs(value: string | undefined) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value ?? "");
  return m ? ((Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)) * 1000) : 0;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const decodeEntities = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
  if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? all;
  const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

/**
 * Videos that can be embedded and aren't live. "Made for Kids" videos are left out altogether: YouTube requires tracking
 * to be off for them, and VYBEE records what people play.
 */
export const playableVideo = (v: YouTubeVideo) =>
  ID.test(v.id) && v.status?.embeddable !== false && v.status?.madeForKids !== true && v.status?.privacyStatus !== "private"
  && (v.snippet?.liveBroadcastContent ?? "none") === "none" && isoDurationMs(v.contentDetails?.duration) > 0;

export function youtubeSong(v: YouTubeVideo): Song {
  const t = v.snippet?.thumbnails;
  return {
    id: `youtube:${v.id}`, provider: "youtube", title: decodeEntities(v.snippet?.title ?? "Untitled video"),
    artist_name: decodeEntities(v.snippet?.channelTitle ?? "YouTube").replace(/ - Topic$/, ""), artist_id: null, album_name: null, album_id: null,
    artwork_url: (t?.medium ?? t?.high ?? t?.default)?.url ?? null, duration_ms: isoDurationMs(v.contentDetails?.duration),
    genres: [], year: null, url: watchUrl(v.id),
  };
}
export const youtubeSongs = (rows: YouTubeVideo[] | undefined) => (rows ?? []).filter(playableVideo).map(youtubeSong);

/** YouTube allows its data to be kept for 30 days, then it has to be fetched again. */
export const isStale = (s: { provider: string; updated_at?: string }, now = Date.now()) =>
  s.provider === "youtube" && !!s.updated_at && now - Date.parse(s.updated_at) > 29 * 86400000;
