"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AudioLines, Camera } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar, SourceTag } from "@/components/art";
import { useCaptcha } from "@/components/captcha";
import { useMe } from "@/components/providers";
import { Badge, Button, Chip, Field, Input, LinkButton, Loading, Modal, Section, Textarea, Toggle } from "@/components/ui";
import { byId, useAction, useApple, useYouTube } from "@/lib/data";
import { db } from "@/lib/db";
import { appleConnect, appleDisconnect } from "@/lib/music/apple";
import { GENRES } from "@/lib/music/genres";
import { usePlayer } from "@/lib/player";
import type { Visibility } from "@/lib/types";

/** Resizes in the browser, which also strips location and camera metadata from the photo. */
async function squareWebp(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Choose a PNG, JPEG or WebP image.");
  if (file.size > 15_000_000) throw new Error("That image is too large.");
  const img = await createImageBitmap(file), side = Math.min(img.width, img.height), c = document.createElement("canvas");
  c.width = c.height = 320;
  c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 320, 320);
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't process that image."))), "image/webp", 0.85));
}

function FreeSources() {
  const youtube = useYouTube();
  return (
    <div className="space-y-4 rounded-3xl bg-coal p-5">
      <div className="flex flex-wrap items-center gap-3"><SourceTag provider="audius" /><p className="min-w-0 flex-1 text-sm text-fog">Full songs by independent artists. Free, nothing to set up.</p><Badge className="text-mint">Ready</Badge></div>
      <div className="flex flex-wrap items-center gap-3"><SourceTag provider="youtube" /><p className="min-w-0 flex-1 text-sm text-fog">Well-known songs in YouTube&apos;s own player. The video stays on screen, and it pauses when this tab is hidden.</p>
        <Badge className={youtube ? "text-mint" : "text-amber-300"}>{youtube === undefined ? "Checking…" : youtube ? "Ready" : "Needs a free key"}</Badge></div>
      {youtube === false && (
        <div className="rounded-2xl bg-slab p-4 text-sm text-fog">
          <p className="font-semibold text-paper">Get a free key (no card needed)</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Open the <a className="text-vio-soft underline" href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Google Cloud Console</a> and create a project.</li>
            <li>Switch on the <a className="text-vio-soft underline" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">YouTube Data API v3</a>.</li>
            <li>Under <a className="text-vio-soft underline" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Credentials</a>, create an API key and restrict it to that API.</li>
            <li>Put <code>YOUTUBE_API_KEY=your-key</code> in the server&apos;s <code>.env.local</code> file and restart VYBEE.</li>
          </ol>
        </div>
      )}
    </div>
  );
}

function AppleCard() {
  const me = useMe(), apple = useApple(), qc = useQueryClient();
  const sync = () => qc.invalidateQueries({ queryKey: ["apple"] });
  const connect = useAction(async () => {
    const s = await appleConnect();
    await db().upsert("connected_music_accounts", { user_id: me.id, provider: "apple", storefront: s.storefront, can_play: s.canPlay, connected_at: new Date().toISOString() }, ["user_id", "provider"]);
    await sync();
    if (!s.canPlay) toast.warning("Connected, but this account doesn't seem to have an active Apple Music subscription, so full songs won't play.");
  });
  const disconnect = useAction(async () => { await appleDisconnect(); await db().remove("connected_music_accounts", { user_id: me.id, provider: "apple" }); await sync(); }, [], "Disconnected");
  return (
    <div className="rounded-3xl bg-coal p-5">
      <div className="flex flex-wrap items-center gap-3"><span className="grid size-11 place-items-center rounded-2xl bg-rose/15 text-rose"><AudioLines /></span>
        <div className="min-w-0 flex-1"><h3 className="font-bold">Apple Music</h3>
          {!apple ? <p className="text-sm text-fog">Checking…</p> : <p className="text-sm text-fog">{!apple.configured ? "Not set up on this server" : apple.authorized ? `Connected · ${apple.storefront?.toUpperCase()} storefront` : "Not connected"}</p>}</div>
        {apple?.authorized ? <><Badge className={apple.canPlay ? "text-mint" : "text-amber-300"}>{apple.canPlay ? "Ready to play" : "No subscription found"}</Badge><Button variant="soft" onClick={() => disconnect.mutate(undefined)} loading={disconnect.isPending}>Disconnect</Button></>
          : <Button onClick={() => connect.mutate(undefined)} loading={connect.isPending} disabled={!apple?.configured}>Connect</Button>}
      </div>
      {apple?.problem && <p role="status" className="mt-3 rounded-2xl bg-slab p-3 text-sm text-fog">{apple.problem} {!apple.configured && "Apple Music is optional and needs a paid developer membership. Setup steps are in the README."}</p>}
      <p className="mt-3 text-xs leading-relaxed text-fog">Sign-in happens on Apple&apos;s own screen. VYBEE never sees your password, and your Apple Music token stays in this browser.</p>
    </div>
  );
}

