"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Activity, AudioLines, Compass, Dna, HeartHandshake, House, Library, LogOut, Menu as MenuIcon, MessageCircle, Radio, Settings, User } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { db } from "@/lib/db";
import { ensureSongs, useLive } from "@/lib/data";
import { playerHooks, usePlayer } from "@/lib/player";
import { cn, cssHeight } from "@/lib/utils";
import { Avatar, Bars } from "./art";
import { LoadTrouble } from "./load-trouble";
import { PlayerBar } from "./player-bar";
import { YouTubeDock } from "./youtube-dock";
import { MeContext, useSession, type Me } from "./providers";
import { Button, Modal, Skeleton, Empty } from "./ui";

const NAV = [
  { href: "/home", label: "Home", icon: House }, { href: "/discover", label: "Discover", icon: Compass }, { href: "/rooms", label: "Listen Together", icon: Radio },
  { href: "/dna", label: "Music DNA", icon: Dna }, { href: "/match", label: "Find Your VYBEE", icon: HeartHandshake }, { href: "/library", label: "Your Library", icon: Library },
  { href: "/messages", label: "Messages", icon: MessageCircle }, { href: "/activity", label: "Activity", icon: Activity }, { href: "/profile", label: "Profile", icon: User },
  { href: "/settings", label: "Settings", icon: Settings },
];
export const Logo = ({ className }: { className?: string }) => (
  <span className={cn("display inline-flex items-center gap-2 text-2xl font-black", className)}><AudioLines className="size-6 text-vio" />VYBEE</span>
);

const barHeight = cssHeight("--bar-h");

/** Unread counts for the navigation, refreshed by the personal realtime channel. */
function useBadges(userId: string) {
  const activity = useQuery({ queryKey: ["notifications", "unread"], queryFn: async () => (await db().list("notifications", { eq: { user_id: userId }, isNull: ["read_at"], limit: 100 })).length }).data ?? 0;
  const messages = useQuery({ queryKey: ["conversations", "unread"], queryFn: async () => {
    const mine = await db().list("conversation_members", { eq: { user_id: userId } });
    const convs = await db().list("conversations", { in: { id: mine.map((m) => m.conversation_id) } });
    const read = new Map(mine.map((m) => [m.conversation_id, m.last_read_at]));
    return convs.filter((c) => Date.parse(c.last_message_at) > Date.parse(read.get(c.id)!)).length;
  } }).data ?? 0;
  return { "/activity": activity, "/messages": messages } as Record<string, number>;
}

function NavList({ badges, onNavigate }: { badges: Record<string, number>; onNavigate?: () => void }) {
  const path = usePathname(), playing = usePlayer((s) => s.playing && !!s.room);
  return (
    <nav aria-label="Main" className="space-y-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const on = path === href || path.startsWith(href + "/");
        return (
          <Link key={href} href={href} onClick={onNavigate} aria-current={on ? "page" : undefined}
            className={cn("relative flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[15px] font-semibold transition", on ? "text-paper" : "text-fog hover:bg-slab hover:text-paper")}>
            {on && <motion.span layoutId="nav" className="absolute inset-0 rounded-2xl bg-raise" transition={{ type: "spring", damping: 30, stiffness: 320 }} />}
            <Icon className={cn("relative size-5", on && "text-vio-soft")} /><span className="relative flex-1">{label}</span>
            {!!badges[href] && <span className="relative grid h-5 min-w-5 place-items-center rounded-full bg-vio px-1 text-[11px] text-white" aria-label={`${badges[href]} unread`}>{badges[href]}</span>}
            {href === "/rooms" && playing && <Bars playing className="relative text-mint" />}
          </Link>
        );
      })}
    </nav>
  );
}

/** Records what you hear, so the profile, DNA and friends' activity are real. */
function useListeningRecorder(me: Me) {
  const qc = useQueryClient();
  useEffect(() => {
    playerHooks.started = (song, roomId) => {
      if (!me.show_listening) return;
      void ensureSongs([song]).then(() => db().upsert("now_playing", { user_id: me.id, song_id: song.id, room_id: roomId, updated_at: new Date().toISOString() }, ["user_id"])).catch(() => {});
    };
    playerHooks.finished = ({ song, listenedMs, roomId }) => {
      void (async () => {
        await ensureSongs([song]);
        await db().insert("listening_history", { user_id: me.id, song_id: song.id, room_id: roomId, listened_ms: listenedMs });
        void qc.invalidateQueries({ queryKey: ["history"] });
      })().catch(() => {});
    };
    return () => { playerHooks.started = playerHooks.finished = undefined; };
  }, [me.id, me.show_listening, qc]);
}

