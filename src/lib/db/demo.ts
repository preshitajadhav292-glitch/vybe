// The in-browser backend used when Supabase isn't configured. It keeps data in localStorage and syncs open tabs with
// BroadcastChannel, mirroring the rules in supabase/migrations closely enough to try every feature. It is not a security boundary.
import type { Message, TableName, Tables, Room, QueueItem, Profile, Participant } from "@/lib/types";
import type { Auth, Change, ChannelHandlers, ChannelStatus, Db, Query, RpcMap } from "./types";
import { msg, seedStore, uid, type Store } from "./demo-seed";
import { EMOJI, REACTIONS } from "@/lib/reactions";
import { hash } from "@/lib/utils";

const KEY = "vybe.demo.v1", SESSION = "vybe.demo.user";
export type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Bus = { post: (m: BusMessage) => void; listen: (fn: (m: BusMessage) => void) => void };
type BusMessage = { kind: "change" | "client" | "presence" | "hello"; topic: string; event?: string; data?: unknown; from: string };
type Account = { id: string; email: string; digest: string };
type Row = Record<string, unknown>;

const now = () => new Date().toISOString();
const err = (m: string): never => { throw new Error(m); };
const TIMED: Partial<Record<TableName, string>> = { listening_history: "played_at", room_participants: "joined_at", now_playing: "updated_at" };
const HAS_ID: TableName[] = ["listening_history", "room_queue", "conversations", "messages", "playlists", "playlist_songs", "social_posts", "post_comments", "notifications", "reports"];
const DEFAULTS: Partial<Record<TableName, Row>> = {
  follows: { status: "accepted" }, messages: { room_id: null, conversation_id: null, body: "", song_id: null, deleted_at: null }, post_likes: { emoji: "♥" },
  social_posts: { body: "", song_id: null, playlist_id: null, room_id: null, payload: {}, like_count: 0, comment_count: 0 }, listening_history: { room_id: null, listened_ms: 0 },
  notifications: { read_at: null, data: {} }, recommendations: { feedback: null, reason: "" },
  playlists: { description: "", is_public: true, hue: 265 }, playlist_songs: {}, room_queue: { status: "queued", vote_count: 0 },
};
const matches = (row: Row, m: Row) => Object.entries(m).every(([k, v]) => (row[k] ?? null) === v);

