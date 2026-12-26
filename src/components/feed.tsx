"use client";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Ellipsis, Flag, Heart, MessageSquare, Plus, Radio, Share2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { db } from "@/lib/db";
import { byId, ensureSongs, useAction, useCatalog, useDebounced, useProfiles, useSongs } from "@/lib/data";
import { usePlayer } from "@/lib/player";
import { REACTIONS } from "@/lib/reactions";
import type { Post, PostKind, Song } from "@/lib/types";
import { ago, cn, plural } from "@/lib/utils";
import { Artwork, Avatar, Cover } from "./art";
import { SampleTag } from "./sample-tag";
import { Contained } from "./contained";
import { AudiusResults, YouTubeResults } from "./music-search";
import { useMe } from "./providers";
import { ShareDialog } from "./share";
import { SongRow } from "./songs";
import { Button, Chip, Empty, IconButton, Input, LinkButton, Loading, Menu, Modal, Textarea } from "./ui";

const KINDS: Record<PostKind, string> = { listening: "is listening to", favourite: "shared a favourite", discovery: "discovered something", playlist: "shared a playlist", recommendation: "recommends", dna: "shared their Music DNA", milestone: "hit a milestone", room: "opened a room" };

export function SongPicker({ onPick, label = "Search for a song" }: { onPick: (s: Song) => void; label?: string }) {
  const [q, setQ] = useState(""), [submitted, setSubmitted] = useState("");
  const term = useDebounced(q.trim(), 300);
  const { catalog, source } = useCatalog();
  const { data } = useQuery({ queryKey: ["search", source, term], enabled: term.length > 1, queryFn: () => catalog.search(term) });
  const rows = (songs: Song[]) => songs.slice(0, 6).map((s) => (
    <button key={s.id} type="button" onClick={() => { onPick(s); setQ(""); }} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-raise">
      <Artwork song={s} className="size-10 rounded-lg" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.title}</span><span className="block truncate text-xs text-fog">{s.artist_name}</span></span><Plus className="size-4 text-fog" />
    </button>
  ));
  const heading = (text: string) => <h4 className="mt-3 px-2 text-xs font-bold text-fog">{text}</h4>;
  return (
    <div>
      {/* Not a form: the picker sits inside other forms. */}
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={label} aria-label={label}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setSubmitted(q.trim()); } }} />
      {term.length > 1 && q.trim().length > 1 && (
        <div className="mt-2 max-h-72 overflow-y-auto">
          {heading("YouTube")}<YouTubeResults term={term} submitted={submitted}>{rows}</YouTubeResults>
          {heading("Audius")}<AudiusResults term={term}>{(songs) => rows(songs)}</AudiusResults>
          {!!data?.songs.length && <>{heading(source === "apple" ? "Apple Music" : "VYBEE demo songs")}{rows(data.songs)}</>}
        </div>
      )}
    </div>
  );
}

export function Composer() {
  const me = useMe(), playing = usePlayer((s) => s.song);
  const [open, setOpen] = useState(false), [kind, setKind] = useState<PostKind>("discovery"), [body, setBody] = useState(""), [song, setSong] = useState<Song | null>(null);
  const post = useAction(async () => {
    if (song) await ensureSongs([song]);
    await db().insert("social_posts", { author_id: me.id, kind, body: body.trim(), song_id: song?.id ?? null });
    setOpen(false); setBody(""); setSong(null);
  }, [["posts"]], "Posted");
  return (
    <>
      <button onClick={() => { setSong(playing); setKind(playing ? "listening" : "discovery"); setOpen(true); }} className="flex w-full items-center gap-3 rounded-3xl bg-slab p-3 text-left transition hover:bg-raise">
        <Avatar profile={me} /><span className="flex-1 text-fog">What are you hearing?</span><span className="grid size-10 place-items-center rounded-full bg-vio"><Plus className="size-5" /></span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Share with your people">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">{(["listening", "favourite", "discovery", "recommendation"] as const).map((k) => <Chip key={k} selected={kind === k} onClick={() => setKind(k)} className="capitalize">{k}</Chip>)}</div>
          {song ? <div className="flex items-center gap-3 rounded-2xl bg-slab p-2"><Artwork song={song} className="size-12 rounded-xl" /><span className="min-w-0 flex-1"><b className="block truncate">{song.title}</b><span className="block truncate text-sm text-fog">{song.artist_name}</span></span><Button variant="ghost" size="sm" onClick={() => setSong(null)}>Change</Button></div>
            : <SongPicker onPick={setSong} label="Attach a song" />}
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} placeholder="Say something about it" aria-label="Post text" />
          <Button className="w-full" disabled={!song && !body.trim()} loading={post.isPending} onClick={() => post.mutate(undefined)}>Post</Button>
        </div>
      </Modal>
    </>
  );
}

