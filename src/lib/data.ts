"use client";
// Domain reads and writes. UI code calls these; they call whichever Db driver is active.
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import type { ChannelStatus } from "@/lib/db/types";
import type { Participant, Profile, Room, Song } from "@/lib/types";
import { demoCatalog } from "@/lib/music/demo-catalog";
import { appleCatalog, appleSetup, appleStatus } from "@/lib/music/apple";
import { isStale } from "@/lib/music/youtube-format";
import { youtubeConfigured, youtubeLookup } from "@/lib/music/youtube";
import { errorText, groupBy } from "@/lib/utils";

export const byId = <T extends { id: string }>(rows: T[] = []) => new Map(rows.map((r) => [r.id, r]));
const uniq = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x))].sort();

export function useProfiles(ids: (string | null | undefined)[]) {
  const key = uniq(ids);
  return useQuery({ queryKey: ["profiles", key], placeholderData: keepPreviousData, queryFn: async () => byId(await db().list("profiles", { in: { id: key } })) }).data ?? new Map<string, Profile>();
}
const NO_SONGS = new Map<string, Song>();
export function useSongs(ids: (string | null | undefined)[]) {
  const key = uniq(ids);
  return useQuery({ queryKey: ["songs", key], staleTime: 300_000, placeholderData: keepPreviousData, queryFn: async () => byId(await listSongs(key)) }).data ?? NO_SONGS;
}
/** Saved song details by id. YouTube details past their 30 days are fetched again on the way. */
export async function listSongs(ids: string[]): Promise<Song[]> {
  const read = () => db().list("songs", { in: { id: ids }, limit: 1000 });
  const rows = await read(), stale = rows.filter((r) => isStale(r));
  if (!stale.length) return rows;
  try { await refreshYouTube(stale.map((s) => s.id)); return await read(); } catch { return rows; }
}
async function refreshYouTube(ids: string[]) {
  const d = db();
  if (d.mode === "supabase") return cacheSongs(ids);
  const fresh = byId(await youtubeLookup(ids.slice(0, 50).map((i) => i.slice("youtube:".length))));
  for (const id of ids.slice(0, 50)) {
    await d.update("songs", { id }, { ...(fresh.get(id) ?? { title: "Unavailable video", artist_name: "YouTube", artwork_url: null }), updated_at: new Date().toISOString() });
  }
}
/** Has the server fetch song details from their source and save them. */
async function cacheSongs(ids: string[]) {
  const storefront = ids.some((i) => i.startsWith("apple:")) ? ((await appleStatus()).storefront ?? "us") : "us";
  const res = await fetch("/api/catalog/cache", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids, storefront }) });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't save that song.");
}
export const useApple = () => useQuery({ queryKey: ["apple"], staleTime: 60_000, queryFn: async () => {
  const setup = await appleSetup();
  if (!setup.configured) return { configured: false, problem: setup.problem, authorized: false, canPlay: false, storefront: null as string | null };
  try { return { configured: true, problem: undefined, ...(await appleStatus()) }; }
  catch (e) { return { configured: true, problem: errorText(e), authorized: false, canPlay: false, storefront: null as string | null }; }
} }).data;

export function useDebounced<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return settled;
}
/** Whether this server has a YouTube key. Undefined while that's being checked. */
export const useYouTube = () => useQuery({ queryKey: ["youtube-status"], staleTime: Infinity, queryFn: youtubeConfigured }).data;

/** The built-in catalogue: Apple Music once it is connected, otherwise VYBEE's fictional demo songs. YouTube and Audius are searched alongside it. */
export function useCatalog() {
  const apple = useApple(), live = !!apple?.configured && apple.authorized;
  return { live, catalog: live ? appleCatalog : demoCatalog, source: live ? ("apple" as const) : ("demo" as const) };
}
/** Makes sure songs exist in our database before anything references them. */
export async function ensureSongs(songs: Song[]) {
  const d = db(), have = byId(await d.list("songs", { in: { id: songs.map((s) => s.id) } }));
  const missing = songs.filter((s) => !have.has(s.id));
  if (!missing.length) return;
  if (d.mode === "demo") {
    for (const s of missing) await d.insert("songs", { ...s, updated_at: new Date().toISOString() }).catch((e) => { if (!/already exists/i.test(errorText(e))) throw e; });
    return;
  }
  const external = missing.filter((s) => s.provider !== "demo").map((s) => s.id);
  if (!external.length) throw new Error("That song isn't in the catalogue yet. Run the seed to load the demo songs.");
  await cacheSongs(external);
}

