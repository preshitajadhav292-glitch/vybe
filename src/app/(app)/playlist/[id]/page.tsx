"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, LogOut, Megaphone, Play, Plus, Share2, Trash2, UserPlus, X } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar, Cover } from "@/components/art";
import { SongPicker } from "@/components/feed";
import { useFifty } from "@/components/fifty";
import { useMe } from "@/components/providers";
import { ShareDialog } from "@/components/share";
import { SongRow } from "@/components/songs";
import { Button, Empty, IconButton, LinkButton, Loading, Modal, Toggle } from "@/components/ui";
import { byId, ensureSongs, useAction, useApple, useProfiles, useSongs } from "@/lib/data";
import { db } from "@/lib/db";
import { appleCatalog } from "@/lib/music/apple";
import { usePlayer } from "@/lib/player";
import { plural } from "@/lib/utils";

export default function PlaylistPage() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter(), apple = useApple(), play = usePlayer((s) => s.play);
  const [adding, setAdding] = useState(false), [inviting, setInviting] = useState(false), [sharing, setSharing] = useState(false), [deleting, setDeleting] = useState(false);
  const { data } = useQuery({ queryKey: ["playlist", id], refetchInterval: 15_000, queryFn: async () => {
    const d = db();
    const [lists, items, collab] = await Promise.all([d.list("playlists", { eq: { id } }), d.list("playlist_songs", { eq: { playlist_id: id }, order: ["position", "asc"] }), d.list("playlist_collaborators", { eq: { playlist_id: id } })]);
    return { list: lists[0] ?? null, items, collab: collab.map((c) => c.user_id) };
  } });
  const list = data?.list, items = data?.items ?? [], { shown, more } = useFifty(items);
  const songs = useSongs(items.map((i) => i.song_id));
  const people = useProfiles([list?.owner_id, ...(data?.collab ?? []), ...items.map((i) => i.added_by)]);
  const following = useQuery({ queryKey: ["following", me.id], enabled: inviting, queryFn: async () => {
    const f = await db().list("follows", { eq: { follower_id: me.id, status: "accepted" } });
    return [...byId(await db().list("profiles", { in: { id: f.map((x) => x.following_id) } })).values()];
  } }).data;
  const keys = [["playlist", id], ["playlists"]];
  const add = useAction(async (songId: string) => db().insert("playlist_songs", { playlist_id: id, song_id: songId, added_by: me.id }), keys, "Added");
  const remove = useAction((itemId: string) => db().remove("playlist_songs", { id: itemId }), keys);
  const move = useAction(async ({ i, by }: { i: number; by: -1 | 1 }) => {
    const rest = items.filter((_, j) => j !== i), j = i + by;
    const before = rest[j - 1]?.position ?? (rest[0]?.position ?? 1) - 2, after = rest[j]?.position ?? before + 2;
    await db().update("playlist_songs", { id: items[i].id }, { position: (before + after) / 2 });
  }, keys);
  const collaborate = useAction(({ user, on }: { user: string; on: boolean }) => (on ? db().insert("playlist_collaborators", { playlist_id: id, user_id: user }) : db().remove("playlist_collaborators", { playlist_id: id, user_id: user })), keys);
  const setPublic = useAction((v: boolean) => db().update("playlists", { id }, { is_public: v }), keys);
  const destroy = useAction(async () => { await db().remove("playlists", { id }); router.push("/library"); }, [["playlists"]], "Playlist deleted");
  const post = useAction(() => db().insert("social_posts", { author_id: me.id, kind: "playlist", playlist_id: id, body: "" }), [["posts"]], "Shared to your feed");
  const exportToApple = useAction(async () => {
    const tracks = items.flatMap((i) => songs.get(i.song_id) ?? []).filter((s) => s.provider === "apple");
    await appleCatalog.createLibraryPlaylist(list!.title, list!.description, tracks);
  }, [], "Saved to your Apple Music library");

  if (!data) return <Loading rows={6} />;
  if (!list) return <Empty title="Playlist not found" action={<LinkButton href="/library">Your library</LinkButton>}>It may be private or deleted.</Empty>;
  const owner = list.owner_id === me.id, canEdit = owner || data.collab.includes(me.id);
  const queue = items.flatMap((i) => songs.get(i.song_id) ?? []);
  return (
    <>
      <header className="flex flex-col items-center gap-6 sm:flex-row sm:items-end">
        <Cover seed={list.id} hue={list.hue} className="size-52 shrink-0 rounded-3xl shadow-2xl" />
        <div className="min-w-0 text-center sm:text-left">
          <h1 className="text-3xl font-black break-words sm:text-5xl">{list.title}</h1>
          <p className="mt-2 text-fog">{list.description}</p>
          <p className="mt-2 flex items-center justify-center gap-2 text-sm sm:justify-start"><span className="flex -space-x-2">{[list.owner_id, ...data.collab].slice(0, 5).map((u) => <Avatar key={u} profile={people.get(u)} size={24} />)}</span>{people.get(list.owner_id)?.display_name}{data.collab.length > 0 && ` + ${data.collab.length}`} · {plural(items.length, "song")}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
            <Button onClick={() => queue[0] && play(queue[0], queue)} disabled={!queue.length}><Play className="size-4 fill-current" />Play</Button>
            {canEdit && <Button variant="soft" onClick={() => setAdding(true)}><Plus className="size-4" />Add songs</Button>}
            {owner && <Button variant="soft" onClick={() => setInviting(true)}><UserPlus className="size-4" />Collaborators</Button>}
            {list.is_public && <Button variant="soft" onClick={() => setSharing(true)}><Share2 className="size-4" />Share</Button>}
            {list.is_public && <Button variant="ghost" onClick={() => post.mutate(undefined)}><Megaphone className="size-4" />Post to feed</Button>}
            {apple?.authorized && queue.some((s) => s.provider === "apple") && <Button variant="ghost" loading={exportToApple.isPending} onClick={() => exportToApple.mutate(undefined)}>Copy to Apple Music</Button>}
            {!owner && canEdit && <Button variant="ghost" onClick={() => collaborate.mutate({ user: me.id, on: false })}><LogOut className="size-4" />Stop collaborating</Button>}
            {owner && <Button variant="danger" onClick={() => setDeleting(true)}><Trash2 className="size-4" />Delete</Button>}
          </div>
          {owner && <div className="mt-2 max-w-60"><Toggle label="Public" checked={list.is_public} onChange={(v) => setPublic.mutate(v)} /></div>}
        </div>
      </header>
      <div className="mt-8">
        {!items.length ? <Empty title="No songs yet" action={canEdit ? <Button onClick={() => setAdding(true)}>Add the first</Button> : undefined} />
          : shown.map((item, i) => { const s = songs.get(item.song_id); return s ? (
            <SongRow key={item.id} song={s} index={i} queue={queue} note={`added by ${people.get(item.added_by ?? "")?.display_name ?? "someone"}`}
              trailing={canEdit && <span className="flex"><IconButton label="Move up" className="size-8" disabled={i === 0} onClick={() => move.mutate({ i, by: -1 })}><ArrowUp /></IconButton><IconButton label="Move down" className="size-8" disabled={i === items.length - 1} onClick={() => move.mutate({ i, by: 1 })}><ArrowDown /></IconButton></span>}
              extra={canEdit ? [{ label: "Remove from this playlist", icon: <X />, danger: true, onSelect: () => remove.mutate(item.id) }] : []} />) : null; })}
        {more}
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add songs"><SongPicker onPick={(s) => void ensureSongs([s]).then(() => add.mutate(s.id))} /></Modal>
      <Modal open={inviting} onClose={() => setInviting(false)} title="Collaborators" description="They can add, remove and reorder songs.">
        {!following ? <Loading rows={3} /> : !following.length ? <Empty title="Follow people to invite them" /> : following.map((p) => { const on = data.collab.includes(p.id); return (
          <div key={p.id} className="flex items-center gap-3 py-2"><Avatar profile={p} /><span className="flex-1 font-semibold">{p.display_name}</span><Button size="sm" variant={on ? "ghost" : "primary"} onClick={() => collaborate.mutate({ user: p.id, on: !on })}>{on ? "Remove" : "Invite"}</Button></div>); })}
      </Modal>
      <Modal open={deleting} onClose={() => setDeleting(false)} title={`Delete “${list.title}”?`} description="This can't be undone."><div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDeleting(false)}>Cancel</Button><Button variant="danger" loading={destroy.isPending} onClick={() => destroy.mutate(undefined)}>Delete playlist</Button></div></Modal>
      {sharing && <ShareDialog onClose={() => setSharing(false)} share={{ kind: "playlist", id, title: list.title, count: items.length, hue: list.hue }} />}
    </>
  );
}
