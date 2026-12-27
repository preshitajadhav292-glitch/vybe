"use client";
import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useParams } from "next/navigation";
import { Cover } from "@/components/art";
import { AlbumCard } from "@/components/cards";
import { useFifty } from "@/components/fifty";
import { SongRow, Rail } from "@/components/songs";
import { Button, Empty, LinkButton, Loading, Section } from "@/components/ui";
import { appleCatalog } from "@/lib/music/apple";
import { audiusCatalog } from "@/lib/music/audius";
import { demoCatalog } from "@/lib/music/demo-catalog";
import { genreName } from "@/lib/music/genres";
import { usePlayer } from "@/lib/player";

export default function ArtistPage() {
  const id = decodeURIComponent(useParams<{ id: string }>().id), play = usePlayer((s) => s.play);
  const { data } = useQuery({ queryKey: ["artist", id], queryFn: () => (id.startsWith("apple:") ? appleCatalog : id.startsWith("audius:") ? audiusCatalog : demoCatalog).artist(id) });
  const { shown, more } = useFifty(data?.songs ?? []);
  if (data === undefined) return <Loading rows={6} />;
  if (!data) return <Empty title="Artist not found" action={<LinkButton href="/discover">Back to Discover</LinkButton>} />;
  return (
    <>
      <header className="flex flex-col items-center gap-6 sm:flex-row sm:items-end">
        {data.artist.artwork_url
          /* eslint-disable-next-line @next/next/no-img-element */
          ? <img src={data.artist.artwork_url} alt="" className="size-48 rounded-full object-cover" /> : <Cover seed={data.artist.id} className="size-48 rounded-full" />}
        <div className="text-center sm:text-left"><h1 className="text-4xl font-black sm:text-6xl">{data.artist.name}</h1><p className="mt-2 text-fog">{data.artist.genres.map(genreName).join(" · ")}{data.artist.provider === "demo" && " · fictional demo artist"}</p>
          <Button size="lg" className="mt-4" onClick={() => data.songs[0] && play(data.songs[0], data.songs)}><Play className="size-5 fill-current" />Play</Button></div>
      </header>
      <Section title="Songs">{shown.map((s, i) => <SongRow key={s.id} song={s} queue={data.songs} index={i} />)}{more}</Section>
      {!!data.albums.length && <Section title="Albums"><Rail>{data.albums.map((a) => <AlbumCard key={a.id} album={a} />)}</Rail></Section>}
    </>
  );
}
