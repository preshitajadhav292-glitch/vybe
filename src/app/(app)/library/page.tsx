"use client";
import { useQuery } from "@tanstack/react-query";
import { Bookmark, History, ListMusic, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Cover } from "@/components/art";
import { useFifty } from "@/components/fifty";
import { useMe } from "@/components/providers";
import { SongRow, useSaved } from "@/components/songs";
import { Button, Chip, Empty, Field, Input, Loading, Modal, Textarea, Toggle } from "@/components/ui";
import { useAction, useApple, useProfiles, useSongs } from "@/lib/data";
import { db } from "@/lib/db";
import { appleCatalog } from "@/lib/music/apple";
import type { Playlist } from "@/lib/types";
import { ago } from "@/lib/utils";

function PlaylistGrid({ lists }: { lists: Playlist[] }) {
  const owners = useProfiles(lists.map((l) => l.owner_id));
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      {lists.map((p) => <Link key={p.id} href={`/playlist/${p.id}`} className="group min-w-0"><span className="block aspect-square overflow-hidden rounded-3xl"><Cover seed={p.id} hue={p.hue} className="size-full transition group-hover:scale-105" /></span>
        <span className="mt-2 block truncate font-semibold">{p.title}</span><span className="block truncate text-[13px] text-fog">{owners.get(p.owner_id)?.display_name}{!p.is_public && " · Private"}</span></Link>)}
    </div>
  );
}
export default function Library() {
  const me = useMe(), router = useRouter(), apple = useApple();
  const [tab, setTab] = useState<"playlists" | "saved" | "history" | "public" | "apple">("playlists");
  const [creating, setCreating] = useState(false), [title, setTitle] = useState(""), [description, setDescription] = useState(""), [isPublic, setPublic] = useState(true);
  const { saved } = useSaved(), { shown, more } = useFifty(saved);
  const mine = useQuery({ queryKey: ["playlists", "mine", me.id], queryFn: async () => {
    const d = db(), own = await d.list("playlists", { eq: { owner_id: me.id }, order: ["updated_at", "desc"] });
    const shared = await d.list("playlist_collaborators", { eq: { user_id: me.id } });
    return own.concat(await d.list("playlists", { in: { id: shared.map((s) => s.playlist_id) } }));
  } }).data;
  const [q, setQ] = useState("");
  const pub = useQuery({ queryKey: ["playlists", "public", q], enabled: tab === "public", queryFn: () => db().list("playlists", { eq: { is_public: true }, search: { columns: ["title", "description"], text: q }, order: ["updated_at", "desc"], limit: 30 }) }).data;
  const history = useQuery({ queryKey: ["history", "recent", me.id], enabled: tab === "history", queryFn: () => db().list("listening_history", { eq: { user_id: me.id }, order: ["played_at", "desc"], limit: 50 }) }).data;
  const appleLibrary = useQuery({ queryKey: ["apple-library"], enabled: tab === "apple" && !!apple?.authorized, queryFn: () => appleCatalog.library() });
  const songs = useSongs([...shown.map((s) => s.song_id), ...(history?.map((h) => h.song_id) ?? [])]);
  const savedSongs = shown.flatMap((s) => songs.get(s.song_id) ?? []);
  const create = useAction(async () => {
    const d = db();
    await d.insert("playlists", { owner_id: me.id, title: title.trim(), description: description.trim(), is_public: isPublic, hue: Math.floor(Math.random() * 360) });
    const [made] = await d.list("playlists", { eq: { owner_id: me.id }, order: ["created_at", "desc"], limit: 1 });
    setCreating(false); setTitle(""); setDescription(""); router.push(`/playlist/${made.id}`);
  }, [["playlists"]]);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4"><h1 className="text-3xl font-extrabold sm:text-5xl">Your Library</h1><Button onClick={() => setCreating(true)}><Plus className="size-4" />New playlist</Button></div>
      <div className="scrollbar-none mt-5 mb-6 flex gap-2 overflow-x-auto">
        {([["playlists", "Playlists"], ["saved", "Saved songs"], ["history", "Recently played"], ["public", "Discover playlists"], ["apple", "Apple Music"]] as const).map(([id, label]) => <Chip key={id} selected={tab === id} onClick={() => setTab(id)}>{label}</Chip>)}
      </div>
      {tab === "playlists" && (!mine ? <Loading /> : mine.length ? <PlaylistGrid lists={mine} /> : <Empty icon={<ListMusic />} title="No playlists yet" action={<Button onClick={() => setCreating(true)}>Make your first</Button>}>Collect songs, then invite friends to add theirs.</Empty>)}
      {tab === "saved" && (saved.length ? <>{savedSongs.map((s, i) => <SongRow key={s.id} song={s} index={i} queue={savedSongs} />)}{more}</> : <Empty icon={<Bookmark />} title="Nothing saved yet">Use the ⋯ menu on any song to save it.</Empty>)}
      {tab === "history" && (!history ? <Loading /> : history.length ? history.map((h) => { const s = songs.get(h.song_id); return s ? <SongRow key={h.id} song={s} note={ago(h.played_at)} /> : null; }) : <Empty icon={<History />} title="No plays yet">Songs you listen to for more than 15 seconds appear here.</Empty>)}
      {tab === "public" && <><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search public playlists" aria-label="Search public playlists" className="mb-5 max-w-md" />{!pub ? <Loading /> : pub.length ? <PlaylistGrid lists={pub} /> : <Empty title="No playlists match" />}</>}
      {tab === "apple" && (!apple?.authorized ? <Empty title="Apple Music isn't connected" action={<Button onClick={() => router.push("/settings")}>Go to Settings</Button>}>Connect it to see the songs in your own library.</Empty>
        : !appleLibrary.data ? <Loading /> : appleLibrary.data.length ? appleLibrary.data.map((s) => <SongRow key={s.id} song={s} queue={appleLibrary.data} />) : <Empty title="Your Apple Music library looks empty" />)}
      <Modal open={creating} onClose={() => setCreating(false)} title="New playlist">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (title.trim()) create.mutate(undefined); }}>
          <Field label="Name"><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} /></Field>
          <Field label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={2} /></Field>
          <Toggle label="Public" hint="Others can find and play it." checked={isPublic} onChange={setPublic} />
          <Button type="submit" className="w-full" disabled={!title.trim()} loading={create.isPending}>Create</Button>
        </form>
      </Modal>
    </>
  );
}
