import { genreName } from "@/lib/music/genres";
import type { Taste } from "@/lib/types";
import { ranked } from "./taste";

function cosine(a: Record<string, number>, b: Record<string, number>) {
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of Object.entries(a)) { na += v * v; dot += v * (b[k] ?? 0); }
  for (const v of Object.values(b)) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
export type Match = { score: number; parts: { label: string; value: number }[]; sharedArtists: string[]; sharedGenres: string[] };

/** Compatibility from taste summaries. The weights are shown to people in the UI, so keep the two in step. */
export function compatibility(a: Taste, b: Taste): Match {
  const hours = (t: Taste) => Object.fromEntries(t.hours.map((v, i) => [i, v]));
  const parts = [
    { label: "Artists", weight: 0.35, value: cosine(a.artists, b.artists) },
    { label: "Genres", weight: 0.35, value: cosine(a.genres, b.genres) },
    { label: "Mood", weight: 0.2, value: cosine(a.moods, b.moods) },
    // Hours are only compared once both people have actually played something.
    ...(a.plays && b.plays ? [{ label: "Listening hours", weight: 0.1, value: cosine(hours(a), hours(b)) }] : []),
  ];
  const total = parts.reduce((s, p) => s + p.weight, 0);
  const usable = a.plays + Object.keys(a.genres).length > 0 && b.plays + Object.keys(b.genres).length > 0;
  const top = (r: Record<string, number>) => ranked(r).filter(([, v]) => v >= 0.2).map(([k]) => k);
  return {
    score: usable ? Math.round((parts.reduce((s, p) => s + p.weight * p.value, 0) / total) * 100) : 0,
    parts: parts.map(({ label, value }) => ({ label, value: Math.round(value * 100) })),
    sharedArtists: top(a.artists).filter((x) => (b.artists[x] ?? 0) >= 0.2).slice(0, 5),
    sharedGenres: top(a.genres).filter((x) => (b.genres[x] ?? 0) >= 0.2).slice(0, 4).map(genreName),
  };
}
