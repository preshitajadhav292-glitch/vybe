// Who can get into a room, and what happens to people who are removed. Needs a local Supabase (`npm run test:db`).
import { beforeAll, describe, expect, it } from "vitest";
import { admin, codeOf, ok, openRoom, ready, realtimeReady, rows, user, type User } from "./helpers";

/** The live channel a member's app listens to. */
async function topic(u: User, room: string) {
  const r = (await rows(u, "listening_rooms", "id", room))[0];
  return r.live_epoch === undefined ? `room:${room}` : `room:${room}:${r.live_epoch}`;
}
async function listen(u: User, name: string) {
  const got: string[] = [];
  await u.sb.realtime.setAuth();
  const channel = u.sb.channel(name, { config: { private: true } }).on("broadcast", { event: "change" }, ({ payload }) => payload.table === "messages" && got.push(payload.row.body));
  const status = await new Promise<string>((res) => channel.subscribe((s) => s !== "CLOSED" && res(s)));
  return { got, status };
}

describe.skipIf(!ready)("the room door", () => {
  let host: User, guest: User, friend: User;
  beforeAll(async () => { [host, guest, friend] = await Promise.all([user("dora"), user("gus"), user("fay")]); await realtimeReady(host); });

  it("stops live messages the moment someone is removed", async () => {
    const room = await openRoom(host), code = await codeOf(host, room);
    for (const u of [guest, friend]) ok(await u.sb.rpc("join_room", { p_room: room, p_code: code }));
    const before = await topic(guest, room), removed = await listen(guest, before);
    expect(removed.status).toBe("SUBSCRIBED");
    ok(await host.sb.from("messages").insert({ room_id: room, author_id: host.id, body: "before" }));
    await expect.poll(() => removed.got, { timeout: 10_000 }).toContain("before");

    ok(await host.sb.rpc("room_moderate", { p_room: room, p_user: guest.id, p_action: "remove" }));
    const still = await listen(friend, await topic(friend, room));
    expect(still.status).toBe("SUBSCRIBED");
    ok(await host.sb.from("messages").insert({ room_id: room, author_id: host.id, body: "after" }));
    await expect.poll(() => still.got, { timeout: 10_000 }).toContain("after");
    await new Promise((r) => setTimeout(r, 500));
    expect(removed.got).toEqual(["before"]);
    // Knowing the new channel's name doesn't help either.
    expect((await listen(guest, await topic(friend, room))).status).not.toBe("SUBSCRIBED");
  });

  it("cancels old invite links when the host makes a new one", async () => {
    const room = await openRoom(host), old = await codeOf(host, room);
    ok(await guest.sb.rpc("join_room", { p_room: room, p_code: old }));
    expect((await guest.sb.rpc("reset_room_invite", { p_room: room })).error?.message).toMatch(/host and moderators/);
    const fresh = ok(await host.sb.rpc("reset_room_invite", { p_room: room })) as string;
    expect(fresh).not.toBe(old);
    expect((await friend.sb.rpc("room_by_invite", { p_code: old })).data).toBeNull();
    expect((await friend.sb.rpc("join_room", { p_room: room, p_code: old })).data).toBe(false);
    expect((await friend.sb.rpc("join_room", { p_room: room, p_code: fresh })).data).toBe(true);
  });

  it("stops accepting an invite after it expires", async () => {
    const room = await openRoom(host), code = await codeOf(host, room);
    ok(await admin().from("room_invites").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("room_id", room));
    expect((await friend.sb.rpc("room_by_invite", { p_code: code })).data).toBeNull();
    expect((await friend.sb.rpc("join_room", { p_room: room, p_code: code })).data).toBe(false);
  });

  it("limits wrong guesses, but not the same mistake twice", async () => {
    const guesser = await user("gwen"), room = await openRoom(host), code = await codeOf(host, room);
    for (let i = 0; i < 12; i++) ok(await guesser.sb.rpc("room_by_invite", { p_code: "SAMEMISTAK" }));
    expect(ok(await guesser.sb.rpc("room_by_invite", { p_code: code }))).toMatchObject({ id: room });
    const errors: string[] = [];
    for (let i = 0; i < 15; i++) { const { error } = await guesser.sb.rpc(i % 2 ? "room_by_invite" : "join_room", i % 2 ? { p_code: `WRONG${i}` } : { p_room: room, p_code: `WRONG${i}` }); if (error) errors.push(error.message); }
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/Too many wrong/);
    expect((await guesser.sb.rpc("room_by_invite", { p_code: code })).error?.message).toMatch(/Too many wrong/);
  });
});
