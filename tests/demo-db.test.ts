import { describe, expect, it, vi } from "vitest";
import { createDemoDb, type KV } from "@/lib/db/demo";

const memory = (): KV => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
const bus = () => ({ post: () => {}, listen: () => {} });
const song = "demo:juno-vale-rem", other = "demo:tomo-ishida-trio-steam";

async function world() {
  const store = memory();
  const user = async (name: string) => {
    const d = createDemoDb(store, memory(), bus());
    await d.auth.signUp({ email: `${name}@example.test`, password: "password123", username: name, displayName: name });
    return { d, id: (await d.auth.userId())! };
  };
  return { a: await user("ana"), b: await user("ben") };
}

describe("demo backend follows the same rules as the database", () => {
  it("guards private rooms with the invite code", async () => {
    const { a, b } = await world();
    const room = await a.d.rpc("create_room", { p_title: "Secret", p_description: "", p_private: true, p_queue_mode: "open", p_hue: 1, p_song: song });
    expect(await b.d.list("listening_rooms", { eq: { id: room } })).toHaveLength(0);
    expect(await b.d.rpc("join_room", { p_room: room })).toBe(false);
    const [{ code }] = await a.d.list("room_invites", { eq: { room_id: room } });
    await b.d.rpc("join_room", { p_room: room, p_code: code });
    expect(await b.d.list("room_participants", { eq: { room_id: room } })).toHaveLength(2);
  });

  it("cancels old invites, limits guesses and moves the live channel when someone is removed", async () => {
    const { a, b } = await world();
    const room = await a.d.rpc("create_room", { p_title: "Secret", p_description: "", p_private: true, p_queue_mode: "open", p_hue: 1 });
    const [{ code: old }] = await a.d.list("room_invites", { eq: { room_id: room } });
    const fresh = await a.d.rpc("reset_room_invite", { p_room: room });
    expect(await b.d.rpc("room_by_invite", { p_code: old })).toBeNull();
    expect(await b.d.rpc("join_room", { p_room: room, p_code: old })).toBe(false);
    expect(await b.d.rpc("join_room", { p_room: room, p_code: fresh })).toBe(true);
    await expect(b.d.rpc("reset_room_invite", { p_room: room })).rejects.toThrow(/host and moderators/);
    await a.d.rpc("room_moderate", { p_room: room, p_user: b.id, p_action: "remove" });
    expect((await a.d.list("listening_rooms", { eq: { id: room } }))[0].live_epoch).toBe(1);
    for (let i = 0; i < 9; i++) await b.d.rpc("room_by_invite", { p_code: `WRONG${i}` });
    await expect(b.d.rpc("room_by_invite", { p_code: fresh })).rejects.toThrow(/Too many wrong/);
  });

  it("keeps playback controls with hosts, routes suggestions and hands the room on", async () => {
    const { a, b } = await world();
    const room = await a.d.rpc("create_room", { p_title: "R", p_description: "", p_private: false, p_queue_mode: "suggest", p_hue: 1, p_song: song });
    await b.d.rpc("join_room", { p_room: room });
    await expect(b.d.rpc("room_control", { p_room: room, p_action: "skip" })).rejects.toThrow(/host and moderators/);
    await b.d.rpc("room_add_song", { p_room: room, p_song: other });
    const [item] = await a.d.list("room_queue", { eq: { room_id: room, status: "suggested" } });
    await a.d.rpc("room_control", { p_room: room, p_action: "approve", p_item: item.id });
    await a.d.rpc("room_control", { p_room: room, p_action: "skip" });
    expect((await a.d.list("listening_rooms", { eq: { id: room } }))[0].current_song_id).toBe(other);
    await a.d.rpc("leave_room", { p_room: room });
    expect((await b.d.list("listening_rooms", { eq: { id: room } }))[0].host_id).toBe(b.id);
  });

  it("passes the room on when the host's browser goes away, and closes empty rooms", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { a, b } = await world(), later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);
      const room = await a.d.rpc("create_room", { p_title: "R", p_description: "", p_private: false, p_queue_mode: "open", p_hue: 1, p_song: song });
      await b.d.rpc("join_room", { p_room: room });
      const host = async () => (await b.d.list("listening_rooms", { eq: { id: room } }))[0];
      later(1.5); await b.d.rpc("room_heartbeat", { p_room: room }); expect((await host()).host_id).toBe(a.id);
      later(1); await b.d.rpc("room_heartbeat", { p_room: room }); expect((await host()).host_id).toBe(b.id);
      await a.d.rpc("room_control", { p_room: room, p_action: "pause" }); // now a moderator
      later(61); await expect(a.d.rpc("join_room", { p_room: room })).rejects.toThrow(/has ended/);
      await a.d.rpc("create_room", { p_title: "R2", p_description: "", p_private: false, p_queue_mode: "open", p_hue: 1 });
      expect((await host()).ended_at).toBeTruthy();
      expect((await a.d.list("listening_rooms", { isNull: ["ended_at"] })).length).toBeGreaterThan(1); // sample rooms stay
    } finally { vi.useRealTimers(); }
  });

  it("keeps direct messages between their two members and enforces blocks", async () => {
    const { a, b } = await world();
    const c = await a.d.rpc("start_conversation", { p_user: b.id });
    expect(await b.d.rpc("start_conversation", { p_user: a.id })).toBe(c);
    await a.d.insert("messages", { conversation_id: c, author_id: a.id, body: "hi" });
    expect(await b.d.list("messages", { eq: { conversation_id: c } })).toHaveLength(1);
    await expect(a.d.insert("messages", { conversation_id: c, author_id: b.id, body: "spoof" })).rejects.toThrow(/permission/);
    await b.d.insert("blocks", { blocker_id: b.id, blocked_id: a.id });
    await expect(a.d.insert("messages", { conversation_id: c, author_id: a.id, body: "again" })).rejects.toThrow(/permission/);
  });

  it("hides a private profile's music", async () => {
    const { a, b } = await world();
    await a.d.insert("saved_songs", { user_id: a.id, song_id: song });
    expect(await b.d.list("saved_songs", { eq: { user_id: a.id } })).toHaveLength(1);
    await a.d.update("profiles", { id: a.id }, { visibility: "private" });
    expect(await b.d.list("saved_songs", { eq: { user_id: a.id } })).toHaveLength(0);
  });

  it("tells you once about repeated follows, and accepts only VYBEE's reactions", async () => {
    const { a, b } = await world(), news = async () => (await a.d.list("notifications", { eq: { user_id: a.id, actor_id: b.id, type: "follow" } })).length;
    for (let i = 0; i < 5; i++) { await b.d.insert("follows", { follower_id: b.id, following_id: a.id }); await b.d.remove("follows", { follower_id: b.id, following_id: a.id }); }
    expect(await news()).toBe(1);
    const c = await a.d.rpc("start_conversation", { p_user: b.id });
    await a.d.insert("messages", { conversation_id: c, author_id: a.id, body: "hi" });
    const [m] = await b.d.list("messages", { eq: { conversation_id: c } });
    await b.d.insert("message_reactions", { message_id: m.id, user_id: b.id, emoji: "❤️" });
    await expect(b.d.insert("message_reactions", { message_id: m.id, user_id: b.id, emoji: "SPAM" })).rejects.toThrow(/reactions/);
    expect((await b.d.rpc("inbox", {})).find((x) => x.id === c)).toMatchObject({ other_id: a.id, last_message: { body: "hi" } });
  });

  it("deletes an account and everything in it, after checking the password", async () => {
    const { a, b } = await world();
    const room = await a.d.rpc("create_room", { p_title: "R", p_description: "", p_private: false, p_queue_mode: "open", p_hue: 1 });
    await b.d.rpc("join_room", { p_room: room });
    await a.d.insert("social_posts", { author_id: a.id, kind: "discovery", body: "mine" });
    const c = await a.d.rpc("start_conversation", { p_user: b.id }); await a.d.insert("messages", { conversation_id: c, author_id: a.id, body: "hi" });
    await expect(a.d.auth.deleteAccount("wrong")).rejects.toThrow(/isn't right/);
    await a.d.auth.deleteAccount("password123");
    expect(await a.d.auth.userId()).toBeNull();
    expect(await b.d.list("profiles", { eq: { id: a.id } })).toEqual([]);
    expect(await b.d.list("social_posts", { eq: { author_id: a.id } })).toEqual([]);
    expect(await b.d.list("messages", { eq: { conversation_id: c } })).toEqual([]);
    expect((await b.d.list("listening_rooms", { eq: { id: room } }))[0].host_id).toBe(b.id);
    await expect(a.d.auth.signIn("ana@example.test", "password123")).rejects.toThrow(/don't match/);
  });
});
