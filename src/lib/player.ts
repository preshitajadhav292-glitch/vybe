"use client";
import { create } from "zustand";
import type { Room, Song } from "@/lib/types";
import type { Engine } from "@/lib/music/types";
import { createSynth } from "@/lib/music/synth";
import { createAppleEngine } from "@/lib/music/apple";
import { createAudiusEngine } from "@/lib/music/audius-engine";
import { createYouTubeEngine } from "@/lib/music/youtube";
import { clamp, errorText } from "@/lib/utils";

/**
 * Listen-along policy. Demo, Audius and YouTube songs follow the room's clock: each listener's own browser plays from its
 * own source and seeks to the room's position, and neither Audius nor YouTube's developer policies forbid that (neither
 * grants it in so many words). Apple Music does not follow the clock: Apple's licence forbids synchronising MusicKit
 * Content with other content and requires user-initiated playback, so for Apple songs each person presses play.
 */
export const canSync = (s: Song | null) => !!s && s.provider !== "apple";
export const roomPosition = (r: Pick<Room, "is_playing" | "started_at" | "paused_ms">, now = Date.now()) =>
  r.is_playing && r.started_at ? Math.max(0, now - Date.parse(r.started_at)) : r.paused_ms;

/** How far from the room a listener may be before the song jumps to the right spot. */
const SYNC_MS = 500;
type Listening = { userId: string; song: Song; listenedMs: number; roomId: string | null };
export type RoomLink = { id: string; title: string; room: Room; song: Song | null };
type State = {
  song: Song | null; queue: Song[]; index: number; playing: boolean; loading: boolean; volume: number; muted: boolean; error: string | null;
  /** The song that turned out to be removed or blocked, if the current one was. */ unplayable: string | null;
  position: number; room: RoomLink | null; queueOpen: boolean;
  play(song: Song, queue?: Song[]): Promise<void>;
  toggle(): Promise<void>; next(): Promise<void>; previous(): Promise<void>; seek(ms: number): Promise<void>;
  setVolume(v: number): void; toggleMute(): void; enqueue(song: Song): void; removeFromQueue(i: number): void; dismiss(): void;
  tuneIn(link: RoomLink): Promise<void>; followRoom(link: RoomLink): Promise<void>; leaveRoom(): void; reset(): void; setQueueOpen(o: boolean): void;
};

export const playerHooks: { started?: (song: Song, roomId: string | null) => void; finished?: (l: Omit<Listening, "userId">) => void } = {};
const engines: Partial<Record<Song["provider"], Engine>> = {};
const FACTORY: Record<Song["provider"], () => Engine> = { demo: createSynth, apple: createAppleEngine, audius: createAudiusEngine, youtube: createYouTubeEngine };
const engineFor = (p: Song["provider"]) => (engines[p] ??= FACTORY[p]());
let active: Engine | null = null, current: Song | null = null, listened = 0, lastPos = 0, ticker = 0, generation = 0, playedRoom: string | null = null;
// YouTube may only play while it's on screen, so it waits out a hidden tab and carries on afterwards.
let resumeWhenSeen: string | null = null;
const offScreen = (song: Song) => {
  if (song.provider !== "youtube" || typeof document === "undefined" || !document.hidden) return false;
  resumeWhenSeen = song.id; return true;
};

