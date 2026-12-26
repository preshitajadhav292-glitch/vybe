"use client";
import type { Song } from "@/lib/types";
import { audiusStreamUrl } from "./audius-format";
import type { Engine } from "./types";

/** Plays an Audius stream in the browser's own audio element. The audio comes straight from Audius, never through VYBEE. */
export function createAudiusEngine(): Engine {
  const audio = new Audio();
  audio.preload = "auto";
  let failed: string | null = null;
  return {
    async load(song: Song, startMs: number, onEnded: () => void) {
      failed = null;
      audio.onended = onEnded;
      audio.onerror = () => { failed = "Audius couldn't play this track. Try another one."; };
      audio.src = audiusStreamUrl(song.id);
      // Not awaited, so play() still follows straight on from the tap that asked for it.
      if (startMs > 0) audio.addEventListener("loadedmetadata", () => { audio.currentTime = startMs / 1000; }, { once: true });
      audio.load();
    },
    async play() {
      try { await audio.play(); } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        if (name === "AbortError") return; // another song was chosen before this one started
        throw new Error(name === "NotAllowedError" ? "Your browser blocked autoplay. Press play again." : "Audius couldn't play this track. Try another one.");
      }
    },
    pause: () => audio.pause(),
    async seek(ms) { audio.currentTime = ms / 1000; },
    position: () => audio.currentTime * 1000,
    setVolume: (v) => { audio.volume = v; },
    stop() { audio.onended = audio.onerror = null; audio.pause(); audio.removeAttribute("src"); audio.load(); },
    level: () => null,
    fault: () => failed,
  };
}
