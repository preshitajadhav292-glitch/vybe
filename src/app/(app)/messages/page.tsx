"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, MessageCircle, PenSquare } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Avatar } from "@/components/art";
import { Chat, useTyping, useTypingPing } from "@/components/chat";
import { useMe } from "@/components/providers";
import { Button, Empty, Input, Loading, Modal } from "@/components/ui";
import { byId, useAction, useLive } from "@/lib/data";
import { db } from "@/lib/db";
import type { Profile } from "@/lib/types";
import { ago, cn } from "@/lib/utils";

function useInbox() {
  const me = useMe();
  return useQuery({ queryKey: ["conversations", "list"], refetchInterval: 20_000, queryFn: async () => {
    const d = db(), mine = await d.list("conversation_members", { eq: { user_id: me.id } });
    const ids = mine.map((m) => m.conversation_id);
    const [convs, members] = await Promise.all([d.list("conversations", { in: { id: ids }, order: ["last_message_at", "desc"] }), d.list("conversation_members", { in: { conversation_id: ids } })]);
    const people = byId(await d.list("profiles", { in: { id: members.map((m) => m.user_id) } }));
    const lasts = await Promise.all(convs.map((c) => d.list("messages", { eq: { conversation_id: c.id }, order: ["created_at", "desc"], limit: 1 })));
    const read = new Map(mine.map((m) => [m.conversation_id, m.last_read_at]));
    return convs.map((c, i) => ({ id: c.id, last: lasts[i][0], readAt: read.get(c.id)!, unread: lasts[i][0]?.author_id !== me.id && Date.parse(c.last_message_at) > Date.parse(read.get(c.id)!),
      other: people.get(members.find((m) => m.conversation_id === c.id && m.user_id !== me.id)?.user_id ?? "") as Profile | undefined }));
  } }).data;
}

function Thread({ id, other, readAt, latest }: { id: string; other?: Profile; readAt?: string; latest?: string }) {
  const me = useMe(), qc = useQueryClient(), typing = useTyping(me.id);
  const [seenAt] = useState(readAt); // keep the "New" divider where it was when the thread opened
  const { send, present, status } = useLive(`dm:${id}`, () => [["messages", id], ["conversations"]], { presence: me.id, onBroadcast: typing.receive });
  const ping = useTypingPing(send);
  useEffect(() => {
    void db().update("conversation_members", { conversation_id: id, user_id: me.id }, { last_read_at: new Date().toISOString() }).then(() => qc.invalidateQueries({ queryKey: ["conversations"] }));
  }, [id, latest, me.id, qc]);
  const online = !!other && present.includes(other.id);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-line pb-3">
        <Link href="/messages" className="grid size-9 place-items-center rounded-full hover:bg-raise md:hidden" aria-label="Back to conversations"><ChevronLeft /></Link>
        <Link href={other ? `/u/${other.username}` : "#"} className="flex min-w-0 items-center gap-3"><Avatar profile={other} online={online} /><span className="min-w-0"><b className="block truncate">{other?.display_name}</b><span className="block text-xs text-fog">{status !== "live" ? "Reconnecting…" : online ? "In this chat now" : `@${other?.username ?? ""}`}</span></span></Link>
      </header>
      <Chat scope={{ conversation_id: id }} onTyping={ping} typing={typing.names} seenAt={seenAt} placeholder={`Message ${other?.display_name ?? ""}`} className="flex-1 pt-2" />
    </div>
  );
}

function Messages() {
  const me = useMe(), router = useRouter(), params = useSearchParams(), inbox = useInbox();
  const open = params.get("c");
  const [composing, setComposing] = useState(false), [q, setQ] = useState("");
  const people = useQuery({ queryKey: ["people", q], enabled: composing, queryFn: () => db().list("profiles", { search: { columns: ["username", "display_name"], text: q }, limit: 12 }) }).data?.filter((p) => p.id !== me.id);
  const start = useAction(async (user: string) => { const c = await db().rpc("start_conversation", { p_user: user }); setComposing(false); router.push(`/messages?c=${c}`); }, [["conversations"]]);
  const active = inbox?.find((c) => c.id === open);
  return (
    <div className="flex h-[calc(100dvh-16.5rem)] min-h-96 gap-4 lg:h-[calc(100dvh-10rem)]">
      <aside className={cn("min-w-0 flex-col md:flex md:w-72 md:shrink-0", open ? "hidden" : "flex flex-1 md:flex-none")}>
        <div className="mb-3 flex items-center justify-between"><h1 className="text-2xl font-extrabold">Messages</h1><Button size="sm" variant="soft" onClick={() => setComposing(true)}><PenSquare className="size-4" />New</Button></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!inbox ? <Loading /> : !inbox.length ? <Empty icon={<MessageCircle />} title="No conversations">Send someone a song to start one.</Empty> : inbox.map((c) => (
            <Link key={c.id} href={`/messages?c=${c.id}`} aria-current={c.id === open ? "page" : undefined} className={cn("flex items-center gap-3 rounded-2xl p-2.5 hover:bg-slab", c.id === open && "bg-raise")}>
              <Avatar profile={c.other} />
              <span className="min-w-0 flex-1"><span className="flex justify-between gap-2"><b className="truncate text-sm">{c.other?.display_name}</b><span className="shrink-0 text-xs text-fog">{c.last && ago(c.last.created_at)}</span></span>
                <span className={cn("block truncate text-[13px]", c.unread ? "font-semibold text-paper" : "text-fog")}>{c.last ? (c.last.deleted_at ? "Message removed" : c.last.body || "Shared a song") : "Say hello"}</span></span>
              {c.unread && <span aria-label="Unread" className="size-2.5 rounded-full bg-vio" />}
            </Link>
          ))}
        </div>
      </aside>
      <section className={cn("min-w-0 flex-1 flex-col rounded-3xl bg-coal p-4", open ? "flex" : "hidden md:flex")}>
        {open && inbox ? (active ? <Thread key={open} id={open} other={active.other} readAt={active.readAt} latest={active.last?.id} /> : <Empty title="Conversation not found" />) : <Empty icon={<MessageCircle />} title="Pick a conversation" />}
      </section>
      <Modal open={composing} onClose={() => setComposing(false)} title="New message">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" />
        <div className="mt-2 max-h-72 overflow-y-auto">{people?.map((p) => <button key={p.id} onClick={() => start.mutate(p.id)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-raise"><Avatar profile={p} /><span><b className="block">{p.display_name}</b><span className="text-xs text-fog">@{p.username}</span></span></button>)}</div>
      </Modal>
    </div>
  );
}
export default function Page() { return <Suspense><Messages /></Suspense>; }
