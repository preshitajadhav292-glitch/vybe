// Notification spam, made-up reactions, reports, the inbox and deleting an account. Needs a local Supabase.
import { beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { admin, client, ok, openRoom, ready, rows, user, type User } from "./helpers";

/** For the one step a person does by hand in the SQL editor. */
const sql = (q: string) => execFileSync("docker", ["exec", "-i", "supabase_db_vybe", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA", "-c", q]).toString().trim();
const newsFor = async (u: User, from: User, type: string) => (ok(await u.sb.from("notifications").select("*").eq("actor_id", from.id).eq("type", type)) as unknown[]).length;
const post = async (u: User, body = "hello") => (ok(await u.sb.from("social_posts").insert({ author_id: u.id, kind: "discovery", body }).select("id")) as { id: string }[])[0].id;

describe.skipIf(!ready)("quieter, tidier, deletable", () => {
  let ada: User, ben: User, cat: User;
  beforeAll(async () => { [ada, ben, cat] = await Promise.all([user("ada"), user("ben"), user("cat")]); });
  const chat = async (a: User, b: User) => ok(await a.sb.rpc("start_conversation", { p_user: b.id })) as string;

  it("tells you once about a follow or a like that is repeated", async () => {
    const id = await post(ada);
    for (let i = 0; i < 8; i++) {
      ok(await ben.sb.from("follows").insert({ follower_id: ben.id, following_id: ada.id })); ok(await ben.sb.from("follows").delete().eq("follower_id", ben.id));
      ok(await ben.sb.from("post_likes").insert({ post_id: id, user_id: ben.id })); ok(await ben.sb.from("post_likes").delete().eq("user_id", ben.id));
    }
    expect([await newsFor(ada, ben, "follow"), await newsFor(ada, ben, "like")]).toEqual([1, 1]);
    ok(await ben.sb.from("post_likes").insert({ post_id: await post(ada), user_id: ben.id })); // a different post is still news
    expect(await newsFor(ada, ben, "like")).toBe(2);
  });
  it("stops at 20 notifications an hour from one person", async () => {
    const id = await post(ada);
    for (let i = 0; i < 25; i++) { const [c] = ok(await cat.sb.from("post_comments").insert({ post_id: id, author_id: cat.id, body: `hi ${i}` }).select("id")) as { id: string }[]; ok(await cat.sb.from("post_comments").delete().eq("id", c.id)); }
    expect(await newsFor(ada, cat, "comment")).toBe(20);
  });
  it("accepts only VYBEE's own reactions", async () => {
    const c = await chat(ada, ben), [m] = ok(await ada.sb.from("messages").insert({ conversation_id: c, author_id: ada.id, body: "hi" }).select("id")) as { id: string }[];
    ok(await ben.sb.from("message_reactions").insert({ message_id: m.id, user_id: ben.id, emoji: "❤️" }));
    expect((await ben.sb.from("message_reactions").insert({ message_id: m.id, user_id: ben.id, emoji: "SPAM 1" })).error?.message).toContain("emoji");
    expect((await ben.sb.from("post_likes").insert({ post_id: await post(ada), user_id: ben.id, emoji: "🍕" })).error?.message).toContain("emoji");
  });
  it("loads the inbox in one request, with only your own conversations", async () => {
    const mine = await chat(ada, cat), theirs = await chat(ben, cat);
    ok(await ada.sb.from("messages").insert({ conversation_id: mine, author_id: ada.id, body: "first" })); ok(await cat.sb.from("messages").insert({ conversation_id: mine, author_id: cat.id, body: "second" }));
    const inbox = ok(await ada.sb.rpc("inbox")) as { id: string; other_id: string; last_message: { body: string } }[];
    expect(inbox[0]).toMatchObject({ id: mine, other_id: cat.id, last_message: { body: "second" } });
    expect(inbox.map((x) => x.id)).not.toContain(theirs);
    expect((await client().rpc("inbox")).error).toBeTruthy();
  });
  it("shows reports to moderators only, even after the original is deleted", async () => {
    const id = await post(ben, "something nasty"), report = (u: User, target_type: string, target_id: string) => u.sb.from("reports").insert({ reporter_id: u.id, target_type, target_id });
    ok(await report(ada, "post", id)); ok(await report(ada, "post", id)); ok(await report(cat, "post", id));
    const c = await chat(ada, ben), [dm] = ok(await ada.sb.from("messages").insert({ conversation_id: c, author_id: ada.id, body: "secret" }).select("id")) as { id: string }[];
    expect((await report(cat, "message", dm.id)).error?.message).toContain("can't be reported"); // reporting isn't a way to read other people's messages
    expect((await ada.sb.from("reports").select("about")).error).toBeTruthy();
    expect((await cat.sb.rpc("open_reports")).error?.message).toContain("Only moderators");
    expect((await cat.sb.rpc("handle_report", { p_id: id, p_remove: true })).error?.message).toContain("Only moderators");
    ok(await ben.sb.from("social_posts").delete().eq("id", id));
    sql(`insert into private.moderators values ('${cat.id}')`);
    const open = (ok(await cat.sb.rpc("open_reports")) as { id: string; target_id: string; body: string; times: number }[]).filter((r) => r.target_id === id);
    expect(open.map((r) => [r.body, r.times])).toEqual([["something nasty", 2], ["something nasty", 2]]);
    ok(await cat.sb.rpc("handle_report", { p_id: open[0].id, p_remove: false }));
    expect((ok(await cat.sb.rpc("open_reports")) as { target_id: string }[]).some((r) => r.target_id === id)).toBe(false);
  });
  it("lets a moderator take a reported post down", async () => {
    const id = await post(ben, "spam"); ok(await ada.sb.from("reports").insert({ reporter_id: ada.id, target_type: "post", target_id: id }));
    sql(`insert into private.moderators values ('${cat.id}') on conflict do nothing`);
    const mine = (ok(await cat.sb.rpc("open_reports")) as { id: string; target_id: string }[]).find((r) => r.target_id === id)!;
    ok(await cat.sb.rpc("handle_report", { p_id: mine.id, p_remove: true }));
    expect(await rows(ben, "social_posts", "id", id)).toEqual([]);
  });
  it("forgets YouTube details after 30 days", async () => {
    const song = (n: number, days: number) => ({ id: `youtube:tidytest00${n}`, provider: "youtube", title: `T${n}`, artist_name: "A", duration_ms: 1000, genres: [], updated_at: new Date(Date.now() - days * 86400_000).toISOString() });
    ok(await admin().from("songs").upsert([song(1, 31), song(2, 29)])); ok(await admin().rpc("tidy_youtube"));
    expect((ok(await admin().from("songs").select("title").like("id", "youtube:tidytest%").order("id")) as { title: string }[]).map((s) => s.title)).toEqual(["YouTube video", "T2"]);
    expect((await ada.sb.rpc("tidy_youtube")).error).toBeTruthy();
    expect(sql("select count(*) from cron.job where jobname = 'tidy-youtube'")).toBe("1");
  });
  it("deletes an account and everything in it, but hands its room on", async () => {
    const dan = await user("dan"), id = await post(dan), room = await openRoom(dan, false), alone = await openRoom(dan, false);
    ok(await ada.sb.rpc("join_room", { p_room: room })); ok(await dan.sb.from("post_likes").insert({ post_id: await post(ada), user_id: dan.id })); const c = await chat(dan, ada);
    ok(await dan.sb.from("messages").insert([{ conversation_id: c, author_id: dan.id, body: "bye" }, { room_id: room, author_id: dan.id, body: "bye" }]));
    ok(await dan.sb.rpc("delete_my_account"));
    expect((await admin().auth.admin.getUserById(dan.id)).data.user).toBeNull();
    expect((await rows(ada, "listening_rooms", "id", room))[0]).toMatchObject({ host_id: ada.id, member_count: 1, ended_at: null });
    for (const [table, column, value] of [["profiles", "id", dan.id], ["social_posts", "id", id], ["messages", "author_id", dan.id], ["listening_rooms", "id", alone]]) expect(ok(await admin().from(table).select("*").eq(column, value))).toEqual([]);
  });
  it("refuses passwords under 8 characters on the server too", async () => {
    expect((await ben.sb.auth.updateUser({ password: "seven77" })).error?.message).toMatch(/at least 8/);
  });
  it("needs a password typed recently, and a signed-in person", async () => {
    // Signing in with an emailed link stands in for any session without a fresh password.
    const link = (await admin().auth.admin.generateLink({ type: "magiclink", email: (await ben.sb.auth.getUser()).data.user!.email! })).data.properties!.hashed_token, other = client();
    ok(await other.auth.verifyOtp({ type: "magiclink", token_hash: link }));
    expect((await other.rpc("delete_my_account")).error?.message).toContain("Type your password again");
    expect((await client().rpc("delete_my_account")).error).toBeTruthy();
    expect(await rows(ben, "profiles", "id", ben.id)).toHaveLength(1);
  });
});
