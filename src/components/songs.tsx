"use client";
import { useQuery } from "@tanstack/react-query";
import { Bookmark, BookmarkCheck, Ellipsis, Info, ListEnd, ListPlus, Pause, Play, Radio, Share2, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { ensureSongs, useAction } from "@/lib/data";
import { usePlayer } from "@/lib/player";
import { genreName } from "@/lib/music/genres";
import type { Song } from "@/lib/types";
import { cn, clock } from "@/lib/utils";
import { Artwork, Bars, SourceTag } from "./art";
import { useMe } from "./providers";
import { ShareDialog } from "./share";
import { Button, IconButton, Menu, Modal, Empty, LinkButton } from "./ui";

export function useSaved() {
  const me = useMe();
  const saved = useQuery({ queryKey: ["saved", me.id], queryFn: () => db().list("saved_songs", { eq: { user_id: me.id }, order: ["created_at", "desc"] }) }).data ?? [];
  const ids = new Set(saved.map((s) => s.song_id));
  const toggle = useAction(async (song: Song) => {
    if (ids.has(song.id)) return db().remove("saved_songs", { user_id: me.id, song_id: song.id });
    await ensureSongs([song]); await db().insert("saved_songs", { user_id: me.id, song_id: song.id });
  }, [["saved", me.id]]);
  return { saved, ids, toggle: toggle.mutate };
}

export function AddToPlaylist({ song, onClose }: { song: Song | null; onClose: () => void }) {
  const me = useMe();
  const { data = [] } = useQuery({ queryKey: ["playlists", "editable", me.id], enabled: !!song, queryFn: async () => {
    const mine = await db().list("playlists", { eq: { owner_id: me.id } });
    const collab = await db().list("playlist_collaborators", { eq: { user_id: me.id } });
    return mine.concat(await db().list("playlists", { in: { id: collab.map((c) => c.playlist_id) } }));
  } });
  const add = useAction(async (playlist: string) => {
    await ensureSongs([song!]); await db().insert("playlist_songs", { playlist_id: playlist, song_id: song!.id, added_by: me.id }); onClose();
  }, [["playlist"], ["playlists"]], "Added to the playlist");
  return (
    <Modal open={!!song} onClose={onClose} title="Add to playlist" description={song ? `${song.title} by ${song.artist_name}` : undefined}>
      {data.length ? <div className="space-y-2">{data.map((p) => <Button key={p.id} variant="soft" className="w-full justify-start" onClick={() => add.mutate(p.id)}>{p.title}</Button>)}</div>
        : <Empty title="No playlists yet" action={<LinkButton href="/library" onClick={onClose}>Create one in your library</LinkButton>} />}
    </Modal>
  );
}

/** Actions available on any song, wherever it appears. */
export function SongMenu({ song, extra = [] }: { song: Song; extra?: { label: string; icon?: React.ReactNode; onSelect: () => void; danger?: boolean }[] }) {
  const { ids, toggle } = useSaved();
  const [adding, setAdding] = useState<Song | null>(null);
  const [sharing, setSharing] = useState(false), [details, setDetails] = useState(false);
  const enqueue = usePlayer((s) => s.enqueue), room = usePlayer((s) => s.room);
  const suggest = useAction(async () => { await ensureSongs([song]); await db().rpc("room_add_song", { p_room: room!.id, p_song: song.id }); }, [["room", room?.id]], "Sent to the room queue");
  return (
    <>
      <Menu trigger={<button aria-label={`More options for ${song.title}`} className="grid size-9 shrink-0 place-items-center rounded-full text-fog hover:bg-raise hover:text-paper"><Ellipsis className="size-5" /></button>}
        items={[
          room && { label: `Add to “${room.title}”`, icon: <Radio />, onSelect: () => suggest.mutate(undefined) },
          !room && { label: "Add to queue", icon: <ListEnd />, onSelect: () => { enqueue(song); toast.success("Added to your queue"); } },
          { label: ids.has(song.id) ? "Remove from saved" : "Save song", icon: ids.has(song.id) ? <BookmarkCheck /> : <Bookmark />, onSelect: () => toggle(song) },
          { label: "Add to playlist", icon: <ListPlus />, onSelect: () => setAdding(song) },
          { label: "Song details", icon: <Info />, onSelect: () => setDetails(true) },
          { label: "Share", icon: <Share2 />, onSelect: () => { void ensureSongs([song]).catch(() => {}); setSharing(true); } },
          ...extra,
        ]} />
      <AddToPlaylist song={adding} onClose={() => setAdding(null)} />
      {sharing && <ShareDialog share={{ kind: "song", song }} onClose={() => setSharing(false)} />}
      <Modal open={details} onClose={() => setDetails(false)} title={song.title}>
        <div className="flex gap-4">
          <Artwork song={song} className="size-28 shrink-0 rounded-2xl" />
          <dl className="min-w-0 space-y-1 text-sm">
            <div><dt className="sr-only">Artist</dt><dd className="font-semibold">{song.artist_id ? <Link className="underline" href={`/artist/${encodeURIComponent(song.artist_id)}`}>{song.artist_name}</Link> : song.artist_name}</dd></div>
            {song.album_name && <div><dt className="text-fog">Album</dt><dd>{song.album_id ? <Link className="underline" href={`/album/${encodeURIComponent(song.album_id)}`}>{song.album_name}</Link> : song.album_name}</dd></div>}
            <div><dt className="text-fog">Length</dt><dd>{clock(song.duration_ms)}{song.year && ` · released ${song.year}`}</dd></div>
            {!!song.genres.length && <div><dt className="text-fog">Genres</dt><dd>{song.genres.map(genreName).join(", ")}</dd></div>}
          </dl>
        </div>
        {song.url && <a className="mt-4 block text-sm text-vio-soft underline" href={song.url} target="_blank" rel="noopener">{song.provider === "youtube" ? "Watch on YouTube" : song.provider === "audius" ? "Open on Audius" : "Open in Apple Music"}</a>}
        {song.provider === "demo" && <p className="mt-4 text-xs text-fog">A fictional demo song. Its audio is generated in your browser.</p>}
      </Modal>
    </>
  );
}

export function SongRow({ song, queue, index, note, trailing, extra }: { song: Song; queue?: Song[]; index?: number; note?: React.ReactNode; trailing?: React.ReactNode; extra?: React.ComponentProps<typeof SongMenu>["extra"] }) {
  const current = usePlayer((s) => s.song?.id === song.id), playing = usePlayer((s) => s.playing && s.song?.id === song.id);
  const play = usePlayer((s) => s.play), toggle = usePlayer((s) => s.toggle);
  return (
    <div className="group flex items-center gap-3 rounded-2xl p-2 transition hover:bg-slab">
      {index !== undefined && <span className="hidden w-5 shrink-0 text-right text-sm text-fog tabular-nums sm:block">{index + 1}</span>}
      <button aria-label={`${playing ? "Pause" : "Play"} ${song.title}`} onClick={() => (current ? toggle() : play(song, queue))}
        // YouTube asks that a thumbnail which starts playback be at least 120×70.
        className={cn("relative shrink-0 overflow-hidden rounded-xl", song.provider === "youtube" ? "h-[4.5rem] w-32" : "size-12")}>
        <Artwork song={song} className="size-full" />
        <span className={cn("absolute inset-0 grid place-items-center bg-black/55 text-white transition", current ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}>
          {playing ? <Bars playing /> : <Play className="size-5 fill-current" />}
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-[15px] font-semibold", current && "text-vio-soft")}>{song.title}</p>
        <p className="truncate text-[13px] text-fog">{(song.provider === "youtube" || song.provider === "audius") && <SourceTag provider={song.provider} className="mr-1.5" />}{song.artist_id ? <Link href={`/artist/${encodeURIComponent(song.artist_id)}`} className="hover:text-paper hover:underline">{song.artist_name}</Link> : song.artist_name}{note && <> · {note}</>}</p>
      </div>
      {trailing}
      <span className="hidden text-[13px] text-fog tabular-nums sm:block">{clock(song.duration_ms)}</span>
      <SongMenu song={song} extra={extra} />
    </div>
  );
}

export function SongTile({ song, queue, caption, footer, className }: { song: Song; queue?: Song[]; caption?: string; footer?: React.ReactNode; className?: string }) {
  const current = usePlayer((s) => s.song?.id === song.id), playing = usePlayer((s) => s.playing && s.song?.id === song.id);
  const play = usePlayer((s) => s.play), toggle = usePlayer((s) => s.toggle);
  return (
    <div className={cn("group min-w-0", className)}>
      <div className="relative aspect-square overflow-hidden rounded-3xl">
        <Artwork song={song} className="size-full transition duration-500 group-hover:scale-105" />
        <button aria-label={`${playing ? "Pause" : "Play"} ${song.title}`} onClick={() => (current ? toggle() : play(song, queue))}
          className={cn("absolute right-3 bottom-3 grid size-11 place-items-center rounded-full bg-paper text-ink shadow-xl transition active:scale-90", !current && "sm:translate-y-2 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:focus-visible:translate-y-0 sm:focus-visible:opacity-100")}>
          {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 translate-x-px fill-current" />}
        </button>
      </div>
      <div className="mt-2.5 flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{song.title}</p>
          <p className="truncate text-[13px] text-fog">{(song.provider === "youtube" || song.provider === "audius") && <SourceTag provider={song.provider} className="mr-1.5" />}{song.artist_name}</p>
          {caption && <p className="mt-1 line-clamp-2 text-xs text-vio-soft">{caption}</p>}
        </div>
        <SongMenu song={song} />
      </div>
      {footer}
    </div>
  );
}
export function Feedback({ value, onChange }: { value: "like" | "dislike" | null; onChange: (v: "like" | "dislike" | null) => void }) {
  return (
    <div className="-ml-2 flex">
      <IconButton label="More like this" active={value === "like"} onClick={() => onChange(value === "like" ? null : "like")}><ThumbsUp className={cn(value === "like" && "fill-current")} /></IconButton>
      <IconButton label="Not for me" active={value === "dislike"} onClick={() => onChange(value === "dislike" ? null : "dislike")}><ThumbsDown className={cn(value === "dislike" && "fill-current")} /></IconButton>
    </div>
  );
}
export const Rail = ({ children }: { children: React.ReactNode }) => (
  <div className="scrollbar-none -mx-4 flex snap-x gap-4 overflow-x-auto scroll-px-4 px-4 pb-2 sm:-mx-8 sm:scroll-px-8 sm:px-8 [&>*]:w-40 [&>*]:shrink-0 [&>*]:snap-start sm:[&>*]:w-48">{children}</div>
);
