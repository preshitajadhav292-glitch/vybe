"use client";
import { ExternalLink, X } from "lucide-react";
import { setYouTubeHost } from "@/lib/music/youtube";
import { usePlayer } from "@/lib/player";
import { cn, cssHeight } from "@/lib/utils";
import { SourceTag } from "./art";

const dockHeight = cssHeight("--dock-h");

/**
 * Where YouTube's player lives. YouTube requires it to be on screen while it plays, at least 200×200 and with nothing on
 * top, so it floats above the player bar and the rest of the app makes room for it. Don't cover or hide it while playing.
 */
export function YouTubeDock() {
  const song = usePlayer((s) => s.song), dismiss = usePlayer((s) => s.dismiss);
  const video = song?.provider === "youtube" ? song : null;
  return (
    <section ref={dockHeight} aria-label="YouTube player"
      className={cn("pointer-events-auto fixed right-0 bottom-[var(--bar-h,8rem)] z-[55] w-full max-w-[22.5rem] overflow-hidden border border-line bg-coal shadow-2xl sm:rounded-t-2xl lg:right-4 [body:has([data-modal])_&]:bottom-0", !video && "hidden")}>
      {video && (
        <div className="flex items-center gap-2 px-3 py-1.5 text-xs">
          <SourceTag provider="youtube" />
          <span className="min-w-0 flex-1 truncate font-semibold">{video.title}</span>
          <a href={video.url!} target="_blank" rel="noopener" className="flex shrink-0 items-center gap-1 text-fog hover:text-paper">Watch on YouTube<ExternalLink className="size-3" /></a>
          <button aria-label="Close video" onClick={dismiss} className="grid size-6 place-items-center rounded-full text-fog hover:bg-raise hover:text-paper"><X className="size-4" /></button>
        </div>
      )}
      <div ref={setYouTubeHost} className="h-[202px] w-full bg-black" />
    </section>
  );
}
