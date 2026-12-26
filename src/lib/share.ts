import { genre } from "@/lib/music/genres";
import type { Song } from "@/lib/types";
import { hash, rng } from "@/lib/utils";

export type Share =
  | { kind: "song"; song: Song }
  | { kind: "room"; title: string; code: string; host: string; hue: number }
  | { kind: "dna"; headline: string; summary: string; username: string; genres: { name: string; weight: number }[] }
  | { kind: "playlist"; id: string; title: string; count: number; hue: number }
  | { kind: "stat"; value: string; label: string };
export const FORMATS = { story: { label: "Story 9:16", w: 1080, h: 1920 }, square: { label: "Square", w: 1080, h: 1080 } };
export type Format = keyof typeof FORMATS;

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, line: number, limit: number) {
  const words = text.split(/\s+/), lines: string[] = [""];
  for (const w of words) {
    const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${w}` : w;
    if (g.measureText(next).width > max && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = next;
  }
  if (lines.length > limit) { lines.length = limit; lines[limit - 1] += "…"; }
  lines.forEach((l, i) => g.fillText(l, x, y + i * line, max));
  return y + lines.length * line;
}

/**
 * Draws a share card. It only uses artwork VYBEE generates itself: Apple's terms don't allow MusicKit artwork to be used
 * apart from playback, so Apple songs get a VYBEE-made cover too.
 */
export function drawCard(c: HTMLCanvasElement, share: Share, format: Format) {
  const { w, h } = FORMATS[format], g = c.getContext("2d")!;
  c.width = w; c.height = h;
  const seed = share.kind === "song" ? (share.song.album_id ?? share.song.id) : JSON.stringify(share).slice(0, 80);
  const hue = share.kind === "song" ? (genre(share.song.genres[0])?.hue ?? 265) : "hue" in share ? share.hue : 265;
  const r = rng(hash(seed));
  const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, `hsl(${hue} 60% 22%)`); bg.addColorStop(0.65, "#0b0912");
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const tall = format === "story", side = tall ? 800 : 500, ax = (w - side) / 2, ay = tall ? 260 : 80;
  // the disc: concentric rings in the subject's colour
  g.save(); g.beginPath(); g.roundRect(ax, ay, side, side, 56); g.clip();
  g.fillStyle = `hsl(${hue} 65% 40%)`; g.fillRect(ax, ay, side, side);
  const cx = ax + side * (0.3 + r() * 0.4), cy = ay + side * (0.3 + r() * 0.4);
  for (let i = 7; i > 0; i--) { g.fillStyle = `hsl(${(hue + i * 17) % 360} ${55 + i * 5}% ${i % 2 ? 62 : 18}%)`; g.beginPath(); g.arc(cx, cy, (side / 8) * i, 0, Math.PI * 2); g.fill(); }
  g.restore();
  const display = `"Anybody Variable", "Arial Black", sans-serif`, body = `"Hanken Grotesk Variable", system-ui, sans-serif`;
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  let y = ay + side + (tall ? 140 : 100);
  const title = share.kind === "song" ? share.song.title : share.kind === "dna" ? share.headline : share.kind === "stat" ? share.value : share.title;
  const kicker = share.kind === "song" ? "Now playing" : share.kind === "dna" ? `@${share.username}’s Music DNA` : share.kind === "room" ? "Listen with me" : share.kind === "playlist" ? "Playlist" : "Listening milestone";
  g.fillStyle = `hsl(${(hue + 40) % 360} 90% 78%)`; g.font = `600 34px ${body}`; g.fillText(kicker, w / 2, y);
  y += tall ? 100 : 80;
  g.fillStyle = "#f5f2ff"; g.font = `800 ${tall ? 82 : 62}px ${display}`;
  y = wrap(g, title, w / 2, y, w - 140, tall ? 92 : 70, 2);
  g.fillStyle = "#b8b1d0"; g.font = `500 ${tall ? 40 : 32}px ${body}`;
  const sub = share.kind === "song" ? share.song.artist_name : share.kind === "dna" ? (tall ? share.summary : share.genres.slice(0, 3).map((x) => x.name).join(", "))
    : share.kind === "room" ? `Hosted by ${share.host}. Invite code ${share.code}` : share.kind === "playlist" ? `${share.count} songs` : share.label;
  y = wrap(g, sub, w / 2, y + 10, w - 200, tall ? 54 : 42, tall ? 4 : 2);
  if (share.kind === "dna" && tall) {
    share.genres.slice(0, 3).forEach((x, i) => {
      const by = y + 30 + i * 70;
      g.textAlign = "left"; g.fillStyle = "#f5f2ff"; g.font = `600 32px ${body}`; g.fillText(x.name, 160, by + 24);
      g.fillStyle = "#ffffff1f"; g.beginPath(); g.roundRect(430, by, 490, 28, 14); g.fill();
      g.fillStyle = `hsl(${(hue + i * 35) % 360} 85% 70%)`; g.beginPath(); g.roundRect(430, by, Math.max(28, 490 * x.weight), 28, 14); g.fill();
    });
    g.textAlign = "center";
  }
  g.fillStyle = "#f5f2ff"; g.font = `900 46px ${display}`; g.fillText("VYBEE", w / 2, h - (tall ? 110 : 66));
  if (tall) { g.fillStyle = "#8f88a8"; g.font = `500 28px ${body}`; g.fillText("Music hits differently when it’s shared.", w / 2, h - 60); }
}
