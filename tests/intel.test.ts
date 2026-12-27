import { describe, expect, it } from "vitest";
import { describe as personality } from "@/lib/intel/dna";
import { compatibility } from "@/lib/intel/match";
import { recommend } from "@/lib/intel/recommend";
import { stats } from "@/lib/intel/stats";
import { buildTaste } from "@/lib/intel/taste";
import { demoSongs } from "@/lib/music/catalog";

const taste = (genres: string[], artists: string[]) => buildTaste({ plays: [], saved: [], songs: demoSongs, genres, artists });

describe("music intelligence", () => {
  it("scores identical taste 100 and unrelated taste low", () => {
    const a = taste(["jazz", "lofi"], ["Tomo Ishida Trio"]), b = taste(["rock"], ["Iron Orchard"]);
    expect(compatibility(a, a).score).toBeGreaterThanOrEqual(90);
    expect(compatibility(a, b).score).toBeLessThan(40);
    expect(compatibility(a, a).sharedArtists).toContain("Tomo Ishida Trio");
  });
  it("describes an empty history honestly", () => {
    expect(personality(taste([], [])).headline).toBe("The Blank Tape");
    expect(personality(taste(["ambient"], [])).headline).toContain("Ambient");
  });
  it("never recommends disliked songs or repeats one across categories", () => {
    const disliked = new Set(demoSongs.filter((s) => s.artist_name === "Juno Vale").map((s) => s.id));
    const out = recommend({ catalogue: demoSongs, taste: taste(["ambient"], ["Halcyon Drift"]), heard: new Map(), saved: new Set(), liked: new Set(), disliked, people: [] });
    const ids = out.flatMap((c) => c.picks.map((p) => p.song.id));
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.some((i) => disliked.has(i))).toBe(false);
  });
  it("counts a streak of consecutive days", () => {
    const now = new Date("2026-03-10T12:00:00"), at = (d: number) => ({ song_id: demoSongs[0].id, listened_ms: 60000, played_at: new Date(now.getTime() - d * 86400000).toISOString() });
    expect(stats([at(0), at(1), at(2), at(5)], demoSongs, now).streak).toBe(3);
  });
  it("never learns your taste from YouTube", () => {
    const video = { ...demoSongs[0], id: "youtube:abcdefghijk", provider: "youtube" as const, artist_name: "Some Channel" }, played_at = new Date().toISOString();
    const listened = buildTaste({ plays: [{ song_id: video.id, played_at, listened_ms: 60000 }], saved: [video.id], liked: [video.id], songs: [video], genres: ["jazz"], artists: [] });
    expect(listened).toEqual(buildTaste({ plays: [], saved: [], songs: [], genres: ["jazz"], artists: [] }));
  });
});
