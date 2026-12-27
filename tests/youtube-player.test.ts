// Drives the YouTube engine against a stand-in player that, like YouTube's, has no commands until it is ready.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createYouTubeEngine, setYouTubeHost } from "@/lib/music/youtube";
import type { Song } from "@/lib/types";

const song = (id: string) => ({ id: `youtube:${id}`, provider: "youtube", title: id, duration_ms: 60_000 }) as Song;
type Options = { videoId: string; events: Record<string, (e?: { data: number }) => void> };
let made: { videoId: string; options: Options; played: string[] }[];

beforeEach(() => {
  made = [];
  const Player = function (this: Record<string, unknown>, _el: unknown, options: Options) {
    const p = { videoId: options.videoId, options, played: [] as string[] }; made.push(p);
    setTimeout(() => {
      Object.assign(this, { cueVideoById: (o: { videoId: string }) => { p.videoId = o.videoId; }, playVideo: () => { p.played.push(p.videoId); }, pauseVideo() {}, stopVideo() {}, setVolume() {}, seekTo() {}, getCurrentTime: () => 0, getPlayerState: () => 5, destroy() {} });
      options.events.onReady();
    }, 30);
  };
  vi.stubGlobal("window", Object.assign(globalThis, { YT: { Player } }));
  vi.stubGlobal("location", { origin: "http://localhost" });
  vi.stubGlobal("document", { createElement: () => ({}) });
  setYouTubeHost({ isConnected: true, replaceChildren() {} } as unknown as HTMLElement);
});
afterEach(() => { vi.unstubAllGlobals(); setYouTubeHost(null); });

describe("YouTube player", () => {
  it("plays the latest choice when two videos are picked before the player is ready", async () => {
    const engine = createYouTubeEngine();
    const first = engine.load(song("first"), 0, () => {});
    await new Promise((r) => setTimeout(r, 5));
    const second = engine.load(song("second"), 0, () => {});
    await Promise.all([first, second]); await engine.play();
    expect(made).toHaveLength(1);
    expect(made[0].played).toEqual(["second"]);
  });

  it("doesn't start a second player when play is pressed before the first is ready", async () => {
    const engine = createYouTubeEngine();
    await Promise.all([engine.load(song("only"), 0, () => {}), engine.play()]);
    expect(made).toHaveLength(1); expect(made[0].played).toEqual(["only"]);
  });

  it("stays quiet when pause is pressed while it's getting ready", async () => {
    const engine = createYouTubeEngine(), loading = engine.load(song("only"), 0, () => {}), playing = engine.play();
    engine.pause(); await Promise.all([loading, playing]);
    expect(made[0].played).toEqual([]);
  });

  it("says when a video can never play, and forgets it for the next one", async () => {
    const engine = createYouTubeEngine();
    await engine.load(song("blocked"), 0, () => {}); await engine.play();
    made[0].options.events.onError({ data: 150 });
    expect(engine.fault!()).toMatch(/outside YouTube/); expect(engine.unplayable!()).toBe(true);
    await engine.load(song("fine"), 0, () => {});
    expect(engine.fault!()).toBeNull(); expect(engine.unplayable!()).toBe(false);
  });
});
