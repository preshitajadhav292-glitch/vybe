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
import { errorText, groupBy } from "@/lib/utils";

export const byId = <T extends { id: string }>(rows: T[] = []) => new Map(rows.map((r) => [r.id, r]));
const uniq = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x))].sort();

export function useProfiles(ids: (string | null | undefined)[]) {
  const key = uniq(ids);
  return useQuery({ queryKey: ["profiles", key], placeholderData: keepPreviousData, queryFn: async () => byId(await db().list("profiles", { in: { id: key } })) }).data ?? new Map<string, Profile>();
}
export function useSongs(ids: (string | null | undefined)[]) {
  const key = uniq(ids);
  return useQuery({ queryKey: ["songs", key], staleTime: 300_000, placeholderData: keepPreviousData, queryFn: async () => byId(await db().list("songs", { in: { id: key }, limit: 1000 })) }).data ?? new Map<string, Song>();
}
export const useApple = () => useQuery({ queryKey: ["apple"], staleTime: 60_000, queryFn: async () => {
  const setup = await appleSetup();
  if (!setup.configured) return { configured: false, problem: setup.problem, authorized: false, canPlay: false, storefront: null as string | null };
  try { return { configured: true, problem: undefined, ...(await appleStatus()) }; }
  catch (e) { return { configured: true, problem: errorText(e), authorized: false, canPlay: false, storefront: null as string | null }; }
} }).data;

/** The catalogue in use: Apple Music once it is connected, otherwise VYBE's fictional demo catalogue. */
export function useCatalog() {
  const apple = useApple(), live = !!apple?.configured && apple.authorized;
  return { live, catalog: live ? appleCatalog : demoCatalog, source: live ? ("apple" as const) : ("demo" as const) };
}
/** Makes sure songs exist in our database before anything references them. */
export async function ensureSongs(songs: Song[]) {
  const d = db(), have = byId(await d.list("songs", { in: { id: songs.map((s) => s.id) } }));
  const missing = songs.filter((s) => !have.has(s.id));
  if (!missing.length) return;
  if (d.mode === "demo") return d.insert("songs", missing);
  const apple = missing.filter((s) => s.provider === "apple").map((s) => s.id);
  if (!apple.length) throw new Error("That song isn't in the catalogue yet. Run the seed to load the demo songs.");
  const res = await fetch("/api/catalog/cache", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: apple, storefront: (await appleStatus()).storefront ?? "us" }) });
  if (!res.ok) throw new Error((await res.json()).error ?? "Couldn't save that song.");
}

/**
 * Subscribes to a realtime topic. `invalidate` lists the query keys to refetch when a table changes. After a dropped
 * connection comes back, everything under the topic is refetched so nothing that happened offline is missed.
 */
export function useLive(topic: string | null, invalidate: (table: string) => unknown[][], opts: { presence?: string; onBroadcast?: (e: string, p: Record<string, unknown>) => void } = {}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<ChannelStatus>("connecting");
  const [present, setPresent] = useState<string[]>([]);
  const fns = useRef({ invalidate, onBroadcast: opts.onBroadcast });
  useEffect(() => { fns.current = { invalidate, onBroadcast: opts.onBroadcast }; });
  const send = useRef<(e: string, p: Record<string, unknown>) => void>(() => {});
  useEffect(() => {
    if (!topic) return;
    let dropped = false;
    const seen = new Set<string>();
    const refetch = (table: string) => fns.current.invalidate(table).forEach((queryKey) => { seen.add(JSON.stringify(queryKey)); void qc.invalidateQueries({ queryKey }); });
    const ch = db().channel(topic, {
      onChange: (c) => refetch(c.table),
      onBroadcast: (e, p) => fns.current.onBroadcast?.(e, p),
      onPresence: opts.presence ? setPresent : undefined,
      onStatus: (s) => {
        setStatus(s);
        if (s === "reconnecting") dropped = true;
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
    d.list("songs", { in: { id: uniq(rooms.map((r) => r.current_song_id)) } }).then(byId),
  ]);
  const inRoom = groupBy(parts, (p) => p.room_id);
  return rooms.map((room) => ({ room, song: songs.get(room.current_song_id ?? "") ?? null,
    people: (inRoom.get(room.id) ?? []).flatMap((p) => { const pr = profiles.get(p.user_id); return pr ? [{ ...pr, role: p.role }] : []; }) }));
}
export const useRooms = () => useQuery({ queryKey: ["rooms"], refetchInterval: 20_000, queryFn: async () => {
  const rooms = await db().list("listening_rooms", { isNull: ["ended_at"], order: ["last_active_at", "desc"], limit: 24 });
  return loadRooms(rooms);
} });
