// Rooms whose host or everyone else has gone. Time is simulated by moving timestamps back. Needs a local Supabase.
import { beforeAll, describe, expect, it } from "vitest";
import { admin, ok, openRoom, ready, rows, user, type User } from "./helpers";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const song = "demo:juno-vale-rem";

describe.skipIf(!ready)("rooms don't get stuck", () => {
  let host: User, guest: User, third: User;
  beforeAll(async () => { [host, guest, third] = await Promise.all([user("hana"), user("gita"), user("theo")]); });
  const unseen = async (room: string, u: User, minutes: number) => ok(await admin().from("room_participants").update({ last_seen_at: ago(minutes) }).eq("room_id", room).eq("user_id", u.id));
  const room = async (u: User, id: string) => (await rows(u, "listening_rooms", "id", id))[0];

  it("passes the room on after two minutes without the host", async () => {
    const id = await openRoom(host, false, song);
    for (const u of [third, guest]) ok(await u.sb.rpc("join_room", { p_room: id }));
    await unseen(id, host, 1.5);
    ok(await guest.sb.rpc("room_heartbeat", { p_room: id }));
    expect((await room(guest, id)).host_id).toBe(host.id); // a slow connection isn't enough
    await unseen(id, host, 3); await unseen(id, third, 3); // the one who joined first has gone too
    ok(await guest.sb.rpc("room_heartbeat", { p_room: id }));
    expect((await room(guest, id)).host_id).toBe(guest.id);
    ok(await guest.sb.rpc("room_control", { p_room: id, p_action: "pause" }));
    // The first host can still control the music when they come back, as a moderator.
    ok(await host.sb.rpc("join_room", { p_room: id }));
    ok(await host.sb.rpc("room_control", { p_room: id, p_action: "resume" }));
    const roles = Object.fromEntries((await rows(guest, "room_participants", "room_id", id)).map((p) => [p.user_id, p.role]));
    expect(roles).toEqual({ [guest.id]: "host", [host.id]: "moderator", [third.id]: "listener" });
  });

  it("closes rooms nobody has been in for an hour, and leaves busy ones open", async () => {
    const [empty, busy] = [await openRoom(host, false), await openRoom(guest, false)];
    ok(await admin().from("listening_rooms").update({ last_active_at: ago(61) }).eq("id", empty));
    ok(await admin().from("listening_rooms").update({ last_active_at: ago(55) }).eq("id", busy));
    expect((await third.sb.rpc("join_room", { p_room: empty })).error?.message).toMatch(/has ended/);
    await openRoom(third, false);
    expect((await room(third, empty)).ended_at).toBeTruthy();
    expect((await room(third, busy)).ended_at).toBeNull();
  });

  it("skips a video that can't play once the host, or half the room, says so", async () => {
    const id = await openRoom(host, false, song), other = "demo:tomo-ishida-trio-steam";
    for (const u of [guest, third]) ok(await u.sb.rpc("join_room", { p_room: id }));
    const blocked = async (u: User, item: unknown) => ok(await u.sb.rpc("room_control", { p_room: id, p_action: "unplayable", p_item: item }));
    ok(await host.sb.rpc("room_add_song", { p_room: id, p_song: other }));
    const first = (await room(host, id)).current_item_id;
    await blocked(guest, first); await blocked(guest, first); // one of three people, however often they say it
    expect((await room(host, id)).current_item_id).toBe(first);
    await blocked(third, first);
    const second = await room(host, id); expect(second.current_song_id).toBe(other);
    await blocked(host, first); // about a song that has already gone
    expect((await room(host, id)).current_item_id).toBe(second.current_item_id);
    await blocked(host, second.current_item_id);
    expect((await room(host, id)).current_item_id).toBeNull();
  });

  it("counts everyone when people join at the same moment", async () => {
    const id = await openRoom(host, false), people = await Promise.all(Array.from({ length: 12 }, (_, i) => user(`many${i}x`)));
    (await Promise.all(people.map((u) => u.sb.rpc("join_room", { p_room: id })))).forEach(ok);
    expect((await room(host, id)).member_count).toBe(13);
  });
});
