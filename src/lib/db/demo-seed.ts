import { demoSongs, demoAlbums, demoArtists } from "@/lib/music/catalog";
import { hash, rng } from "@/lib/utils";
import { buildTaste } from "@/lib/intel/taste";
import { describe } from "@/lib/intel/dna";
import type { Message, Post, Tables } from "@/lib/types";

export type Store = { [K in keyof Tables]: Tables[K][] } & { room_bans_demo?: string[]; invite_tries_demo?: { user_id: string; code: string; at: number }[] };
export const uid = (s: string) => { const h = (n: number) => hash(s + n).toString(16).padStart(8, "0"); const a = h(1) + h(2) + h(3) + h(4); return `${a.slice(0, 8)}-${a.slice(8, 12)}-4${a.slice(13, 16)}-a${a.slice(17, 20)}-${a.slice(20, 32)}`; };

const PEOPLE: [username: string, name: string, hue: number, bio: string, location: string, genres: string[], artists: string[], hour: number][] = [
  ["alexplays", "Alex Rivera", 265, "Collector of songs that sound like the last scene of a film.", "Lisbon", ["dream-pop", "indie", "soul"], ["Velvet Static", "Paper Lanterns", "Mira Solène"], 22],
  ["priya.wav", "Priya Nair", 318, "Night bus DJ. I will send you a playlist whether you asked or not.", "Mumbai", ["rnb", "soul", "electronic"], ["Saffron Kaur", "Mira Solène", "Rue Moreau"], 23],
  ["theokeys", "Theo Lindqvist", 220, "Upright piano, downright opinions.", "Malmö", ["jazz", "lofi", "classical"], ["Tomo Ishida Trio", "Ines Vaz", "Beats by Benji"], 8],
  ["zuri", "Zuri Okafor", 142, "If it doesn't move your shoulders, skip it.", "Lagos", ["afrobeats", "house", "funk"], ["Ayo Bright", "Kofi Lane", "DJ Marigold"], 19],
  ["noahnoise", "Noah Becker", 350, "Front row, earplugs in.", "Leipzig", ["rock", "alternative", "indie"], ["Iron Orchard", "Kestrel Avenue", "Oslo Weather"], 17],
  ["hana_t", "Hana Takeda", 210, "Making tea to ambient records since 2016.", "Kyoto", ["ambient", "classical", "dream-pop"], ["Halcyon Drift", "Juno Vale", "Ines Vaz"], 6],
  ["marcus_w", "Marcus Webb", 40, "Crates full of brass and basslines.", "Detroit", ["funk", "soul", "hiphop"], ["Sundial Club", "Cassius Reed", "Mira Solène"], 20],
  ["elif", "Elif Demir", 190, "Synths, maps, long walks.", "Istanbul", ["electronic", "dream-pop", "house"], ["Lune Atlas", "Marble Arch", "Velvet Static"], 1],
  ["samwrites", "Sam O'Connell", 96, "Lyric-sheet reader. Folk apologist.", "Galway", ["folk", "indie", "soul"], ["The Slow Parade", "Noor & the Tides", "Wren Holloway"], 9],
];
const songsOf = (artist: string) => demoSongs.filter((s) => s.artist_name === artist);
const find = (title: string) => demoSongs.find((s) => s.title === title)!;

