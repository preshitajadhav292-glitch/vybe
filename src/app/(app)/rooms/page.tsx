"use client";
import { KeyRound, Plus, Radio } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CreateRoom, RoomTile } from "@/components/rooms";
import { Button, Empty, Input, Section, Skeleton } from "@/components/ui";
import { useRooms } from "@/lib/data";

export default function Rooms() {
  const { data, isError, refetch } = useRooms(), router = useRouter();
  const [creating, setCreating] = useState(false), [code, setCode] = useState("");
  const [first, ...rest] = data ?? [];
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-3xl font-extrabold sm:text-5xl">Listen Together</h1><p className="mt-2 text-fog">One queue, one chat, everyone on their own speakers.</p></div>
        <Button size="lg" onClick={() => setCreating(true)}><Plus className="size-5" />Start a room</Button>
      </div>
      <form className="mt-6 flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); const c = code.trim().split("/").pop(); if (c) router.push(`/join/${encodeURIComponent(c)}`); }}>
        <div className="relative flex-1"><KeyRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-fog" /><Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Invite code or link" aria-label="Invite code or link" className="pl-10" /></div>
        <Button type="submit" variant="soft" disabled={!code.trim()}>Join</Button>
      </form>
      {isError && !data ? <Empty title="Couldn't load rooms" action={<Button onClick={() => refetch()}>Try again</Button>} />
        : !data ? <div className="mt-8 grid gap-4 md:grid-cols-2"><Skeleton className="h-72" /><Skeleton className="h-72" /></div>
        : !first ? <Empty icon={<Radio />} title="No rooms are open" action={<Button onClick={() => setCreating(true)}>Start the first one</Button>}>Pick a song, open the doors and send the link.</Empty>
        : <>
          <div className="mt-8"><RoomTile card={first} big /></div>
          {!!rest.length && <Section title="More rooms"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rest.map((c) => <RoomTile key={c.room.id} card={c} />)}</div></Section>}
        </>}
      {creating && <CreateRoom open onClose={() => setCreating(false)} />}
    </>
  );
}
