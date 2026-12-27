import { GENRES, MOODS, genre } from "@/lib/music/genres";
import type { HistoryRow, Song, Taste } from "@/lib/types";

type Input = { plays: Pick<HistoryRow, "song_id" | "played_at" | "listened_ms">[]; saved: string[]; liked?: string[]; disliked?: string[]; songs: Song[]; genres: string[]; artists: string[] };
const normalise = (m: Map<string, number>, keep: number) => {
  const top = [...m].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, keep), max = top[0]?.[1] ?? 1;
  return Object.fromEntries(top.map(([k, v]) => [k, Math.round((v / max) * 1000) / 1000]));
};

/**
 * Turns metadata into a taste summary. Inputs are what people chose, played, saved and rated. No audio or lyrics are analysed:
 * moods come from a genre-to-mood table, which is a rough prior and is described that way in the UI.
 */
export function buildTaste({ songs, genres, artists, ...from }: Input): Taste {
  // YouTube's rules don't allow building a profile of someone from its data, so those songs never count.
  const counts = (id: string) => !id.startsWith("youtube:");
  const plays = from.plays.filter((p) => counts(p.song_id)), saved = from.saved.filter(counts), liked = from.liked?.filter(counts) ?? [], disliked = from.disliked?.filter(counts) ?? [];
  const byId = new Map(songs.map((s) => [s.id, s]));
  const g = new Map<string, number>(), a = new Map<string, number>(), hours = Array<number>(24).fill(0);
  const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  const song = (id: string, w: number) => {
    const s = byId.get(id); if (!s) return;
    add(a, s.artist_name, w); s.genres.forEach((x, i) => add(g, x, i ? w * 0.5 : w));
  };
  const newest = plays.reduce((m, p) => Math.max(m, Date.parse(p.played_at)), 0);
  const heard = new Map<string, number>();
  for (const p of plays) {
    const ageDays = (newest - Date.parse(p.played_at)) / 86400000, s = byId.get(p.song_id);
    const complete = s ? Math.min(1, p.listened_ms / s.duration_ms) : 0;
    song(p.song_id, (0.25 + 0.75 * complete) * Math.pow(0.5, ageDays / 30)); // a play loses half its weight every 30 days
    hours[new Date(p.played_at).getHours()]++;
    if (s) heard.set(s.artist_name, (heard.get(s.artist_name) ?? 0) + 1);
  }
  saved.forEach((id) => song(id, 2)); liked.forEach((id) => song(id, 1.5)); disliked.forEach((id) => song(id, -1.5));
  const scale = Math.max(4, plays.length * 0.12); // stated favourites matter most when there is little history
  genres.forEach((x) => add(g, x, scale)); artists.forEach((x) => add(a, x, scale * 0.6));
  const moods = new Map<string, number>();
  for (const [id, w] of g) if (w > 0) for (const [m, v] of Object.entries(genre(id)?.moods ?? {})) add(moods, m, w * v);
  const total = [...moods.values()].reduce((x, y) => x + y, 0) || 1, peak = Math.max(1, ...hours);
  return {
    genres: normalise(g, GENRES.length), artists: normalise(a, 40),
    moods: Object.fromEntries(MOODS.map((m) => [m, Math.round(((moods.get(m) ?? 0) / total) * 100) / 100])),
    hours: hours.map((h) => Math.round((h / peak) * 100) / 100),
    discovery: plays.length ? Math.round((heard.size / Math.min(plays.length, 24)) * 100) / 100 : 0, plays: plays.length,
  };
}
export const ranked = (r: Record<string, number>) => Object.entries(r).sort((a, b) => b[1] - a[1]);