function Comments({ post }: { post: Post }) {
  const me = useMe(), [text, setText] = useState("");
  const { data: rows } = useQuery({ queryKey: ["posts", "comments", post.id], queryFn: () => db().list("post_comments", { eq: { post_id: post.id }, order: ["created_at", "asc"], limit: 100 }) });
  const people = useProfiles(rows?.map((r) => r.author_id) ?? []);
  const add = useAction(async (body: string) => { await db().insert("post_comments", { post_id: post.id, author_id: me.id, body }); setText(""); }, [["posts"]]);
  const remove = useAction((id: string) => db().remove("post_comments", { id }), [["posts"]]);
  return (
    <div className="mt-3 space-y-3 border-t border-line pt-3">
      {!rows ? <Loading rows={1} /> : rows.map((c) => (
        <div key={c.id} className="flex gap-2.5">
          <Avatar profile={people.get(c.author_id)} size={28} />
          <p className="min-w-0 flex-1 text-sm break-words"><b>{people.get(c.author_id)?.display_name}</b> <span className="text-fog">{ago(c.created_at)}</span><br />{c.body}</p>
          {c.author_id === me.id && <IconButton label="Delete comment" onClick={() => remove.mutate(c.id)}><Trash2 /></IconButton>}
        </div>
      ))}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(text.trim()); }}>
        <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Add a comment" aria-label="Add a comment" />
        <Button type="submit" variant="soft" disabled={!text.trim()} loading={add.isPending}>Send</Button>
      </form>
    </div>
  );
}

function PostCard({ post, author, song, mine }: { post: Post; author?: ReturnType<typeof useProfiles> extends Map<string, infer P> ? P : never; song?: Song; mine?: string }) {
  const me = useMe();
  const [comments, setComments] = useState(false), [sharing, setSharing] = useState(false);
  const react = useAction(async (emoji: string | null) => {
    if (mine) await db().remove("post_likes", { post_id: post.id, user_id: me.id });
    if (emoji) await db().insert("post_likes", { post_id: post.id, user_id: me.id, emoji });
  }, [["posts"]]);
  const remove = useAction(() => db().remove("social_posts", { id: post.id }), [["posts"]], "Post deleted");
  const report = useAction(() => db().insert("reports", { reporter_id: me.id, target_type: "post", target_id: post.id }), [], "Reported. Thank you.");
  const playlist = useQuery({ queryKey: ["playlist", post.playlist_id, "card"], enabled: !!post.playlist_id, queryFn: async () => (await db().list("playlists", { eq: { id: post.playlist_id! } }))[0] ?? null }).data;
  // The payload is written by the author's client, so only plain strings are rendered.
  const p = Object.fromEntries(Object.entries(post.payload).map(([k, v]) => [k, typeof v === "string" ? v : ""]));
  return (
    <motion.article layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-3xl bg-coal p-4">
      <div className="flex items-center gap-3">
        <Link href={author ? `/u/${author.username}` : "#"}><Avatar profile={author} /></Link>
        <p className="min-w-0 flex-1 text-sm"><Link href={author ? `/u/${author.username}` : "#"} className="font-bold hover:underline">{author?.display_name ?? "Someone"}</Link>{" "}<SampleTag id={post.author_id} /> <span className="text-fog">{KINDS[post.kind]}</span><span className="block text-xs text-fog">{ago(post.created_at)}</span></p>
        <Menu trigger={<button aria-label="Post options" className="grid size-8 place-items-center rounded-full text-fog hover:bg-raise"><Ellipsis className="size-5" /></button>}
          items={[post.author_id === me.id ? { label: "Delete post", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate(undefined) } : { label: "Report", icon: <Flag />, onSelect: () => report.mutate(undefined) }]} />
      </div>
      {post.body && <p className="mt-3 text-[15px] leading-relaxed break-words whitespace-pre-wrap">{post.body}</p>}
      {song && <div className="mt-3 rounded-2xl bg-slab"><SongRow song={song} /></div>}
      {post.kind === "dna" && p.headline && (
        <div className="relative mt-3 overflow-hidden rounded-2xl bg-linear-to-br from-plum to-slab p-5"><p className="display text-2xl font-extrabold">{p.headline}</p><p className="mt-2 text-sm text-paper/80">{p.summary}</p></div>
      )}
      {post.kind === "milestone" && p.stat && <div className="mt-3 rounded-2xl bg-slab p-5 text-center"><p className="display text-5xl font-black text-vio-soft">{p.stat}</p><p className="text-sm text-fog">{p.label}</p></div>}
      {playlist && <Link href={`/playlist/${playlist.id}`} className="mt-3 flex items-center gap-3 rounded-2xl bg-slab p-3 hover:bg-raise"><Cover seed={playlist.id} hue={playlist.hue} className="size-14 rounded-xl" /><span><b className="block">{playlist.title}</b><span className="text-sm text-fog">{playlist.description}</span></span></Link>}
      {post.kind === "room" && post.room_id && <LinkButton href={`/rooms/${post.room_id}`} variant="soft" className="mt-3"><Radio className="size-4" />Join the room</LinkButton>}
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {REACTIONS.map((r) => <button key={r} aria-label={`React ${r}`} aria-pressed={mine === r} onClick={() => react.mutate(mine === r ? null : r)}
          className={cn("h-8 rounded-full px-2.5 text-sm transition active:scale-125", mine === r ? "bg-vio/25 ring-1 ring-vio" : "hover:bg-raise")}>{r === "♥" ? <Heart className={cn("size-4", mine === r && "fill-rose text-rose")} /> : r}</button>)}
        <span className="mr-auto pl-1 text-xs text-fog">{post.like_count > 0 && plural(post.like_count, "reaction")}</span>
        <button onClick={() => setComments(!comments)} aria-expanded={comments} className="flex h-8 items-center gap-1.5 rounded-full px-3 text-sm text-fog hover:bg-raise"><MessageSquare className="size-4" />{post.comment_count || "Comment"}</button>
        {(song || post.kind === "dna" || playlist) && <IconButton label="Share post" onClick={() => setSharing(true)}><Share2 /></IconButton>}
      </div>
      {comments && <Comments post={post} />}
      {sharing && <ShareDialog onClose={() => setSharing(false)} share={song ? { kind: "song", song } : playlist ? { kind: "playlist", id: playlist.id, title: playlist.title, count: 0, hue: playlist.hue } : { kind: "dna", headline: p.headline, summary: p.summary, username: author?.username ?? "", genres: [] }} />}
    </motion.article>
  );
}

