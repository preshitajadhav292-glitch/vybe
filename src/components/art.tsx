/* eslint-disable @next/next/no-img-element -- artwork comes from Apple's CDN and data URLs, already sized */
import { genre } from "@/lib/music/genres";
import type { Profile, Song } from "@/lib/types";
import { publicEnv } from "@/lib/env";
import { avatarSrc, cn, hash, rng } from "@/lib/utils";

/** Generated cover art for demo releases: deterministic, one composition per album. */
export function Cover({ seed, hue, className, title }: { seed: string; hue?: number; className?: string; title?: string }) {
  const r = rng(hash(seed)), h = hue ?? Math.floor(r() * 360), kind = hash(seed) % 6, id = `c${hash(seed).toString(36)}`;
  const deep = `hsl(${(h + 320) % 360} 55% 14%)`, mid = `hsl(${h} 68% 46%)`, hot = `hsl(${(h + 45) % 360} 88% 68%)`, pale = `hsl(${(h + 20) % 360} 80% 90%)`;
  const x = 20 + r() * 60, y = 20 + r() * 60;
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" role="img" aria-label={title ?? "Cover art"} className={cn("block", className)}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={mid} /><stop offset="1" stopColor={deep} /></linearGradient></defs>
      <rect width="100" height="100" fill={`url(#${id})`} />
      {kind === 0 && <><circle cx={x} cy={y} r="30" fill={hot} /><circle cx={x + 9} cy={y - 7} r="30" fill={deep} opacity=".55" /><rect y="78" width="100" height="22" fill={deep} /></>}
      {kind === 1 && Array.from({ length: 9 }, (_, i) => <path key={i} d={`M-5 ${26 + i * 9} Q ${x} ${4 + i * 11 + r() * 18} 105 ${22 + i * 8}`} fill="none" stroke={i % 3 ? pale : hot} strokeWidth={i % 3 ? 0.8 : 3.5} opacity={0.35 + i * 0.07} />)}
      {kind === 2 && <><path d={`M0 100 L${x} ${y - 8} L100 100Z`} fill={deep} /><circle cx={100 - x} cy="26" r="13" fill={pale} /><path d={`M0 100 L${100 - x} ${y + 18} L100 100Z`} fill={hot} opacity=".85" /></>}
      {kind === 3 && Array.from({ length: 6 }, (_, i) => <circle key={i} cx={x} cy={y} r={62 - i * 11} fill={[deep, mid, hot, deep, pale, mid][i]} />)}
      {kind === 4 && Array.from({ length: 16 }, (_, i) => <rect key={i} x={(i % 4) * 25} y={Math.floor(i / 4) * 25} width="25" height="25" rx={r() > 0.5 ? 12.5 : 0} fill={[hot, deep, mid, pale][Math.floor(r() * 4)]} opacity={r() > 0.25 ? 1 : 0} />)}
      {kind === 5 && <><ellipse cx={x} cy="112" rx="80" ry="55" fill={hot} /><ellipse cx={100 - x} cy="122" rx="75" ry="50" fill={deep} /><circle cx={x} cy="30" r="11" fill={pale} /><circle cx={x} cy="30" r="21" fill={pale} opacity=".18" /></>}
    </svg>
  );
}
const SOURCES: Record<Song["provider"], [string, string]> = {
  youtube: ["YouTube", "bg-rose/20 text-rose"], audius: ["Audius", "bg-vio/25 text-vio-soft"], apple: ["Apple Music", "bg-raise text-paper"], demo: ["Demo", "bg-raise text-fog"],
};
/** Says where a song comes from. */
export function SourceTag({ provider, className }: { provider: Song["provider"]; className?: string }) {
  const [label, colour] = SOURCES[provider];
  return <span className={cn("inline-block shrink-0 rounded-md px-1.5 py-px align-middle text-[10px] leading-4 font-bold", colour, className)}>{label}</span>;
}
export function Artwork({ song, className }: { song: Pick<Song, "artwork_url" | "album_id" | "id" | "genres" | "title" | "artist_name">; className?: string }) {
  const label = `${song.title} by ${song.artist_name}`;
  return song.artwork_url
    ? <img src={song.artwork_url} alt={label} loading="lazy" className={cn("block object-cover", className)} />
    : <Cover seed={song.album_id ?? song.id} hue={genre(song.genres[0])?.hue} title={label} className={className} />;
}
export function Avatar({ profile, size = 40, online, className }: { profile?: Pick<Profile, "display_name" | "avatar_url" | "hue">; size?: number; online?: boolean; className?: string }) {
  const src = avatarSrc(profile?.avatar_url, publicEnv.supabase?.url ?? null), hue = profile?.hue ?? 260, name = profile?.display_name ?? "?";
  return (
    <span className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      {src
        ? <img src={src} alt={name} loading="lazy" className="size-full rounded-full object-cover" />
        : <span role="img" aria-label={name} className="grid size-full place-items-center rounded-full font-bold text-white" style={{ fontSize: size * 0.38, background: `linear-gradient(140deg, hsl(${hue} 70% 60%), hsl(${(hue + 50) % 360} 65% 32%))` }}>{name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>}
      {online !== undefined && <span aria-label={online ? "online" : "offline"} className={cn("absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-coal", online ? "bg-mint" : "bg-line")} />}
    </span>
  );
}
export function Bars({ playing, className }: { playing: boolean; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex h-3.5 items-end gap-[2px]", className)}>
      {[0, 0.35, 0.15, 0.5].map((d, i) => <span key={i} className={cn("h-full w-[3px] origin-bottom rounded-full bg-current", playing ? "animate-eq" : "scale-y-[0.3]")} style={{ animationDelay: `-${d}s`, animationDuration: `${0.8 + i * 0.13}s` }} />)}
    </span>
  );
}