export default function Settings() {
  const me = useMe(), qc = useQueryClient(), file = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({ display_name: me.display_name, username: me.username, bio: me.details.bio, location: me.details.location });
  const [genres, setGenres] = useState(me.prefs.favourite_genres), [artists, setArtists] = useState(me.prefs.favourite_artists.join(", "));
  const [password, setPassword] = useState(""), [resetting, setResetting] = useState(false);
  const demo = db().mode === "demo";
  const done = () => qc.invalidateQueries({ queryKey: ["me"] });
  const blocked = useQuery({ queryKey: ["blocked"], queryFn: async () => {
    const b = await db().list("blocks", { eq: { blocker_id: me.id } });
    return [...byId(await db().list("profiles", { in: { id: b.map((x) => x.blocked_id) } })).values()];
  } }).data;
  const saveProfile = useAction(async () => {
    const username = form.username.trim().toLowerCase(), name = form.display_name.trim();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) throw new Error("Usernames are 3 to 20 letters, numbers or underscores.");
    if (!name) throw new Error("Add a name.");
    if (username !== me.username && !(await db().rpc("username_available", { name: username }))) throw new Error("That username is taken.");
    await db().update("profiles", { id: me.id }, { display_name: name, username });
    await db().update("profile_details", { user_id: me.id }, { bio: form.bio.trim(), location: form.location.trim() });
    await done();
  }, [["profile"], ["profiles"]], "Profile saved");
  const saveTaste = useAction(async () => {
    const list = [...new Set(artists.split(",").map((a) => a.trim().slice(0, 60)).filter(Boolean))].slice(0, 50);
    await db().update("user_preferences", { user_id: me.id }, { favourite_genres: genres, favourite_artists: list, updated_at: new Date().toISOString() });
    await done();
  }, [["history"]], "Taste updated");
  const photo = useAction(async (f: File) => { const url = await db().uploadAvatar(me.id, await squareWebp(f)); await db().update("profiles", { id: me.id }, { avatar_url: url }); await done(); }, [["profile"], ["profiles"]], "Photo updated");
  const privacy = useAction(async (patch: { visibility?: Visibility; show_listening?: boolean; match_opt_in?: boolean }) => {
    await db().update("profiles", { id: me.id }, patch);
    if (patch.show_listening === false) await db().remove("now_playing", { user_id: me.id });
    await done();
  }, [["profile"]], "Saved");
  const changePassword = useAction(async () => { if (password.length < 8) throw new Error("Use at least 8 characters."); await db().auth.setPassword(password); setPassword(""); }, [], "Password changed");
  const [leaving, setLeaving] = useState(false), [check, setCheck] = useState("");
  const captcha = useCaptcha();
  const deleteAccount = useAction(async () => {
    try { await db().auth.deleteAccount(check, await captcha.token()); } catch (e) { captcha.renew(); throw e; }
    usePlayer.getState().reset(); window.location.replace("/");
  });
  const moderator = useQuery({ queryKey: ["reports", "allowed"], queryFn: () => db().rpc("am_moderator", {}) }).data;
  const unblock = useAction((id: string) => db().remove("blocks", { blocker_id: me.id, blocked_id: id }), [["blocked"]]);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-extrabold sm:text-5xl">Settings</h1>
      <Section title="Music sources" className="mt-8"><div className="space-y-3"><FreeSources /><AppleCard /></div></Section>
      <Section title="Profile">
        <div className="flex items-center gap-4">
          <Avatar profile={me} size={80} />
          <Button variant="soft" onClick={() => file.current?.click()} loading={photo.isPending}><Camera className="size-4" />Change photo</Button>
          {me.avatar_url && <Button variant="ghost" onClick={() => void db().update("profiles", { id: me.id }, { avatar_url: null }).then(done)}>Remove</Button>}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label="Profile photo file" onChange={(e) => { const f = e.target.files?.[0]; if (f) photo.mutate(f); e.target.value = ""; }} />
        </div>
        <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); saveProfile.mutate(undefined); }}>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Name"><Input value={form.display_name} onChange={set("display_name")} maxLength={40} /></Field><Field label="Username"><Input value={form.username} onChange={set("username")} maxLength={20} /></Field></div>
          <Field label="Bio"><Textarea value={form.bio} onChange={set("bio")} maxLength={240} rows={3} /></Field>
          <Field label="Location" hint="Optional"><Input value={form.location} onChange={set("location")} maxLength={60} /></Field>
          <Button type="submit" loading={saveProfile.isPending}>Save profile</Button>
        </form>
      </Section>
      <Section title="Your taste">
        <div className="flex flex-wrap gap-2">{GENRES.map((g) => <Chip key={g.id} selected={genres.includes(g.id)} onClick={() => setGenres(genres.includes(g.id) ? genres.filter((x) => x !== g.id) : [...genres, g.id])}>{g.name}</Chip>)}</div>
        <div className="mt-4"><Field label="Favourite artists" hint="Separate with commas."><Textarea value={artists} onChange={(e) => setArtists(e.target.value)} rows={2} /></Field></div>
        <Button className="mt-3" onClick={() => saveTaste.mutate(undefined)} loading={saveTaste.isPending}>Save taste</Button>
      </Section>
      <Section title="Privacy">
        <p className="mb-2 text-sm font-semibold">Who can see your music and posts</p>
        <div className="flex flex-wrap gap-2">{([["public", "Everyone"], ["followers", "Followers"], ["private", "Only me"]] as const).map(([v, l]) => <Chip key={v} selected={me.visibility === v} onClick={() => privacy.mutate({ visibility: v })}>{l}</Chip>)}</div>
        <p className="mt-2 text-xs text-fog">Your name, username and photo are always visible so people can find and invite you. With “Followers”, new followers need your approval.</p>
        <div className="mt-3 divide-y divide-line">
          <Toggle label="Share listening activity" hint="Show what you're playing and record your history." checked={me.show_listening} onChange={(v) => privacy.mutate({ show_listening: v })} />
          <Toggle label="Find Your VYBEE matching" hint="Let other opted-in people see your taste summary." checked={me.match_opt_in} onChange={(v) => privacy.mutate({ match_opt_in: v })} />
        </div>
        <h3 className="mt-5 text-sm font-semibold">Blocked people</h3>
        {!blocked ? <Loading rows={1} /> : !blocked.length ? <p className="text-sm text-fog">Nobody.</p> : blocked.map((p) => <div key={p.id} className="flex items-center gap-3 py-2"><Avatar profile={p} size={32} /><span className="flex-1">{p.display_name}</span><Button size="sm" variant="soft" onClick={() => unblock.mutate(p.id)}>Unblock</Button></div>)}
      </Section>
      <Section title="Password">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); changePassword.mutate(undefined); }}>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" aria-label="New password" autoComplete="new-password" />
          <Button type="submit" variant="soft" disabled={!password} loading={changePassword.isPending}>Change</Button>
        </form>
      </Section>
      <Section title="Delete my account" hint="Removes your profile, posts, comments, messages, playlists and listening history for good. Rooms you host pass to someone else in them.">
        <Button variant="danger" onClick={() => setLeaving(true)}>Delete my account</Button>
        <Modal open={leaving} onClose={() => { setLeaving(false); setCheck(""); }} title="Delete your account?" description="This can't be undone. Type your password to confirm.">
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); deleteAccount.mutate(undefined); }}>
            <Input type="password" value={check} onChange={(e) => setCheck(e.target.value)} placeholder="Your password" aria-label="Your password" autoComplete="current-password" />
            {captcha.box}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => { setLeaving(false); setCheck(""); }}>Cancel</Button><Button type="submit" variant="danger" disabled={!check} loading={deleteAccount.isPending}>Delete for good</Button></div>
          </form>
        </Modal>
      </Section>
      {moderator && <Section title="Moderation"><LinkButton href="/reports" variant="soft">Read reports</LinkButton></Section>}
      {demo && <Section title="Demo data" hint="Everything in demo mode is stored in this browser only."><Button variant="danger" onClick={() => setResetting(true)}>Reset demo</Button></Section>}
      <Modal open={resetting} onClose={() => setResetting(false)} title="Reset the demo?" description="This deletes every demo account, room, message and playlist in this browser.">
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setResetting(false)}>Cancel</Button><Button variant="danger" onClick={() => { localStorage.removeItem("vybe.demo.v1"); sessionStorage.removeItem("vybe.demo.user"); window.location.replace("/"); }}>Delete and restart</Button></div>
      </Modal>
    </div>
  );
}
