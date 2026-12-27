"use client";
// Results from YouTube and Audius. Each source keeps its own labelled list: YouTube's rules don't allow mixing others into its results.
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useYouTube } from "@/lib/data";
import { audiusCatalog, audiusTrending } from "@/lib/music/audius";
import { youtubeLookup, youtubeSearch } from "@/lib/music/youtube";
import { parseVideoLink } from "@/lib/music/youtube-format";
import type { Artist, Song } from "@/lib/types";
import { errorText } from "@/lib/utils";
import { OWN_RETRY } from "./load-trouble";
import { Rail, SongTile } from "./songs";
import { Button, Loading, Section, Skeleton } from "./ui";

const Note = ({ children }: { children: React.ReactNode }) => <p className="py-2 text-sm text-fog">{children}</p>;

/**
 * YouTube allows about 100 searches a day for the whole app, so this never searches as you type: it waits for the button or
 * Enter (`submitted`). A pasted video link is looked up straight away, which doesn't count against those searches.
 */
export function YouTubeResults({ term, submitted, children }: { term: string; submitted: string; children: (songs: Song[]) => React.ReactNode }) {
  const configured = useYouTube(), [clicked, setClicked] = useState("");
  const link = parseVideoLink(term), asked = !!link || clicked === term || submitted === term;
  const { data, error, refetch } = useQuery({
    queryKey: ["youtube", link ?? term.toLowerCase()], enabled: !!configured && asked && term.length > 1, staleTime: 3_600_000, gcTime: 3_600_000, retry: false, refetchOnReconnect: false, meta: OWN_RETRY,
    queryFn: () => (link ? youtubeLookup([link]) : youtubeSearch(term)),
  });
  if (configured === undefined) return <Note>Checking YouTube…</Note>;
  if (!configured) return <Note>YouTube needs a free key on the server. <Link href="/settings" className="text-vio-soft underline">How to add it</Link></Note>;
  if (!asked) return <div className="py-1"><Button variant="soft" size="sm" className="max-w-full" onClick={() => setClicked(term)}><Search className="size-4 shrink-0" /><span className="truncate">Search YouTube for “{term}”</span></Button></div>;
  if (error) return <div role="alert" className="py-2 text-sm text-rose">{errorText(error)} <button type="button" className="underline" onClick={() => refetch()}>Try again</button></div>;
  if (!data) return <Loading rows={2} />;
  if (!data.length) return <Note>{link ? "That video can't be played outside YouTube." : `No playable videos for “${term}”.`}</Note>;
  return <>{children(data)}</>;
}

export function AudiusResults({ term, children }: { term: string; children: (songs: Song[], artists: Artist[]) => React.ReactNode }) {
  const { data, error, refetch } = useQuery({ queryKey: ["search", "audius", term], enabled: term.length > 1, staleTime: 300_000, meta: OWN_RETRY, queryFn: () => audiusCatalog.search(term) });
  if (error) return <div role="alert" className="py-2 text-sm text-rose">{errorText(error)} <button type="button" className="underline" onClick={() => refetch()}>Try again</button></div>;
  if (!data) return <Loading rows={2} />;
  if (!data.songs.length && !data.artists.length) return <Note>Nothing on Audius for “{term}”.</Note>;
  return <>{children(data.songs, data.artists)}</>;
}

export function AudiusTrending({ genre, title = "Trending on Audius" }: { genre?: string; title?: string }) {
  const { data, error, refetch } = useQuery({ queryKey: ["audius-trending", genre ?? "all"], staleTime: 600_000, meta: OWN_RETRY, queryFn: () => audiusTrending(genre) });
  if (data && !data.length) return null;
  return (
    <Section title={title} hint="Full songs by independent artists, free to play.">
      {error ? <Note>{errorText(error)} <button type="button" className="underline" onClick={() => refetch()}>Try again</button></Note>
        : <Rail>{data ? data.slice(0, 12).map((s) => <SongTile key={s.id} song={s} queue={data} />) : Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}</Rail>}
    </Section>
  );
}
