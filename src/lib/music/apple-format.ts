// Shared by the browser and the server: maps Apple Music API resources onto VYBEE rows.
import type { Album, Artist, Song } from "@/lib/types";
import { normaliseGenres } from "./genres";

export type AppleResource = {
  id: string; type: string;
  attributes?: { name: string; artistName?: string; albumName?: string; durationInMillis?: number; genreNames?: string[]; releaseDate?: string; url?: string;
    artwork?: { url: string }; playParams?: { catalogId?: string; id: string } };
  relationships?: { artists?: { data: { id: string }[] }; albums?: { data: { id: string }[] }; catalog?: { data: AppleResource[] } };
};
const art = (r: AppleResource) => r.attributes?.artwork?.url.replace("{w}", "600").replace("{h}", "600").replace("{f}", "jpg").replace("{c}", "bb") ?? null;
const year = (d?: string) => (d ? Number(d.slice(0, 4)) : null);

export function toSong(r: AppleResource): Song | null {
  // Library songs carry their catalogue twin in relationships; uploads without one can't be shared, so they're skipped.
  const c = r.type === "library-songs" ? r.relationships?.catalog?.data[0] : r;
  const a = c?.attributes; if (!c || !a?.durationInMillis || c.type !== "songs") return null;
  return { id: `apple:${c.id}`, provider: "apple", title: a.name, artist_name: a.artistName ?? "Unknown artist", artist_id: null, album_name: a.albumName ?? null, album_id: null,
    artwork_url: art(c), duration_ms: a.durationInMillis, genres: normaliseGenres(a.genreNames ?? []), year: year(a.releaseDate), url: a.url ?? null };
}
export const toSongs = (rs: AppleResource[] = []) => rs.map(toSong).filter((s): s is Song => !!s);
export const toArtist = (r: AppleResource): Artist => ({ id: `apple:${r.id}`, provider: "apple", name: r.attributes!.name, genres: normaliseGenres(r.attributes!.genreNames ?? []), artwork_url: art(r) });
export const toAlbum = (r: AppleResource): Album => ({ id: `apple:${r.id}`, provider: "apple", title: r.attributes!.name, artist_id: null, artist_name: r.attributes!.artistName ?? "", year: year(r.attributes!.releaseDate), artwork_url: art(r) });
