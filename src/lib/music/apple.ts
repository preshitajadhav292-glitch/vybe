"use client";
// Apple Music through the official MusicKit JS v3 SDK, loaded from Apple's CDN (the licence requires that it is not re-hosted).
// Audio flows from Apple straight to the listener's browser. VYBEE never fetches, stores or relays it, and never sees the
// Music User Token on its servers: MusicKit keeps it in this browser.
import type { Song } from "@/lib/types";
import { toAlbum, toArtist, toSongs, type AppleResource } from "./apple-format";
import type { Catalog, Engine, SearchResults } from "./types";

type MusicKitInstance = {
  isAuthorized: boolean; storefrontId: string; volume: number; currentPlaybackTime: number; playbackState: number;
  authorize(): Promise<string>; unauthorize(): Promise<void>;
  setQueue(o: { song: string; startPlaying?: boolean }): Promise<unknown>;
  play(): Promise<void>; pause(): void; stop(): Promise<void>; seekToTime(s: number): Promise<void>;
  addEventListener(e: string, fn: (ev: { state: number }) => void): void; removeEventListener(e: string, fn: (ev: { state: number }) => void): void;
  api: { music<T>(path: string, params?: Record<string, string | number>, options?: object): Promise<{ data: T }> };
};
declare global { interface Window { MusicKit?: { configure(o: object): Promise<MusicKitInstance> | MusicKitInstance; getInstance(): MusicKitInstance } } }

const COMPLETED = 10; // MusicKit.PlaybackStates.completed
export type AppleSetup = { configured: boolean; token?: string; problem?: string };
let setup: Promise<AppleSetup> | null = null, kit: Promise<MusicKitInstance> | null = null;

export const appleSetup = () => (setup ??= fetch("/api/apple/token").then((r) => r.json() as Promise<AppleSetup>)
  .catch((): AppleSetup => ({ configured: false, problem: "Couldn't reach the token service." })));

function loadScript() {
  return new Promise<void>((resolve, reject) => {
    if (window.MusicKit) return resolve();
    const s = document.createElement("script");
    s.src = "https://js-cdn.music.apple.com/musickit/v3/musickit.js"; s.async = true;
    document.addEventListener("musickitloaded", () => resolve(), { once: true });
    s.onerror = () => { s.remove(); reject(new Error("Couldn't load MusicKit from Apple. Check your connection or content blocker.")); };
    document.head.appendChild(s);
  });
}
export function musicKit() {
  return (kit ??= (async () => {
    const { configured, token, problem } = await appleSetup();
    if (!configured || !token) throw new Error(problem ?? "Apple Music isn't set up on this server yet.");
    await loadScript();
    await window.MusicKit!.configure({ developerToken: token, app: { name: "VYBEE", build: "0.1.0" } });
    return window.MusicKit!.getInstance();
  })().catch((e) => { kit = null; throw e; }));
}
export type AppleStatus = { authorized: boolean; storefront: string | null; canPlay: boolean };
export async function appleStatus(): Promise<AppleStatus> {
  const k = await musicKit();
  if (!k.isAuthorized) return { authorized: false, storefront: null, canPlay: false };
  try {
    // An authorised account without a subscription can browse, but full playback isn't available to it.
    const { data } = await k.api.music<{ results?: unknown; data?: unknown[] }>("/v1/me/recent/played/tracks", { limit: 1 });
    return { authorized: true, storefront: k.storefrontId, canPlay: !!data };
  } catch { return { authorized: true, storefront: k.storefrontId, canPlay: false }; }
}
export async function appleConnect() { const k = await musicKit(); await k.authorize(); return appleStatus(); }
export async function appleDisconnect() { const k = await musicKit(); await k.unauthorize(); }

type Page = { data: AppleResource[] };
const get = async <T = Page>(path: string, params?: Record<string, string | number>) => (await (await musicKit()).api.music<T>(path, params)).data;
const store = async () => (await musicKit()).storefrontId || "us";

