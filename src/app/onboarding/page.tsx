"use client";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Cover } from "@/components/art";
import { useMe } from "@/components/providers";
import { AuthGate, Logo } from "@/components/shell";
import { Button, Chip, Input } from "@/components/ui";
import { db } from "@/lib/db";
import { demoArtists } from "@/lib/music/catalog";
import { GENRES } from "@/lib/music/genres";
import { errorText } from "@/lib/utils";

function Onboarding() {
  const me = useMe(), router = useRouter(), qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [genres, setGenres] = useState<string[]>(me.prefs.favourite_genres);
  const [artists, setArtists] = useState<string[]>(me.prefs.favourite_artists);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const flip = (list: string[], set: (v: string[]) => void, v: string, max: number) => set(list.includes(v) ? list.filter((x) => x !== v) : list.length < max ? [...list, v] : list);
  const sorted = [...demoArtists].sort((a, b) => Number(b.genres.some((g) => genres.includes(g))) - Number(a.genres.some((g) => genres.includes(g))));
  const addCustom = (e: React.FormEvent) => { e.preventDefault(); const n = custom.trim().slice(0, 60); if (n && !artists.includes(n)) setArtists([...artists, n]); setCustom(""); };
  async function finish() {
    setBusy(true);
    try {
      await db().update("user_preferences", { user_id: me.id }, { favourite_genres: genres, favourite_artists: artists, updated_at: new Date().toISOString() });
      await db().update("profiles", { id: me.id }, { onboarded_at: new Date().toISOString() });
      await qc.invalidateQueries();
      const next = new URLSearchParams(location.search).get("next");
      router.replace(next?.startsWith("/") && !next.startsWith("//") ? next : "/home");
    } catch (e) { toast.error(errorText(e)); setBusy(false); }
  }
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col px-5 py-8">
      <div className="flex items-center justify-between"><Logo /><span className="text-sm text-fog">Step {step + 1} of 2</span></div>
      <div className="mt-4 h-1 overflow-hidden rounded-full bg-line"><motion.div className="h-full bg-vio" animate={{ width: `${(step + 1) * 50}%` }} /></div>
      <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} className="flex-1 pt-10 pb-28">
        <h1 className="text-3xl font-extrabold sm:text-4xl">{step === 0 ? "What moves you?" : "Who's on repeat?"}</h1>
        <p className="mt-2 text-fog">{step === 0 ? "Pick at least three genres. They shape your first recommendations." : "Pick a few artists, or type your own."}</p>
        {step === 0 ? (
          <div className="mt-8 flex flex-wrap gap-3">{GENRES.map((g) => <Chip key={g.id} selected={genres.includes(g.id)} onClick={() => flip(genres, setGenres, g.id, 20)} className="h-12 px-6 text-base" style={genres.includes(g.id) ? { background: `hsl(${g.hue} 85% 78%)` } : undefined}>{g.name}</Chip>)}</div>
        ) : (
          <>
            <form onSubmit={addCustom} className="mt-6 flex max-w-md gap-2"><Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Add any artist" aria-label="Add an artist" /><Button type="submit" variant="soft">Add</Button></form>
            <div className="mt-3 flex flex-wrap gap-2">{artists.filter((a) => !demoArtists.some((d) => d.name === a)).map((a) => <Chip key={a} selected onClick={() => flip(artists, setArtists, a, 50)}>{a} ×</Chip>)}</div>
            <p className="mt-6 text-[13px] text-fog">These are fictional demo artists.</p>
            <div className="mt-3 grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6">
              {sorted.map((a) => { const on = artists.includes(a.name); return (
                <button key={a.id} aria-pressed={on} onClick={() => flip(artists, setArtists, a.name, 50)} className="group text-center">
                  <span className="relative block aspect-square overflow-hidden rounded-full"><Cover seed={a.id} className="size-full transition group-hover:scale-110" />{on && <span className="absolute inset-0 grid place-items-center bg-vio/70"><Check className="size-8" /></span>}</span>
                  <span className="mt-2 block text-sm font-semibold">{a.name}</span>
                </button>); })}
            </div>
          </>
        )}
      </motion.div>
      <div className="glass fixed inset-x-0 bottom-0 border-t border-line p-4">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <Button variant="ghost" onClick={() => (step ? setStep(0) : finish())} disabled={busy}>{step ? "Back" : "Skip for now"}</Button>
          {step === 0 ? <Button size="lg" onClick={() => setStep(1)} disabled={genres.length < 3}>{genres.length < 3 ? `Pick ${3 - genres.length} more` : "Next"}</Button>
            : <Button size="lg" onClick={finish} loading={busy}>Start listening</Button>}
        </div>
      </div>
    </main>
  );
}
export default function Page() { return <AuthGate bare><Onboarding /></AuthGate>; }