function Frame({ me, children }: { me: Me; children: React.ReactNode }) {
  const path = usePathname(), badges = useBadges(me.id);
  const [more, setMore] = useState(false);
  useListeningRecorder(me);
  useLive(`user:${me.id}`, (t) => (t === "notifications" ? [["notifications"]] : [["conversations"], ["messages"]]), { catchUp: ["notifications", "conversations"] });
  const signOut = async () => {
    const { song, room } = usePlayer.getState();
    if (room) await db().rpc("leave_room", { p_room: room.id }).catch(() => {});
    if (song) await db().remove("now_playing", { user_id: me.id }).catch(() => {});
    usePlayer.getState().reset(); await db().auth.signOut(); window.location.replace("/"); // a full load, so nothing from this account stays in memory
  };
  const account = (
    <div className="mt-auto space-y-3">
      {db().mode === "demo" && <Link href="/settings" className="block rounded-2xl border border-line p-3 text-xs leading-relaxed text-fog hover:border-vio"><b className="text-paper">Demo mode.</b> Sample people and songs, saved only in this browser.</Link>}
      <div className="flex items-center gap-2">
        <Link href="/profile" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl p-1.5 hover:bg-slab"><Avatar profile={me} size={36} /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{me.display_name}</span><span className="block truncate text-xs text-fog">@{me.username}</span></span></Link>
        <Button variant="ghost" size="sm" aria-label="Sign out" onClick={signOut}><LogOut className="size-4" /></Button>
      </div>
    </div>
  );
  return (
    <div className="min-h-dvh lg:pl-64">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:rounded-full focus:bg-paper focus:px-4 focus:py-2 focus:text-ink">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col gap-6 overflow-y-auto border-r border-line bg-coal px-3 pt-6 pb-28 lg:flex">
        <Link href="/home" className="px-3.5"><Logo /></Link><NavList badges={badges} />{account}
      </aside>
      <header className="glass sticky top-0 z-30 flex items-center justify-between border-b border-line px-4 py-3 lg:hidden">
        <Link href="/home"><Logo className="text-xl" /></Link>
        <Link href="/profile" aria-label="Your profile"><Avatar profile={me} size={32} /></Link>
      </header>
      <motion.main id="main" key={path.split("/")[1]} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}
        className="mx-auto w-full max-w-[1320px] px-4 pt-6 pb-[calc(14rem+var(--dock-h,0px))] sm:px-8 lg:pb-[calc(10rem+var(--dock-h,0px))]"><LoadTrouble />{children}</motion.main>
      <YouTubeDock />
      <div ref={barHeight} className="pointer-events-none fixed inset-x-0 bottom-0 z-40">
        <PlayerBar />
        <nav aria-label="Mobile" className="pointer-events-auto grid grid-cols-5 border-t border-line bg-ink pb-[env(safe-area-inset-bottom)] lg:hidden">
          {[NAV[0], NAV[1], NAV[2], NAV[6]].map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined} className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold", path.startsWith(href) ? "text-vio-soft" : "text-fog")}>
              <Icon className="size-5" />{label === "Listen Together" ? "Rooms" : label}{!!badges[href] && <span className="absolute top-1 left-1/2 ml-2 size-2 rounded-full bg-vio" />}
            </Link>
          ))}
          <button onClick={() => setMore(true)} className="relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-fog"><MenuIcon className="size-5" />More{!!badges["/activity"] && <span className="absolute top-1 left-1/2 ml-2 size-2 rounded-full bg-vio" />}</button>
        </nav>
      </div>
      <Modal open={more} onClose={() => setMore(false)} title="Menu"><NavList badges={badges} onNavigate={() => setMore(false)} /><div className="mt-4">{account}</div></Modal>
    </div>
  );
}

export function loadMe(userId: string) {
  return Promise.all([db().list("profiles", { eq: { id: userId } }), db().list("profile_details", { eq: { user_id: userId } }), db().list("user_preferences", { eq: { user_id: userId } })])
    .then(([[p], [details], [prefs]]) => (p ? ({ ...p, details, prefs } as Me) : null));
}

/** Renders the app only for a signed-in person. Others are sent to sign in and brought back afterwards. */
export function AuthGate({ children, bare }: { children: React.ReactNode; bare?: boolean }) {
  const { ready, userId } = useSession(), router = useRouter(), path = usePathname();
  const { data: me, isError, refetch } = useQuery({ queryKey: ["me", userId], enabled: !!userId, queryFn: () => loadMe(userId!) });
  useEffect(() => { if (ready && !userId) router.replace(`/login?next=${encodeURIComponent(path + location.search)}`); }, [ready, userId, path, router]);
  useEffect(() => { if (me && !me.onboarded_at && path !== "/onboarding") router.replace("/onboarding"); }, [me, path, router]);
  if (isError) return <Empty title="Couldn't load your account" action={<Button onClick={() => refetch()}>Try again</Button>}>Check your connection and that the database is set up.</Empty>;
  if (!userId || !me) return <div className="mx-auto max-w-4xl space-y-4 p-8" role="status" aria-label="Loading VYBEE"><Skeleton className="h-10 w-40" /><Skeleton className="h-64" /><Skeleton className="h-24" /></div>;
  return <MeContext.Provider value={me}>{bare ? children : <Frame me={me}>{children}</Frame>}</MeContext.Provider>;
}
