"use client";
import type { Catalog } from "./types";
import { audiusArtist, audiusSongs, audiusUrl, type AudiusTrack, type AudiusUser } from "./audius-format";

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url).catch(() => null);
  if (!res?.ok) throw new Error(res?.status === 429 ? "Audius is busy. Try again in a moment." : "Couldn't reach Audius. Check your connection.");
  return ((await res.json()) as { data: T }).data;
}

export const audiusCatalog: Catalog = {
  async search(term) {
    const [tracks, users] = await Promise.all([
      get<AudiusTrack[]>(audiusUrl("/tracks/search", { query: term, limit: 20 })),
      get<AudiusUser[]>(audiusUrl("/users/search", { query: term, limit: 8 })).catch(() => []),
    ]);
    return { songs: audiusSongs(tracks), artists: (users ?? []).map(audiusArtist), albums: [] };
  },
  async artist(id) {
    const user = encodeURIComponent(id.slice("audius:".length));
    const found = await get<AudiusUser | AudiusUser[]>(audiusUrl(`/users/${user}`)), u = Array.isArray(found) ? found[0] : found;
    if (!u) return null;
    const songs = audiusSongs(await get<AudiusTrack[]>(audiusUrl(`/users/${user}/tracks`, { limit: 30 })));
    return { artist: audiusArtist(u), songs, albums: [] };
  },
  async album() { return null; },
};

/** This week's most played tracks, optionally within one of Audius's genres. */
export const audiusTrending = async (genre?: string) => audiusSongs(await get<AudiusTrack[]>(audiusUrl("/tracks/trending", { time: "week", genre, limit: 24 })));

/** VYBEE genre ids to the genre names Audius files tracks under. */
export const AUDIUS_GENRE: Record<string, string> = {
  alternative: "Alternative", ambient: "Ambient", classical: "Classical", electronic: "Electronic", folk: "Folk", funk: "Funk", hiphop: "Hip-Hop/Rap",
  house: "House", jazz: "Jazz", lofi: "Lo-Fi", pop: "Pop", rnb: "R&B/Soul", rock: "Rock",
};
