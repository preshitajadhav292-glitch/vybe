"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronUp, DoorOpen, Ellipsis, Headphones, Lock, Pause, Play, Power, RefreshCw, Share2, Shield, SkipForward, UserPlus, VolumeX, X, ArrowUpToLine, Crown } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Artwork, Avatar, Bars, SourceTag } from "@/components/art";
import { Chat, useTyping, useTypingPing } from "@/components/chat";
import { SongPicker } from "@/components/feed";
import { Contained } from "@/components/contained";
import { useMe } from "@/components/providers";
import { ShareDialog } from "@/components/share";
import { SongMenu } from "@/components/songs";
import { Badge, Button, Chip, Empty, IconButton, LinkButton, Loading, Menu, Modal, Skeleton } from "@/components/ui";
import { Visualizer } from "@/components/visualizer";
import { byId, ensureSongs, useAction, useLive, useProfiles, useSongs } from "@/lib/data";
import { db } from "@/lib/db";
import type { RoomAction } from "@/lib/db/types";
import { genre } from "@/lib/music/genres";
import { canSync, roomPosition, usePlayer } from "@/lib/player";
import { EMOJI } from "@/lib/reactions";
import type { Participant, QueueItem, Room, RoomInvite, Song } from "@/lib/types";
import { cn, clock, errorText, plural } from "@/lib/utils";

type Burst = { key: number; emoji: string; x: number };

function useRoom(id: string, code: string | null) {
  const me = useMe(), qc = useQueryClient();
  const [joinError, setJoinError] = useState<string | null>(null), [joined, setJoined] = useState(false), [visit, setVisit] = useState(0);
  useEffect(() => {
    let live = true;
    db().rpc("join_room", { p_room: id, p_code: code }).then((ok) => { 
      if (!live) return;
      // What's saved from an earlier visit still says "not in this room", so start fresh.
      if (ok) { qc.removeQueries({ queryKey: ["room", id] }); setJoined(true); } else setJoinError(code ? "This invite link was cancelled or has expired. Ask the host for a new one." : "You need an invitation to join this room."); }, (e) => live && setJoinError(errorText(e)));
    return () => { live = false; };
  }, [id, code, visit, qc]);
  const query = useQuery({ queryKey: ["room", id], enabled: joined, refetchInterval: 15_000, queryFn: async () => {
    const d = db();
    const [rooms, parts, queue, invite] = await Promise.all([
      d.list("listening_rooms", { eq: { id } }),
      d.list("room_participants", { eq: { room_id: id }, order: ["joined_at", "asc"] }),
      d.list("room_queue", { eq: { room_id: id }, in: { status: ["playing", "queued", "suggested"] }, order: ["position", "asc"], limit: 100 }),
      d.list("room_invites", { eq: { room_id: id } }),
    ]);
    const votes = await d.list("queue_votes", { eq: { user_id: me.id }, in: { item_id: queue.map((q) => q.id) } });
    return { room: rooms[0] ?? null, parts, queue, invite: invite[0] ?? null, voted: new Set(votes.map((v) => v.item_id)) };
  } });
  // Tell the server we're still here, so abandoned browsers drop off the list.
  useEffect(() => {
    if (!joined) return;
    const beat = () => void db().rpc("room_heartbeat", { p_room: id }).catch(() => {}), seen = () => { if (!document.hidden) beat(); };
    const t = setInterval(beat, 30_000);
    document.addEventListener("visibilitychange", seen); // a laptop or phone that was asleep
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", seen); };
  }, [joined, id]);
  return { ...query, joined, joinError, rejoin: () => { setJoined(false); setJoinError(null); setVisit((n) => n + 1); } };
}

function Reactions({ bursts }: { bursts: Burst[] }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <AnimatePresence>{bursts.map((b) => <motion.span key={b.key} initial={{ opacity: 0, y: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 1, 0], y: -320, scale: 1.4, x: [0, 14, -10, 6] }} transition={{ duration: 2.6, ease: "easeOut" }} className="absolute bottom-4 text-3xl" style={{ left: `${b.x}%` }}>{b.emoji}</motion.span>)}</AnimatePresence>
    </div>
  );
}

