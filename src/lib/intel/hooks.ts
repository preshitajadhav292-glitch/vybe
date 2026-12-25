"use client";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useMe } from "@/components/providers";
import { db } from "@/lib/db";
import { demoSongs } from "@/lib/music/catalog";
import { groupBy } from "@/lib/utils";
import { buildTaste } from "./taste";
import { recommend } from "./recommend";

/** Everything the intelligence features read about the signed-in person. */
export function useMyListening() {
  const me = useMe();
  return useQuery({ queryKey: ["history", "mine", me.id], queryFn: async () => {
    const d = db();
    const [plays, saved, feedback] = await Promise.all([
      d.list("listening_history", { eq: { user_id: me.id }, order: ["played_at", "desc"], limit: 500 }),
      d.list("saved_songs", { eq: { user_id: me.id } }),
      d.list("recommendations", { eq: { user_id: me.id } }),
    ]);
    const referenced = [...new Set([...plays, ...saved, ...feedback].map((r) => r.song_id))].filter((id) => id.startsWith("apple:"));
    const songs = demoSongs.concat(await d.list("songs", { in: { id: referenced } }));
    const liked = feedback.filter((f) => f.feedback === "like").map((f) => f.song_id), disliked = feedback.filter((f) => f.feedback === "dislike").map((f) => f.song_id);
    const taste = buildTaste({ plays, saved: saved.map((s) => s.song_id), liked, disliked, songs, genres: me.prefs.favourite_genres, artists: me.prefs.favourite_artists });
    return { plays, saved, feedback, songs, liked, disliked, taste };
  } }).data;
}
export function useCircle() {
  const me = useMe();
  return useQuery({ queryKey: ["circle", me.id], queryFn: async () => {
    const d = db();
    const follows = await d.list("follows", { eq: { follower_id: me.id, status: "accepted" } });
    const following = new Set(follows.map((f) => f.following_id));
    const profiles = (await d.list("profiles", { limit: 60 })).filter((p) => p.id !== me.id);
    const ids = profiles.map((p) => p.id);
    const [taste, plays, saved] = await Promise.all([
      d.list("music_personality", { in: { user_id: ids } }),
      d.list("listening_history", { in: { user_id: [...following] }, order: ["played_at", "desc"], limit: 1000 }),
      d.list("saved_songs", { in: { user_id: ids }, limit: 1000 }),
    ]);
    const p = groupBy(plays, (x) => x.user_id), s = groupBy(saved, (x) => x.user_id), t = new Map(taste.map((x) => [x.user_id, x]));
    return profiles.map((x) => ({ id: x.id, name: x.display_name, profile: x, following: following.has(x.id), personality: t.get(x.id) ?? null,
      taste: t.get(x.id)?.taste ?? null, plays: p.get(x.id) ?? [], saved: (s.get(x.id) ?? []).map((y) => y.song_id) }));
  } }).data;
}
export function useRecommendations() {
  const mine = useMyListening(), people = useCircle();
  return useMemo(() => {
    if (!mine || !people) return null;
    const heard = new Map<string, number>(); mine.plays.forEach((p) => heard.set(p.song_id, (heard.get(p.song_id) ?? 0) + 1));
    return { categories: recommend({ catalogue: mine.songs, taste: mine.taste, heard, saved: new Set(mine.saved.map((s) => s.song_id)), liked: new Set(mine.liked), disliked: new Set(mine.disliked), people }),
      feedback: new Map(mine.feedback.map((f) => [f.song_id, f.feedback])) };
  }, [mine, people]);
}