export const appleCatalog: Catalog & {
  recentlyPlayed(): Promise<Song[]>; library(): Promise<Song[]>; recommendations(): Promise<{ title: string; url: string; artwork: string | null }[]>;
  createLibraryPlaylist(name: string, description: string, songs: Song[]): Promise<void>;
} = {
  async search(term): Promise<SearchResults> {
    const { results } = await get<{ results: Record<string, Page | undefined> }>(`/v1/catalog/${await store()}/search`, { term, types: "songs,artists,albums", limit: 15 });
    return { songs: toSongs(results.songs?.data), artists: (results.artists?.data ?? []).map(toArtist), albums: (results.albums?.data ?? []).map(toAlbum) };
  },
  async artist(id) {
    const a = id.replace("apple:", ""), sf = await store();
    const [me, songs, albums] = await Promise.all([get(`/v1/catalog/${sf}/artists/${a}`), get(`/v1/catalog/${sf}/artists/${a}/view/top-songs`), get(`/v1/catalog/${sf}/artists/${a}/albums`)]);
    return me.data[0] ? { artist: toArtist(me.data[0]), songs: toSongs(songs.data), albums: albums.data.map(toAlbum) } : null;
  },
  async album(id) {
    const { data } = await get<{ data: (AppleResource & { relationships: { tracks: Page } })[] }>(`/v1/catalog/${await store()}/albums/${id.replace("apple:", "")}`);
    return data[0] ? { album: toAlbum(data[0]), songs: toSongs(data[0].relationships.tracks.data) } : null;
  },
  async recentlyPlayed() { return toSongs((await get("/v1/me/recent/played/tracks", { limit: 30 })).data); },
  async library() { return toSongs((await get("/v1/me/library/songs", { limit: 100, include: "catalog" })).data); },
  async recommendations() {
    const { data } = await get<{ data: { relationships?: { contents?: { data: AppleResource[] } } }[] }>("/v1/me/recommendations", { limit: 6 });
    return data.flatMap((d) => d.relationships?.contents?.data ?? []).filter((r) => r.attributes?.url).slice(0, 12)
      .map((r) => ({ title: r.attributes!.name, url: r.attributes!.url!, artwork: toAlbum(r).artwork_url }));
  },
  async createLibraryPlaylist(name, description, songs) {
    const k = await musicKit();
    if (!k.isAuthorized) await k.authorize();
    await k.api.music("/v1/me/library/playlists", {}, { fetchOptions: { method: "POST", body: JSON.stringify({
      attributes: { name, description }, relationships: { tracks: { data: songs.map((s) => ({ id: s.id.replace("apple:", ""), type: "songs" })) } } }) } });
  },
};

export function createAppleEngine(): Engine {
  let k: MusicKitInstance | null = null, startMs = 0, onState: ((e: { state: number }) => void) | null = null, volume = 0.8, started = false;
  const off = () => { if (k && onState) k.removeEventListener("playbackStateDidChange", onState); onState = null; };
  return {
    async load(song, start, onEnded) {
      k = await musicKit(); off(); startMs = start; started = false;
      if (!k.isAuthorized) await k.authorize();
      await k.setQueue({ song: song.id.replace("apple:", "") });
      k.volume = volume;
      onState = ({ state }) => state === COMPLETED && onEnded();
      k.addEventListener("playbackStateDidChange", onState);
    },
    async play() { if (!k) return; await k.play(); if (!started) { started = true; if (startMs > 1000) await k.seekToTime(startMs / 1000); } },
    pause() { k?.pause(); },
    async seek(ms) { if (k) await k.seekToTime(ms / 1000); },
    position: () => (started ? (k?.currentPlaybackTime ?? 0) * 1000 : startMs),
    setVolume(v) { volume = v; if (k) k.volume = v; },
    stop() { off(); void k?.stop(); },
    level: () => null,
  };
}
