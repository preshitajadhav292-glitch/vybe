"use client";
import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useParams } from "next/navigation";
import { Cover } from "@/components/art";
import { SongRow } from "@/components/songs";
import { Button, Empty, LinkButton, Loading, Section } from "@/components/ui";
import { appleCatalog } from "@/lib/music/apple";
import { demoCatalog } from "@/lib/music/demo-catalog";
import { usePlayer } from "@/lib/player";
import { plural } from "@/lib/utils";

export default function AlbumPage() {
  const id = decodeURIComponent(useParams<{ id: string }>().id), play = usePlayer((s) => s.play);
  const { data, isLoading } = useQuery({ queryKey: ["album", id], queryFn: () => (id.startsWith("apple:") ? appleCatalog : demoCatalog).album(id) });
  if (isLoading) return <Loading rows={6} />;
  if (!data) return <Empty title="Album not found" action={<LinkButton href="/discover">Back to Discover</LinkButton>} />;
  return (
    <>
      <header className="flex flex-col items-center gap-6 sm:flex-row sm:items-end">
        {data.album.artwork_url
          /* eslint-disable-next-line @next/next/no-img-element */
          ? <img src={data.album.artwork_url} alt="" className="size-56 rounded-3xl object-cover shadow-2xl" /> : <Cover seed={data.album.id} className="size-56 rounded-3xl shadow-2xl" />}
        <div className="text-center sm:text-left"><h1 className="text-3xl font-black sm:text-5xl">{data.album.title}</h1><p className="mt-2 text-fog">{data.album.artist_name} · {data.album.year} · {plural(data.songs.length, "song")}</p>
          <Button size="lg" className="mt-4" onClick={() => data.songs[0] && play(data.songs[0], data.songs)}><Play className="size-5 fill-current" />Play album</Button></div>
      </header>
      <Section title="Tracks">{data.songs.map((s, i) => <SongRow key={s.id} song={s} queue={data.songs} index={i} />)}</Section>
    </>
  );
}