export function createDemoDb(storage: KV = localStorage, session: KV = sessionStorage, bus: Bus = browserBus()): Db {
  const me = () => session.getItem(SESSION);
  const tab = crypto.randomUUID();
  let cache: { raw: string; data: Store & { accounts: Account[] } } | null = null;
  const load = () => {
    let raw = storage.getItem(KEY);
    if (!raw) { raw = JSON.stringify({ ...seedStore(), accounts: [] }); storage.setItem(KEY, raw); }
    if (cache?.raw !== raw) cache = { raw, data: JSON.parse(raw) };
    return cache.data;
  };
  const rows = (s: Store, t: TableName) => s[t] as unknown as Row[];
  const changes: Change[] = [];
  const emit = (table: TableName, op: Change["op"], row: object) => changes.push({ table, op, row: row as Row });

  // ── realtime ──
  type Sub = { topic: string; h: ChannelHandlers; presence?: string };
  const subs = new Set<Sub>(), peers = new Map<string, Map<string, string>>(); // topic → tab → userId
  const deliver = (m: BusMessage) => subs.forEach((s) => {
    if (s.topic !== m.topic) return;
    if (m.kind === "change") s.h.onChange?.(m.data as Change);
    else if (m.kind === "client" && m.from !== tab) s.h.onBroadcast?.(m.event!, m.data as Row);
  });
  const presentIn = (topic: string) => [...new Set([...subs].filter((s) => s.topic === topic && s.presence).map((s) => s.presence!).concat([...(peers.get(topic)?.values() ?? [])]))];
  const syncPresence = (topic: string) => subs.forEach((s) => s.topic === topic && s.h.onPresence?.(presentIn(topic)));
  bus.listen((m) => {
    if (m.kind === "presence") {
      const t = peers.get(m.topic) ?? new Map<string, string>(); peers.set(m.topic, t);
      if (m.data) t.set(m.from, m.data as string); else t.delete(m.from);
      syncPresence(m.topic);
    } else if (m.kind === "hello") subs.forEach((s) => s.presence && s.topic === m.topic && bus.post({ kind: "presence", topic: s.topic, data: s.presence, from: tab }));
    else deliver(m);
  });
  const publish = (topic: string, c: Change) => { const m: BusMessage = { kind: "change", topic, data: c, from: tab }; deliver(m); bus.post(m); };
  const topics = (s: Store, { table, row }: Change): string[] => {
    const live = (id: unknown) => { const r = s.listening_rooms.find((x) => x.id === id); return r ? [`room:${r.id}:${r.live_epoch ?? 0}`] : []; };
    const where = (m?: Row) => (m?.room_id ? live(m.room_id) : m?.conversation_id ? [`dm:${m.conversation_id}`] : []);
    if (table === "listening_rooms") return live(row.id);
    if (table === "room_participants" && row.left_epoch !== undefined) return [`room:${row.room_id}:${row.left_epoch}`]; // people still on the channel the room just left
    if (table === "room_participants" || table === "room_queue") return live(row.room_id);
    if (table === "messages") return where(row).concat(row.conversation_id ? s.conversation_members.filter((c) => c.conversation_id === row.conversation_id).map((c) => `user:${c.user_id}`) : []);
    if (table === "message_reactions") return where(s.messages.find((x) => x.id === row.message_id) as unknown as Row);
    if (table === "notifications") return [`user:${row.user_id}`];
    return [];
  };
  /** Every write goes through here: fresh read, mutate, persist, then notify subscribers. */
  function write<T>(fn: (s: Store & { accounts: Account[] }) => T): T {
    const s = structuredClone(load()); changes.length = 0;
    const out = fn(s);
    const raw = JSON.stringify(s); storage.setItem(KEY, raw); cache = { raw, data: s };
    changes.splice(0).forEach((c) => topics(s, c).forEach((t) => publish(t, c)));
    return out;
  }

  // ── rules mirrored from the SQL ──
  const blocked = (s: Store, a: string, b: string) => s.blocks.some((x) => (x.blocker_id === a && x.blocked_id === b) || (x.blocker_id === b && x.blocked_id === a));
  const canView = (s: Store, owner: string) => {
    const u = me(); if (owner === u) return true;
    const p = s.profiles.find((x) => x.id === owner); if (!p || !u || blocked(s, owner, u)) return false;
    return p.visibility === "public" || (p.visibility === "followers" && s.follows.some((f) => f.follower_id === u && f.following_id === owner && f.status === "accepted"));
  };
  const role = (s: Store, room: string) => s.room_participants.find((p) => p.room_id === room && p.user_id === me())?.role;
  const canSeeRoom = (s: Store, id: string) => { const r = s.listening_rooms.find((x) => x.id === id); return !!r && (!r.is_private || r.host_id === me() || !!role(s, id)); };
  const inConversation = (s: Store, id: string) => s.conversation_members.some((c) => c.conversation_id === id && c.user_id === me());
  const editsPlaylist = (s: Store, id: string) => s.playlists.some((p) => p.id === id && p.owner_id === me()) || s.playlist_collaborators.some((c) => c.playlist_id === id && c.user_id === me());
  const seesPlaylist = (s: Store, id: string) => s.playlists.some((p) => p.id === id && p.is_public && canView(s, p.owner_id)) || editsPlaylist(s, id);
  const seesPost = (s: Store, id: string) => s.social_posts.some((p) => p.id === id && canView(s, p.author_id));
  const seesMessage = (s: Store, m?: { room_id: string | null; conversation_id: string | null }) => !!m && (m.room_id ? !!role(s, m.room_id) : inConversation(s, m.conversation_id!));
  const listens = (s: Store, owner: string) => owner === me() || (canView(s, owner) && !!s.profiles.find((p) => p.id === owner)?.show_listening);
  const READ: { [K in TableName]?: (s: Store, r: Tables[K]) => boolean } = {
    profile_details: (s, r) => canView(s, r.user_id), user_preferences: (s, r) => canView(s, r.user_id), saved_songs: (s, r) => canView(s, r.user_id),
    connected_music_accounts: (_s, r) => r.user_id === me(), blocks: (_s, r) => r.blocker_id === me(), recommendations: (_s, r) => r.user_id === me(),
    notifications: (_s, r) => r.user_id === me(), reports: (_s, r) => r.reporter_id === me(),
    follows: (s, r) => r.follower_id === me() || r.following_id === me() || (r.status === "accepted" && canView(s, r.following_id) && canView(s, r.follower_id)),
    listening_history: (s, r) => listens(s, r.user_id), now_playing: (s, r) => listens(s, r.user_id),
    music_personality: (s, r) => canView(s, r.user_id) || (!!s.profiles.find((p) => p.id === r.user_id)?.match_opt_in && !!s.profiles.find((p) => p.id === me())?.match_opt_in && !blocked(s, r.user_id, me()!)),
    listening_rooms: (s, r) => canSeeRoom(s, r.id), room_participants: (s, r) => canSeeRoom(s, r.room_id), room_queue: (s, r) => canSeeRoom(s, r.room_id),
    room_invites: (s, r) => !!role(s, r.room_id), conversations: (s, r) => inConversation(s, r.id), conversation_members: (s, r) => inConversation(s, r.conversation_id),
    messages: seesMessage, message_reactions: (s, r) => seesMessage(s, s.messages.find((m) => m.id === r.message_id)),
    playlists: (s, r) => seesPlaylist(s, r.id), playlist_songs: (s, r) => seesPlaylist(s, r.playlist_id), playlist_collaborators: (s, r) => seesPlaylist(s, r.playlist_id),
    social_posts: (s, r) => canView(s, r.author_id), post_likes: (s, r) => seesPost(s, r.post_id), post_comments: (s, r) => seesPost(s, r.post_id),
  };
  /** Which column must equal the signed-in user for a write, or a custom check. Tables not listed are read-only. */
  type Check = (s: Store, r: Row) => boolean;
  const mine = (col: string): Check => (_s, r) => r[col] === me();
  const WRITE: Partial<Record<TableName, Check>> = {
    profiles: mine("id"), profile_details: mine("user_id"), user_preferences: mine("user_id"), connected_music_accounts: mine("user_id"), listening_history: mine("user_id"),
    now_playing: mine("user_id"), saved_songs: mine("user_id"), recommendations: mine("user_id"), music_personality: mine("user_id"), blocks: mine("blocker_id"),
    follows: (s, r) => (r.follower_id === me() || r.following_id === me()) && !blocked(s, r.follower_id as string, r.following_id as string),
    listening_rooms: mine("host_id"), queue_votes: mine("user_id"), conversation_members: mine("user_id"), message_reactions: mine("user_id"),
    messages: (s, r) => r.author_id === me() && (r.room_id ? !!s.room_participants.find((p) => p.room_id === r.room_id && p.user_id === me() && !p.muted)
      : inConversation(s, r.conversation_id as string) && !s.conversation_members.some((c) => c.conversation_id === r.conversation_id && blocked(s, c.user_id, me()!))),
    playlists: mine("owner_id"), playlist_songs: (s, r) => editsPlaylist(s, r.playlist_id as string),
    playlist_collaborators: (s, r) => r.user_id === me() || !!s.playlists.some((p) => p.id === r.playlist_id && p.owner_id === me()),
    social_posts: mine("author_id"), post_likes: mine("user_id"), post_comments: mine("author_id"), notifications: mine("user_id"), reports: mine("reporter_id"),
    songs: () => true, artists: () => true, albums: () => true,
  };
  const allow = (s: Store, t: TableName, r: Row) => { if (!me() || !WRITE[t]?.(s, r)) err("You don't have permission to do that."); };

  const LIMITS: Partial<Record<TableName, [string, string, number, number]>> = {
    messages: ["author_id", "created_at", 10, 10], social_posts: ["author_id", "created_at", 10, 600], post_comments: ["author_id", "created_at", 15, 60], listening_history: ["user_id", "played_at", 30, 600],
  };
  const rateLimit = (s: Store, t: TableName, r: Row) => {
    const l = LIMITS[t]; if (!l) return; const [who, when, max, secs] = l, since = Date.now() - secs * 1000;
    if (rows(s, t).filter((x) => x[who] === r[who] && Date.parse(x[when] as string) > since).length >= max) err("You're doing that too fast. Try again in a moment.");
  };
  const ONCE = ["follow", "follow_request", "follow_accepted", "like", "playlist_invite"];
  const notify = (s: Store, target: string, actor: string, type: string, data: Record<string, string>) => {
    if (target === actor || blocked(s, target, actor)) return;
    // The same news once a day, and at most 20 an hour from one person to another.
    const sent = s.notifications.filter((n) => n.user_id === target && n.actor_id === actor), within = (n: { created_at: string }, ms: number) => Date.now() - Date.parse(n.created_at) < ms;
    if (sent.filter((n) => within(n, 3_600_000)).length >= 20) return;
    if (ONCE.includes(type) && sent.some((n) => n.type === type && within(n, 86_400_000) && n.data.post_id === data.post_id && n.data.playlist_id === data.playlist_id)) return;
    const n = { id: crypto.randomUUID(), user_id: target, actor_id: actor, type, data, read_at: null, created_at: now() };
    s.notifications.push(n); emit("notifications", "INSERT", n);
  };
  const count = (s: Store, post: string) => {
    const p = s.social_posts.find((x) => x.id === post); if (!p) return;
    p.like_count = s.post_likes.filter((l) => l.post_id === post).length; p.comment_count = s.post_comments.filter((c) => c.post_id === post).length;
  };
  const members = (s: Store, room: string) => { const r = s.listening_rooms.find((x) => x.id === room); if (r) r.member_count = s.room_participants.filter((p) => p.room_id === room).length; };

  function added(s: Store, t: TableName, r: Row) {
    if (t === "follows") {
      const target = s.profiles.find((p) => p.id === r.following_id);
      r.status = target?.visibility === "public" ? "accepted" : "pending";
      notify(s, r.following_id as string, r.follower_id as string, r.status === "pending" ? "follow_request" : "follow", {});
    }
    if (t === "blocks") s.follows = s.follows.filter((f) => !((f.follower_id === r.blocker_id && f.following_id === r.blocked_id) || (f.follower_id === r.blocked_id && f.following_id === r.blocker_id)));
    if (t === "post_likes" || t === "post_comments") {
      count(s, r.post_id as string);
      const author = s.social_posts.find((p) => p.id === r.post_id)!.author_id;
      notify(s, author, (r.user_id ?? r.author_id) as string, t === "post_likes" ? "like" : "comment", { post_id: r.post_id as string, ...(t === "post_likes" ? { emoji: r.emoji as string } : { body: String(r.body).slice(0, 80) }) });
    }
    if (t === "queue_votes") { const q = s.room_queue.find((x) => x.id === r.item_id)!; q.vote_count = s.queue_votes.filter((v) => v.item_id === q.id).length; emit("room_queue", "UPDATE", q); }
    if (t === "playlist_collaborators") { const p = s.playlists.find((x) => x.id === r.playlist_id)!; notify(s, r.user_id as string, me()!, "playlist_invite", { playlist_id: p.id, title: p.title }); }
    if (t === "playlist_songs") { const p = s.playlists.find((x) => x.id === r.playlist_id); if (p) p.updated_at = now(); }
    if (t === "messages" && r.conversation_id) { const c = s.conversations.find((x) => x.id === r.conversation_id); if (c) c.last_message_at = now(); }
  }

  const PK: Partial<Record<TableName, string[]>> = {
    saved_songs: ["user_id", "song_id"], follows: ["follower_id", "following_id"], blocks: ["blocker_id", "blocked_id"], post_likes: ["post_id", "user_id"], queue_votes: ["item_id", "user_id"],
    message_reactions: ["message_id", "user_id", "emoji"], playlist_collaborators: ["playlist_id", "user_id"], playlist_songs: ["playlist_id", "song_id"], songs: ["id"], artists: ["id"], albums: ["id"],
  };
  function insertRow(s: Store, t: TableName, input: Row) {
    const row: Row = { ...(HAS_ID.includes(t) ? { id: crypto.randomUUID() } : {}), ...DEFAULTS[t], [TIMED[t] ?? "created_at"]: now(), ...input };
    if (t === "playlist_songs" || t === "room_queue") row.position ??= Date.now();
    if (t === "playlists") row.updated_at ??= now();
    allow(s, t, row);
    if ((t === "message_reactions" && !EMOJI.includes(row.emoji as string)) || (t === "post_likes" && !REACTIONS.includes(row.emoji as string))) err("Pick one of VYBEE's reactions.");
    if (PK[t] && rows(s, t).some((x) => PK[t]!.every((k) => x[k] === row[k]))) err("That already exists.");
    rateLimit(s, t, row); rows(s, t).push(row); added(s, t, row); emit(t, "INSERT", row);
  }

  // ── rooms ──
  const liveRoom = (s: Store, id: string) => s.listening_rooms.find((r) => r.id === id && !r.ended_at) ?? err("This room has ended.");
  function playNext(s: Store, r: Room, item?: string | null) {
    s.room_queue.filter((q) => q.room_id === r.id && q.status === "playing").forEach((q) => { q.status = "played"; emit("room_queue", "UPDATE", q); });
    const q = item ? s.room_queue.find((x) => x.id === item && x.room_id === r.id) : s.room_queue.filter((x) => x.room_id === r.id && x.status === "queued").sort((a, b) => a.position - b.position)[0];
    Object.assign(r, q ? { current_item_id: q.id, current_song_id: q.song_id, is_playing: true, started_at: now(), paused_ms: 0, last_active_at: now() }
      : { current_item_id: null, current_song_id: null, is_playing: false, started_at: null, paused_ms: 0 });
    if (q) { q.status = "playing"; emit("room_queue", "UPDATE", q); }
  }
  const WEEK = 7 * 86400_000, code = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  const valid = (i: { created_at: string; expires_at?: string }) => Date.parse(i.expires_at ?? i.created_at) + (i.expires_at ? 0 : WEEK) > Date.now(); // demo data saved before invites expired has no date
  const renewInvite = (s: Store, room: string) => Object.assign(s.room_invites.find((i) => i.room_id === room)!, { code: code(), created_at: now(), expires_at: new Date(Date.now() + WEEK).toISOString() }).code;
  const tries = (s: Store, u: string) => (s.invite_tries_demo ?? []).filter((t) => t.user_id === u && t.at > Date.now() - 600_000);
  const checkTries = (s: Store, u: string) => { if (tries(s, u).length >= 10) err("Too many wrong invite codes. Try again in 10 minutes."); };
  const wrongInvite = (s: Store, u: string, c: string) => { s.invite_tries_demo = [...tries(s, u).filter((t) => t.code !== c.toUpperCase()), { user_id: u, code: c.toUpperCase(), at: Date.now() }]; };
  /** Takes someone out of a room. Removing them, or leaving a private room, moves everyone else to a new live channel. */
  const takeOut = (s: Store, room: string, index: number, removed: boolean) => {
    const [gone] = s.room_participants.splice(index, 1), r = s.listening_rooms.find((x) => x.id === room)!;
    emit("room_participants", "DELETE", { ...gone, left_epoch: r.live_epoch ?? 0 }); members(s, room);
    if (removed || r.is_private) r.live_epoch = (r.live_epoch ?? 0) + 1;
  };
  const MISSING = 120_000, EMPTY = 3_600_000, since = (t: string) => Date.now() - Date.parse(t);
  /** Sample listeners never go away, so only rooms opened by a real account are handed on or closed. */
  const real = (s: Store, id: string) => (s as Store & { accounts: Account[] }).accounts.some((a) => a.id === id);
  const closeEmptyRooms = (s: Store) => s.listening_rooms.filter((r) => !r.ended_at && real(s, r.host_id) && since(r.last_active_at) > EMPTY).forEach((r) => { r.ended_at = now(); r.is_playing = false; emit("listening_rooms", "UPDATE", r); });
  function replaceMissingHost(s: Store, r: Room) {
    const here = s.room_participants.filter((p) => p.room_id === r.id), host = here.find((p) => p.user_id === r.host_id);
    if (!real(s, r.host_id) || (host && since(host.last_seen_at) < MISSING)) return;
    const heir = firstInLine(here.filter((p) => p !== host && since(p.last_seen_at) < MISSING)); if (!heir) return;
    if (host) { host.role = "moderator"; emit("room_participants", "UPDATE", host); }
    heir.role = "host"; r.host_id = heir.user_id; emit("room_participants", "UPDATE", heir); emit("listening_rooms", "UPDATE", r);
  }
  const RANK = { host: 0, moderator: 1, listener: 2 };
  const firstInLine = (list: Participant[]): Participant | undefined => [...list].sort((a, b) => Number(since(a.last_seen_at) > MISSING) - Number(since(b.last_seen_at) > MISSING) || RANK[a.role] - RANK[b.role] || a.joined_at.localeCompare(b.joined_at))[0];
  const user = () => me() ?? err("Sign in first");
  const rpc: { [R in keyof RpcMap]: (s: Store, a: RpcMap[R][0]) => RpcMap[R][1] } = {
    username_available: (s, { name }) => /^[a-z0-9_]{3,20}$/.test(name.toLowerCase()) && !s.profiles.some((p) => p.username === name.toLowerCase()),
    create_room(s, a) {
      const host = user(), id = crypto.randomUUID();
      closeEmptyRooms(s);
      const r: Room = { id, host_id: host, title: a.p_title.trim() || err("Give your room a name."), description: a.p_description.trim(), is_private: a.p_private, queue_mode: a.p_queue_mode, hue: a.p_hue,
        current_item_id: null, current_song_id: null, is_playing: false, started_at: null, paused_ms: 0, member_count: 1, live_epoch: 0, last_active_at: now(), ended_at: null, created_at: now() };
      s.listening_rooms.push(r);
      s.room_invites.push({ room_id: id, code: code(), created_at: now(), expires_at: new Date(Date.now() + WEEK).toISOString() });
      s.room_participants.push({ room_id: id, user_id: host, role: "host", muted: false, joined_at: now(), last_seen_at: now() });
      if (a.p_song) rpc.room_add_song(s, { p_room: id, p_song: a.p_song });
      return id;
    },
    room_by_invite(s, { p_code }) {
      const u = user(); checkTries(s, u);
      const i = s.room_invites.find((x) => x.code === p_code.toUpperCase() && valid(x)), r = s.listening_rooms.find((x) => x.id === i?.room_id && !x.ended_at);
      if (!r) wrongInvite(s, u, p_code);
      return r ? { id: r.id, title: r.title, description: r.description, hue: r.hue, member_count: r.member_count, host: s.profiles.find((p) => p.id === r.host_id)!.display_name } : null;
    },
    join_room(s, { p_room, p_code }) {
      closeEmptyRooms(s);
      const u = user(), r = liveRoom(s, p_room);
      if (s.room_bans_demo?.includes(p_room + u) || blocked(s, r.host_id, u)) err("You can't join this room.");
      const here = s.room_participants.find((p) => p.room_id === p_room && p.user_id === u);
      if (here) { here.last_seen_at = r.last_active_at = now(); replaceMissingHost(s, r); return true; }
      if (r.is_private && r.host_id !== u) {
        if (!p_code) return false;
        checkTries(s, u);
        if (!s.room_invites.some((i) => i.room_id === p_room && i.code === p_code.toUpperCase() && valid(i))) { wrongInvite(s, u, p_code); return false; }
      }
      const p: Participant = { room_id: p_room, user_id: u, role: r.host_id === u ? "host" : "listener", muted: false, joined_at: now(), last_seen_at: now() };
      s.room_participants.push(p); members(s, p_room); emit("room_participants", "INSERT", p);
      r.last_active_at = now(); replaceMissingHost(s, r);
      return true;
    },
    reset_room_invite(s, { p_room }) {
      if ((role(s, p_room) ?? "listener") === "listener") err("Only the host and moderators can make a new invite link.");
      return renewInvite(s, p_room);
    },
    leave_room(s, { p_room }) {
      const u = user(), i = s.room_participants.findIndex((p) => p.room_id === p_room && p.user_id === u); if (i < 0) return;
      takeOut(s, p_room, i, false);
      const r = s.listening_rooms.find((x) => x.id === p_room)!; if (r.host_id !== u) return;
      const heir = firstInLine(s.room_participants.filter((p) => p.room_id === p_room));
      if (heir) { heir.role = "host"; r.host_id = heir.user_id; emit("room_participants", "UPDATE", heir); } else { r.ended_at = now(); r.is_playing = false; }
      emit("listening_rooms", "UPDATE", r);
    },
    end_room(s, { p_room }) { const r = liveRoom(s, p_room); if (r.host_id !== user()) err("Only the host can end this room."); r.ended_at = now(); r.is_playing = false; emit("listening_rooms", "UPDATE", r); },
    room_heartbeat(s, { p_room }) {
      const p = s.room_participants.find((x) => x.room_id === p_room && x.user_id === user()); if (!p) return;
      p.last_seen_at = now(); const r = s.listening_rooms.find((x) => x.id === p_room); if (r) { r.last_active_at = now(); if (!r.ended_at) replaceMissingHost(s, r); }
    },
    room_add_song(s, { p_room, p_song }) {
      const u = user(), mineRole = role(s, p_room) ?? err("Join the room first."), r = liveRoom(s, p_room);
      if (s.room_queue.some((q) => q.room_id === p_room && q.song_id === p_song && (q.status === "queued" || q.status === "suggested"))) err("That song is already in line.");
      const q: QueueItem = { id: crypto.randomUUID(), room_id: p_room, song_id: p_song, added_by: u, status: r.queue_mode === "open" || mineRole !== "listener" ? "queued" : "suggested", position: Date.now(), vote_count: 0, unplayable_for: [], created_at: now() };
      s.room_queue.push(q); emit("room_queue", "INSERT", q);
      if (q.status === "queued" && !r.current_item_id) { playNext(s, r); emit("listening_rooms", "UPDATE", r); }
      return q.id;
    },
    room_control(s, { p_room, p_action, p_item, p_ms }) {
      const mineRole = role(s, p_room), r = s.listening_rooms.find((x) => x.id === p_room && !x.ended_at);
      if (!r || !mineRole) return err("Join the room first.");
      const pos = r.is_playing ? Date.now() - Date.parse(r.started_at!) : r.paused_ms;
      if (p_action === "advance") {
        const dur = s.songs.find((x) => x.id === r.current_song_id)?.duration_ms ?? 0;
        if (r.current_item_id !== p_item || !r.is_playing || pos < dur - 1500) return;
        playNext(s, r); emit("listening_rooms", "UPDATE", r); return;
      }
      if (p_action === "unplayable") {
        const u = user(), q = s.room_queue.find((x) => x.id === p_item); if (!q || r.current_item_id !== p_item) return;
        const reports = (q.unplayable_for = [...new Set([...(q.unplayable_for ?? []), u])]);
        const people = s.room_participants.filter((p) => p.room_id === p_room && (since(p.last_seen_at) < MISSING || p.user_id === u));
        if (mineRole !== "listener" || people.filter((p) => reports.includes(p.user_id)).length * 2 >= people.length) { playNext(s, r); emit("listening_rooms", "UPDATE", r); }
        return;
      }
      if (mineRole === "listener") err("Only the host and moderators can control the music.");
      const item = s.room_queue.find((q) => q.id === p_item && q.room_id === p_room);
      if (p_action === "skip") playNext(s, r);
      else if (p_action === "play_item") playNext(s, r, p_item);
      else if (p_action === "pause") Object.assign(r, { is_playing: false, paused_ms: Math.max(pos, 0) });
      else if (p_action === "resume") { if (!r.current_item_id) playNext(s, r); else if (!r.is_playing) Object.assign(r, { is_playing: true, started_at: new Date(Date.now() - r.paused_ms).toISOString() }); }
      else if (p_action === "seek") Object.assign(r, { started_at: new Date(Date.now() - Math.max(p_ms ?? 0, 0)).toISOString(), paused_ms: Math.max(p_ms ?? 0, 0) });
      else if (item) {
        if (p_action === "approve" && item.status === "suggested") Object.assign(item, { status: "queued", position: Date.now() });
        if (p_action === "remove" && (item.status === "queued" || item.status === "suggested")) item.status = "dismissed";
        if (p_action === "top" && item.status === "queued") item.position = Math.min(...s.room_queue.filter((q) => q.room_id === p_room && q.status === "queued").map((q) => q.position)) - 1;
        emit("room_queue", "UPDATE", item);
        if (p_action === "approve" && !r.current_item_id) playNext(s, r);
      }
      emit("listening_rooms", "UPDATE", r);
    },
    room_moderate(s, { p_room, p_user, p_action }) {
      const mineRole = role(s, p_room), i = s.room_participants.findIndex((p) => p.room_id === p_room && p.user_id === p_user), them = s.room_participants[i];
      if (!mineRole || mineRole === "listener" || !them || them.role === "host" || (mineRole === "moderator" && them.role === "moderator")) err("You don't have permission to do that.");
      if ((p_action === "promote" || p_action === "demote") && mineRole !== "host") err("Only the host can change roles.");
      if (p_action === "remove") { (s.room_bans_demo ??= []).push(p_room + p_user); takeOut(s, p_room, i, true); return; }
      if (p_action === "mute" || p_action === "unmute") them.muted = p_action === "mute"; else them.role = p_action === "promote" ? "moderator" : "listener";
      emit("room_participants", "UPDATE", them);
    },
    invite_to_room(s, { p_room, p_user }) {
      const u = user(), mineRole = role(s, p_room); if (!mineRole) err("Join the room first.");
      const r = liveRoom(s, p_room), current = s.room_invites.find((i) => i.room_id === p_room)!;
      if (!valid(current) && mineRole === "listener") err("The invite link has expired. Ask the host for a new one.");
      const code = valid(current) ? current.code : renewInvite(s, p_room);
      if (!s.notifications.some((n) => n.user_id === p_user && n.actor_id === u && n.type === "room_invite" && n.data.code === code && Date.now() - Date.parse(n.created_at) < 600000))
        notify(s, p_user, u, "room_invite", { room_id: r.id, title: r.title, code });
    },
    start_conversation(s, { p_user }) {
      const u = user(); if (p_user === u) err("You can't message yourself."); if (blocked(s, u, p_user)) err("You can't message this person.");
      const found = s.conversation_members.find((a) => a.user_id === u && s.conversation_members.some((b) => b.conversation_id === a.conversation_id && b.user_id === p_user));
      if (found) return found.conversation_id;
      const id = crypto.randomUUID();
      s.conversations.push({ id, last_message_at: now(), created_at: now() });
      for (const x of [u, p_user]) s.conversation_members.push({ conversation_id: id, user_id: x, last_read_at: now() });
      return id;
    },
    delete_message(s, { p_id }) {
      const m = s.messages.find((x) => x.id === p_id); if (!m) return;
      if (m.author_id !== user() && !(m.room_id && ["host", "moderator"].includes(role(s, m.room_id) ?? ""))) err("You can't delete this message.");
      Object.assign(m, { deleted_at: now(), body: "", song_id: null }); emit("messages", "UPDATE", m);
    },
    inbox(s) {
      const u = user(), mineIn = s.conversation_members.filter((c) => c.user_id === u);
      return mineIn.flatMap((c) => {
        const conv = s.conversations.find((x) => x.id === c.conversation_id); if (!conv) return [];
        const last = s.messages.filter((m) => m.conversation_id === conv.id).reduce<Message | null>((a, m) => (a && a.created_at > m.created_at ? a : m), null);
        return [{ id: conv.id, last_message_at: conv.last_message_at, last_read_at: c.last_read_at, last_message: last, other_id: s.conversation_members.find((o) => o.conversation_id === conv.id && o.user_id !== u)?.user_id ?? null }];
      }).sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
    },
    // Demo mode has no moderators: everything in it belongs to whoever uses this browser.
    am_moderator: () => false,
    open_reports: () => err("Only moderators can see reports."),
    handle_report: () => err("Only moderators can handle reports."),
  };

  // ── auth ──
  const listeners = new Set<(id: string | null) => void>();
  const setUser = (id: string | null) => { if (id) session.setItem(SESSION, id); else session.removeItem(SESSION); listeners.forEach((f) => f(id)); };
  const digest = async (email: string, pw: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${email}:${pw}`)))].map((b) => b.toString(16).padStart(2, "0")).join("");

  /** A new demo account starts with a welcome so inbox and activity aren't blank. */
  function welcome(s: Store, id: string) {
    const host = uid("priya.wav"), alex = uid("alexplays"), conv = uid("welcome" + id);
    s.follows.push({ follower_id: host, following_id: id, status: "accepted", created_at: now() });
    s.conversations.push({ id: conv, last_message_at: now(), created_at: now() });
    s.conversation_members.push({ conversation_id: conv, user_id: id, last_read_at: new Date(0).toISOString() }, { conversation_id: conv, user_id: host, last_read_at: now() });
    const m = msg({ conversation_id: conv, author_id: host, body: "Welcome to VYBEE. I'm a sample listener, so I won't reply, but everything here works. Try reacting to this.", song_id: "demo:saffron-kaur-night-bus-to-bandra" });
    s.messages.push(m);
    notify(s, id, host, "follow", {});
    notify(s, id, alex, "room_invite", { room_id: uid("roomlate"), title: "Late night, lights low", code: hash(uid("roomlate")).toString(36).toUpperCase().slice(0, 7) });
  }

  const auth: Auth = {
    async userId() { const u = me(); return u && load().profiles.some((p) => p.id === u) ? u : null; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async signUp({ email, password, username, displayName }) {
      if (!password || !username || !displayName) return err("Fill in every field.");
      const e = email.trim().toLowerCase(), d = await digest(e, password), name = username.toLowerCase();
      const id = write((s) => {
        if (s.accounts.some((a) => a.email === e)) err("An account with this email already exists.");
        if (!rpc.username_available(s, { name })) err("That username is taken.");
        const id = crypto.randomUUID();
        s.accounts.push({ id, email: e, digest: d });
        s.profiles.push({ id, username: name, display_name: displayName.trim() || name, avatar_url: null, hue: hash(id) % 360, visibility: "public", show_listening: true, match_opt_in: false, onboarded_at: null, created_at: now() } satisfies Profile);
        s.profile_details.push({ user_id: id, bio: "", location: "" });
        s.user_preferences.push({ user_id: id, favourite_genres: [], favourite_artists: [], updated_at: now() });
        welcome(s, id);
        return id;
      });
      setUser(id); return { needsConfirmation: false };
    },
    async signIn(email, password) {
      const e = email.trim().toLowerCase(), d = await digest(e, password), a = load().accounts.find((x) => x.email === e && x.digest === d);
      setUser(a?.id ?? err("That email and password don't match."));
    },
    async signOut() { setUser(null); },
    async sendReset() { err("Demo mode can't send email. Connect Supabase to enable password resets, or create a new demo account."); },
    async setPassword(password) {
      const u = user(), a = load().accounts.find((x) => x.id === u)!, d = await digest(a.email, password);
      write((s) => { s.accounts.find((x) => x.id === u)!.digest = d; });
    },
    async deleteAccount(password) {
      const u = user(), a = load().accounts.find((x) => x.id === u)!;
      if (await digest(a.email, password) !== a.digest) err("That password isn't right.");
      write((s) => {
        s.room_participants.filter((p) => p.user_id === u).map((p) => p.room_id).forEach((p_room) => rpc.leave_room(s, { p_room }));
        const all = s as unknown as Record<string, Row[]>, gone = (t: TableName, col: string, ids: unknown[]) => { all[t] = all[t].filter((r) => !ids.includes(r[col])); };
        const owned = s.playlists.filter((p) => p.owner_id === u).map((p) => p.id), posts = s.social_posts.filter((p) => p.author_id === u).map((p) => p.id), said = s.messages.filter((m) => m.author_id === u).map((m) => m.id);
        for (const t of Object.keys(READ).concat("profiles", "queue_votes") as TableName[]) for (const col of ["user_id", "author_id", "owner_id", "host_id", "follower_id", "following_id", "blocker_id", "blocked_id", "reporter_id", "actor_id"]) gone(t, col, [u]);
        gone("profiles", "id", [u]); gone("playlist_songs", "playlist_id", owned); gone("playlist_collaborators", "playlist_id", owned); gone("post_likes", "post_id", posts); gone("post_comments", "post_id", posts); gone("message_reactions", "message_id", said);
        s.social_posts.forEach((p) => count(s, p.id)); s.accounts = s.accounts.filter((x) => x.id !== u);
      });
      setUser(null);
    },
  };

  return {
    mode: "demo", auth,
    async list(table, q = {}) {
      const s = load(), { eq, in: within, gt, lt, isNull, search, order, limit } = q as Query<Row>, visible = READ[table] as ((s: Store, r: Row) => boolean) | undefined;
      const source = rows(s, table);
      let out = source.filter((r) =>
        (!eq || matches(r, eq as Row)) && (!within || Object.entries(within).every(([k, v]) => (v as unknown[]).includes(r[k]))) &&
        (!gt || Object.entries(gt).every(([k, v]) => String(r[k]) > String(v))) && (!lt || Object.entries(lt).every(([k, v]) => String(r[k]) < String(v))) &&
        (!isNull || isNull.every((k) => r[k as string] == null)) &&
        (!search?.text.trim() || search.columns.some((c) => String(r[c as string]).toLowerCase().includes(search.text.trim().toLowerCase()))) &&
        (!visible || visible(s, r)));
      if (order) { const [k, dir] = order as [string, string]; out = [...out].sort((a, b) => (a[k]! < b[k]! ? -1 : a[k]! > b[k]! ? 1 : 0) * (dir === "asc" ? 1 : -1)); }
      return structuredClone(out.slice(0, limit ?? 500)) as never;
    },
    async insert(table, input) { write((s) => (Array.isArray(input) ? input : [input]).forEach((r) => insertRow(s, table, r as Row))); },
    async upsert(table, input, conflict) {
      write((s) => {
        const found = rows(s, table).find((x) => conflict.every((k) => x[k as string] === (input as Row)[k as string]));
        if (!found) return insertRow(s, table, input as Row);
        allow(s, table, found); Object.assign(found, input); emit(table, "UPDATE", found);
      });
    },
    async update(table, match, patch) {
      write((s) => {
        if (table === "profiles" && "username" in patch && s.profiles.some((p) => p.username === (patch as Row).username && p.id !== me())) err("That username is taken.");
        rows(s, table).filter((r) => matches(r, match as Row)).forEach((r) => {
          allow(s, table, r); const was = r.status; Object.assign(r, patch); emit(table, "UPDATE", r);
          if (table === "follows" && was === "pending" && r.status === "accepted") notify(s, r.follower_id as string, r.following_id as string, "follow_accepted", {});
        });
      });
    },
    async remove(table, match) {
      write((s) => {
        const gone = rows(s, table).filter((r) => matches(r, match as Row));
        gone.forEach((r) => allow(s, table, r));
        (s as unknown as Record<string, Row[]>)[table] = rows(s, table).filter((r) => !gone.includes(r));
        gone.forEach((r) => {
          emit(table, "DELETE", r);
          if (table === "post_likes" || table === "post_comments") count(s, r.post_id as string);
          if (table === "queue_votes") { const q = s.room_queue.find((x) => x.id === r.item_id); if (q) { q.vote_count = s.queue_votes.filter((v) => v.item_id === q.id).length; emit("room_queue", "UPDATE", q); } }
          if (table === "playlists") { s.playlist_songs = s.playlist_songs.filter((x) => x.playlist_id !== r.id); s.playlist_collaborators = s.playlist_collaborators.filter((x) => x.playlist_id !== r.id); }
        });
      });
    },
    async rpc(name, args) { return write((s) => (rpc[name] as (s: Store, a: unknown) => unknown)(s, args)) as never; },
    channel(topic, h, presence) {
      const sub: Sub = { topic, h, presence }; subs.add(sub);
      h.onStatus?.("connecting" as ChannelStatus);
      queueMicrotask(() => { if (!subs.has(sub)) return; h.onStatus?.("live"); if (presence) bus.post({ kind: "presence", topic, data: presence, from: tab }); bus.post({ kind: "hello", topic, from: tab }); syncPresence(topic); });
      const off = () => { if (presence) bus.post({ kind: "presence", topic, data: null, from: tab }); };
      if (typeof addEventListener === "function") addEventListener("pagehide", off);
      return {
        send: (event, data) => { const m: BusMessage = { kind: "client", topic, event, data, from: tab }; bus.post(m); },
        close: () => { subs.delete(sub); off(); syncPresence(topic); if (typeof removeEventListener === "function") removeEventListener("pagehide", off); },
      };
    },
    async uploadAvatar(_id, file) {
      const buf = new Uint8Array(await file.arrayBuffer()); let bin = ""; for (const b of buf) bin += String.fromCharCode(b);
      return `data:${file.type};base64,${btoa(bin)}`;
    },
  };
}
/**
 * Cross-tab messaging. Data changes travel through `storage` events, which arrive only after the new data is readable
 * in the receiving tab. BroadcastChannel can overtake it, so it is used just for typing, reactions and presence.
 */
export function browserBus(name = "vybe.demo"): Bus {
  const ch = typeof BroadcastChannel === "function" ? new BroadcastChannel(name) : null, signal = `${name}.signal`;
  let n = 0;
  return {
    post: (m) => { if (m.kind === "change") localStorage.setItem(signal, JSON.stringify({ ...m, n: `${Date.now()}.${n++}` })); else ch?.postMessage(m); },
    listen: (fn) => {
      if (ch) ch.onmessage = (e) => fn(e.data as BusMessage);
      addEventListener("storage", (e) => { if (e.key === signal && e.newValue) fn(JSON.parse(e.newValue) as BusMessage); });
    },
  };
}