function Clock({ room, song }: { room: Room; song: Song }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const at = Math.min(roomPosition(room), song.duration_ms);
  return (
    <div className="mx-auto mt-4 flex w-full max-w-md items-center gap-3 text-xs text-fog tabular-nums">
      <span>{clock(at)}</span>
      <div role="progressbar" aria-label="Room position" aria-valuenow={Math.round(at / 1000)} aria-valuemax={Math.round(song.duration_ms / 1000)} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-paper transition-[width] duration-500" style={{ width: `${(at / song.duration_ms) * 100}%` }} /></div>
      <span>{clock(song.duration_ms)}</span>
    </div>
  );
}

function RoomView() {
  const { id } = useParams<{ id: string }>(), me = useMe(), router = useRouter();
  const code = useSearchParams().get("code");
  const { data, joinError, joined, rejoin } = useRoom(id, code);
  const room = data?.room, parts = data?.parts ?? [], queue = data?.queue ?? [];
  const mine = parts.find((p) => p.user_id === me.id), role = mine?.role ?? "listener", controls = role !== "listener";
  const people = useProfiles([...parts.map((p) => p.user_id), ...queue.map((q) => q.added_by)]);
  const songs = useSongs([...queue.map((q) => q.song_id), room?.current_song_id]);
  const current = songs.get(room?.current_song_id ?? "") ?? null;
  const link = usePlayer((s) => s.room), tunedIn = link?.id === id, playing = usePlayer((s) => s.playing);
  const [panel, setPanel] = useState<"chat" | "queue" | "people">("chat");
  const [adding, setAdding] = useState(false), [sharing, setSharing] = useState(false), [inviting, setInviting] = useState(false), [confirmEnd, setConfirmEnd] = useState(false);
  const [bursts, setBursts] = useState<Burst[]>([]), [activity, setActivity] = useState("");
  const typing = useTyping(me.id), burstKey = useRef(0);

  const burst = useCallback((emoji: string, who: string) => {
    const key = ++burstKey.current;
    setBursts((b) => [...b.slice(-20), { key, emoji, x: 5 + Math.random() * 85 }]);
    setActivity(`${who} reacted ${emoji}`);
    setTimeout(() => setBursts((b) => b.filter((x) => x.key !== key)), 2800);
  }, []);
  const { present, send, status } = useLive(joined && mine && room ? `room:${id}:${room.live_epoch ?? 0}` : null,
    (t) => (t === "messages" || t === "message_reactions" ? [["messages", id]] : [["room", id]]),
    { presence: me.id, catchUp: ["messages", "listening_rooms"], onBroadcast: (e, p) => { typing.receive(e, p); if (e === "reaction" && EMOJI.includes(String(p.emoji))) burst(String(p.emoji), String(p.name).slice(0, 40)); } });
  const ping = useTypingPing(send);

  // Keep a tuned-in player in step with the room.
  const stamp = room && `${room.current_item_id}|${room.is_playing}|${room.started_at}|${room.paused_ms}|${current?.id}`;
  useEffect(() => {
    if (!room || !tunedIn) return;
    if (room.ended_at) { usePlayer.getState().leaveRoom(); return; }
    if (room.current_song_id && !current) return; // wait for the song details
    void usePlayer.getState().followRoom({ id, title: room.title, room, song: current });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamp` is the parts of the room that affect playback
  }, [stamp, tunedIn, room?.ended_at]);

  // When the song runs out, any member asks the server to move on. The server checks its own clock.
  useEffect(() => {
    if (!room?.is_playing || !current || !room.current_item_id) return;
    const wait = Math.max(0, current.duration_ms - roomPosition(room)) + 400 + Math.random() * 600;
    const t = setTimeout(() => void db().rpc("room_control", { p_room: id, p_action: "advance", p_item: room.current_item_id }).catch(() => {}), wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- same as above
  }, [stamp]);

  // A video that can't play here: say so for a moment, then tell the room. The host's or a moderator's word skips it, or half the room's.
  const unplayable = usePlayer((s) => s.unplayable), stuck = tunedIn && !!current && unplayable === current.id ? room?.current_item_id : null;
  useEffect(() => {
    if (!stuck) return;
    const t = setTimeout(() => {
      toast(controls ? "Skipped a video that can't be played." : "This video can't play for you. If it's the same for half the room, it's skipped.");
      void db().rpc("room_control", { p_room: id, p_action: "unplayable", p_item: stuck }).catch(() => {});
    }, 4000);
    return () => clearTimeout(t);
  }, [stuck, controls, id]);

  // Removed by a moderator: stop the audio.
  const removed = !!data && joined && !mine && !room?.ended_at;
  useEffect(() => { if (removed && tunedIn) usePlayer.getState().leaveRoom(); }, [removed, tunedIn]);

  const key = [["room", id]];
  const control = useAction((a: { action: RoomAction; item?: string }) => db().rpc("room_control", { p_room: id, p_action: a.action, p_item: a.item ?? null }), key);
  const moderate = useAction((a: { user: string; action: "mute" | "unmute" | "promote" | "demote" | "remove" }) => db().rpc("room_moderate", { p_room: id, p_user: a.user, p_action: a.action }), key);
  const add = useAction(async (s: Song) => { await ensureSongs([s]); await db().rpc("room_add_song", { p_room: id, p_song: s.id }); toast.success(room?.queue_mode === "suggest" && !controls ? "Suggested. A moderator can add it." : "Added to the queue"); }, key);
  const vote = useAction((q: QueueItem) => (data!.voted.has(q.id) ? db().remove("queue_votes", { item_id: q.id, user_id: me.id }) : db().insert("queue_votes", { item_id: q.id, user_id: me.id })), key);
  const leave = useAction(async () => { usePlayer.getState().leaveRoom(); await db().rpc("leave_room", { p_room: id }); router.push("/rooms"); }, [["rooms"]]);
  const end = useAction(async () => { usePlayer.getState().leaveRoom(); await db().rpc("end_room", { p_room: id }); router.push("/rooms"); }, [["rooms"]], "Room closed");

  if (joinError) return <Empty icon={<Lock />} title="Can't join this room" action={<span className="flex gap-2"><Button onClick={rejoin}>Try again</Button><LinkButton href="/rooms">See open rooms</LinkButton></span>}>{joinError}</Empty>;
  if (!data) return <div className="grid gap-4 lg:grid-cols-[16rem_1fr_22rem]"><Skeleton className="h-96" /><Skeleton className="h-[32rem]" /><Skeleton className="h-96" /></div>;
  // A private room disappears for someone who was removed, so this comes before "ended".
  if (removed) return <Empty title="You're no longer in this room" action={<span className="flex gap-2"><Button onClick={rejoin}>Rejoin</Button><LinkButton href="/rooms">See open rooms</LinkButton></span>}>You were away for a while, or a moderator removed you.</Empty>;
  if (!room || room.ended_at) return <Empty icon={<DoorOpen />} title="This room has ended" action={<LinkButton href="/rooms">See open rooms</LinkButton>} />;

  const upNext = queue.filter((q) => q.status === "queued"), suggestions = queue.filter((q) => q.status === "suggested");
  const host = people.get(room.host_id), hue = genre(current?.genres[0] ?? "")?.hue ?? room.hue;
  const react = (emoji: string) => { burst(emoji, "You"); send("reaction", { emoji, name: me.display_name }); };
  const sorted = [...parts].sort((a, b) => Number(present.includes(b.user_id)) - Number(present.includes(a.user_id)));

  const person = (p: Participant) => {
    const who = people.get(p.user_id), online = present.includes(p.user_id), canAct = controls && p.user_id !== me.id && p.role !== "host" && !(role === "moderator" && p.role === "moderator");
    return (
      <li key={p.user_id} className={cn("flex items-center gap-2.5 py-1.5", !online && "opacity-55")}>
        <Link href={who ? `/u/${who.username}` : "#"}><Avatar profile={who} size={34} online={online} /></Link>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{who?.display_name}{p.user_id === me.id && " (you)"}</span>
        {p.role === "host" && <Crown className="size-4 text-amber-300" aria-label="Host" />}{p.role === "moderator" && <Shield className="size-4 text-vio-soft" aria-label="Moderator" />}{p.muted && <VolumeX className="size-4 text-fog" aria-label="Muted" />}
        {canAct && <Menu trigger={<button aria-label={`Manage ${who?.display_name}`} className="grid size-7 place-items-center rounded-full text-fog hover:bg-raise"><Ellipsis className="size-4" /></button>} items={[
          { label: p.muted ? "Unmute in chat" : "Mute in chat", onSelect: () => moderate.mutate({ user: p.user_id, action: p.muted ? "unmute" : "mute" }) },
          role === "host" && { label: p.role === "moderator" ? "Remove moderator" : "Make moderator", onSelect: () => moderate.mutate({ user: p.user_id, action: p.role === "moderator" ? "demote" : "promote" }) },
          { label: "Remove from room", danger: true, onSelect: () => moderate.mutate({ user: p.user_id, action: "remove" }) },
        ]} />}
      </li>
    );
  };
  const queueRow = (q: QueueItem, i: number) => {
    const s = songs.get(q.song_id); if (!s) return null;
    return (
      <motion.li layout key={q.id} className="flex items-center gap-2.5 py-1.5">
        {q.status === "queued" && <span className="w-4 text-xs text-fog">{i + 1}</span>}
        <Artwork song={s} className="size-10 rounded-lg" />
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.title}</span><span className="block truncate text-xs text-fog">{s.artist_name} · {people.get(q.added_by ?? "")?.display_name ?? "someone"}</span></span>
        <button aria-label={`Upvote ${s.title}`} aria-pressed={data.voted.has(q.id)} onClick={() => vote.mutate(q)} className="flex h-8 items-center gap-0.5 rounded-full px-2 text-xs font-bold text-fog hover:bg-raise aria-pressed:text-vio-soft"><ChevronUp className="size-4" />{q.vote_count || ""}</button>
        {controls && q.status === "suggested" && <IconButton label="Add to queue" onClick={() => control.mutate({ action: "approve", item: q.id })}><Check /></IconButton>}
        {controls && <Menu trigger={<button aria-label={`Manage ${s.title}`} className="grid size-7 place-items-center rounded-full text-fog hover:bg-raise"><Ellipsis className="size-4" /></button>} items={[
          q.status === "queued" && { label: "Play now", icon: <Play />, onSelect: () => control.mutate({ action: "play_item", item: q.id }) },
          q.status === "queued" && { label: "Move to top", icon: <ArrowUpToLine />, onSelect: () => control.mutate({ action: "top", item: q.id }) },
          { label: "Remove", icon: <X />, danger: true, onSelect: () => control.mutate({ action: "remove", item: q.id }) },
        ]} />}
      </motion.li>
    );
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[15rem_minmax(0,1fr)_22rem]">
      {/* Left: the room and who's in it */}
      <aside className="order-2 lg:order-3 xl:order-1">
        <div className="hidden xl:block">
          <h1 className="text-2xl font-extrabold break-words">{room.title}</h1>
          <p className="mt-1 text-sm text-fog">{room.description}</p>
          <p className="mt-2 flex flex-wrap gap-1.5"><Badge>{room.is_private ? <><Lock className="size-3" />Private</> : "Public"}</Badge><Badge>Hosted by {host?.display_name}</Badge></p>
        </div>
        <div className="rounded-3xl bg-coal p-4 xl:mt-4">
          <div className="flex items-center justify-between"><h2 className="font-bold">{plural(parts.length, "listener")}</h2><IconButton label="Invite friends" onClick={() => setInviting(true)}><UserPlus /></IconButton></div>
          <ul className="max-h-72 overflow-y-auto">{sorted.map(person)}</ul>
          {db().mode === "demo" && <p className="mt-2 text-xs text-fog">Faded people are sample listeners, not really online. Open a second tab with another account to listen together.</p>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="soft" size="sm" onClick={() => leave.mutate(undefined)}><DoorOpen className="size-4" />Leave</Button>
          {role === "host" && <Button variant="danger" size="sm" onClick={() => setConfirmEnd(true)}><Power className="size-4" />End room</Button>}
        </div>
      </aside>

      {/* Centre: what's playing */}
      <section aria-label="Now playing in this room" className="relative order-1 min-w-0 overflow-hidden rounded-[2.5rem] p-5 text-center sm:p-8 lg:row-span-2 xl:order-2 xl:row-span-1" style={{ background: `linear-gradient(170deg, hsl(${hue} 50% 24%), #0d0b14 75%)` }}>
        <Reactions bursts={bursts} />
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-bold">{room.is_playing ? <><Bars playing className="text-mint" />Live</> : "Paused"}{status !== "live" && <Badge className="text-amber-300">{status === "connecting" ? "Connecting…" : "Reconnecting…"}</Badge>}</span>
          <h1 className="min-w-0 truncate text-base font-bold xl:hidden">{room.title}</h1>
          <Button variant="soft" size="sm" onClick={() => setSharing(true)}><Share2 className="size-4" />Share</Button>
        </div>
        {current ? (
          <>
            <motion.div key={current.id} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} className="relative mx-auto mt-6 w-full max-w-[min(22rem,42dvh)]">
              <Artwork song={current} className="aspect-square w-full rounded-[2rem] shadow-2xl" />
            </motion.div>
            <div className="mt-5 flex items-center justify-center gap-2"><div className="min-w-0"><p className="display truncate text-2xl font-bold sm:text-3xl">{current.title}</p><p className="truncate text-paper/70">{current.provider !== "demo" && <SourceTag provider={current.provider} className="mr-1.5" />}{current.artist_name}</p></div><SongMenu song={current} /></div>
            <Visualizer hue={hue} className="mx-auto mt-3 h-10 w-full max-w-md" />
            <Clock room={room} song={current} />
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {!tunedIn || !playing
                ? <Button variant="light" size="lg" onClick={() => usePlayer.getState().tuneIn({ id, title: room.title, room, song: current })}><Headphones className="size-5" />{canSync(current) ? (tunedIn ? "Rejoin the song" : "Tune in") : "Play on my Apple Music"}</Button>
                : <Button variant="soft" size="lg" onClick={() => usePlayer.getState().leaveRoom()}>Stop my audio</Button>}
              {controls && <>
                <Button variant="soft" size="lg" aria-label={room.is_playing ? "Pause for everyone" : "Resume for everyone"} onClick={() => control.mutate({ action: room.is_playing ? "pause" : "resume" })}>{room.is_playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}</Button>
                <Button variant="soft" size="lg" aria-label="Skip for everyone" onClick={() => control.mutate({ action: "skip" })}><SkipForward className="size-5 fill-current" /></Button>
              </>}
            </div>
            <p className="mx-auto mt-3 max-w-md text-xs text-paper/60">{current.provider === "apple" ? "You play Apple Music on your own subscription, started by you. VYBEE shares what's on but doesn't sync Apple audio between people."
              : current.provider === "youtube" ? "Everyone plays the video in their own YouTube player, following the room's clock. Ads can put someone a little behind, and it pauses while this tab is hidden."
              : "Everyone who tunes in follows the room's clock, so you hear the same moment."}</p>
          </>
        ) : <Empty title="The queue is empty" action={<Button onClick={() => setAdding(true)}>Add a song</Button>}>Pick something to get the room going.</Empty>}
        <div className="mt-5 flex justify-center gap-1">{EMOJI.map((e) => <button key={e} aria-label={`Send ${e} to the room`} onClick={() => react(e)} className="size-11 rounded-full bg-white/10 text-xl transition hover:-translate-y-1 hover:bg-white/20 active:scale-125">{e}</button>)}</div>
        <p aria-live="polite" className="sr-only">{activity}</p>
      </section>

      {/* Right: chat and the queue */}
      <aside className="order-3 flex h-[34rem] min-w-0 flex-col rounded-3xl bg-coal p-4 lg:order-2 lg:h-[calc(100dvh-13rem-var(--dock-h,0px))] lg:min-h-[20rem]">
        <div className="mb-3 flex gap-2">
          <Chip selected={panel === "chat"} onClick={() => setPanel("chat")}>Chat</Chip>
          <Chip selected={panel === "queue"} onClick={() => setPanel("queue")}>Queue{upNext.length + suggestions.length ? ` ${upNext.length + suggestions.length}` : ""}</Chip>
        </div>
        {panel === "queue" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Button variant="soft" className="w-full" onClick={() => setAdding(true)}>{room.queue_mode === "suggest" && !controls ? "Suggest a song" : "Add a song"}</Button>
            {!!suggestions.length && <><h3 className="mt-4 text-sm font-bold">Suggestions</h3><ul>{suggestions.map(queueRow)}</ul></>}
            <h3 className="mt-4 text-sm font-bold">Up next</h3>
            {upNext.length ? <ul>{upNext.map(queueRow)}</ul> : <p className="mt-2 text-sm text-fog">Nothing lined up.</p>}
          </div>
        ) : <Contained name="The chat"><Chat scope={{ room_id: id }} onTyping={ping} typing={typing.names} muted={mine?.muted} canModerate={controls} placeholder="Message the room" className="flex-1" /></Contained>}
      </aside>

      <Modal open={adding} onClose={() => setAdding(false)} title={room.queue_mode === "suggest" && !controls ? "Suggest a song" : "Add to the queue"}><SongPicker onPick={(s) => add.mutate(s)} /></Modal>
      <Modal open={confirmEnd} onClose={() => setConfirmEnd(false)} title="End this room?" description="Everyone is disconnected and the room can't be reopened.">
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setConfirmEnd(false)}>Keep it open</Button><Button variant="danger" loading={end.isPending} onClick={() => end.mutate(undefined)}>End room</Button></div>
      </Modal>
      {inviting && <Invite roomId={id} invite={data.invite} canReset={controls} inRoom={parts.map((p) => p.user_id)} onClose={() => setInviting(false)} onShare={() => { setInviting(false); setSharing(true); }} />}
      {sharing && <ShareDialog onClose={() => setSharing(false)} share={{ kind: "room", title: room.title, code: data.invite?.code ?? "", host: host?.display_name ?? "a friend", hue: room.hue }} />}
    </div>
  );
}

