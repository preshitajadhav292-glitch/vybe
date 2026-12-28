import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TableName } from "@/lib/types";
import type { Channel, ChannelHandlers, Change, Db, Query } from "./types";

type AnyQuery = Query<Record<string, unknown>>;
const fail = (error: { message: string; code?: string } | null) => {
  if (!error) return;
  if (error.code === "23505") throw new Error("That already exists.");
  if (error.code === "captcha_failed") throw new Error("The check that you're a person didn't pass. Try again.");
  if (error.code === "42501") throw new Error("You don't have permission to do that.");
  throw new Error(error.message);
};

export function createSupabaseDb(url: string, key: string): Db & { client: SupabaseClient } {
  // React Query already tries reads again. Supabase's own three slower retries on top would keep a failed page looking busy for a minute.
  const sb = createBrowserClient(url, key, { db: { retry: false } });
  return {
    mode: "supabase", client: sb,
    auth: {
      async userId() { const { data } = await sb.auth.getSession(); return data.session?.user.id ?? null; },
      onChange(fn) { const { data } = sb.auth.onAuthStateChange((_e, s) => fn(s?.user.id ?? null)); return () => data.subscription.unsubscribe(); },
      async signUp({ email, next, captcha }) {
        const finish = `/finish-signup${next ? `?next=${encodeURIComponent(next)}` : ""}`;
        fail((await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(finish)}`, captchaToken: captcha } })).error);
        return { needsConfirmation: true };
      },
      async signIn(email, password, captcha) { fail((await sb.auth.signInWithPassword({ email, password, options: { captchaToken: captcha } })).error); },
      async signOut() { fail((await sb.auth.signOut()).error); },
      async sendReset(email, captcha) { fail((await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/auth/callback?next=/reset-password`, captchaToken: captcha })).error); },
      async setPassword(password) { fail((await sb.auth.updateUser({ password })).error); },
      async deleteAccount(password, captcha) {
        const { data } = await sb.auth.getUser(), { id, email } = data.user ?? {};
        if (!id || !email) throw new Error("Sign in first.");
        // The database only accepts this from someone who has just typed their password.
        const { error } = await sb.auth.signInWithPassword({ email, password, options: { captchaToken: captcha } });
        if (error) throw new Error(error.code === "captcha_failed" ? "The check that you're a person didn't pass. Try again." : "That password isn't right.");
        const photos = await sb.storage.from("avatars").list(id, { limit: 1000 }); fail(photos.error);
        if (photos.data?.length) fail((await sb.storage.from("avatars").remove(photos.data.map((f) => `${id}/${f.name}`))).error);
        fail((await sb.rpc("delete_my_account")).error);
        await sb.auth.signOut({ scope: "local" });
      },
    },
    async list(table, q = {}) {
      const { eq, in: within, gt, lt, isNull, search, order, limit } = q as AnyQuery;
      if (within && Object.values(within).some((v) => !v?.length)) return [];
      let r = sb.from(table).select("*");
      for (const [k, v] of Object.entries(eq ?? {})) r = v === null ? r.is(k, null) : r.eq(k, v as string);
      for (const [k, v] of Object.entries(within ?? {})) r = r.in(k, v as string[]);
      for (const [k, v] of Object.entries(gt ?? {})) r = r.gt(k, v as string);
      for (const [k, v] of Object.entries(lt ?? {})) r = r.lt(k, v as string);
      for (const k of isNull ?? []) r = r.is(k, null);
      // Strip characters that carry meaning in PostgREST filters and LIKE patterns.
      if (search) { const t = search.text.replace(/[^\p{L}\p{N}\s'&-]/gu, " ").trim(); if (t) r = r.or(search.columns.map((c) => `${c}.ilike."%${t}%"`).join(",")); }
      if (order) r = r.order(order[0], { ascending: order[1] === "asc" });
      const { data, error } = await r.limit(limit ?? 500);
      fail(error); return (data ?? []) as never;
    },
    async insert(table, rows) { fail((await sb.from(table).insert(rows as never)).error); },
    async upsert(table, row, conflict) { fail((await sb.from(table).upsert(row as never, { onConflict: conflict.join(",") })).error); },
    async update(table, match, patch) { fail((await sb.from(table).update(patch as never).match(match)).error); },
    async remove(table, match) { fail((await sb.from(table).delete().match(match)).error); },
    async rpc(name, args) { const { data, error } = await sb.rpc(name, args as never); fail(error); return data as never; },
    channel(topic, h: ChannelHandlers, presence): Channel {
      const ch = sb.channel(topic, { config: { private: true, broadcast: { self: false }, presence: { key: presence ?? "" } } });
      ch.on("broadcast", { event: "change" }, ({ payload }) => h.onChange?.(payload as Change));
      ch.on("broadcast", { event: "client" }, ({ payload }) => h.onBroadcast?.(payload.event, payload.data));
      if (h.onPresence) ch.on("presence", { event: "sync" }, () => h.onPresence!(Object.keys(ch.presenceState())));
      let open = true;
      h.onStatus?.("connecting");
      // Realtime needs the user's JWT before it can authorise a private topic. supabase-js retries dropped sockets itself.
      sb.realtime.setAuth().then(() => open && ch.subscribe((s) => {
        if (!open) return;
        if (s === "SUBSCRIBED") { h.onStatus?.("live"); if (presence) void ch.track({ at: Date.now() }); }
        else h.onStatus?.("reconnecting");
      }));
      return { send: (event, data) => void ch.send({ type: "broadcast", event: "client", payload: { event, data } }), close: () => { open = false; void sb.removeChannel(ch); } };
    },
    async uploadAvatar(userId, file) {
      const path = `${userId}/${Date.now()}.webp`;
      fail((await sb.storage.from("avatars").upload(path, file, { contentType: file.type })).error);
      return path;
    },
  };
}
export type { TableName };
