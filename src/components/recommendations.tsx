"use client";
import { ensureSongs, useAction } from "@/lib/data";
import { db } from "@/lib/db";
import { useRecommendations } from "@/lib/intel/hooks";
import type { Song } from "@/lib/types";
import { useMe } from "./providers";
import { Feedback, Rail, SongTile } from "./songs";
import { Empty, LinkButton, Section, Skeleton } from "./ui";

export function Recommendations({ only, limit }: { only?: string[]; limit?: number }) {
  const me = useMe(), recs = useRecommendations();
  const rate = useAction(async ({ song, category, value }: { song: Song; category: string; value: "like" | "dislike" | null }) => {
    await ensureSongs([song]);
    await db().upsert("recommendations", { user_id: me.id, song_id: song.id, category, feedback: value }, ["user_id", "song_id"]);
  }, [["history"]]);
  if (!recs) return <Section title="Made for you"><Rail>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}</Rail></Section>;
  const shown = recs.categories.filter((c) => !only || only.includes(c.id)).slice(0, limit);
  if (!shown.length) return <Empty title="Tell us what you like" action={<LinkButton href="/settings">Pick genres</LinkButton>}>Recommendations appear once you choose a few genres or play some songs.</Empty>;
  return shown.map((c) => (
    <Section key={c.id} title={c.title} hint={c.blurb}>
      <Rail>{c.picks.map((p) => <SongTile key={p.song.id} song={p.song} queue={c.picks.map((x) => x.song)} caption={p.reason}
        footer={<Feedback value={recs.feedback.get(p.song.id) ?? null} onChange={(value) => rate.mutate({ song: p.song, category: c.id, value })} />} />)}</Rail>
    </Section>
  ));
}