/**
 * Subscribes to a realtime topic. `invalidate` lists the query keys to refetch when a table changes. After a dropped
 * connection comes back, everything under the topic is refetched so nothing that happened offline is missed.
 */
export function useLive(topic: string | null, invalidate: (table: string) => unknown[][], opts: { presence?: string; onBroadcast?: (e: string, p: Record<string, unknown>) => void; catchUp?: string[] } = {}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<ChannelStatus>("connecting");
  const [present, setPresent] = useState<string[]>([]);
  const fns = useRef({ invalidate, onBroadcast: opts.onBroadcast, catchUp: opts.catchUp });
  useEffect(() => { fns.current = { invalidate, onBroadcast: opts.onBroadcast, catchUp: opts.catchUp }; });
  const send = useRef<(e: string, p: Record<string, unknown>) => void>(() => {});
  const place = useRef("");
  useEffect(() => {
    if (!topic) return;
    // A room moves to a new channel when someone is removed. Everyone else shouldn't see that as a lost connection.
    const [kind, id] = topic.split(":"), moved = place.current === `${kind}:${id}`;
    place.current = `${kind}:${id}`;
    let dropped = false, joined = false;
    const seen = new Set<string>();
    const refetch = (table: string) => fns.current.invalidate(table).forEach((queryKey) => { seen.add(JSON.stringify(queryKey)); void qc.invalidateQueries({ queryKey }); });
    const ch = db().channel(topic, {
      onChange: (c) => refetch(c.table),
      onBroadcast: (e, p) => fns.current.onBroadcast?.(e, p),
      onPresence: opts.presence ? setPresent : undefined,
      onStatus: (s) => {
        if (!moved || s !== "connecting") setStatus(s);
        if (s === "reconnecting") dropped = true;
        // Anything that arrived between the first fetch and joining the channel would otherwise be missed.
        if (s === "live" && !joined) { joined = true; fns.current.catchUp?.forEach(refetch); }
        if (s === "live" && dropped) { dropped = false; seen.forEach((k) => void qc.invalidateQueries({ queryKey: JSON.parse(k) })); }
      },
    }, opts.presence);
    send.current = ch.send;
    const online = () => void qc.invalidateQueries();
    window.addEventListener("online", online);
    return () => { window.removeEventListener("online", online); send.current = () => {}; ch.close(); };
  }, [topic, opts.presence, qc]);
  return { status, present, send: (e: string, p: Record<string, unknown>) => send.current(e, p) };
}

/** A mutation that reports failures as a toast and refetches the listed keys. */
export function useAction<A>(fn: (a: A) => Promise<unknown>, keys: unknown[][] = [], done?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onError: (e) => toast.error(errorText(e)),
    onSuccess: () => { if (done) toast.success(done); },
    onSettled: () => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}
export const refresh = (qc: QueryClient, ...keys: unknown[][]) => keys.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));

export type RoomCard = { room: Room; song: Song | null; people: (Profile & { role: Participant["role"] })[] };
export async function loadRooms(rooms: Room[]): Promise<RoomCard[]> {
  const d = db();
  const parts = await d.list("room_participants", { in: { room_id: rooms.map((r) => r.id) }, limit: 1000 });
  const [profiles, songs] = await Promise.all([
    d.list("profiles", { in: { id: uniq(parts.map((p) => p.user_id)) } }).then(byId),
    listSongs(uniq(rooms.map((r) => r.current_song_id))).then(byId),
  ]);
  const inRoom = groupBy(parts, (p) => p.room_id);
  return rooms.map((room) => ({ room, song: songs.get(room.current_song_id ?? "") ?? null,
    people: (inRoom.get(room.id) ?? []).flatMap((p) => { const pr = profiles.get(p.user_id); return pr ? [{ ...pr, role: p.role }] : []; }) }));
}
export const useRooms = () => useQuery({ queryKey: ["rooms"], refetchInterval: 20_000, queryFn: async () => {
  // Every open room is touched at least once a minute, so one that has been quiet for five has nobody in it. Demo mode's sample rooms are always quiet.
  const awake = db().mode === "demo" ? undefined : { last_active_at: new Date(Date.now() - 300_000).toISOString() };
  const rooms = await db().list("listening_rooms", { isNull: ["ended_at"], gt: awake, order: ["last_active_at", "desc"], limit: 24 });
  return loadRooms(rooms);
} });
