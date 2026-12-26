"use client";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { HeartHandshake } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/art";
import { useFollow } from "@/components/profile-view";
import { useMe } from "@/components/providers";
import { Badge, Button, Empty, Loading, Toggle } from "@/components/ui";
import { useAction } from "@/lib/data";
import { db } from "@/lib/db";
import { SAMPLE_IDS } from "@/lib/db/demo-seed";
import { useCircle } from "@/lib/intel/hooks";
import { compatibility, type Match } from "@/lib/intel/match";
import { useMyPersonality } from "@/lib/intel/personality";
import type { Profile } from "@/lib/types";

const Ring = ({ value, size = 80 }: { value: number; size?: number }) => (
  <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
    <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--color-line)" strokeWidth="3" />
      <motion.circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--color-vio-soft)" strokeWidth="3" strokeLinecap="round" initial={{ strokeDasharray: "0 100" }} animate={{ strokeDasharray: `${value} 100` }} transition={{ duration: 1 }} /></svg>
    <b className="display" style={{ fontSize: size * 0.24 }}>{value}%</b>
  </span>
);
function Why({ m }: { m: Match }) {
  return (
    <>
      <dl className="mt-3 space-y-1.5">{m.parts.map((p) => <div key={p.label} className="flex items-center gap-2 text-xs"><dt className="w-24 text-fog">{p.label}</dt><dd className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-vio" style={{ width: `${p.value}%` }} /></dd><dd className="w-8 text-right text-fog">{p.value}</dd></div>)}</dl>
      <div className="mt-3 flex flex-wrap gap-1.5">{m.sharedArtists.slice(0, 3).map((a) => <Badge key={a} className="bg-vio/20 text-vio-soft">{a}</Badge>)}{m.sharedGenres.slice(0, 3).map((g) => <Badge key={g}>{g}</Badge>)}</div>
    </>
  );
}
function MatchCard({ person, m, top }: { person: Profile; m: Match; top?: boolean }) {
  const follow = useFollow(person.id), first = person.display_name.split(" ")[0];
  return (
    <motion.article layout className={top ? "rounded-[2.5rem] bg-linear-to-br from-plum to-coal p-6 sm:col-span-2 sm:p-8 xl:col-span-3" : "rounded-3xl bg-coal p-5"}>
      <div className="flex items-center gap-4">
        <Link href={`/u/${person.username}`}><Avatar profile={person} size={top ? 80 : 48} /></Link>
        <div className="min-w-0 flex-1"><Link href={`/u/${person.username}`} className="display block truncate text-lg font-bold hover:underline">{person.display_name}</Link><p className="text-xs text-fog">@{person.username}{db().mode === "demo" && SAMPLE_IDS.has(person.id) && " · sample profile"}</p></div>
        <Ring value={m.score} size={top ? 104 : 64} />
      </div>
      {top && <p className="display mt-4 text-2xl font-extrabold sm:text-3xl">You and {first} share {m.score}% music compatibility.</p>}
      <Why m={m} />
      <Button size="sm" className="mt-4" variant={follow.following ? "soft" : "primary"} onClick={follow.toggle} loading={follow.busy}>{follow.label}</Button>
    </motion.article>
  );
}
export default function MatchPage() {
  const me = useMe(), qc = useQueryClient(), { mine } = useMyPersonality(), people = useCircle();
  const optIn = useAction(async (on: boolean) => { await db().update("profiles", { id: me.id }, { match_opt_in: on }); await qc.invalidateQueries({ queryKey: ["me"] }); }, [["circle"]]);
  const matches = mine && people ? people.flatMap((p) => (p.taste && p.profile.match_opt_in ? [{ person: p.profile, m: compatibility(mine.taste, p.taste) }] : [])).filter((x) => x.m.score > 0).sort((a, b) => b.m.score - a.m.score) : null;
  return (
    <>
      <h1 className="text-3xl font-extrabold sm:text-5xl">Find Your VYBEE</h1>
      <p className="mt-2 max-w-xl text-fog">People whose taste overlaps yours. Scores weigh artists and genres at 35% each, mood at 20% and listening hours at 10% (hours count once you both have plays).</p>
      {!me.match_opt_in ? (
        <Empty icon={<HeartHandshake />} title="Matching is off" action={<Button size="lg" loading={optIn.isPending} onClick={() => optIn.mutate(true)}>Turn on matching</Button>}>
          When it&apos;s on, others who also opted in can see your compatibility and taste summary: top genres, artists, moods and listening hours. Never your individual plays. You can switch it off at any time.
        </Empty>
      ) : (
        <>
          <div className="mt-3 max-w-xs"><Toggle label="Matching is on" checked onChange={(v) => optIn.mutate(v)} /></div>
          {!matches ? <Loading rows={4} className="mt-6 [&>*]:h-40" /> : !matches.length ? <Empty title="No matches yet">Add favourite artists and genres, or check back as more people join.</Empty>
            : <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{matches.map((x, i) => <MatchCard key={x.person.id} person={x.person} m={x.m} top={i === 0} />)}</div>}
        </>
      )}
    </>
  );
}