export function Feed({ authorId }: { authorId?: string }) {
  const me = useMe(), [limit, setLimit] = useState(10), [tab, setTab] = useState<"following" | "everyone">("following");
  const { data } = useQuery({ queryKey: ["posts", "feed", authorId ?? tab, limit], placeholderData: (p) => p, refetchInterval: 30_000, queryFn: async () => {
    const d = db();
    const following = authorId || tab === "everyone" ? [] : (await d.list("follows", { eq: { follower_id: me.id, status: "accepted" } })).map((f) => f.following_id);
    const posts = await d.list("social_posts", { ...(authorId ? { eq: { author_id: authorId } } : tab === "following" ? { in: { author_id: [me.id, ...following] } } : {}), order: ["created_at", "desc"], limit: limit + 1 });
    const likes = await d.list("post_likes", { eq: { user_id: me.id }, in: { post_id: posts.map((p) => p.id) } });
    return { posts: posts.slice(0, limit), more: posts.length > limit, mine: byId(likes.map((l) => ({ id: l.post_id, emoji: l.emoji }))) };
  } });
  const people = useProfiles(data?.posts.map((p) => p.author_id) ?? []), songs = useSongs(data?.posts.map((p) => p.song_id) ?? []);
  return (
    <div className="space-y-3">
      {!authorId && <><Composer /><div className="flex gap-2 py-1"><Chip selected={tab === "following"} onClick={() => setTab("following")}>Following</Chip><Chip selected={tab === "everyone"} onClick={() => setTab("everyone")}>Everyone</Chip></div></>}
      {!data ? <Loading rows={3} className="[&>*]:h-40" /> : data.posts.length === 0 ? <Empty icon={<MessageSquare />} title="Quiet in here">{authorId ? "Nothing shared yet." : "Follow a few people or post what you're hearing."}</Empty>
        : data.posts.map((p) => <Contained key={p.id} name="This post"><PostCard post={p} author={people.get(p.author_id)} song={songs.get(p.song_id ?? "")} mine={data.mine.get(p.id)?.emoji} /></Contained>)}
      {data?.more && <Button variant="soft" className="w-full" onClick={() => setLimit(limit + 10)}>Show more</Button>}
    </div>
  );
}
