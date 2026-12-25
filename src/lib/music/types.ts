import type { Album, Artist, Song } from "@/lib/types";

export type SearchResults = { songs: Song[]; artists: Artist[]; albums: Album[] };
/** A playback engine for one provider's songs. Positions are milliseconds. */
export interface Engine {
  load(song: Song, startMs: number, onEnded: () => void): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(ms: number): Promise<void>;
  position(): number;
  setVolume(v: number): void;
  stop(): void;
  /** 0..1 loudness for visualisers, or null when the provider gives no access to the signal (Apple Music). */
  level(): number | null;
}
export interface Catalog {
  search(term: string): Promise<SearchResults>;
  artist(id: string): Promise<{ artist: Artist; songs: Song[]; albums: Album[] } | null>;
  album(id: string): Promise<{ album: Album; songs: Song[] } | null>;
}
