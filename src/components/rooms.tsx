"use client";
import { motion } from "framer-motion";
import { Lock, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { db } from "@/lib/db";
import { ensureSongs, useAction, type RoomCard } from "@/lib/data";
import type { Song } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import { Artwork, Avatar, Bars, Cover } from "./art";
import { SongPicker } from "./feed";
import { SampleTag } from "./sample-tag";
import { Button, Field, Input, Modal, Textarea, Toggle } from "./ui";

export function RoomTile({ card, big }: { card: RoomCard; big?: boolean }) {
  const { room, song, people } = card;
  return (
    <motion.div whileHover={{ y: -4 }} className="min-w-0">
      <Link href={`/rooms/${room.id}`} className={cn("group relative flex flex-col justify-end overflow-hidden rounded-[2rem] p-5", big ? "min-h-72" : "min-h-56")}
        style={{ background: `linear-gradient(150deg, hsl(${room.hue} 55% 30%), hsl(${room.hue + 30} 40% 9%))` }}>
        {song && <Artwork song={song} className={cn("absolute -top-6 -right-6 rotate-12 rounded-3xl opacity-80 shadow-2xl transition duration-500 group-hover:rotate-6 group-hover:scale-105", big ? "size-48" : "size-32")} />}
        <div className="relative">
          <p className="flex items-center gap-2 text-xs font-bold" style={{ color: `hsl(${room.hue} 90% 82%)` }}>{room.is_playing ? <><Bars playing />Live now</> : "Waiting for music"}{room.is_private && <Lock className="size-3.5" aria-label="Private" />}</p>
          <h3 className={cn("mt-1 max-w-[85%] font-extrabold break-words", big ? "text-3xl" : "text-xl")}>{room.title}</h3>
          <p className="mt-1 truncate text-sm text-paper/75">{song ? `${song.title} · ${song.artist_name}` : room.description || "Be the first to add a song"}</p>
          <div className="mt-3 flex items-center gap-2">
            <span className="flex -space-x-2">{people.slice(0, 4).map((p) => <Avatar key={p.id} profile={p} size={26} />)}</span>
            <span className="flex items-center gap-1 text-xs text-paper/70"><Users className="size-3.5" />{plural(people.length, "listener")}</span><SampleTag id={room.host_id} />
          </div>
        </div>
      </Link>
    </motion.div>
  );
}

const HUES = [275, 320, 10, 40, 150, 195, 225];
export function CreateRoom({ open, onClose, initialSong }: { open: boolean; onClose: () => void; initialSong?: Song | null }) {
  const router = useRouter();
  const [title, setTitle] = useState(""), [description, setDescription] = useState(""), [isPrivate, setPrivate] = useState(false), [suggest, setSuggest] = useState(false), [hue, setHue] = useState(275), [song, setSong] = useState<Song | null>(initialSong ?? null);
  const create = useAction(async () => {
    if (song) await ensureSongs([song]);
    const id = await db().rpc("create_room", { p_title: title.trim(), p_description: description.trim(), p_private: isPrivate, p_queue_mode: suggest ? "suggest" : "open", p_hue: hue, p_song: song?.id ?? null });
    onClose(); router.push(`/rooms/${id}`);
  }, [["rooms"]]);
  return (
    <Modal open={open} onClose={onClose} title="Start a room" description="Everyone in it sees the same queue and chats together.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (title.trim()) create.mutate(undefined); }}>
        <Field label="Room name"><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} placeholder="Friday wind down" /></Field>
        <Field label="Description" hint="Optional"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} rows={2} /></Field>
        <div><span className="mb-1.5 block text-sm font-semibold">Colour</span><div className="flex gap-2">{HUES.map((h) => <button key={h} type="button" aria-label={`Colour ${h}`} aria-pressed={hue === h} onClick={() => setHue(h)} className={cn("size-8 rounded-full", hue === h && "ring-2 ring-paper ring-offset-2 ring-offset-coal")} style={{ background: `hsl(${h} 70% 55%)` }} />)}</div></div>
        <div>
          <span className="mb-1.5 block text-sm font-semibold">First song</span>
          {song ? <div className="flex items-center gap-3 rounded-2xl bg-slab p-2"><Cover seed={song.album_id ?? song.id} className="size-10 rounded-lg" /><span className="min-w-0 flex-1 truncate text-sm font-semibold">{song.title} · {song.artist_name}</span><Button variant="ghost" size="sm" onClick={() => setSong(null)}>Remove</Button></div> : <SongPicker onPick={setSong} label="Optional: pick a song to open with" />}
        </div>
        <div className="divide-y divide-line">
          <Toggle label="Private room" hint="Only people with your invite link can join." checked={isPrivate} onChange={setPrivate} />
          <Toggle label="Approve suggestions" hint="Listeners suggest songs, and you or a moderator adds them." checked={suggest} onChange={setSuggest} />
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={!title.trim()} loading={create.isPending}>Open the room</Button>
      </form>
    </Modal>
  );
}
