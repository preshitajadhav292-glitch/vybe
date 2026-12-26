// Shared by the tests that run against a local Supabase. See `npm run test:db`.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const url = process.env.SUPABASE_TEST_URL, key = process.env.SUPABASE_TEST_ANON_KEY, serviceKey = process.env.SUPABASE_TEST_SERVICE_KEY;
export const ready = !!url && !!key && !!serviceKey;
export type User = { sb: SupabaseClient; id: string };
const run = Date.now().toString(36).slice(-6);

export const client = () => createClient(url!, key!, { auth: { persistSession: false } });
/** Bypasses row level security. */
export const admin = () => createClient(url!, serviceKey!, { auth: { persistSession: false } });

/** A signed-in person, made by the administrator so that no test has to open a confirmation email. */
export async function user(name: string): Promise<User> {
  const sb = client(), email = `${name}${run}@example.test`, password = "password123";
  const made = await admin().auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: name + run, display_name: name } });
  if (made.error) throw made.error;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { sb, id: made.data.user.id };
}
export const ok = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T>; };
export const rows = async (u: User, table: string, column: string, value: string) => ok(await u.sb.from(table).select("*").eq(column, value)) as Record<string, unknown>[];
export const openRoom = async (u: User, isPrivate = true, song: string | null = null) =>
  ok(await u.sb.rpc("create_room", { p_title: "Test", p_description: "", p_private: isPrivate, p_queue_mode: "open", p_hue: 10, p_song: song })) as string;
export const codeOf = async (u: User, room: string) => (await rows(u, "room_invites", "room_id", room))[0].code as string;
/** Waits until live messages flow. A Supabase that has only just started drops the first ones while it connects to its own database. */
export async function realtimeReady(u: User) {
  const room = await openRoom(u); let heard = false;
  await u.sb.realtime.setAuth();
  const channel = u.sb.channel(`room:${room}:0`, { config: { private: true } }).on("broadcast", { event: "change" }, () => { heard = true; }).subscribe();
  for (let i = 0; i < 60 && !heard; i++) {
    ok(await admin().from("room_participants").update({ last_seen_at: new Date().toISOString() }).eq("room_id", room));
    await new Promise((r) => setTimeout(r, 500));
  }
  await u.sb.removeChannel(channel);
  if (!heard) throw new Error("Supabase Realtime never became ready");
}
