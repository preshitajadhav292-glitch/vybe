import type { HistoryRow, Song } from "@/lib/types";

const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
export function stats(plays: Pick<HistoryRow, "song_id" | "played_at" | "listened_ms">[], songs: Song[], now = new Date()) {
  const byId = new Map(songs.map((s) => [s.id, s]));
  const days = new Set(plays.map((p) => day(new Date(p.played_at))));
  // A streak survives until a whole day passes without music.
  let streak = 0; const d = new Date(now); if (!days.has(day(d))) d.setDate(d.getDate() - 1);
  while (days.has(day(d))) { streak++; d.setDate(d.getDate() - 1); }
  const week = plays.filter((p) => now.getTime() - Date.parse(p.played_at) < 7 * 86400000);
  return {
    plays: plays.length, hours: Math.round((plays.reduce((a, p) => a + p.listened_ms, 0) / 3600000) * 10) / 10,
    artists: new Set(plays.map((p) => byId.get(p.song_id)?.artist_name).filter(Boolean)).size,
    genres: new Set(plays.flatMap((p) => byId.get(p.song_id)?.genres ?? [])).size,
    streak, week: week.length, night: plays.filter((p) => new Date(p.played_at).getHours() < 5).length,
  };
}
export function badges(s: ReturnType<typeof stats>, social: { playlists: number; followers: number }) {
  return [
    { icon: "🎧", name: "First spin", how: "Play your first song", on: s.plays >= 1 },
    { icon: "🔥", name: "On a roll", how: "Listen three days in a row", on: s.streak >= 3 },
    { icon: "🧭", name: "Explorer", how: "Play 15 different artists", on: s.artists >= 15 },
    { icon: "🌈", name: "Omnivore", how: "Play 10 genres", on: s.genres >= 10 },
    { icon: "🌙", name: "Night owl", how: "10 plays after midnight", on: s.night >= 10 },
    { icon: "📼", name: "Mixmaster", how: "Publish a playlist", on: social.playlists >= 1 },
    { icon: "🤝", name: "Good company", how: "Reach 5 followers", on: social.followers >= 5 },
  ].filter((b) => b.on);
}
