import type { Album, Artist, Song } from "@/lib/types";
import { hash } from "@/lib/utils";

/**
 * The VYBEE demo catalogue. Every artist, album and song here is fictional, and the audio is
 * synthesised in the browser by ./synth. It exists so the product can be used and tested
 * before Apple Music credentials are configured.
 */
type Row = [name: string, genres: string[], album: string, year: number, songs: string[]];
const ROWS: Row[] = [
  ["Paper Lanterns", ["indie", "dream-pop"], "Rooms We Left On", 2024, ["Porchlight", "Slow Weather", "Your Side of the Window"]],
  ["Mira Solène", ["soul", "rnb"], "Honey, Unhurried", 2025, ["Amber Hours", "Stay for the Rain", "Golden Rule"]],
  ["Kestrel Avenue", ["alternative", "rock"], "Static Bloom", 2023, ["Teeth of the City", "Half Awake", "Burn the Map"]],
  ["Tomo Ishida Trio", ["jazz", "lofi"], "Last Train, First Coffee", 2022, ["Platform Nine Blues", "Steam", "Kissa"]],
  ["Halcyon Drift", ["ambient", "electronic"], "Tidewater", 2024, ["Low Tide", "Saltglass", "A Quiet Signal"]],
  ["DJ Marigold", ["house", "funk"], "Sunday Service", 2025, ["Sweat Equity", "Basement Sun", "Again Again"]],
  ["Ayo Bright", ["afrobeats", "pop"], "Lagos to Anywhere", 2025, ["Move Small", "Palmwine Sky", "No Wahala Tonight"]],
  ["Noor & the Tides", ["folk", "indie"], "Letters to the Coast", 2021, ["Driftwood", "Mother's Radio", "Salt in the Letters"]],
  ["Velvet Static", ["dream-pop", "alternative"], "Soft Machinery", 2023, ["Neon Lullaby", "Blur Me", "Satellite Heart"]],
  ["Cassius Reed", ["hiphop", "soul"], "Corner Store Gospel", 2024, ["Two Dollar Prophet", "Block Hymn", "Loose Change"]],
  ["Lune Atlas", ["electronic", "dream-pop"], "Night Cartography", 2025, ["Meridian", "Glass Orbit", "Everything Is North"]],
  ["Ines Vaz", ["classical", "ambient"], "Études for Empty Houses", 2020, ["Hallway, 4 a.m.", "Dust in the Piano", "The Long Staircase"]],
  ["Sundial Club", ["funk", "soul"], "Good Trouble", 2022, ["Shake the Table", "Butter & Brass", "Strut Season"]],
  ["Rue Moreau", ["pop", "rnb"], "Crush Depth", 2025, ["Read Receipts", "Cherry Exit", "Pretty Little Problem"]],
  ["Oslo Weather", ["indie", "alternative"], "Eleven Kinds of Grey", 2019, ["Umbrella Season", "Northbound", "Cold Kitchen"]],
  ["Beats by Benji", ["lofi", "hiphop"], "Homework Forever", 2023, ["Rain Check", "Pencil Shavings", "3 a.m. Noodles"]],
  ["Iron Orchard", ["rock", "alternative"], "Harvest Riot", 2024, ["Ladder to the Sun", "Rust Belt Choir", "Loud Enough"]],
  ["Saffron Kaur", ["rnb", "electronic"], "Monsoon Season", 2024, ["Wet Pavement", "Night Bus to Bandra", "Hold the Thunder"]],
  ["The Slow Parade", ["folk", "soul"], "Hearthside", 2020, ["Blanket Weather", "Old Friends' House", "Kindling"]],
  ["Pixel Fiesta", ["electronic", "pop"], "Extra Life", 2023, ["Coin Drop", "Boss Level", "Continue?"]],
  ["Juno Vale", ["dream-pop", "ambient"], "Sleep Architecture", 2025, ["Pillow Fort Cathedral", "REM", "The Moon Is a Lamp"]],
  ["Kofi Lane", ["afrobeats", "jazz"], "Highlife Hotel", 2022, ["Rooftop Highlife", "Accra After Dark", "Brass on the Beach"]],
  ["Marble Arch", ["house", "electronic"], "Peak Time", 2024, ["Lights Up, Doors Open", "Warehouse Heart", "One More, Then Home"]],
  ["Wren Holloway", ["indie", "folk"], "Small Hours", 2025, ["Bicycle in the Hall", "Every Borrowed Book", "Half a Sandwich"]],
];
const slug = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const demoArtists: Artist[] = [];
export const demoAlbums: Album[] = [];
export const demoSongs: Song[] = [];
for (const [name, genres, album, year, songs] of ROWS) {
  const artist_id = `demo:${slug(name)}`, album_id = `demo:${slug(album)}`;
  demoArtists.push({ id: artist_id, provider: "demo", name, genres, artwork_url: null });
  demoAlbums.push({ id: album_id, provider: "demo", title: album, artist_id, artist_name: name, year, artwork_url: null });
  songs.forEach((title, i) => {
    const id = `demo:${slug(name)}-${slug(title)}`;
    // The second track leans into the artist's other genre first, which gives recommendations something to bridge.
    demoSongs.push({ id, provider: "demo", title, artist_name: name, artist_id, album_name: album, album_id, artwork_url: null,
      duration_ms: (95 + (hash(id) % 80)) * 1000, genres: i === 1 ? [genres[1], genres[0]] : genres, year, url: null });
  });
}
export const demoSong = new Map(demoSongs.map((s) => [s.id, s]));
