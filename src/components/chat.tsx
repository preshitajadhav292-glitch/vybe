"use client";
import { useQuery } from "@tanstack/react-query";
import { Flag, Music2, Send, SmilePlus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { db } from "@/lib/db";
import { ensureSongs, useAction, useProfiles, useSongs } from "@/lib/data";
import type { Message, Song } from "@/lib/types";
import { cn, groupBy, timeOfDay } from "@/lib/utils";
import { Artwork, Avatar } from "./art";
import { SongPicker } from "./feed";
import { useMe } from "./providers";
import { SongRow } from "./songs";
import { Button, Empty, IconButton, Loading, Modal } from "./ui";

export const EMOJI = ["❤️", "🔥", "😂", "🥹", "🙌", "💃"];
export type ChatScope = { room_id: string } | { conversation_id: string };

/** Who else is typing, from short-lived broadcast pings. */
export function useTyping(myId: string) {
  const [typing, setTyping] = useState<Record<string, { name: string; until: number }>>({});
  useEffect(() => { const t = setInterval(() => setTyping((x) => { const live = Object.entries(x).filter(([, v]) => v.until > Date.now()); return live.length === Object.keys(x).length ? x : Object.fromEntries(live); }), 1000); return () => clearInterval(t); }, []);
  return {
    names: Object.values(typing).map((t) => t.name),
    receive(event: string, p: Record<string, unknown>) { if (event === "typing" && p.id !== myId) setTyping((x) => ({ ...x, [p.id as string]: { name: String(p.name).slice(0, 40), until: Date.now() + 3000 } })); },
    clear: (id: string) => setTyping((x) => { if (!x[id]) return x; const y = { ...x }; delete y[id]; return y; }),
  };
}

export function Chat({ scope, onTyping, typing, muted, canModerate, placeholder, className, seenAt }: {
  scope: ChatScope; onTyping: () => void; typing: string[]; muted?: boolean; canModerate?: boolean; placeholder: string; className?: string; seenAt?: string;
}) {
  const me = useMe(), key = "room_id" in scope ? scope.room_id : scope.conversation_id;
  const [limit, setLimit] = useState(40), [text, setText] = useState(""), [song, setSong] = useState<Song | null>(null), [picking, setPicking] = useState(false), [active, setActive] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ["messages", key, limit], placeholderData: (p) => p, queryFn: async () => {
    const rows = await db().list("messages", { eq: scope as Partial<Message>, order: ["created_at", "desc"], limit: limit + 1 });
    const reactions = await db().list("message_reactions", { in: { message_id: rows.map((r) => r.id) }, limit: 1000 });
    return { rows: rows.slice(0, limit).reverse(), more: rows.length > limit, reactions: groupBy(reactions, (r) => r.message_id) };
  } });
  const people = useProfiles(data?.rows.map((r) => r.author_id) ?? []), songs = useSongs(data?.rows.map((r) => r.song_id) ?? []);
  const keys = [["messages", key]];
  const send = useAction(async (m: { body: string; song: Song | null }) => {
    if (m.song) await ensureSongs([m.song]);
    try { await db().insert("messages", { ...scope, author_id: me.id, body: m.body, song_id: m.song?.id ?? null }); }
    catch (e) { setText(m.body); setSong(m.song); throw e; }
  }, keys);
  const react = useAction(async ({ id, emoji }: { id: string; emoji: string }) => {
    setActive(null);
    const mine = data?.reactions.get(id)?.some((r) => r.user_id === me.id && r.emoji === emoji);
    if (mine) await db().remove("message_reactions", { message_id: id, user_id: me.id, emoji });
    else await db().insert("message_reactions", { message_id: id, user_id: me.id, emoji });
  }, keys);
  const remove = useAction((id: string) => db().rpc("delete_message", { p_id: id }), keys);
  const report = useAction((id: string) => db().insert("reports", { reporter_id: me.id, target_type: "message", target_id: id }), [], "Reported. Thank you.");

  const scroller = useRef<HTMLDivElement>(null), stick = useRef(true);
  const last = data?.rows.at(-1)?.id;
  useEffect(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [last, typing.length]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); const body = text.trim(); if (!body && !song) return;
    stick.current = true; send.mutate({ body, song }); setText(""); setSong(null);
  };
  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div ref={scroller} role="log" aria-label="Messages" aria-live="polite" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
        {!data ? <Loading rows={4} /> : !data.rows.length ? <Empty title="Say the first thing">Messages show up here as they are sent.</Empty> : null}
        {data?.more && <div className="text-center"><Button variant="ghost" size="sm" onClick={() => { stick.current = false; setLimit(limit + 40); }}>Earlier messages</Button></div>}
        {data?.rows.map((m, i) => {
          const who = people.get(m.author_id), mine = m.author_id === me.id, grouped = data.rows[i - 1]?.author_id === m.author_id && Date.parse(m.created_at) - Date.parse(data.rows[i - 1].created_at) < 240000;
          const unread = seenAt && !mine && m.created_at > seenAt && !(data.rows[i - 1]?.created_at > seenAt);
          const s = songs.get(m.song_id ?? ""), rx = [...groupBy(data.reactions.get(m.id) ?? [], (r) => r.emoji)];
          return (
            <div key={m.id}>
              {unread && <p className="my-2 flex items-center gap-2 text-xs font-bold text-vio-soft before:h-px before:flex-1 before:bg-vio/40 after:h-px after:flex-1 after:bg-vio/40">New</p>}
              <div className={cn("group flex gap-2.5 rounded-xl px-1 py-0.5 hover:bg-slab/60", !grouped && "mt-2")}>
                <span className="w-8 shrink-0">{!grouped && <Avatar profile={who} size={32} />}</span>
                <div className="min-w-0 flex-1">
                  {!grouped && <p className="text-xs text-fog"><b className={cn("text-[13px]", mine ? "text-vio-soft" : "text-paper")}>{who?.display_name ?? "…"}</b> {timeOfDay(m.created_at)}</p>}
                  {m.deleted_at ? <p className="text-sm text-fog italic">Message removed</p> : m.body && <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{m.body}</p>}
                  {s && !m.deleted_at && <div className="mt-1 rounded-2xl bg-slab"><SongRow song={s} /></div>}
                  {!!rx.length && <div className="mt-1 flex flex-wrap gap-1">{rx.map(([emoji, list]) => <button key={emoji} aria-label={`${emoji} ${list.length}`} aria-pressed={list.some((r) => r.user_id === me.id)} onClick={() => react.mutate({ id: m.id, emoji })} className="rounded-full bg-raise px-2 py-0.5 text-xs aria-pressed:bg-vio/30 aria-pressed:ring-1 aria-pressed:ring-vio">{emoji} {list.length}</button>)}</div>}
                  {active === m.id && <div className="mt-1 flex flex-wrap gap-1 rounded-full bg-raise p-1">{EMOJI.map((e) => <button key={e} aria-label={`React ${e}`} onClick={() => react.mutate({ id: m.id, emoji: e })} className="size-8 rounded-full hover:bg-line">{e}</button>)}</div>}
                </div>
                {!m.deleted_at && (
                  <div className="flex h-7 shrink-0 items-start opacity-100 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                    <IconButton className="size-7" label="React" onClick={() => setActive(active === m.id ? null : m.id)}><SmilePlus /></IconButton>
                    {(mine || canModerate) ? <IconButton className="size-7" label="Delete message" onClick={() => remove.mutate(m.id)}><Trash2 /></IconButton>
                      : <IconButton className="size-7" label="Report message" onClick={() => report.mutate(m.id)}><Flag /></IconButton>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p aria-live="polite" className="h-5 truncate px-1 text-xs text-fog">{typing.length ? `${typing.slice(0, 2).join(" and ")}${typing.length > 2 ? " and others" : ""} ${typing.length === 1 ? "is" : "are"} typing…` : ""}</p>
      {muted ? <p className="rounded-2xl bg-slab p-3 text-center text-sm text-fog">A moderator has muted you in this room.</p> : (
        <form onSubmit={submit}>
          {song && <div className="mb-2 flex items-center gap-2 rounded-2xl bg-slab p-2"><Artwork song={song} className="size-9 rounded-lg" /><span className="min-w-0 flex-1 truncate text-sm">{song.title} · {song.artist_name}</span><IconButton label="Remove song" onClick={() => setSong(null)}><X /></IconButton></div>}
          <div className="flex items-center gap-1 rounded-full border border-line bg-slab pr-1.5 pl-1.5 focus-within:border-vio">
            <IconButton label="Share a song" onClick={() => setPicking(true)}><Music2 /></IconButton>
            <input value={text} onChange={(e) => { setText(e.target.value); onTyping(); }} maxLength={1000} placeholder={placeholder} aria-label={placeholder} className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" />
            <button type="submit" aria-label="Send" disabled={!text.trim() && !song} className="grid size-8 place-items-center rounded-full bg-vio disabled:opacity-30"><Send className="size-4" /></button>
          </div>
        </form>
      )}
      <Modal open={picking} onClose={() => setPicking(false)} title="Share a song"><SongPicker onPick={(s) => { setSong(s); setPicking(false); }} /></Modal>
    </div>
  );
}
/** Throttles outgoing typing pings. */
export function useTypingPing(send: (e: string, p: Record<string, unknown>) => void) {
  const me = useMe(), at = useRef(0);
  return () => { if (Date.now() - at.current > 1500) { at.current = Date.now(); send("typing", { id: me.id, name: me.display_name }); } };
}
