import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

/** FNV-1a. Stable across server, browser and tests. */
export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Small seeded generator (mulberry32) so generated art and audio are repeatable. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A ref that publishes an element's height as a CSS variable, so fixed panels can make room for each other. */
export const cssHeight = (name: string) => (el: HTMLElement | null) => {
  if (!el) return;
  const root = document.documentElement.style, watch = new ResizeObserver(() => root.setProperty(name, `${el.offsetHeight}px`));
  watch.observe(el);
  return () => { watch.disconnect(); root.removeProperty(name); };
};
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
export const timeOfDay = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
export const errorText = (e: unknown) => (e instanceof Error && e.message) || (typeof e === "object" && e && "message" in e && String(e.message)) || "Something went wrong. Try again.";
export const groupBy = <T, K extends PropertyKey>(rows: T[], key: (r: T) => K) => {
  const out = new Map<K, T[]>();
  for (const r of rows) { const k = key(r); const l = out.get(k); if (l) l.push(r); else out.set(k, [r]); }
  return out;
};

/**
 * The address of a profile photo, or null. Profiles store only the file's place in VYBEE's own storage, so nobody can make
 * other people's browsers contact a website of their choosing. Demo mode (no storage) keeps the picture itself.
 */
export function avatarSrc(stored: string | null | undefined, storage: string | null) {
  if (!stored) return null;
  if (!storage) return /^data:image\/(webp|png|jpeg);base64,/.test(stored) ? stored : null;
  return /^[0-9a-f-]{36}\/\d{1,16}\.webp$/.test(stored) ? `${storage}/storage/v1/object/public/avatars/${stored}` : null;
}
