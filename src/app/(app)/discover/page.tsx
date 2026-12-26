"use client";
import { useQuery } from "@tanstack/react-query";
import { Search, Sparkles } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AlbumCard, ArtistCard } from "@/components/cards";
import { AudiusResults, AudiusTrending, YouTubeResults } from "@/components/music-search";
import { Recommendations } from "@/components/recommendations";
import { SongRow, SongTile, Rail } from "@/components/songs";
import { Button, Chip, Input, Loading, Section } from "@/components/ui";
import { useApple, useCatalog, useDebounced } from "@/lib/data";
import { useMyListening } from "@/lib/intel/hooks";
import { when } from "@/lib/intel/dna";
import { ranked } from "@/lib/intel/taste";
import { demoArtists, demoSongs } from "@/lib/music/catalog";
import { appleCatalog } from "@/lib/music/apple";
import { AUDIUS_GENRE } from "@/lib/music/audius";
import { GENRES, genreName } from "@/lib/music/genres";
import type { Song } from "@/lib/types";
import { errorText } from "@/lib/utils";

/** Conversational discovery. Uses the language model when a key is configured and says so plainly when it isn't. */
function Guide() {
  const mine = useMyListening();
  const [q, setQ] = useState(""), [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ reply: string; picks: { song: Song; why: string }[] } | null>(null);
  const [error, setError] = useState("");
  const { data: status } = useQuery({ queryKey: ["ai-status"], staleTime: Infinity, queryFn: () => fetch("/api/ai").then((r) => r.json() as Promise<{ configured: boolean }>) });
  async function ask(question: string) {
    if (!mine || !question.trim()) return;
    setBusy(true); setError(""); setAnswer(null); setQ(question);
    try {
      // YouTube's data isn't passed on to the language model.
      const candidates = [...mine.songs].reverse().filter((s) => (s.provider === "demo" || s.provider === "audius") && !mine.disliked.includes(s.id))
        .map((s) => ({ id: s.id, title: s.title.slice(0, 120), artist: s.artist_name.slice(0, 80), genres: s.genres.map(genreName) }));
      const taste = { genres: ranked(mine.taste.genres).slice(0, 8).map(([g]) => genreName(g)), artists: ranked(mine.taste.artists).slice(0, 10).map(([a]) => a), moods: ranked(mine.taste.moods).slice(0, 3).map(([m]) => m), discovery: Math.min(1, mine.taste.discovery), listensMostIn: when(mine.taste.hours)[0] };
      const res = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "ask", question, taste, candidates: candidates.slice(0, 100) }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error ?? "The guide isn't available.");
      setAnswer({ reply: data.reply, picks: data.picks.flatMap((p: { id: string; why: string }) => { const song = mine.songs.find((s) => s.id === p.id); return song ? [{ song, why: p.why }] : []; }) });
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return (
    <section className="mt-6 rounded-[2rem] bg-linear-to-br from-plum/60 to-coal p-5 sm:p-7">
      <h2 className="flex items-center gap-2 text-xl font-bold"><Sparkles className="size-5 text-vio-soft" />Ask for a mood</h2>
      {status && !status.configured ? <p className="mt-2 text-sm text-fog">The AI guide needs an <code>ANTHROPIC_API_KEY</code> on the server. Search and recommendations work without it.</p> : (
        <>
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} maxLength={400} placeholder="Something for a rainy drive home" aria-label="Ask the music guide" />
            <Button type="submit" loading={busy} disabled={!q.trim() || !status?.configured}>Ask</Button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">{["Surprise me outside my usual", "Focus without lyrics in the way", "Get a room dancing"].map((s) => <Chip key={s} onClick={() => ask(s)} disabled={busy || !status?.configured}>{s}</Chip>)}</div>
          <p className="mt-3 text-xs text-fog">The guide picks from the demo songs and Audius songs you&apos;ve played or saved, using song details and your taste summary. It hasn&apos;t heard the audio.</p>
        </>
      )}
      {busy && <Loading rows={2} className="mt-4" />}
      {error && <p role="alert" className="mt-3 text-sm text-rose">{error}</p>}
      {answer && <div className="mt-5"><p className="text-[15px]">{answer.reply}</p><div className="mt-2 grid gap-x-4 md:grid-cols-2">{answer.picks.map((p) => <SongRow key={p.song.id} song={p.song} note={p.why} queue={answer.picks.map((x) => x.song)} />)}</div></div>}
    </section>
  );
}

