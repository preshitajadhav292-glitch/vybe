import type { Artist, Song } from "@/lib/types";
import { normaliseGenres } from "./genres";

/** Public REST API. Reads work with an app name; a free key (api.audius.co/plans) raises the limits you're counted against. */
export const AUDIUS_API = "https://api.audius.co/v1";
type Images = { "150x150"?: string; "480x480"?: string; "1000x1000"?: string } | null | undefined;
export type AudiusUser = { id: string; name: string; handle: string; profile_picture?: Images };
export type AudiusTrack = {
  id: string; title: string; duration: number; genre?: string | null; artwork?: Images; user: AudiusUser; permalink?: string | null; release_date?: string | null;
  is_streamable?: boolean; is_available?: boolean; is_delete?: boolean; is_unlisted?: boolean; is_stream_gated?: boolean; access?: { stream?: boolean } | null;
};

export function audiusUrl(path: string, params: Record<string, string | string[] | number | undefined> = {}) {
  const q = new URLSearchParams({ app_name: "VYBEE" });
  const key = process.env.NEXT_PUBLIC_AUDIUS_API_KEY;
  if (key) q.set("api_key", key);
  for (const [k, v] of Object.entries(params)) for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined && x !== "") q.append(k, String(x));
  return `${AUDIUS_API}${path}?${q}`;
}
export const audiusStreamUrl = (songId: string) => audiusUrl(`/tracks/${encodeURIComponent(songId.slice("audius:".length))}/stream`);

/** Only tracks anyone may stream in full. Gated, unlisted and removed tracks are left out. */
export const playable = (t: AudiusTrack) =>
  !!t?.id && !!t.user && t.duration > 0 && !t.is_delete && !t.is_unlisted && !t.is_stream_gated && t.is_available !== false && t.is_streamable !== false && t.access?.stream !== false;

const web = (permalink?: string | null) => (permalink ? new URL(permalink, "https://audius.co").toString() : null);
export function audiusSong(t: AudiusTrack): Song {
  const year = t.release_date ? new Date(t.release_date).getFullYear() : NaN;
  return {
    id: `audius:${t.id}`, provider: "audius", title: t.title, artist_name: t.user.name, artist_id: `audius:${t.user.id}`, album_name: null, album_id: null,
    artwork_url: t.artwork?.["480x480"] ?? t.artwork?.["150x150"] ?? null, duration_ms: Math.round(t.duration * 1000),
    genres: normaliseGenres(t.genre ? [t.genre] : []), year: Number.isFinite(year) ? year : null, url: web(t.permalink),
  };
}
export const audiusSongs = (rows: AudiusTrack[] | undefined) => (rows ?? []).filter(playable).map(audiusSong);
export const audiusArtist = (u: AudiusUser): Artist => ({ id: `audius:${u.id}`, provider: "audius", name: u.name, genres: [], artwork_url: u.profile_picture?.["480x480"] ?? u.profile_picture?.["150x150"] ?? null });
