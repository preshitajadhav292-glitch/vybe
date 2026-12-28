import type { Message, Report, TableName, Tables } from "@/lib/types";

export type Query<T> = {
  eq?: Partial<T>; in?: { [K in keyof T]?: NonNullable<T[K]>[] }; gt?: Partial<T>; lt?: Partial<T>;
  isNull?: (keyof T)[]; search?: { columns: (keyof T)[]; text: string }; order?: [keyof T, "asc" | "desc"]; limit?: number;
};
export type InboxRow = { id: string; last_message_at: string; last_read_at: string; other_id: string | null; last_message: Message | null };
export type OpenReport = Pick<Report, "id" | "target_type" | "target_id" | "created_at"> & { body: string | null; place: string | null; person: { username: string | null; display_name: string | null }; reported_by: string; times: number };
export type RpcMap = {
  username_available: [{ name: string }, boolean];
  create_room: [{ p_title: string; p_description: string; p_private: boolean; p_queue_mode: "open" | "suggest"; p_hue: number; p_song?: string | null }, string];
  room_by_invite: [{ p_code: string }, { id: string; title: string; description: string; hue: number; member_count: number; host: string } | null];
  join_room: [{ p_room: string; p_code?: string | null }, /** false: this private room needs a working invite */ boolean];
  reset_room_invite: [{ p_room: string }, string];
  leave_room: [{ p_room: string }, void];
  end_room: [{ p_room: string }, void];
  room_heartbeat: [{ p_room: string }, void];
  room_add_song: [{ p_room: string; p_song: string }, string];
  room_control: [{ p_room: string; p_action: RoomAction; p_item?: string | null; p_ms?: number | null }, void];
  room_moderate: [{ p_room: string; p_user: string; p_action: "mute" | "unmute" | "promote" | "demote" | "remove" }, void];
  invite_to_room: [{ p_room: string; p_user: string }, void];
  start_conversation: [{ p_user: string }, string];
  delete_message: [{ p_id: string }, void];
  /** The signed-in person's conversations, newest first, each with its last message. */
  inbox: [Record<string, never>, InboxRow[]];
  am_moderator: [Record<string, never>, boolean];
  open_reports: [Record<string, never>, OpenReport[]];
  handle_report: [{ p_id: string; p_remove: boolean }, void];
};
export type RoomAction = "skip" | "play_item" | "pause" | "resume" | "seek" | "approve" | "remove" | "top" | "advance" | "unplayable";
export type Change = { table: TableName; op: "INSERT" | "UPDATE" | "DELETE"; row: Record<string, unknown> };
export type ChannelStatus = "connecting" | "live" | "reconnecting";
export type ChannelHandlers = {
  onChange?: (c: Change) => void;
  onBroadcast?: (event: string, payload: Record<string, unknown>) => void;
  onPresence?: (userIds: string[]) => void;
  /** Fires with "live" on every (re)connection, so callers can refetch what they missed. */
  onStatus?: (s: ChannelStatus) => void;
};
export type Channel = { send: (event: string, payload: Record<string, unknown>) => void; close: () => void };

/** With Supabase only the email is used: the rest is chosen after the emailed link is opened, so nobody can set a password for someone else's address. */
export type SignUp = { email: string; next?: string; password?: string; username?: string; displayName?: string; captcha?: string };
export interface Auth {
  userId(): Promise<string | null>;
  onChange(fn: (userId: string | null) => void): () => void;
  signUp(input: SignUp): Promise<{ needsConfirmation: boolean }>;
  signIn(email: string, password: string, captcha?: string): Promise<void>;
  signOut(): Promise<void>;
  sendReset(email: string, captcha?: string): Promise<void>;
  setPassword(password: string): Promise<void>;
  /** Deletes the signed-in account and everything in it, after checking the password. */
  deleteAccount(password: string, captcha?: string): Promise<void>;
}
/** Everything the app needs from a backend. Domain code depends on this and never on a specific provider. */
export interface Db {
  mode: "demo" | "supabase";
  auth: Auth;
  list<K extends TableName>(table: K, q?: Query<Tables[K]>): Promise<Tables[K][]>;
  insert<K extends TableName>(table: K, rows: Partial<Tables[K]> | Partial<Tables[K]>[]): Promise<void>;
  upsert<K extends TableName>(table: K, row: Partial<Tables[K]>, conflict: (keyof Tables[K])[]): Promise<void>;
  update<K extends TableName>(table: K, match: Partial<Tables[K]>, patch: Partial<Tables[K]>): Promise<void>;
  remove<K extends TableName>(table: K, match: Partial<Tables[K]>): Promise<void>;
  rpc<R extends keyof RpcMap>(name: R, args: RpcMap[R][0]): Promise<RpcMap[R][1]>;
  channel(topic: string, handlers: ChannelHandlers, presence?: string): Channel;
  /** Returns what to save as the profile's avatar_url. */
  uploadAvatar(userId: string, file: Blob): Promise<string>;
}