export function seedStore(now = Date.now()): Store {
  const at = (minsAgo: number) => new Date(now - minsAgo * 60000).toISOString();
  const s = Object.fromEntries((["profiles", "profile_details", "user_preferences", "connected_music_accounts", "follows", "blocks", "listening_history", "now_playing", "saved_songs", "recommendations",
    "music_personality", "listening_rooms", "room_invites", "room_participants", "room_queue", "queue_votes", "conversations", "conversation_members", "messages", "message_reactions", "playlists",
    "playlist_collaborators", "playlist_songs", "social_posts", "post_likes", "post_comments", "notifications", "reports"] as const).map((k) => [k, []])) as unknown as Store;
  s.artists = demoArtists; s.albums = demoAlbums; s.songs = demoSongs;

  for (const [username, display_name, hue, bio, location, genres, artists, hour] of PEOPLE) {
    const id = uid(username), r = rng(hash(username));
    const clean = username.replace(/[^a-z0-9_]/g, "_");
    s.profiles.push({ id, username: clean, display_name, avatar_url: null, hue, visibility: "public", show_listening: true, match_opt_in: true, onboarded_at: at(90000), created_at: at(100000) });
    s.profile_details.push({ user_id: id, bio, location });
    s.user_preferences.push({ user_id: id, favourite_genres: genres, favourite_artists: artists, updated_at: at(9000) });
    const pool = [...artists.flatMap(songsOf), ...artists.flatMap(songsOf), ...demoSongs.filter((x) => genres.includes(x.genres[0])), ...demoSongs.filter(() => r() < 0.12)];
    for (let i = 0; i < 90; i++) {
      const song = pool[Math.floor(r() * pool.length)], day = Math.floor(r() * 28) + 1;
      const d = new Date(now - day * 86400000); d.setHours((hour + Math.round((r() - 0.5) * 6) + 24) % 24, Math.floor(r() * 60));
      s.listening_history.push({ id: uid(`${username}h${i}`), user_id: id, song_id: song.id, room_id: null, listened_ms: song.duration_ms, played_at: d.toISOString() });
    }
    artists.flatMap(songsOf).slice(0, 7).forEach((x, i) => s.saved_songs.push({ user_id: id, song_id: x.id, created_at: at(3000 + i * 700) }));
    const taste = buildTaste({ plays: s.listening_history.filter((h) => h.user_id === id), saved: artists.flatMap(songsOf).map((x) => x.id), songs: demoSongs, genres, artists });
    s.music_personality.push({ user_id: id, ...describe(taste), source: "rules", taste, computed_at: at(600) });
  }
  const ID = Object.fromEntries(PEOPLE.map(([u]) => [u, uid(u)]));
  PEOPLE.forEach(([a], i) => PEOPLE.forEach(([b], j) => { if (i !== j && hash(a + b) % 3) s.follows.push({ follower_id: ID[a], following_id: ID[b], status: "accepted", created_at: at(20000 + i * j) }); }));
  ([["alexplays", "Neon Lullaby"], ["zuri", "Palmwine Sky"], ["theokeys", "Steam"], ["elif", "Glass Orbit"]] as const).forEach(([u, t], i) => s.now_playing.push({ user_id: ID[u], song_id: find(t).id, room_id: null, updated_at: at(i) }));

  const room = (key: string, host: string, title: string, description: string, hue: number, mode: "open" | "suggest", people: string[], titles: string[], minutes: number, chat: [string, string][]) => {
    const id = uid("room" + key), queue = titles.map(find);
    s.listening_rooms.push({ id, host_id: ID[host], title, description, is_private: false, queue_mode: mode, hue, current_item_id: uid(id + 0), current_song_id: queue[0].id, is_playing: true,
      started_at: new Date(now - minutes * 60000).toISOString(), paused_ms: 0, member_count: people.length + 1, live_epoch: 0, last_active_at: at(0), ended_at: null, created_at: at(180) });
    s.room_invites.push({ room_id: id, code: hash(id).toString(36).toUpperCase().slice(0, 7), created_at: at(180), expires_at: at(-7 * 1440) });
    [host, ...people].forEach((p, i) => s.room_participants.push({ room_id: id, user_id: ID[p], role: i === 0 ? "host" : i === 1 ? "moderator" : "listener", muted: false, joined_at: at(170 - i * 9), last_seen_at: at(0) }));
    queue.forEach((q, i) => s.room_queue.push({ id: uid(id + i), room_id: id, song_id: q.id, added_by: ID[[host, ...people][i % (people.length + 1)]], status: i ? "queued" : "playing", position: i, vote_count: i ? (7 - i) % 4 : 0, unplayable_for: [], created_at: at(100 - i) }));
    chat.forEach(([p, body], i) => s.messages.push(msg({ id: uid(id + "m" + i), room_id: id, author_id: ID[p], body, created_at: at((chat.length - i) * 2.4) })));
  };
  room("late", "alexplays", "Late night, lights low", "Dream pop and quiet soul for people who should be asleep.", 275, "open", ["priya.wav", "elif", "hana_t"],
    ["Neon Lullaby", "Amber Hours", "Pillow Fort Cathedral", "Night Bus to Bandra", "Satellite Heart", "Everything Is North"], 0.4,
    [["priya.wav", "okay who put this on, I'm obsessed"], ["alexplays", "guilty. wait for the second half"], ["elif", "the synth that comes in here feels like a city from above"], ["hana_t", "Headphones on. Tea made."], ["priya.wav", "Night Bus to Bandra is next, no arguments"]]);
  room("sunday", "zuri", "Sunday sweat", "House, funk and Afrobeats. Cameras off, shoulders up.", 150, "open", ["marcus_w", "elif", "noahnoise"],
    ["Palmwine Sky", "Basement Sun", "Shake the Table", "Rooftop Highlife", "Warehouse Heart"], 0.8, [["marcus_w", "that bassline should be illegal"], ["zuri", "told you. top of the queue forever"]]);
  room("kissa", "theokeys", "The listening bar", "One record at a time. Suggest a song and Theo will pick.", 220, "suggest", ["hana_t", "samwrites"],
    ["Kissa", "Steam", "Hallway, 4 a.m.", "Rain Check"], 0.2, [["theokeys", "Welcome in. No talking during the piano solos (you may type)."]]);

  const list = (key: string, owner: string, title: string, description: string, hue: number, titles: string[], collaborators: string[] = []) => {
    const id = uid("pl" + key);
    s.playlists.push({ id, owner_id: ID[owner], title, description, is_public: true, hue, created_at: at(9000), updated_at: at(hash(key) % 4000) });
    titles.forEach((t, i) => s.playlist_songs.push({ id: uid(id + i), playlist_id: id, song_id: find(t).id, added_by: ID[[owner, ...collaborators][i % (collaborators.length + 1)]], position: i, created_at: at(8000 - i) }));
    collaborators.forEach((c) => s.playlist_collaborators.push({ playlist_id: id, user_id: ID[c], created_at: at(8500) }));
    return id;
  };
  const credits = list("credits", "alexplays", "Roll the credits", "For the walk home after a good film.", 275, ["Satellite Heart", "Umbrella Season", "Low Tide", "Porchlight", "Stay for the Rain"], ["samwrites"]);
  list("rain", "priya.wav", "Monsoon commute", "Window seat, wet sleeves.", 200, ["Wet Pavement", "Night Bus to Bandra", "Hold the Thunder", "Amber Hours", "Read Receipts"]);
  list("kitchen", "marcus_w", "Sunday kitchen", "Something is in the oven.", 36, ["Butter & Brass", "Golden Rule", "Block Hymn", "Strut Season", "Old Friends' House"], ["zuri"]);
  list("tea", "hana_t", "Tea at six", "Music that leaves space.", 205, ["Low Tide", "Dust in the Piano", "REM", "Saltglass", "Kissa"]);

  const post = (key: string, who: string, kind: Post["kind"], mins: number, body: string, extra: Partial<Post> = {}, likes: string[] = [], comments: [string, string][] = []) => {
    const id = uid("post" + key);
    s.social_posts.push({ id, author_id: ID[who], kind, body, song_id: null, playlist_id: null, room_id: null, payload: {}, like_count: likes.length, comment_count: comments.length, created_at: at(mins), ...extra });
    likes.forEach((l, i) => s.post_likes.push({ post_id: id, user_id: ID[l], emoji: ["♥", "🔥", "♥", "🥹"][i % 4], created_at: at(mins - 1) }));
    comments.forEach(([p, b], i) => s.post_comments.push({ id: uid(id + "c" + i), post_id: id, author_id: ID[p], body: b, created_at: at(mins - 2 - i) }));
  };
  post("1", "priya.wav", "discovery", 18, "Found this at 1am and have now listened to it eleven times. Send help, or send more like it.", { song_id: find("Everything Is North").id }, ["alexplays", "elif", "hana_t"], [["elif", "Lune Atlas supremacy. Try Glass Orbit next."]]);
  post("2", "theokeys", "listening", 47, "First coffee, first record.", { song_id: find("Platform Nine Blues").id }, ["hana_t", "marcus_w"]);
  post("3", "elif", "dna", 95, "This is uncomfortably accurate.", { payload: (() => { const p = s.music_personality.find((x) => x.user_id === ID.elif)!; return { headline: p.headline, summary: p.summary }; })() }, ["alexplays", "zuri", "noahnoise", "priya.wav"], [["alexplays", "you've been read"]]);
  post("4", "alexplays", "playlist", 180, "Five songs for the walk home. Sam added one and it's the best one.", { playlist_id: credits }, ["samwrites", "priya.wav"]);
  post("5", "noahnoise", "recommendation", 320, "If you only play one loud thing this week, make it this.", { song_id: find("Burn the Map").id }, ["marcus_w"]);
  post("6", "zuri", "milestone", 600, "500 songs shared with friends in listening rooms. My neighbours would like a word.", { payload: { stat: "500", label: "songs heard together" } }, ["marcus_w", "alexplays", "elif", "theokeys"]);
  post("7", "samwrites", "favourite", 1500, "Every line in this one could be a postcard.", { song_id: find("Mother's Radio").id }, ["hana_t"]);
  return s;
}
export const msg = (m: Partial<Message> & { author_id: string }): Message => ({ id: crypto.randomUUID(), room_id: null, conversation_id: null, body: "", song_id: null, deleted_at: null, created_at: new Date().toISOString(), ...m });
export const SAMPLE_IDS = new Set(PEOPLE.map(([u]) => uid(u)));
