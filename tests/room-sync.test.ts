// A listener who takes a moment to load must still end up at the same point of the song as the room.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Room, Song } from "@/lib/types";

const sound = vi.hoisted(() => ({ at: 0, since: 0, slow: 0 }));
vi.mock("@/lib/music/synth", () => ({ createSynth: () => ({
  async load(_s: Song, at: number) { await new Promise((r) => setTimeout(r, sound.slow)); sound.at = at; }, async play() { sound.since = Date.now(); }, pause() {}, stop() {}, setVolume() {}, level: () => null,
  async seek(ms: number) { sound.at = ms; sound.since = Date.now(); }, position: () => sound.at + Date.now() - sound.since,
}) }));
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("window", globalThis); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("catches up after a slow start", async () => {
  const { usePlayer, roomPosition } = await import("@/lib/player");
  const song = { id: "demo:x", provider: "demo", duration_ms: 200_000 } as Song, room = { is_playing: true, started_at: new Date(Date.now() - 30_000).toISOString(), paused_ms: 0 } as Room;
  sound.slow = 1200; // under the old 1.5 second allowance, so it used to stay behind
  const tuning = usePlayer.getState().tuneIn({ id: "r", title: "R", room, song });
  await vi.advanceTimersByTimeAsync(1200); await tuning;
  await vi.advanceTimersByTimeAsync(2000);
  expect(Math.abs(sound.at + Date.now() - sound.since - roomPosition(room))).toBeLessThan(500);
});
