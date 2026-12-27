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
  /** 0..1 loudness for visualisers, or null when the provider gives no access to the signal. */
  level(): number | null;
  /** For players with their own controls (YouTube): what the player is really doing, or null while that isn't known yet. */
  playing?(): boolean | null;
  /** A problem the player reported after loading, in words a listener can act on. */
  fault?(): string | null;
  /** True when that problem is the song itself (removed, or not allowed here), so trying again won't help. */
  unplayable?(): boolean;
}
export interface Catalog {
  search(term: string): Promise<SearchResults>;
  artist(id: string): Promise<{ artist: Artist; songs: Song[]; albums: Album[] } | null>;
  album(id: string): Promise<{ album: Album; songs: Song[] } | null>;
}