export const usePlayer = create<State>()((set, get) => {
  const report = () => {
    if (current && listened > 15000) playerHooks.finished?.({ song: current, listenedMs: Math.round(Math.min(listened, current.duration_ms)), roomId: playedRoom });
    listened = 0;
  };
  const tick = () => {
    if (!active || get().loading) return;
    const fault = active.fault?.() ?? null;
    if (fault && fault !== get().error) set({ error: fault, playing: false });
    if (current && active.unplayable?.() && get().unplayable !== current.id) {
      set({ unplayable: current.id });
      // On your own, move on once the message has been up long enough to read. In a room, the room decides.
      const gen = generation;
      setTimeout(() => { const { room, index, queue } = get(); if (gen === generation && !room && index + 1 < queue.length) void get().next(); }, 4000);
    }
    const on = active.playing?.() ?? null;
    if (on && current && offScreen(current)) { active.pause(); set({ playing: false }); return; }
    if (on !== null && on !== get().playing) set(on ? { playing: true, error: null } : { playing: false });
    if (!get().playing) return;
    const p = active.position(); if (p > lastPos && p - lastPos < 2000) listened += p - lastPos;
    lastPos = p; set({ position: p });
  };
  async function start(song: Song, at: number) {
    const gen = ++generation; report();
    const engine = engineFor(song.provider);
    if (active && active !== engine) active.stop();
    active = engine; current = song; lastPos = at; playedRoom = get().room?.id ?? null;
    window.clearInterval(ticker); ticker = window.setInterval(tick, 250);
    set({ song, position: at, loading: true, error: null, unplayable: null, playing: false });
    try {
      engine.setVolume(get().muted ? 0 : get().volume);
      await engine.load(song, at, () => { if (gen !== generation) return; report(); set({ playing: false, position: song.duration_ms }); if (!get().room) void get().next(); });
      if (gen !== generation) return;
      if (offScreen(song)) { engine.pause(); set({ loading: false }); return; }
      await engine.play();
      if (gen !== generation) return;
      set({ playing: true, loading: false }); playerHooks.started?.(song, playedRoom);
      // Loading took a moment, so the room has moved on. Catch up once the sound is really running.
      setTimeout(() => { const { room, playing } = get(); if (gen === generation && room?.room.is_playing && playing) void get().followRoom(room); }, 1500);
    } catch (e) { if (gen === generation) set({ loading: false, playing: false, error: errorText(e) }); }
  }
  return {
    song: null, queue: [], index: 0, playing: false, loading: false, volume: 0.8, muted: false, error: null, unplayable: null, position: 0, room: null, queueOpen: false,
    async play(song, queue) {
      const q = queue?.length ? queue : [song];
      set({ room: null, queue: q, index: Math.max(0, q.findIndex((s) => s.id === song.id)) });
      await start(song, 0);
    },
    async toggle() {
      const { playing, song, room, position } = get(); if (!song) return;
      if (playing) { active?.pause(); set({ playing: false }); return; }
      if (room && canSync(song)) return get().followRoom(room); // rejoin the room's clock rather than resuming a stale spot
      if (current?.id !== song.id || position >= song.duration_ms) return start(song, 0);
      if (offScreen(song)) return;
      try { await active!.play(); set({ playing: true, error: null }); } catch (e) { set({ error: errorText(e) }); }
    },
    async next() {
      const { queue, index, room } = get(); if (room) return;
      if (index + 1 >= queue.length) { active?.pause(); set({ playing: false }); return; }
      set({ index: index + 1 }); await start(queue[index + 1], 0);
    },
    async previous() {
      const { queue, index, position, room } = get(); if (room) return;
      if (position > 3000 || index === 0) return get().seek(0);
      set({ index: index - 1 }); await start(queue[index - 1], 0);
    },
    async seek(ms) { const s = get().song; if (!s || !active) return; const p = clamp(ms, 0, s.duration_ms); lastPos = p; set({ position: p }); await active.seek(p); },
    setVolume(v) { set({ volume: v, muted: v === 0 }); active?.setVolume(v); },
    toggleMute() { const muted = !get().muted; set({ muted }); active?.setVolume(muted ? 0 : get().volume); },
    enqueue(song) {
      const { queue, song: cur } = get();
      if (!cur) { set({ queue: [song], index: 0, song }); return; }
      if (!queue.some((s) => s.id === song.id)) set({ queue: [...queue, song] });
    },
    removeFromQueue(i) { const { queue, index } = get(); if (i === index) return; set({ queue: queue.filter((_, j) => j !== i), index: i < index ? index - 1 : index }); },
    /** Called from a tap, which is what lets the browser start audio. */
    async tuneIn(link) {
      if (!link.song) return;
      set({ room: link, queue: [link.song], index: 0 });
      await start(link.song, canSync(link.song) ? roomPosition(link.room) : 0);
    },
    /** Applies a change in room state to someone who has already tuned in. */
    async followRoom(link) {
      const { song, playing, room: was } = get(); if (was?.id !== link.id) return;
      set({ room: link });
      const next = link.song;
      if (!next) { active?.pause(); set({ playing: false, song: null, position: 0 }); current = null; return; }
      if (!canSync(next)) {
        // Apple Music: announce the new song and wait for the listener to press play.
        if (song?.id !== next.id) { active?.pause(); current = null; set({ song: next, queue: [next], playing: false, position: 0 }); }
        return;
      }
      const target = roomPosition(link.room);
      if (current?.id !== next.id) { set({ queue: [next] }); return start(next, target); }
      if (!link.room.is_playing) { active?.pause(); set({ playing: false, position: target }); await active?.seek(target); return; }
      if (Math.abs((active?.position() ?? 0) - target) > SYNC_MS) await get().seek(target);
      if (!playing && !offScreen(next)) { try { await active!.play(); set({ playing: true }); } catch (e) { set({ error: errorText(e) }); } }
    },
    leaveRoom() { if (!get().room) return; report(); active?.stop(); current = null; set({ room: null, song: null, queue: [], playing: false, position: 0 }); },
    dismiss() { if (get().room) return get().leaveRoom(); report(); get().reset(); },
    reset() { generation++; resumeWhenSeen = null; active?.stop(); active = null; current = null; listened = 0; window.clearInterval(ticker); set({ song: null, queue: [], index: 0, playing: false, room: null, position: 0, error: null, queueOpen: false }); },
    setQueueOpen: (queueOpen) => set({ queueOpen }),
  };
});
export const currentLevel = () => active?.level() ?? null;

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    const { song, playing, toggle } = usePlayer.getState();
    if (document.hidden) {
      if (playing && song && offScreen(song)) { active?.pause(); usePlayer.setState({ playing: false }); }
    } else {
      const again = resumeWhenSeen === song?.id && !playing;
      resumeWhenSeen = null;
      if (again) void toggle();
    }
  });
}
