"use client";
import { SampleTag } from "./sample-tag";
import { useQuery } from "@tanstack/react-query";
import { Ban, Ellipsis, Flag, Lock, MessageCircle, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { demoSongs } from "@/lib/music/catalog";
import { genreName, genre } from "@/lib/music/genres";
import { byId, useAction, useSongs } from "@/lib/data";
import { db } from "@/lib/db";
import { badges, stats } from "@/lib/intel/stats";
import { compatibility } from "@/lib/intel/match";
import type { Profile } from "@/lib/types";
import { Avatar, Cover } from "./art";
import { Feed } from "./feed";
import { useMe } from "./providers";
import { SongRow } from "./songs";
import { Badge, Button, Chip, Empty, LinkButton, Loading, Menu, Modal, Section } from "./ui";

export function useFollow(targetId: string) {
  const me = useMe();
  const row = useQuery({ queryKey: ["follow", targetId], queryFn: async () => (await db().list("follows", { eq: { follower_id: me.id, following_id: targetId } }))[0] ?? null }).data;
  const toggle = useAction(async () => (row ? db().remove("follows", { follower_id: me.id, following_id: targetId }) : db().insert("follows", { follower_id: me.id, following_id: targetId })),
    [["follow", targetId], ["profile"], ["circle"], ["posts"], ["following"]]);
  return { label: !row ? "Follow" : row.status === "pending" ? "Requested" : "Following", following: !!row, toggle: () => toggle.mutate(undefined), busy: toggle.isPending };
}

export function ProfileView({ username }: { username: string }) {
  const me = useMe(), router = useRouter();
  const [list, setList] = useState<"followers" | "following" | null>(null), [tab, setTab] = useState<"about" | "posts">("about");
  const { data } = useQuery({ queryKey: ["profile", username], queryFn: async () => {
    const d = db(), [profile] = await d.list("profiles", { eq: { username } });
    if (!profile) return null;
    const id = profile.id;
    const [details, prefs, dna, followers, following, lists, saved, plays, blocked] = await Promise.all([
      d.list("profile_details", { eq: { user_id: id } }), d.list("user_preferences", { eq: { user_id: id } }), d.list("music_personality", { eq: { user_id: id } }),
      d.list("follows", { eq: { following_id: id, status: "accepted" } }), d.list("follows", { eq: { follower_id: id, status: "accepted" } }),
      d.list("playlists", { eq: { owner_id: id, is_public: true } }), d.list("saved_songs", { eq: { user_id: id }, order: ["created_at", "desc"], limit: 6 }),
      d.list("listening_history", { eq: { user_id: id }, order: ["played_at", "desc"], limit: 500 }), d.list("blocks", { eq: { blocker_id: me.id, blocked_id: id } }),
    ]);
    const mineDna = id === me.id ? [] : await d.list("music_personality", { eq: { user_id: me.id } });
    return { profile, details: details[0], prefs: prefs[0], dna: dna[0], followers: followers.map((f) => f.follower_id), following: following.map((f) => f.following_id), lists, saved: saved.map((s) => s.song_id), plays, blocked: !!blocked.length,
      match: dna[0] && mineDna[0] ? compatibility(mineDna[0].taste, dna[0].taste).score : null };
  } });
  const songs = useSongs([...(data?.saved ?? []), ...(data?.plays.map((p) => p.song_id) ?? [])]);
  if (data === undefined) return <Loading rows={6} />;
  if (!data) return <Empty title="No one by that name" action={<LinkButton href="/match">Find people</LinkButton>} />;
  return <Loaded key={data.profile.id} data={data} songs={songs} list={list} setList={setList} tab={tab} setTab={setTab} self={data.profile.id === me.id} router={router} />;
}

type Data = { profile: Profile; details?: { bio: string; location: string }; prefs?: { favourite_genres: string[]; favourite_artists: string[] }; dna?: { headline: string; summary: string };
  followers: string[]; following: string[]; lists: { id: string; title: string; hue: number }[]; saved: string[]; plays: Parameters<typeof stats>[0]; blocked: boolean; match: number | null };

function Loaded({ data, songs, list, setList, tab, setTab, self, router }: { data: Data; songs: ReturnType<typeof useSongs>; list: "followers" | "following" | null; setList: (v: "followers" | "following" | null) => void; tab: "about" | "posts"; setTab: (v: "about" | "posts") => void; self: boolean; router: ReturnType<typeof useRouter> }) {
  const me = useMe(), { profile: p, details, prefs, dna } = data, follow = useFollow(p.id);
  const s = stats(data.plays, [...songs.values(), ...demoSongs]);
  const earned = badges(s, { playlists: data.lists.length, followers: data.followers.length });
  const hidden = !self && !details; // the database withheld the details, so this viewer isn't allowed to see them
  const people = useQuery({ queryKey: ["profile", "list", p.id, list], enabled: !!list, queryFn: async () => [...byId(await db().list("profiles", { in: { id: list === "followers" ? data.followers : data.following } })).values()] }).data;
  const message = useAction(async () => router.push(`/messages?c=${await db().rpc("start_conversation", { p_user: p.id })}`));
  const block = useAction(async () => (data.blocked ? db().remove("blocks", { blocker_id: me.id, blocked_id: p.id }) : db().insert("blocks", { blocker_id: me.id, blocked_id: p.id })), [["profile"], ["follow", p.id], ["posts"], ["circle"]], data.blocked ? "Unblocked" : "Blocked");
  const report = useAction(() => db().insert("reports", { reporter_id: me.id, target_type: "user", target_id: p.id }), [], "Reported. Thank you.");
  const saved = data.saved.flatMap((id) => songs.get(id) ?? []);
  return (
    <>
      <header className="relative overflow-hidden rounded-[2.5rem] p-6 sm:p-10" style={{ background: `linear-gradient(135deg, hsl(${p.hue} 55% 28%), #100e17 75%)` }}>
        <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
          <Avatar profile={p} size={120} />
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-black break-words sm:text-5xl">{p.display_name}</h1>
            <p className="text-paper/70">@{p.username} <SampleTag id={p.id} />{details?.location && ` · ${details.location}`}</p>
            {details?.bio && <p className="mt-2 max-w-xl break-words">{details.bio}</p>}
            <p className="mt-2 flex justify-center gap-4 text-sm sm:justify-start">
              <button onClick={() => setList("followers")} disabled={hidden} className="hover:underline"><b>{data.followers.length}</b> followers</button>
              <button onClick={() => setList("following")} disabled={hidden} className="hover:underline"><b>{data.following.length}</b> following</button>
              {data.match !== null && <Link href="/match" className="font-bold text-vio-soft">{data.match}% match with you</Link>}
            </p>
          </div>
          <div className="flex gap-2">
            {self ? <LinkButton href="/settings" variant="light"><Pencil className="size-4" />Edit profile</LinkButton> : <>
              {!data.blocked && <Button variant={follow.following ? "soft" : "light"} onClick={follow.toggle} loading={follow.busy}>{follow.label}</Button>}
              {!data.blocked && <Button variant="soft" aria-label="Message" onClick={() => message.mutate(undefined)}><MessageCircle className="size-4" /></Button>}
              <Menu trigger={<button aria-label="More" className="grid size-10 place-items-center rounded-full bg-raise"><Ellipsis className="size-5" /></button>} items={[
                { label: data.blocked ? "Unblock" : "Block", icon: <Ban />, danger: !data.blocked, onSelect: () => block.mutate(undefined) },
                { label: "Report", icon: <Flag />, onSelect: () => report.mutate(undefined) }]} />
            </>}
          </div>
        </div>
      </header>
      {hidden ? <Empty icon={<Lock />} title="This profile is private">{p.visibility === "followers" ? "Follow them to see their music once they accept." : "Only they can see their music."}</Empty> : <>
        <div className="mt-6 flex gap-2"><Chip selected={tab === "about"} onClick={() => setTab("about")}>Music</Chip><Chip selected={tab === "posts"} onClick={() => setTab("posts")}>Posts</Chip></div>
        {tab === "posts" ? <div className="mt-4 max-w-2xl"><Feed authorId={p.id} /></div> : <>
          <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            {[[s.plays, "plays"], [s.hours, "hours listened"], [s.artists, "artists"], [s.streak, "day streak"]].map(([v, l]) => <div key={l}><p className="display text-4xl font-black text-vio-soft">{v}</p><p className="text-sm text-fog">{l}</p></div>)}
          </div>
          {!p.show_listening && !self && <p className="mt-2 text-xs text-fog">Listening activity is private.</p>}
          {dna && <Link href={self ? "/dna" : "#"} className="mt-8 block rounded-[2rem] bg-linear-to-br from-plum to-slab p-6"><p className="text-sm font-semibold text-vio-soft">Music personality</p><p className="display mt-1 text-2xl font-extrabold">{dna.headline}</p><p className="mt-2 max-w-2xl text-sm text-paper/80">{dna.summary}</p></Link>}
          {!!earned.length && <Section title="Listening badges"><div className="flex flex-wrap gap-2">{earned.map((b) => <Badge key={b.name} title={b.how} className="px-4 py-2 text-sm text-paper">{b.icon} {b.name}</Badge>)}</div></Section>}
          {!!prefs?.favourite_genres.length && <Section title="Favourite genres"><div className="flex flex-wrap gap-2">{prefs.favourite_genres.map((g) => <span key={g} className="rounded-full px-4 py-1.5 text-sm font-bold text-ink" style={{ background: `hsl(${genre(g)?.hue ?? 265} 85% 78%)` }}>{genreName(g)}</span>)}</div></Section>}
          {!!prefs?.favourite_artists.length && <Section title="Favourite artists"><div className="flex flex-wrap gap-4">{prefs.favourite_artists.map((a) => <div key={a} className="w-24 text-center"><Cover seed={`demo:${a.toLowerCase()}`} className="size-24 rounded-full" /><p className="mt-1.5 text-sm font-semibold">{a}</p></div>)}</div></Section>}
          {!!saved.length && <Section title="Favourite songs"><div className="grid gap-x-4 lg:grid-cols-2">{saved.map((x) => <SongRow key={x.id} song={x} queue={saved} />)}</div></Section>}
          {!!data.lists.length && <Section title="Public playlists"><div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">{data.lists.map((l) => <Link key={l.id} href={`/playlist/${l.id}`}><Cover seed={l.id} hue={l.hue} className="aspect-square w-full rounded-3xl" /><p className="mt-2 truncate font-semibold">{l.title}</p></Link>)}</div></Section>}
        </>}
      </>}
      <Modal open={!!list} onClose={() => setList(null)} title={list === "followers" ? "Followers" : "Following"}>
        {!people ? <Loading rows={3} /> : !people.length ? <Empty title="Nobody yet" /> : people.map((x) => <Link key={x.id} href={`/u/${x.username}`} onClick={() => setList(null)} className="flex items-center gap-3 rounded-xl p-2 hover:bg-raise"><Avatar profile={x} /><span><b className="block">{x.display_name} <SampleTag id={x.id} /></b><span className="text-xs text-fog">@{x.username}</span></span></Link>)}
      </Modal>
    </>
  );
}
