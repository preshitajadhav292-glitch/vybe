"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useMe } from "@/components/providers";
import { db } from "@/lib/db";
import { describe } from "./dna";
import { useMyListening } from "./hooks";

/** Keeps the stored taste summary current, which is what profiles and matching read. An AI-written text is kept until rewritten. */
export function useMyPersonality() {
  const me = useMe(), mine = useMyListening(), qc = useQueryClient();
  const stored = useQuery({ queryKey: ["dna", me.id], queryFn: async () => (await db().list("music_personality", { eq: { user_id: me.id } }))[0] ?? null }).data;
  const key = mine && JSON.stringify(mine.taste);
  useEffect(() => {
    if (!mine || stored === undefined || !mine.taste.plays && !Object.keys(mine.taste.genres).length) return;
    if (stored && JSON.stringify(stored.taste.genres) === JSON.stringify(mine.taste.genres) && stored.taste.plays === mine.taste.plays) return;
    const text = stored?.source === "ai" ? { headline: stored.headline, summary: stored.summary, source: "ai" as const } : { ...describe(mine.taste), source: "rules" as const };
    void db().upsert("music_personality", { user_id: me.id, ...text, taste: mine.taste, computed_at: new Date().toISOString() }, ["user_id"]).then(() => qc.invalidateQueries({ queryKey: ["dna"] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures the taste
  }, [key, stored === undefined]);
  return { mine, stored };
}
