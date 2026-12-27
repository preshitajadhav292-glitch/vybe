"use client";
import { useQuery } from "@tanstack/react-query";
import { Flag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Empty, Loading, Modal } from "@/components/ui";
import { useAction } from "@/lib/data";
import { db } from "@/lib/db";
import type { OpenReport } from "@/lib/db/types";
import { ago, plural } from "@/lib/utils";

const WHAT: Record<OpenReport["target_type"], string> = { message: "Message", post: "Post", comment: "Comment", room: "Room", user: "Person" };
export default function Reports() {
  const moderator = useQuery({ queryKey: ["reports", "allowed"], queryFn: () => db().rpc("am_moderator", {}) }).data;
  const reports = useQuery({ queryKey: ["reports", "open"], enabled: moderator === true, refetchInterval: 60_000, queryFn: () => db().rpc("open_reports", {}) }).data;
  const [removing, setRemoving] = useState<OpenReport | null>(null);
  const handle = useAction(async ({ id, remove }: { id: string; remove: boolean }) => { await db().rpc("handle_report", { p_id: id, p_remove: remove }); setRemoving(null); }, [["reports", "open"]], "Done");
  if (moderator === undefined) return <Loading rows={4} />;
  if (!moderator) return <Empty icon={<Flag />} title="Only moderators can see reports">Moderators are added in the database, not in the app.</Empty>;
  // Several people can report the same thing. It's shown once, and answering it answers them all.
  const shown = reports && [...new Map(reports.map((r) => [r.target_type + r.target_id, r])).values()];
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-extrabold sm:text-5xl">Reports</h1>
      <div className="mt-6 space-y-3">
        {!shown ? <Loading rows={4} /> : !shown.length ? <Empty icon={<Flag />} title="Nothing to look at">New reports appear here.</Empty> : shown.map((r) => (
          <article key={r.id} className="rounded-3xl bg-coal p-4">
            <p className="flex flex-wrap items-center gap-2 text-sm"><Badge>{WHAT[r.target_type]}</Badge>
              {r.person.username ? <Link href={`/u/${r.person.username}`} className="font-bold hover:underline">{r.person.display_name} <span className="font-normal text-fog">@{r.person.username}</span></Link> : <b>Deleted account</b>}
              <span className="text-fog">{r.place && `in ${r.place} · `}{plural(r.times, "report")} · {ago(r.created_at)}</span></p>
            <p className="mt-3 break-words whitespace-pre-wrap">{r.body || <span className="text-fog">A shared song, no text</span>}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" variant="soft" onClick={() => handle.mutate({ id: r.id, remove: false })}>Nothing wrong</Button>
              {r.target_type !== "user" && <Button size="sm" variant="danger" onClick={() => setRemoving(r)}>{r.target_type === "room" ? "Close the room" : "Take it down"}</Button>}
            </div>
          </article>
        ))}
      </div>
      <Modal open={!!removing} onClose={() => setRemoving(null)} title={removing?.target_type === "room" ? "Close this room?" : "Take this down?"} description="This can't be undone.">
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" loading={handle.isPending} onClick={() => handle.mutate({ id: removing!.id, remove: true })}>{removing?.target_type === "room" ? "Close it" : "Take it down"}</Button></div>
      </Modal>
    </div>
  );
}
