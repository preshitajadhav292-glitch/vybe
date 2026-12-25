"use client";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/art";
import { useMe } from "@/components/providers";
import { Button, Empty, Loading } from "@/components/ui";
import { refresh, useAction, useProfiles } from "@/lib/data";
import { db } from "@/lib/db";
import type { Notification } from "@/lib/types";
import { ago, cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";

const TEXT: Record<string, (n: Notification) => string> = {
  follow: () => "started following you", follow_request: () => "asked to follow you", follow_accepted: () => "accepted your follow request",
  like: (n) => `reacted ${n.data.emoji ?? "♥"} to your post`, comment: (n) => `commented: “${n.data.body}”`,
  room_invite: (n) => `invited you to “${n.data.title}”`, playlist_invite: (n) => `added you as a collaborator on “${n.data.title}”`,
};
export default function ActivityPage() {
  const me = useMe(), qc = useQueryClient();
  const [limit, setLimit] = useState(30);
  const { data } = useQuery({ queryKey: ["notifications", "list", limit], queryFn: () => db().list("notifications", { eq: { user_id: me.id }, order: ["created_at", "desc"], limit }) });
  const people = useProfiles(data?.map((n) => n.actor_id) ?? []);
  const requests = useQuery({ queryKey: ["notifications", "requests"], queryFn: () => db().list("follows", { eq: { following_id: me.id, status: "pending" } }) }).data ?? [];
  const askers = useProfiles(requests.map((r) => r.follower_id));
  const answer = useAction(({ who, yes }: { who: string; yes: boolean }) => (yes ? db().update("follows", { follower_id: who, following_id: me.id }, { status: "accepted" }) : db().remove("follows", { follower_id: who, following_id: me.id })), [["notifications"], ["profile"]]);
  // Mark what's on screen as read, but keep it highlighted until you leave.
  const unread = data?.filter((n) => !n.read_at).length ?? 0;
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!unread) return;
    const t = setTimeout(() => {
      setFresh((s) => new Set([...s, ...data!.filter((n) => !n.read_at).map((n) => n.id)]));
      void Promise.all(data!.filter((n) => !n.read_at).map((n) => db().update("notifications", { id: n.id }, { read_at: new Date().toISOString() }))).then(() => refresh(qc, ["notifications"]));
    }, 800);
    return () => clearTimeout(t);
  }, [unread, data, qc]);
  const href = (n: Notification) => n.type === "room_invite" ? `/rooms/${n.data.room_id}?code=${n.data.code}` : n.type === "playlist_invite" ? `/playlist/${n.data.playlist_id}`
    : n.type === "like" || n.type === "comment" ? "/profile" : (people.get(n.actor_id ?? "") ? `/u/${people.get(n.actor_id ?? "")!.username}` : "/activity");
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-extrabold sm:text-5xl">Activity</h1>
      {requests.map((r) => (
        <div key={r.follower_id} className="mt-4 flex items-center gap-3 rounded-3xl bg-slab p-3"><Avatar profile={askers.get(r.follower_id)} /><span className="min-w-0 flex-1 text-sm"><b>{askers.get(r.follower_id)?.display_name}</b> wants to follow you</span>
          <Button size="sm" onClick={() => answer.mutate({ who: r.follower_id, yes: true })}>Accept</Button><Button size="sm" variant="ghost" onClick={() => answer.mutate({ who: r.follower_id, yes: false })}>Decline</Button></div>
      ))}
      <div className="mt-5">
        {!data ? <Loading /> : !data.length ? <Empty icon={<Bell />} title="Nothing yet">Follows, reactions and invites land here.</Empty> : data.map((n) => {
          const who = people.get(n.actor_id ?? "");
          return (
            <Link key={n.id} href={href(n)} className={cn("flex items-center gap-3 rounded-2xl p-3 hover:bg-slab", (!n.read_at || fresh.has(n.id)) && "bg-vio/10")}>
              <Avatar profile={who} /><span className="min-w-0 flex-1 text-sm break-words"><b>{who?.display_name ?? "Someone"}</b> {TEXT[n.type]?.(n) ?? n.type}<span className="block text-xs text-fog">{ago(n.created_at)}</span></span>
              {n.type === "room_invite" && <span className="rounded-full bg-vio px-3 py-1 text-xs font-bold">Join</span>}
            </Link>
          );
        })}
        {data?.length === limit && <Button variant="soft" className="mt-3 w-full" onClick={() => setLimit(limit + 30)}>Show more</Button>}
      </div>
    </div>
  );
}
