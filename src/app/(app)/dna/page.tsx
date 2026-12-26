"use client";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Dna, Megaphone, Share2, Sparkles } from "lucide-react";
import { useState } from "react";
import { ArtistCard } from "@/components/cards";
import { useMe } from "@/components/providers";
import { Recommendations } from "@/components/recommendations";
import { ShareDialog } from "@/components/share";
import { Button, Empty, LinkButton, Loading, Section } from "@/components/ui";
import { useAction } from "@/lib/data";
import { db } from "@/lib/db";
import { discoveryRole, when } from "@/lib/intel/dna";
import { useMyPersonality } from "@/lib/intel/personality";
import { similarArtists } from "@/lib/intel/recommend";
import { ranked } from "@/lib/intel/taste";
import { demoArtists } from "@/lib/music/catalog";
import { genre, genreName } from "@/lib/music/genres";

const MOOD_HUE: Record<string, number> = { Dreamy: 268, Energetic: 18, Melancholy: 218, Warm: 38, Intense: 350, Playful: 165 };

export default function DnaPage() {
  const me = useMe(), { mine, stored } = useMyPersonality();
  const [sharing, setSharing] = useState(false);
  const ai = useQuery({ queryKey: ["ai-status"], staleTime: Infinity, queryFn: () => fetch("/api/ai").then((r) => r.json() as Promise<{ configured: boolean }>) }).data;
  const rewrite = useAction(async () => {
    const t = mine!.taste;
    const res = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "dna", taste: {
      genres: ranked(t.genres).slice(0, 8).map(([g]) => genreName(g)), artists: ranked(t.artists).slice(0, 10).map(([a]) => a), moods: ranked(t.moods).slice(0, 3).map(([m]) => m), discovery: Math.min(1, t.discovery), listensMostIn: when(t.hours)[0] } }) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error ?? "The AI writer isn't available.");
    await db().upsert("music_personality", { user_id: me.id, headline: data.headline, summary: data.summary, source: "ai", taste: t, computed_at: new Date().toISOString() }, ["user_id"]);
  }, [["dna"]], "Rewritten");
  const publish = useAction(() => db().insert("social_posts", { author_id: me.id, kind: "dna", body: "", payload: { headline: stored!.headline, summary: stored!.summary } }), [["posts"]], "Shared to your feed");

  if (!mine || stored === undefined) return <Loading rows={5} />;
  const t = mine.taste, genres = ranked(t.genres).slice(0, 6), moods = ranked(t.moods).filter(([, v]) => v > 0), artists = ranked(t.artists).slice(0, 5);
  if (!stored || !genres.length) return <Empty icon={<Dna />} title="Your Music DNA needs a little music" action={<div className="flex gap-2"><LinkButton href="/discover">Play something</LinkButton><LinkButton href="/settings" variant="soft">Pick favourites</LinkButton></div>}>Choose a few genres or play some songs, and your report appears here.</Empty>;
  const total = genres.reduce((a, [, v]) => a + v, 0);
  const similar = similarArtists(me.prefs.favourite_artists.length ? me.prefs.favourite_artists : artists.map(([a]) => a), demoArtists);
  const cone = moods.map(([m, v], i) => { const from = moods.slice(0, i).reduce((a, [, x]) => a + x, 0) * 100; return `hsl(${MOOD_HUE[m]} 75% 64%) ${from}% ${from + v * 100}%`; }).join(", ");
  return (
    <>
      <p className="text-sm font-semibold text-vio-soft">Your Music DNA</p>
      <section className="relative mt-2 overflow-hidden rounded-[2.5rem] bg-linear-to-br from-plum via-[#2a1650] to-coal p-6 sm:p-12">
        <div aria-hidden className="absolute -top-24 -right-24 size-96 animate-spin-slow rounded-full opacity-25" style={{ background: `repeating-radial-gradient(circle, transparent 0 14px, hsl(${genre(genres[0][0])?.hue ?? 265} 90% 75%) 15px 16px)` }} />
        <motion.h1 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="relative max-w-3xl text-4xl font-black sm:text-6xl">{stored.headline}</motion.h1>
        <p className="relative mt-4 max-w-2xl text-lg leading-relaxed text-paper/85">{stored.summary}</p>
        <div className="relative mt-6 flex flex-wrap gap-2">
          <Button variant="light" onClick={() => setSharing(true)}><Share2 className="size-4" />Share card</Button>
          <Button variant="soft" onClick={() => publish.mutate(undefined)} loading={publish.isPending}><Megaphone className="size-4" />Post to feed</Button>
          {ai?.configured && <Button variant="soft" onClick={() => rewrite.mutate(undefined)} loading={rewrite.isPending}><Sparkles className="size-4" />Rewrite with AI</Button>}
        </div>
        <p className="relative mt-4 text-xs text-paper/55">{stored.source === "ai" ? "Written by AI" : "Written by VYBEE's rules"} from your favourites, {t.plays} plays, saves and ratings.</p>
      </section>

      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-bold">Favourite genres</h2>
          <ul className="mt-4 space-y-3">{genres.map(([g, v]) => <li key={g}><div className="flex justify-between text-sm font-semibold"><span>{genreName(g)}</span><span className="text-fog">{Math.round((v / total) * 100)}%</span></div>
            <div className="mt-1 h-3 overflow-hidden rounded-full bg-slab"><motion.div initial={{ width: 0 }} animate={{ width: `${v * 100}%` }} transition={{ duration: 0.8 }} className="h-full rounded-full" style={{ background: `hsl(${genre(g)?.hue} 80% 66%)` }} /></div></li>)}</ul>
        </div>
        <div>
          <h2 className="text-2xl font-bold">Mood mix</h2>
          <div className="mt-4 flex flex-wrap items-center gap-8">
            <div role="img" aria-label={moods.map(([m, v]) => `${m} ${Math.round(v * 100)}%`).join(", ")} className="size-44 rounded-full" style={{ background: `conic-gradient(${cone})`, maskImage: "radial-gradient(circle, transparent 52%, black 53%)" }} />
            <ul className="space-y-1.5 text-sm">{moods.map(([m, v]) => <li key={m} className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: `hsl(${MOOD_HUE[m]} 75% 64%)` }} /><span className="w-24 font-semibold">{m}</span><span className="text-fog">{Math.round(v * 100)}%</span></li>)}</ul>
          </div>
          <p className="mt-3 text-xs text-fog">Estimated from the genres you play. VYBEE doesn&apos;t analyse audio or lyrics.</p>
        </div>
      </div>

      <div className="mt-12 grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-bold">When you listen</h2>
          {t.plays ? <><div role="img" aria-label={`You listen most in ${when(t.hours)[0]}`} className="mt-4 flex h-32 items-end gap-1">{t.hours.map((v, h) => <div key={h} title={`${h}:00`} className="flex-1 rounded-t-md bg-linear-to-t from-vio to-vio-soft" style={{ height: `${Math.max(3, v * 100)}%` }} />)}</div>
            <div className="mt-1 flex justify-between text-xs text-fog"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div></>
            : <p className="mt-3 text-fog">Play a few songs and your daily rhythm shows up here.</p>}
        </div>
        <div>
          <h2 className="text-2xl font-bold">Your top artists</h2>
          <ol className="mt-3">{artists.map(([a], i) => <li key={a} className="flex items-baseline gap-4 py-1.5"><span className="display w-6 text-2xl font-black text-vio">{i + 1}</span><span className="text-lg font-semibold">{a}</span></li>)}</ol>
          {t.plays > 0 && <p className="mt-3 text-sm text-fog">Listening style: <b className="text-paper">{discoveryRole(t)}</b></p>}
        </div>
      </div>
      {!!similar.length && <Section title="Artists you might like" hint="From the demo catalogue, by shared genres."><div className="grid grid-cols-3 gap-4 sm:grid-cols-6">{similar.map((s) => <div key={s.artist.id}><ArtistCard artist={s.artist} /><p className="text-center text-xs text-fog">Like {s.like}</p></div>)}</div></Section>}
      <Recommendations only={["explore", "gems"]} />
      {sharing && <ShareDialog onClose={() => setSharing(false)} share={{ kind: "dna", headline: stored.headline, summary: stored.summary, username: me.username, genres: genres.map(([g, v]) => ({ name: genreName(g), weight: v })) }} />}
    </>
  );
}