function AppleShelves() {
  const apple = useApple();
  const recent = useQuery({ queryKey: ["apple-recent"], enabled: !!apple?.authorized, queryFn: () => appleCatalog.recentlyPlayed() });
  const recs = useQuery({ queryKey: ["apple-recs"], enabled: !!apple?.authorized, queryFn: () => appleCatalog.recommendations() });
  if (!apple?.authorized) return null;
  return (
    <>
      {!!recent.data?.length && <Section title="Recently played on Apple Music"><Rail>{recent.data.slice(0, 12).map((s) => <SongTile key={s.id} song={s} queue={recent.data} />)}</Rail></Section>}
      {!!recs.data?.length && <Section title="From Apple Music for you" hint="Opens in Apple Music."><Rail>{recs.data.map((r) => (
        <a key={r.url} href={r.url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {r.artwork && <img src={r.artwork} alt="" loading="lazy" className="aspect-square rounded-3xl object-cover" />}<span className="mt-2 block truncate text-sm font-semibold">{r.title}</span></a>))}</Rail></Section>}
    </>
  );
}

function Discover() {
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? ""), [submitted, setSubmitted] = useState(""), [g, setG] = useState<string | null>(null);
  const term = useDebounced(q.trim(), 300);
  const { catalog, live, source } = useCatalog();
  const { data } = useQuery({ queryKey: ["search", source, term], enabled: term.length > 1, queryFn: () => catalog.search(term) });
  const inGenre = g ? demoSongs.filter((s) => s.genres.includes(g)) : [];
  const local = live ? "Apple Music" : "VYBEE demo";
  const grid = (songs: Song[]) => <div className="grid gap-x-4 lg:grid-cols-2">{songs.map((s) => <SongRow key={s.id} song={s} queue={songs} />)}</div>;
  return (
    <>
      <h1 className="text-3xl font-extrabold sm:text-5xl">Discover</h1>
      <form role="search" className="relative mt-5" onSubmit={(e) => { e.preventDefault(); setSubmitted(q.trim()); }}><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-fog" />
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Songs, artists or a YouTube link" aria-label="Search music" className="h-14 rounded-full pl-12 text-lg" /></form>
      <p className="mt-2 px-2 text-xs text-fog">Audius results appear as you type. Press Enter to search YouTube too.</p>
      {term.length > 1 ? (
        <>
          <Section title="YouTube"><YouTubeResults term={term} submitted={submitted}>{grid}</YouTubeResults></Section>
          <Section title="Audius">
            <AudiusResults term={term}>{(songs, artists) => (<>
              {!!artists.length && <div className="mb-4"><Rail>{artists.map((a) => <ArtistCard key={a.id} artist={a} />)}</Rail></div>}
              {grid(songs)}
            </>)}</AudiusResults>
          </Section>
          {!!data?.songs.length && <Section title={`${local} songs`}>{grid(data.songs)}</Section>}
          {!!data?.artists.length && <Section title={`${local} artists`}><Rail>{data.artists.map((a) => <ArtistCard key={a.id} artist={a} />)}</Rail></Section>}
          {!!data?.albums.length && <Section title={`${local} albums`}><Rail>{data.albums.map((a) => <AlbumCard key={a.id} album={a} />)}</Rail></Section>}
        </>
      ) : (
        <>
          <Guide />
          <Section title="Browse by genre">
            <div className="flex flex-wrap gap-2">{GENRES.map((x) => <button key={x.id} aria-pressed={g === x.id} onClick={() => setG(g === x.id ? null : x.id)} className="rounded-2xl px-5 py-3 font-bold transition hover:-translate-y-0.5 aria-pressed:ring-2 aria-pressed:ring-paper" style={{ background: `linear-gradient(135deg, hsl(${x.hue} 60% 38%), hsl(${x.hue + 30} 50% 18%))` }}>{x.name}</button>)}</div>
            {g && <div className="mt-4"><h3 className="mb-1 text-sm font-bold text-fog">VYBEE demo songs</h3>{grid(inGenre)}</div>}
          </Section>
          {g && AUDIUS_GENRE[g] ? <AudiusTrending genre={AUDIUS_GENRE[g]} title={`${genreName(g)} on Audius`} /> : <AudiusTrending />}
          <AppleShelves />
          <Recommendations />
          <Section title="Demo artists"><div className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-8">{demoArtists.slice(0, 16).map((a) => <ArtistCard key={a.id} artist={a} />)}</div></Section>
        </>
      )}
    </>
  );
}
export default function Page() { return <Suspense><Discover /></Suspense>; }
