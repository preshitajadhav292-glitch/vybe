import { genre, genreName } from "@/lib/music/genres";
import type { Song, Taste } from "@/lib/types";
import { compatibility } from "./match";
import { ranked } from "./taste";
import { hash } from "@/lib/utils";

export type Pick = { song: Song; reason: string; score: number };
export type Category = { id: string; title: string; blurb: string; picks: Pick[] };
type Person = { id: string; name: string; following: boolean; taste: Taste | null; plays: { song_id: string; played_at: string }[]; saved: string[] };
export type RecInput = {
  catalogue: Song[]; taste: Taste; heard: Map<string, number>; saved: Set<string>; liked: Set<string>; disliked: Set<string>; people: Person[]; now?: number;
};
type Scored = [Song, number, string];

/**
 * A transparent, rule-based recommender. Each category is one function from the same inputs, so a learned ranking model
 * can later replace any of them without touching callers.
 */
export function recommend({ catalogue, taste, heard, saved, liked, disliked, people, now = Date.now() }: RecInput): Category[] {
  const fresh = catalogue.filter((s) => !disliked.has(s.id) && !heard.has(s.id) && !saved.has(s.id));
  const gw = (s: Song) => s.genres.reduce((m, g, i) => Math.max(m, (taste.genres[g] ?? 0) * (i ? 0.7 : 1)), 0);
  const aw = (s: Song) => taste.artists[s.artist_name] ?? 0;
  const jitter = (s: Song) => (hash(s.id + new Date(now).toDateString()) % 100) / 2000; // gentle daily rotation
  const topGenre = (s: Song) => genreName([...s.genres].sort((a, b) => (taste.genres[b] ?? 0) - (taste.genres[a] ?? 0))[0] ?? "");
  const reasonFor = (s: Song) => (aw(s) >= 0.3 ? `Because you play ${s.artist_name}` : gw(s) > 0 ? `Fits your ${topGenre(s)} listening` : "Something different");
  const heardArtists = new Set(catalogue.filter((s) => heard.has(s.id) || saved.has(s.id)).map((s) => s.artist_name));
  const friends = people.filter((p) => p.following);
  const playsBy = (list: Person[], sinceDays: number) => {
    const out = new Map<string, Set<string>>();
    for (const p of list) for (const h of p.plays) if (now - Date.parse(h.played_at) < sinceDays * 86400000) (out.get(h.song_id) ?? out.set(h.song_id, new Set()).get(h.song_id)!).add(p.name);
    return out;
  };
  const circle = playsBy(friends, 14), recent = playsBy(friends, 3);
  const twins = people.flatMap((p) => (p.taste ? [{ p, score: compatibility(taste, p.taste).score }] : [])).sort((a, b) => b.score - a.score).slice(0, 3);
  const twinSongs = new Map<string, { name: string; score: number }>();
  for (const { p, score } of twins) for (const id of p.saved) if (!twinSongs.has(id)) twinSongs.set(id, { name: p.name, score });
  const myTop = new Set(ranked(taste.genres).slice(0, 3).map(([g]) => g)), near = new Set([...myTop].flatMap((g) => genre(g)?.near ?? []));

  const used = new Set<string>();
  const build = (id: string, title: string, blurb: string, rows: Scored[], size = 10): Category => {
    const perArtist = new Map<string, number>(), picks: Pick[] = [];
    for (const [song, score, reason] of rows.filter((r) => !used.has(r[0].id)).sort((a, b) => b[1] - a[1])) {
      const n = perArtist.get(song.artist_name) ?? 0; if (n >= 2) continue;
      perArtist.set(song.artist_name, n + 1); used.add(song.id); picks.push({ song, score, reason });
      if (picks.length === size) break;
    }
    return { id, title, blurb, picks };
  };
  const likedSongs = catalogue.filter((s) => liked.has(s.id));
  const likeBoost = (s: Song) => (likedSongs.some((l) => l.artist_name === s.artist_name || l.genres[0] === s.genres[0]) ? 0.25 : 0);

  return [
    build("made", "Made for you", "Weighted by your favourites, plays, saves and ratings.",
      fresh.filter((s) => gw(s) + aw(s) > 0).map((s) => [s, gw(s) + aw(s) * 0.8 + likeBoost(s) + jitter(s), reasonFor(s)])),
    build("friends", "Your friends are listening to", "Played by people you follow in the last three days.",
      catalogue.filter((s) => recent.has(s.id) && !disliked.has(s.id)).map((s) => [s, recent.get(s.id)!.size + gw(s) * 0.5 + jitter(s), [...recent.get(s.id)!].slice(0, 2).join(" and ")])),
    build("circle", "Trending in your circle", "What the people you follow have played most over two weeks.",
      catalogue.filter((s) => circle.has(s.id) && !disliked.has(s.id)).map((s) => [s, circle.get(s.id)!.size + jitter(s), `${circle.get(s.id)!.size} ${circle.get(s.id)!.size === 1 ? "person" : "people"} you follow`])),
    build("similar", "Similar to your taste", "Saved by the listeners whose taste is closest to yours.",
      fresh.filter((s) => twinSongs.has(s.id)).map((s) => [s, twinSongs.get(s.id)!.score / 100 + gw(s) + jitter(s), `Saved by ${twinSongs.get(s.id)!.name}, ${twinSongs.get(s.id)!.score}% match`])),
    build("gems", "Hidden gems", "Artists you haven't tried, in sounds you already like.",
      fresh.filter((s) => !heardArtists.has(s.artist_name) && gw(s) > 0 && !circle.has(s.id)).map((s) => [s, gw(s) + jitter(s) * 4, `New to you · ${topGenre(s)}`])),
    build("explore", "Explore something new", "A step outside your usual habits.",
      fresh.filter((s) => !s.genres.some((g) => myTop.has(g))).map((s) => [s, (near.has(s.genres[0]) ? 0.6 : 0.2) - (taste.genres[s.genres[0]] ?? 0) * 0.5 + jitter(s) * 6, near.has(s.genres[0]) ? `${genreName(s.genres[0])}, a neighbour of what you play` : `A first taste of ${genreName(s.genres[0])}`])),
    build("missed", "Songs you might have missed", "You saved these or played them once, then drifted.",
      catalogue.filter((s) => !disliked.has(s.id) && ((saved.has(s.id) && !heard.has(s.id)) || heard.get(s.id) === 1)).map((s) => [s, gw(s) + aw(s) + jitter(s), saved.has(s.id) ? "Saved, never played" : "Played once"])),
  ].filter((c) => c.picks.length);
}
/** Artists close to a favourite, by shared genre tags. */
export function similarArtists<T extends { name: string; genres: string[] }>(favourites: string[], artists: T[]) {
  const mine = artists.filter((a) => favourites.includes(a.name));
  return artists.filter((a) => !favourites.includes(a.name)).map((a) => {
    const best = mine.map((m) => ({ m, n: a.genres.filter((g) => m.genres.includes(g)).length })).sort((x, y) => y.n - x.n)[0];
    return { artist: a, like: best?.m.name ?? "", score: best?.n ?? 0 };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 6);
}