function Invite({ roomId, invite, canReset, inRoom, onClose, onShare }: { roomId: string; invite: RoomInvite | null; canReset: boolean; inRoom: string[]; onClose: () => void; onShare: () => void }) {
  const me = useMe(), [sent, setSent] = useState<string[]>([]);
  const { data } = useQuery({ queryKey: ["following", me.id], queryFn: async () => {
    const f = await db().list("follows", { eq: { follower_id: me.id, status: "accepted" } });
    return [...byId(await db().list("profiles", { in: { id: f.map((x) => x.following_id) } })).values()];
  } });
  const send = useAction(async (user: string) => { await db().rpc("invite_to_room", { p_room: roomId, p_user: user }); setSent((s) => [...s, user]); });
  const expires = invite?.expires_at ? new Date(invite.expires_at) : null;
  const reset = useAction(() => db().rpc("reset_room_invite", { p_room: roomId }), [["room", roomId]], "New invite link ready. The old one no longer works.");
  const others = data?.filter((p) => !inRoom.includes(p.id));
  return (
    <Modal open onClose={onClose} title="Invite friends">
      <Button variant="soft" className="w-full" onClick={onShare}><Share2 className="size-4" />Share an invite link</Button>
      <div className="mt-2 mb-3 flex items-center justify-between gap-3 text-xs text-fog">
        <span>{expires && `The link works until ${expires.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}.`}</span>
        {canReset && <Button variant="ghost" size="sm" loading={reset.isPending} onClick={() => reset.mutate(undefined)}><RefreshCw className="size-3.5" />Cancel it and make a new one</Button>}
      </div>
      {!others ? <Loading rows={3} /> : !others.length ? <Empty title="Nobody left to invite">People you follow show up here.</Empty> : others.map((p) => (
        <div key={p.id} className="flex items-center gap-3 py-2"><Avatar profile={p} /><span className="flex-1 font-semibold">{p.display_name}</span>
          <Button size="sm" variant={sent.includes(p.id) ? "ghost" : "primary"} disabled={sent.includes(p.id)} onClick={() => send.mutate(p.id)}>{sent.includes(p.id) ? "Invited" : "Invite"}</Button></div>
      ))}
    </Modal>
  );
}
export default function Page() { return <Suspense><RoomView /></Suspense>; }
