"use client";
import { useQuery } from "@tanstack/react-query";
import { Pause, Play, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Artwork, Avatar, Bars } from "@/components/art";
import { Contained } from "@/components/contained";
import { Feed } from "@/components/feed";
import { AudiusTrending } from "@/components/music-search";
import { useMe } from "@/components/providers";
import { Recommendations } from "@/components/recommendations";
import { CreateRoom, RoomTile } from "@/components/rooms";
import { Button, Empty, LinkButton, Section, Skeleton } from "@/components/ui";
import { Visualizer } from "@/components/visualizer";
import { useProfiles, useRooms, useSongs } from "@/lib/data";
import { db } from "@/lib/db";
import { useRecommendations } from "@/lib/intel/hooks";
import { usePlayer } from "@/lib/player";
import { genre } from "@/lib/music/genres";
import { ago } from "@/lib/utils";

function Hero() {
  const me = useMe(), recs = useRecommendations();
  const current = usePlayer((s) => s.song), playing = usePlayer((s) => s.playing), play = usePlayer((s) => s.play), toggle = usePlayer((s) => s.toggle);
  const picks = recs?.categories[0]?.picks;
  const song = current ?? picks?.[0]?.song;
  const hour = new Date().getHours(), greeting = hour < 5 ? "Still up" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  if (!song) return <><h1 className="text-3xl font-extrabold sm:text-5xl">{greeting}, {me.display_name.split(" ")[0]}</h1><Skeleton className="mt-6 h-64" /></>;
  const hue = genre(song.genres[0])?.hue ?? 265;
  return (
    <section className="relative overflow-hidden rounded-[2.5rem] p-6 sm:p-10" style={{ background: `linear-gradient(125deg, hsl(${hue} 55% 24%), #100e17 70%)` }}>
      <h1 className="relative text-3xl font-extrabold sm:text-5xl">{greeting}, {me.display_name.split(" ")[0]}</h1>
      <div className="relative mt-8 flex flex-col gap-6 sm:flex-row sm:items-end">
        <Artwork song={song} className="size-44 shrink-0 rounded-3xl shadow-2xl sm:size-56" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-vio-soft">{current ? "In your ears" : "Start here"}</p>
          <p className="display mt-1 truncate text-2xl font-bold sm:text-4xl">{song.title}</p>
          <p className="truncate text-lg text-paper/70">{song.artist_name}</p>
          <div className="mt-4 flex gap-3">
            <Button variant="light" size="lg" onClick={() => (current ? toggle() : play(song, picks?.map((p) => p.song)))}>{playing ? <><Pause className="size-5 fill-current" />Pause</> : <><Play className="size-5 fill-current" />Play</>}</Button>
            <LinkButton href="/discover" variant="soft" size="lg">Discover</LinkButton>
          </div>
          <Visualizer hue={hue} className="mt-4 h-12 w-full" />
        </div>
      </div>
    </section>
  );
}
function Friends() {
  const me = useMe(), play = usePlayer((s) => s.play);
  const { data } = useQuery({ queryKey: ["now", me.id], refetchInterval: 20_000, queryFn: async () => {
    const following = (await db().list("follows", { eq: { follower_id: me.id, status: "accepted" } })).map((f) => f.following_id);
    const rows = await db().list("now_playing", { in: { user_id: following }, order: ["updated_at", "desc"], limit: 6 });
    return rows.map((r) => ({ ...r, fresh: Date.now() - Date.parse(r.updated_at) < 600000 }));
  } });
  const people = useProfiles(data?.map((d) => d.user_id) ?? []), songs = useSongs(data?.map((d) => d.song_id) ?? []);
  return (
    <div>
      <h2 className="mb-3 text-lg font-bold">Friends right now</h2>
      {!data ? <Skeleton className="h-40" /> : !data.length ? <p className="text-sm text-fog">Nobody you follow is listening. <Link href="/match" className="text-vio-soft underline">Find people</Link>.</p>
        : data.map((n) => { const p = people.get(n.user_id), s = songs.get(n.song_id); return p && s ? (
          <div key={n.user_id} className="flex items-center gap-3 py-2">
            <Link href={`/u/${p.username}`}><Avatar profile={p} /></Link>
            <button onClick={() => play(s)} aria-label={`Play ${s.title}`} className="min-w-0 flex-1 text-left"><span className="block text-sm font-semibold">{p.display_name} <span className="font-normal text-fog">· {ago(n.updated_at)}</span></span><span className="block truncate text-[13px] text-fog hover:text-paper">{s.title} · {s.artist_name}</span></button>
            <Bars playing={n.fresh} className="text-vio-soft" />
          </div>) : null; })}
    </div>
  );
}
export default function Home() {
  const rooms = useRooms().data, [creating, setCreating] = useState(false);
  return (
    <>
      <Hero />
      <Section title="Listening together now" action={<Button variant="soft" size="sm" onClick={() => setCreating(true)}><Plus className="size-4" />New room</Button>}>
        {!rooms ? <Skeleton className="h-56" /> : !rooms.length ? <Empty title="No rooms yet" action={<Button onClick={() => setCreating(true)}>Start one</Button>}>Open a room and send friends the link.</Empty>
          : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rooms.slice(0, 3).map((c) => <RoomTile key={c.room.id} card={c} />)}</div>}
      </Section>
      <Contained name="Your suggestions"><Recommendations only={["made", "friends"]} /></Contained>
      <Contained name="Trending on Audius"><AudiusTrending /></Contained>
      <div className="mt-12 grid gap-10 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div><h2 className="mb-4 text-2xl font-bold">Your feed</h2><Contained name="Your feed"><Feed /></Contained></div>
        <aside className="xl:sticky xl:top-6 xl:self-start"><Contained name="Friends right now"><Friends /></Contained></aside>
      </div>
      {creating && <CreateRoom open onClose={() => setCreating(false)} />}
    </>
  );
}
