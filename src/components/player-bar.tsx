"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ListMusic, Loader2, Pause, Play, Radio, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { canSync, usePlayer } from "@/lib/player";
import { clock, cn } from "@/lib/utils";
import { Artwork, Bars } from "./art";
import { SongMenu } from "./songs";
import { IconButton } from "./ui";
import { Visualizer } from "./visualizer";

export function Progress({ className }: { className?: string }) {
  const song = usePlayer((s) => s.song), position = usePlayer((s) => s.position), seek = usePlayer((s) => s.seek), room = usePlayer((s) => s.room);
  const [drag, setDrag] = useState<number | null>(null);
  const total = song?.duration_ms ?? 1, at = drag ?? Math.min(position, total);
  const commit = () => { if (drag !== null) void seek(drag); setDrag(null); };
  return (
    <div className={cn("flex items-center gap-2 text-[11px] text-fog tabular-nums", className)}>
      <span className="w-9 text-right">{clock(at)}</span>
      <input type="range" aria-label="Seek" className="min-w-0 flex-1" min={0} max={total} step={1000} value={at} disabled={!song || !!room}
        title={room ? "The room sets the position" : undefined} style={{ "--fill": `${(at / total) * 100}%` } as React.CSSProperties}
        onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} />
      <span className="w-9">{song ? clock(total) : "0:00"}</span>
    </div>
  );
}
export function Transport({ big }: { big?: boolean }) {
  const { song, playing, loading, room, toggle, next, previous } = usePlayer();
  return (
    <div className="flex items-center justify-center gap-2">
      <IconButton label="Previous" onClick={() => previous()} disabled={!song || !!room}><SkipBack className="fill-current" /></IconButton>
      <button aria-label={playing ? "Pause" : "Play"} onClick={() => toggle()} disabled={!song}
        className={cn("grid place-items-center rounded-full bg-paper text-ink transition active:scale-90 disabled:opacity-35", big ? "size-16" : "size-10")}>
        {loading ? <Loader2 className="size-5 animate-spin" /> : playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 translate-x-px fill-current" />}
      </button>
      <IconButton label="Next" onClick={() => next()} disabled={!song || !!room}><SkipForward className="fill-current" /></IconButton>
    </div>
  );
}
function Volume() {
  const { volume, muted, setVolume, toggleMute } = usePlayer();
  const v = muted ? 0 : volume;
  return (
    <div className="flex items-center gap-1">
      <IconButton label={muted ? "Unmute" : "Mute"} onClick={toggleMute}>{v ? <Volume2 /> : <VolumeX />}</IconButton>
      <input type="range" aria-label="Volume" className="w-24" min={0} max={1} step={0.02} value={v} style={{ "--fill": `${v * 100}%` } as React.CSSProperties} onChange={(e) => setVolume(Number(e.target.value))} />
    </div>
  );
}
function QueuePanel() {
  const { queue, index, room, play, removeFromQueue, setQueueOpen, playing } = usePlayer();
  return (
    <motion.aside initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} aria-label="Queue"
      className="glass pointer-events-auto fixed right-2 bottom-[calc(var(--bar-h,8rem)+var(--dock-h,0px)+0.5rem)] z-40 max-h-[min(55dvh,calc(100dvh-var(--bar-h,8rem)-var(--dock-h,0px)-4rem))] w-[min(22rem,calc(100vw-1rem))] overflow-y-auto rounded-3xl border border-line p-3 shadow-2xl lg:right-4">
      <div className="flex items-center justify-between px-2 pb-2"><h2 className="font-bold">Queue</h2><IconButton label="Close queue" onClick={() => setQueueOpen(false)}><X /></IconButton></div>
      {room ? <p className="px-2 pb-3 text-sm text-fog">You&apos;re listening with <Link className="text-vio-soft underline" href={`/rooms/${room.id}`}>{room.title}</Link>. The shared queue lives in the room.</p>
        : queue.length === 0 ? <p className="px-2 pb-3 text-sm text-fog">Nothing queued yet.</p>
        : queue.map((s, i) => (
          <div key={s.id} className="group flex items-center gap-3 rounded-xl p-2 hover:bg-raise">
            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => play(s, queue)}>
              {/* YouTube asks that a thumbnail which starts playback be at least 120×70. */}
              <Artwork song={s} className={cn("shrink-0 rounded-lg", s.provider === "youtube" ? "h-[4.5rem] w-32" : "size-10")} />
              <span className="min-w-0"><span className={cn("block truncate text-sm font-semibold", i === index && "text-vio-soft")}>{s.title}</span><span className="block truncate text-xs text-fog">{s.artist_name}</span></span>
            </button>
            {i === index ? <Bars playing={playing} className="mr-3 text-vio-soft" /> : <IconButton label={`Remove ${s.title}`} onClick={() => removeFromQueue(i)}><X /></IconButton>}
          </div>
        ))}
    </motion.aside>
  );
}
export function PlayerBar() {
  const { song, playing, loading, room, error, queueOpen, setQueueOpen, toggle, tuneIn } = usePlayer();
  const [full, setFull] = useState(false);
  const roomChip = room && (
    <Link href={`/rooms/${room.id}`} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-vio/20 px-2.5 py-0.5 text-[11px] font-semibold text-vio-soft">
      <Radio className="size-3 shrink-0" /><span className="truncate">{room.title}</span>
    </Link>
  );
  // In a room with Apple Music, a new song waits for the listener's own tap.
  const waiting = room && song && !canSync(song) && !playing && !loading;
  // For YouTube the video itself is the now-playing view, and nothing may cover it.
  const video = song?.provider === "youtube";
  return (
    <>
      <AnimatePresence>{queueOpen && <QueuePanel />}</AnimatePresence>
      {error && <p role="alert" className="pointer-events-auto mx-auto mb-1 w-fit max-w-[92vw] rounded-full bg-rose px-4 py-1.5 text-center text-sm font-semibold text-ink">{error}</p>}
      {waiting && <button onClick={() => tuneIn(room)} className="pointer-events-auto mx-auto mb-1 block rounded-full bg-paper px-4 py-1.5 text-sm font-semibold text-ink">The room moved on. Tap to play “{song.title}”</button>}
      <div className="glass pointer-events-auto border-t border-line px-3 py-2 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] lg:items-center lg:gap-4 lg:px-5 lg:py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button aria-label="Open now playing" disabled={!song || video} onClick={() => setFull(true)} className="shrink-0">
            {song ? <Artwork song={song} className="size-12 rounded-xl lg:size-14" /> : <span className="grid size-12 place-items-center rounded-xl bg-raise text-fog lg:size-14"><ListMusic className="size-5" /></span>}
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{song?.title ?? "Nothing playing"}</p>
            <p className="truncate text-xs text-fog">{song ? song.artist_name : "Pick a song to start"}{song?.provider === "demo" && " · demo audio"}{song?.provider === "audius" && " · Audius"}{video && " · YouTube"}</p>
            {roomChip}
          </div>
          <div className="lg:hidden">
            <button aria-label={playing ? "Pause" : "Play"} disabled={!song} onClick={() => toggle()} className="grid size-10 place-items-center rounded-full bg-paper text-ink disabled:opacity-35">
              {loading ? <Loader2 className="size-5 animate-spin" /> : playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 translate-x-px fill-current" />}
            </button>
          </div>
        </div>
        <div className="hidden lg:block"><Transport /><Progress /></div>
        <div className="hidden items-center justify-end gap-2 lg:flex">
          <Volume />
          <IconButton label="Queue" active={queueOpen} onClick={() => setQueueOpen(!queueOpen)}><ListMusic /></IconButton>
        </div>
      </div>
      <AnimatePresence>
        {full && song && !video && (
          <motion.div role="dialog" aria-label="Now playing" initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", damping: 32, stiffness: 300 }}
            className="pointer-events-auto fixed inset-0 z-[45] flex flex-col overflow-y-auto bg-ink px-6 pt-4 pb-8">
            <Artwork song={song} className="pointer-events-none absolute inset-0 size-full scale-125 opacity-30 blur-3xl" />
            <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col">
              <div className="flex items-center justify-between">
                <IconButton label="Close now playing" onClick={() => setFull(false)}><ChevronDown /></IconButton>{roomChip}
                <IconButton label="Queue" active={queueOpen} onClick={() => { setFull(false); setQueueOpen(true); }}><ListMusic /></IconButton>
              </div>
              <div className="my-auto py-4">
                <Artwork song={song} className="mx-auto aspect-square w-full max-w-[min(100%,46dvh)] rounded-[2rem] shadow-2xl" />
                <div className="mt-6 flex items-center gap-2"><div className="min-w-0 flex-1"><h2 className="truncate text-2xl font-bold">{song.title}</h2><p className="truncate text-fog">{song.artist_name}</p></div><SongMenu song={song} /></div>
                <Visualizer className="mt-3 h-10 w-full" />
                <Progress className="mt-2" /><div className="mt-3"><Transport big /></div><div className="mt-4 flex justify-center"><Volume /></div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
