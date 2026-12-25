import { genreName } from "@/lib/music/genres";
import type { Taste } from "@/lib/types";
import { ranked } from "./taste";

const ADJECTIVE: Record<string, string> = { Dreamy: "Atmospheric", Energetic: "High-Voltage", Melancholy: "Blue-Hour", Warm: "Golden-Hour", Intense: "Full-Volume", Playful: "Bright-Side" };
const DRAWN_TO: Record<string, string> = {
  Dreamy: "atmospheric production and songs with room to wander", Energetic: "momentum, big drums and anything that lifts a room", Melancholy: "emotionally rich songs that aren't afraid of a minor key",
  Warm: "close harmonies and songs that feel like company", Intense: "tension, grit and songs that commit completely", Playful: "sharp hooks, quick wit and rhythms that grin back",
};
export function when(hours: number[]) {
  const sum = (from: number, to: number) => hours.slice(from, to).reduce((a, b) => a + b, 0);
  const parts: [string, number][] = [["the small hours", sum(0, 5) / 5], ["early mornings", sum(5, 11) / 6], ["afternoons", sum(11, 17) / 6], ["evenings", sum(17, 24) / 7]];
  return parts.sort((a, b) => b[1] - a[1])[0];
}
export const discoveryRole = (t: Taste) => (!t.plays ? "Listener" : t.discovery >= 0.75 ? "Explorer" : t.discovery >= 0.45 ? "Curator" : "Loyalist");

/** Rule-based personality. Used always in demo mode and as the fallback when no AI key is configured. */
export function describe(t: Taste): { headline: string; summary: string } {
  const [g1, g2] = ranked(t.genres).map(([g]) => genreName(g)), [m1, m2] = ranked(t.moods).map(([m]) => m);
  if (!g1 || !m1) return { headline: "The Blank Tape", summary: "Your story hasn't been recorded yet. Play, save and rate a few songs and it will start to take shape." };
  const [part, weight] = when(t.hours), role = discoveryRole(t);
  const trait = { Listener: "Play a few songs and your listening style will show up here.", Explorer: "You rarely stay with one artist for long, and unexpected discoveries are the point.", Curator: "You balance old favourites with a steady trickle of new finds.", Loyalist: "When you love an artist, you go deep and you stay." }[role];
  return {
    headline: `${ADJECTIVE[m1]} ${g1} ${role}`,
    summary: `You're drawn to ${DRAWN_TO[m1]}. ${g1}${g2 ? ` and ${g2}` : ""} sit at the centre of your listening${m2 ? `, with a ${m2.toLowerCase()} streak running underneath` : ""}. ${trait}${weight > 0 ? ` You listen most in ${part}.` : ""}`,
  };
}
