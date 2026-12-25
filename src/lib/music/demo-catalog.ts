import { demoAlbums, demoArtists, demoSongs } from "./catalog";
import { genreName } from "./genres";
import type { Catalog } from "./types";

export const demoCatalog: Catalog = {
  async search(term) {
    const t = term.trim().toLowerCase(); if (!t) return { songs: [], artists: [], albums: [] };
    const hit = (...v: string[]) => v.some((x) => x.toLowerCase().includes(t));
    return {
      songs: demoSongs.filter((s) => hit(s.title, s.artist_name, s.album_name ?? "", ...s.genres.map(genreName))),
      artists: demoArtists.filter((a) => hit(a.name, ...a.genres.map(genreName))),
      albums: demoAlbums.filter((a) => hit(a.title, a.artist_name)),
    };
  },
  async artist(id) {
    const artist = demoArtists.find((a) => a.id === id);
    return artist ? { artist, songs: demoSongs.filter((s) => s.artist_id === id), albums: demoAlbums.filter((a) => a.artist_id === id) } : null;
  },
  async album(id) {
    const album = demoAlbums.find((a) => a.id === id);
    return album ? { album, songs: demoSongs.filter((s) => s.album_id === id) } : null;
  },
};
