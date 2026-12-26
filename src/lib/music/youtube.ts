"use client";
import type { Song } from "@/lib/types";
import { videoId } from "./youtube-format";
import type { Engine } from "./types";

async function get(query: string): Promise<Song[]> {
  const res = await fetch(`/api/youtube?${query}`).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { songs?: Song[]; error?: string } | null;
  if (!res?.ok) throw new Error(body?.error ?? "Couldn't reach YouTube. Try again.");
  return body?.songs ?? [];
}
export const youtubeSearch = (q: string) => get(`q=${encodeURIComponent(q)}`);
export const youtubeLookup = (ids: string[]) => get(`id=${ids.map(encodeURIComponent).join(",")}`);
export const youtubeConfigured = () => fetch("/api/youtube").then((r) => r.json() as Promise<{ configured: boolean }>).then((b) => b.configured);

/*
 * Playback goes through YouTube's own embedded player, which has to stay on screen. The app shell provides the box it
 * lives in (components/youtube-dock); this file only drives it.
 */
type Player = {
  cueVideoById(o: { videoId: string; startSeconds?: number }): void; playVideo(): void; pauseVideo(): void; stopVideo(): void;
  seekTo(s: number, ahead: boolean): void; getCurrentTime(): number; getPlayerState(): number; setVolume(v: number): void; destroy(): void;
};
type YT = { Player: new (el: HTMLElement, options: Record<string, unknown>) => Player };
declare global { interface Window { YT?: YT; onYouTubeIframeAPIReady?: () => void } }

let api: Promise<YT> | null = null;
function loadApi() {
  return (api ??= new Promise<YT>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const fail = () => { api = null; reject(new Error("Couldn't load YouTube's player. Check your connection or ad blocker.")); };
    const timer = window.setTimeout(fail, 12_000);
    window.onYouTubeIframeAPIReady = () => { window.clearTimeout(timer); resolve(window.YT!); };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => { window.clearTimeout(timer); script.remove(); fail(); };
    document.head.appendChild(script);
  }));
}

let host: HTMLElement | null = null;
export const setYouTubeHost = (el: HTMLElement | null) => { host = el; };

const ERRORS: Record<number, string> = {
  100: "That video was removed or made private.", 101: "The owner doesn't allow this video to play outside YouTube.", 150: "The owner doesn't allow this video to play outside YouTube.",
};
const PLAYING = 1, PAUSED = 2, BUFFERING = 3, ENDED = 0;

export function createYouTubeEngine(): Engine {
  let player: Player | null = null, ready = false, starting: Promise<void> | null = null, turn = 0, request = 0, blocked = false, frame: HTMLElement | null = null, current: Song | null = null, ended: () => void = () => {}, failed: string | null = null, asked = 0, volume = 100;
  // The box is replaced if the app shell was left and reopened, which takes the old player with it.
  const gone = () => !player || !ready || frame !== host || !frame?.isConnected;

  async function create(song: Song, startSeconds: number) {
    const YT = await loadApi();
    if (!host?.isConnected) throw new Error("Open VYBEE's main screen to play this video.");
    if (ready) player?.destroy();
    ready = false;
    frame = host;
    const mount = document.createElement("div");
    host.replaceChildren(mount);
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("YouTube's player didn't start. Try again.")), 12_000);
      player = new YT.Player(mount, {
        width: "100%", height: "100%", videoId: videoId(song.id),
        playerVars: { playsinline: 1, rel: 0, origin: location.origin, start: Math.floor(startSeconds) },
        events: {
          onReady: () => { window.clearTimeout(timer); ready = true; player!.setVolume(volume); resolve(); },
          onStateChange: (e: { data: number }) => { if (e.data === PLAYING) { failed = null; blocked = false; asked = 0; } if (e.data === ENDED) ended(); },
          onError: (e: { data: number }) => { failed = ERRORS[e.data] ?? "YouTube couldn't play this video."; blocked = e.data in ERRORS; asked = 0; },
          onAutoplayBlocked: () => { asked = 0; failed = "Tap play on the video to start it."; },
        },
      });
    });
  }

  const begin = (song: Song, seconds: number) => (starting = create(song, seconds).finally(() => { starting = null; }));

  return {
    async load(song, startMs, onEnded) {
      const mine = ++turn;
      failed = null; blocked = false; asked = 0; ended = onEnded; current = song;
      // YouTube's player has no commands until it is ready. Wait for it, then use the latest choice.
      if (starting) await starting.catch(() => {});
      if (mine !== turn) return;
      if (gone()) return begin(song, startMs / 1000);
      player!.cueVideoById({ videoId: videoId(song.id), startSeconds: startMs / 1000 });
    },
    async play() {
      const mine = ++request;
      failed = null;
      if (starting) await starting;
      if (current && gone()) await begin(current, 0);
      if (!ready || mine !== request) return; // paused or stopped while it was getting ready
      asked = Date.now(); player!.playVideo();
    },
    pause() { request++; asked = 0; if (ready) player!.pauseVideo(); },
    async seek(ms) {
      // seekTo starts a video that was only cued, so cue it again at the new spot instead.
      if (!ready) return;
      const state = player?.getPlayerState?.();
      if (current && state !== PLAYING && state !== PAUSED && state !== BUFFERING && state !== ENDED) player?.cueVideoById({ videoId: videoId(current.id), startSeconds: ms / 1000 });
      else player?.seekTo(ms / 1000, true);
    },
    position: () => (player?.getCurrentTime?.() ?? 0) * 1000,
    setVolume(v) { volume = Math.round(v * 100); player?.setVolume?.(volume); },
    stop() { request++; asked = 0; player?.stopVideo?.(); },
    level: () => null,
    playing() {
      const state = player?.getPlayerState?.();
      if (state === undefined) return null;
      const on = state === PLAYING || state === BUFFERING;
      return !on && asked && Date.now() - asked < 2000 ? null : on; // give a requested start a moment
    },
    fault: () => failed,
    unplayable: () => blocked,
  };
}
