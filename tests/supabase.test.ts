// Integration tests for the real database rules. Needs `npx supabase start` and:
//   SUPABASE_TEST_URL, SUPABASE_TEST_ANON_KEY, SUPABASE_TEST_SERVICE_KEY (all set by `npm run test:db`)
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.SUPABASE_TEST_URL, key = process.env.SUPABASE_TEST_ANON_KEY, serviceKey = process.env.SUPABASE_TEST_SERVICE_KEY;
const song = "demo:juno-vale-rem", other = "demo:tomo-ishida-trio-steam";
type User = { sb: SupabaseClient; id: string };
const run = Date.now().toString(36).slice(-6);

async function user(name: string): Promise<User> {
  const sb = createClient(url!, key!, { auth: { persistSession: false } });
  const email = `${name}${run}@example.test`, password = "password123";
  // Made by the administrator, so these tests don't each need to open a confirmation email.
  const admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
  const made = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: name + run, display_name: name } });
  if (made.error) throw made.error;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { sb, id: made.data.user.id };
}
const ok = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T>; };
const rows = async (u: User, table: string, column: string, value: string) => ok(await u.sb.from(table).select("*").eq(column, value)) as Record<string, unknown>[];

describe.skipIf(!url || !key || !serviceKey)("Supabase row level security and realtime", () => {
  let a: User, b: User, c: User, room: string, code: string;
  beforeAll(async () => { [a, b, c] = await Promise.all([user("ana"), user("ben"), user("cat")]); });

  it("creates a profile for each new account and blocks anonymous reads", async () => {
    expect((await rows(a, "profiles", "id", a.id))[0].username).toBe("ana" + run);
    const anon = createClient(url!, key!, { auth: { persistSession: false } });
    expect((await anon.from("profiles").select("*")).error).toBeTruthy();
  });

  it("stops people editing each other or planting catalogue data", async () => {
    ok(await b.sb.from("profiles").update({ display_name: "hacked" }).eq("id", a.id));
    expect((await rows(a, "profiles", "id", a.id))[0].display_name).toBe("ana");
    expect((await b.sb.from("songs").insert({ id: "apple:1", provider: "apple", title: "x", artist_name: "x", duration_ms: 1000 })).error).toBeTruthy();
    expect((await b.sb.from("listening_history").insert({ user_id: a.id, song_id: song })).error).toBeTruthy();
  });

  it("hides private rooms until someone has the code", async () => {
    room = ok(await a.sb.rpc("create_room", { p_title: "Secret", p_description: "", p_private: true, p_queue_mode: "suggest", p_hue: 10, p_song: song }));
    expect(await rows(b, "listening_rooms", "id", room)).toHaveLength(0);
    expect((await b.sb.rpc("join_room", { p_room: room })).error?.message).toMatch(/invitation/);
    expect(await rows(b, "room_invites", "room_id", room)).toHaveLength(0);
    code = (await rows(a, "room_invites", "room_id", room))[0].code as string;
    expect(ok(await b.sb.rpc("room_by_invite", { p_code: code }))).toMatchObject({ id: room });
    ok(await b.sb.rpc("join_room", { p_room: room, p_code: code }));
    expect(await rows(b, "room_participants", "room_id", room)).toHaveLength(2);
  });

  it("delivers chat over a private channel to members only", async () => {
    const listen = async (u: User) => {
      const got: string[] = [];
      await u.sb.realtime.setAuth();
      const channel = u.sb.channel(`room:${room}`, { config: { private: true } }).on("broadcast", { event: "change" }, ({ payload }) => payload.table === "messages" && got.push(payload.row.body));
      const status = await new Promise<string>((res) => channel.subscribe((s) => s !== "CLOSED" && res(s)));
      return { got, status };
    };
    const member = await listen(b), outsider = await listen(c);
    expect(member.status).toBe("SUBSCRIBED");
    expect(outsider.status).not.toBe("SUBSCRIBED");
    ok(await a.sb.from("messages").insert({ room_id: room, author_id: a.id, body: "hello room" }));
    await expect.poll(() => member.got, { timeout: 10_000 }).toContain("hello room");
    expect(outsider.got).toHaveLength(0);
    expect(await rows(c, "messages", "room_id", room)).toHaveLength(0);
    expect((await c.sb.from("messages").insert({ room_id: room, author_id: c.id, body: "let me in" })).error).toBeTruthy();
  });

  it("enforces roles, suggestions, muting and rate limits", async () => {
    expect((await b.sb.rpc("room_control", { p_room: room, p_action: "skip" })).error?.message).toMatch(/host and moderators/);
    ok(await b.sb.rpc("room_add_song", { p_room: room, p_song: other }));
    const item = (await rows(a, "room_queue", "room_id", room)).find((q) => q.status === "suggested")!;
    ok(await b.sb.from("queue_votes").insert({ item_id: item.id, user_id: b.id }));
    expect((await rows(a, "room_queue", "id", item.id as string))[0].vote_count).toBe(1);
    ok(await a.sb.rpc("room_control", { p_room: room, p_action: "approve", p_item: item.id }));
    ok(await a.sb.rpc("room_control", { p_room: room, p_action: "skip" }));
    expect((await rows(b, "listening_rooms", "id", room))[0].current_song_id).toBe(other);
    ok(await a.sb.rpc("room_moderate", { p_room: room, p_user: b.id, p_action: "mute" }));
    expect((await b.sb.from("messages").insert({ room_id: room, author_id: b.id, body: "muted?" })).error).toBeTruthy();
    const errors = [];
    for (let i = 0; i < 12; i++) errors.push((await a.sb.from("messages").insert({ room_id: room, author_id: a.id, body: `spam ${i}` })).error?.message);
    expect(errors.some((e) => /too fast/.test(e ?? ""))).toBe(true);
  });

  it("removes and bans, and hands the room on when the host leaves", async () => {
    ok(await a.sb.rpc("room_moderate", { p_room: room, p_user: b.id, p_action: "remove" }));
    expect((await b.sb.rpc("join_room", { p_room: room, p_code: code })).error?.message).toMatch(/can't join/);
    ok(await c.sb.rpc("join_room", { p_room: room, p_code: code }));
    ok(await a.sb.rpc("leave_room", { p_room: room }));
    expect((await rows(c, "listening_rooms", "id", room))[0].host_id).toBe(c.id);
  });

  it("keeps direct messages private and honours blocks", async () => {
    const [a, b] = await Promise.all([user("dee"), user("eli")]); // fresh senders, clear of the rate limit above
    const conv: string = ok(await a.sb.rpc("start_conversation", { p_user: b.id }));
    expect(ok(await b.sb.rpc("start_conversation", { p_user: a.id }))).toBe(conv);
    ok(await a.sb.from("messages").insert({ conversation_id: conv, author_id: a.id, body: "psst" }));
    expect(await rows(b, "messages", "conversation_id", conv)).toHaveLength(1);
    expect(await rows(c, "messages", "conversation_id", conv)).toHaveLength(0);
    ok(await b.sb.from("blocks").insert({ blocker_id: b.id, blocked_id: a.id }));
    expect((await a.sb.from("messages").insert({ conversation_id: conv, author_id: a.id, body: "still there?" })).error).toBeTruthy();
    expect((await a.sb.rpc("start_conversation", { p_user: b.id })).error).toBeTruthy();
    ok(await b.sb.from("blocks").delete().eq("blocked_id", a.id));
  });

  it("applies profile privacy and follow requests", async () => {
    ok(await a.sb.from("saved_songs").insert({ user_id: a.id, song_id: song }));
    ok(await a.sb.from("profiles").update({ visibility: "followers" }).eq("id", a.id));
    expect(await rows(c, "saved_songs", "user_id", a.id)).toHaveLength(0);
    ok(await c.sb.from("follows").insert({ follower_id: c.id, following_id: a.id }));
    expect((await rows(c, "follows", "follower_id", c.id))[0].status).toBe("pending");
    expect((await c.sb.from("follows").update({ status: "accepted" }).eq("follower_id", c.id).select()).data ?? []).toHaveLength(0);
    ok(await a.sb.from("follows").update({ status: "accepted" }).eq("follower_id", c.id));
    expect(await rows(c, "saved_songs", "user_id", a.id)).toHaveLength(1);
  });

  it("supports collaborative playlists and post counts", async () => {
    ok(await a.sb.from("playlists").insert({ owner_id: a.id, title: "Mix", is_public: false }));
    const pl = (await rows(a, "playlists", "owner_id", a.id))[0].id as string;
    expect(await rows(b, "playlists", "id", pl)).toHaveLength(0);
    expect((await b.sb.from("playlist_songs").insert({ playlist_id: pl, song_id: song, added_by: b.id })).error).toBeTruthy();
    ok(await a.sb.from("playlist_collaborators").insert({ playlist_id: pl, user_id: b.id }));
    ok(await b.sb.from("playlist_songs").insert({ playlist_id: pl, song_id: song, added_by: b.id }));
    expect(await rows(a, "playlist_songs", "playlist_id", pl)).toHaveLength(1);
    ok(await b.sb.from("social_posts").insert({ author_id: b.id, kind: "discovery", body: "new" }));
    const post = (await rows(b, "social_posts", "author_id", b.id))[0].id as string;
    ok(await c.sb.from("post_likes").insert({ post_id: post, user_id: c.id }));
    expect((await rows(b, "social_posts", "id", post))[0].like_count).toBe(1);
    expect((await rows(b, "notifications", "user_id", b.id)).some((n) => n.type === "like")).toBe(true);
    expect((await b.sb.from("social_posts").update({ like_count: 999 }).eq("id", post)).error).toBeTruthy();
  });
});
