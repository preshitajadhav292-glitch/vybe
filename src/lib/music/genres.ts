/** Genre knowledge used for theming, onboarding, recommendations and the demo synthesiser. */
export type Mood = "Dreamy" | "Energetic" | "Melancholy" | "Warm" | "Intense" | "Playful";
export const MOODS: Mood[] = ["Dreamy", "Energetic", "Melancholy", "Warm", "Intense", "Playful"];
export type Genre = { id: string; name: string; hue: number; moods: Partial<Record<Mood, number>>; near: string[]; bpm: number; feel: "four" | "swing" | "break" | "halftime" | "none" };

export const GENRES: Genre[] = [
  { id: "indie", name: "Indie", hue: 24, moods: { Dreamy: 0.4, Melancholy: 0.35, Warm: 0.25 }, near: ["alternative", "folk", "dream-pop"], bpm: 112, feel: "four" },
  { id: "alternative", name: "Alternative", hue: 350, moods: { Intense: 0.45, Melancholy: 0.35, Energetic: 0.2 }, near: ["indie", "rock", "dream-pop"], bpm: 124, feel: "four" },
  { id: "soul", name: "Soul", hue: 32, moods: { Warm: 0.6, Melancholy: 0.2, Dreamy: 0.2 }, near: ["rnb", "jazz", "funk"], bpm: 84, feel: "swing" },
  { id: "rnb", name: "R&B", hue: 318, moods: { Warm: 0.45, Dreamy: 0.35, Melancholy: 0.2 }, near: ["soul", "hiphop", "pop"], bpm: 78, feel: "halftime" },
  { id: "hiphop", name: "Hip-Hop", hue: 48, moods: { Energetic: 0.45, Intense: 0.35, Playful: 0.2 }, near: ["rnb", "lofi", "afrobeats"], bpm: 90, feel: "halftime" },
  { id: "electronic", name: "Electronic", hue: 190, moods: { Energetic: 0.55, Dreamy: 0.25, Intense: 0.2 }, near: ["house", "ambient", "dream-pop"], bpm: 128, feel: "four" },
  { id: "house", name: "House", hue: 168, moods: { Energetic: 0.6, Playful: 0.3, Warm: 0.1 }, near: ["electronic", "funk", "afrobeats"], bpm: 122, feel: "four" },
  { id: "ambient", name: "Ambient", hue: 210, moods: { Dreamy: 0.7, Melancholy: 0.2, Warm: 0.1 }, near: ["electronic", "classical", "lofi"], bpm: 66, feel: "none" },
  { id: "lofi", name: "Lo-fi", hue: 270, moods: { Dreamy: 0.45, Warm: 0.4, Melancholy: 0.15 }, near: ["jazz", "hiphop", "ambient"], bpm: 76, feel: "swing" },
  { id: "jazz", name: "Jazz", hue: 220, moods: { Warm: 0.5, Playful: 0.3, Dreamy: 0.2 }, near: ["soul", "lofi", "funk"], bpm: 104, feel: "swing" },
  { id: "pop", name: "Pop", hue: 332, moods: { Playful: 0.5, Energetic: 0.4, Warm: 0.1 }, near: ["rnb", "dream-pop", "house"], bpm: 116, feel: "four" },
  { id: "dream-pop", name: "Dream Pop", hue: 285, moods: { Dreamy: 0.65, Melancholy: 0.25, Warm: 0.1 }, near: ["indie", "ambient", "alternative"], bpm: 98, feel: "four" },
  { id: "folk", name: "Folk", hue: 96, moods: { Warm: 0.45, Melancholy: 0.4, Dreamy: 0.15 }, near: ["indie", "classical", "soul"], bpm: 88, feel: "none" },
  { id: "rock", name: "Rock", hue: 6, moods: { Intense: 0.55, Energetic: 0.4, Melancholy: 0.05 }, near: ["alternative", "funk", "indie"], bpm: 138, feel: "break" },
  { id: "funk", name: "Funk", hue: 40, moods: { Playful: 0.55, Energetic: 0.35, Warm: 0.1 }, near: ["soul", "house", "jazz"], bpm: 108, feel: "break" },
  { id: "afrobeats", name: "Afrobeats", hue: 142, moods: { Energetic: 0.45, Playful: 0.35, Warm: 0.2 }, near: ["house", "hiphop", "rnb"], bpm: 104, feel: "break" },
  { id: "classical", name: "Neoclassical", hue: 240, moods: { Melancholy: 0.45, Dreamy: 0.4, Intense: 0.15 }, near: ["ambient", "folk", "jazz"], bpm: 72, feel: "none" },
];
const byId = new Map(GENRES.map((g) => [g.id, g]));
export const genre = (id: string) => byId.get(id);
export const genreName = (id: string) => byId.get(id)?.name ?? id;

const APPLE: [RegExp, string][] = [
  [/hip-?hop|rap/i, "hiphop"], [/r&b|rnb/i, "rnb"], [/soul/i, "soul"], [/dream pop|shoegaze/i, "dream-pop"], [/indie/i, "indie"], [/altern|grunge|emo/i, "alternative"],
  [/house/i, "house"], [/lo-?fi/i, "lofi"], [/ambient|new age/i, "ambient"], [/electro|dance|techno|trance|dubstep/i, "electronic"], [/jazz|blues/i, "jazz"],
  [/afro/i, "afrobeats"], [/funk|disco/i, "funk"], [/folk|singer|country|americana/i, "folk"], [/rock|metal|punk/i, "rock"], [/classical|orchestra|soundtrack/i, "classical"],
  [/pop|bollywood|latin|k-?pop/i, "pop"],
];
/** Maps free-text provider genres ("Hip-Hop/Rap") onto VYBEE's genre ids. */
export function normaliseGenres(names: string[]): string[] {
  const out = new Set<string>();
  for (const n of names) for (const [re, id] of APPLE) if (re.test(n)) { out.add(id); break; }
  return [...out];
}
