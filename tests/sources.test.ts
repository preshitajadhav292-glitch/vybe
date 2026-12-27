import { afterEach, describe, expect, it, vi } from "vitest";
import { audiusSongs, audiusStreamUrl, audiusUrl, type AudiusTrack } from "@/lib/music/audius-format";
import { decodeEntities, isoDurationMs, isStale, parseVideoLink, youtubeSongs, type YouTubeVideo } from "@/lib/music/youtube-format";

const ID = "abcDEF12_-3";
const video = (over: Partial<YouTubeVideo> = {}): YouTubeVideo => ({
  id: ID, snippet: { title: "Rock &amp; Roll &#39;n&#39; more", channelTitle: "Some Band - Topic", liveBroadcastContent: "none", thumbnails: { medium: { url: "https://i.ytimg.com/vi/x/mqdefault.jpg" } } },
  contentDetails: { duration: "PT3M5S" }, status: { embeddable: true, madeForKids: false, privacyStatus: "public" }, ...over,
});
const track = (over: Partial<AudiusTrack> = {}): AudiusTrack => ({
  id: "D7KyD", title: "Low Tide", duration: 200, genre: "Hip-Hop/Rap", permalink: "/someone/low-tide", artwork: { "480x480": "https://node.example/480.jpg" },
  user: { id: "abc1", name: "Someone", handle: "someone" }, is_streamable: true, access: { stream: true }, ...over,
});

describe("YouTube details", () => {
  it("reads links and leaves ordinary searches alone", () => {
    for (const link of [`https://www.youtube.com/watch?v=${ID}&t=3`, `youtu.be/${ID}?si=1`, `https://music.youtube.com/watch?v=${ID}`, `https://youtube.com/shorts/${ID}`]) expect(parseVideoLink(link)).toBe(ID);
    for (const not of ["blinding lights", "https://example.com/watch?v=" + ID, "youtube.com/@somechannel", "youtu.be/short"]) expect(parseVideoLink(not)).toBeNull();
  });
  it("converts lengths and text", () => {
    expect(isoDurationMs("PT1H2M3S")).toBe(3_723_000);
    expect(isoDurationMs("P0D")).toBe(0);
    expect(decodeEntities("A &amp; B &#x1F3B5; &unknown;")).toBe("A & B 🎵 &unknown;");
  });
  it("keeps only videos VYBEE may play", () => {
    const [song] = youtubeSongs([video()]);
    expect(song).toMatchObject({ id: `youtube:${ID}`, provider: "youtube", title: "Rock & Roll 'n' more", artist_name: "Some Band", duration_ms: 185_000, artist_id: null });
    const no = [video({ status: { embeddable: false } }), video({ status: { madeForKids: true } }), video({ status: { privacyStatus: "private" } }),
      video({ contentDetails: { duration: "P0D" } }), video({ snippet: { liveBroadcastContent: "live" } })];
    expect(youtubeSongs(no)).toEqual([]);
  });
  it("knows when stored details are too old to keep", () => {
    const now = Date.parse("2026-12-26T00:00:00Z");
    expect(isStale({ provider: "youtube", updated_at: "2026-11-01T00:00:00Z" }, now)).toBe(true);
    expect(isStale({ provider: "youtube", updated_at: "2026-12-20T00:00:00Z" }, now)).toBe(false);
    expect(isStale({ provider: "audius", updated_at: "2026-01-01T00:00:00Z" }, now)).toBe(false);
  });
});

describe("Audius details", () => {
  it("maps tracks and drops ones that can't be streamed in full", () => {
    const [song] = audiusSongs([track()]);
    expect(song).toMatchObject({ id: "audius:D7KyD", artist_id: "audius:abc1", duration_ms: 200_000, genres: ["hiphop"], url: "https://audius.co/someone/low-tide" });
    expect(audiusSongs([track({ is_stream_gated: true }), track({ access: { stream: false } }), track({ is_unlisted: true }), track({ is_delete: true }), track({ duration: 0 })])).toEqual([]);
  });
  it("names the app and repeats ids", () => {
    expect(audiusStreamUrl("audius:D7KyD")).toBe("https://api.audius.co/v1/tracks/D7KyD/stream?app_name=VYBEE");
    expect(audiusUrl("/tracks", { id: ["a", "b"] })).toContain("id=a&id=b");
  });
});

describe("the YouTube route", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
  const get = async (query: string) => (await import("@/app/api/youtube/route")).GET(new Request(`http://localhost/api/youtube${query}`, { headers: { host: "localhost" } }));
  const google = (handler: (url: URL, init: RequestInit) => Response) => { const f = vi.fn(async (url: string, init: RequestInit) => handler(new URL(url), init)); vi.stubGlobal("fetch", f); return f; };

  it("says when there is no key, and never calls Google without one", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "");
    const f = google(() => Response.json({}));
    expect(await (await get("")).json()).toEqual({ configured: false });
    expect((await get("?q=anything")).status).toBe(503);
    expect(f).not.toHaveBeenCalled();
  });
  it("searches once, keeps the key out of the address and remembers the answer", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-key");
    const f = google((url, init) => {
      expect(url.search).not.toContain("test-key");
      expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
      return Response.json(url.pathname.endsWith("/search") ? { items: [{ id: { videoId: ID } }] } : { items: [video()] });
    });
    const first = await (await get("?q=rock")).json();
    expect(first.songs.map((s: { id: string }) => s.id)).toEqual([`youtube:${ID}`]);
    expect(await (await get("?q=ROCK")).json()).toEqual(first);
    expect(f).toHaveBeenCalledTimes(2); // one search, one lookup
  });
  it("asks once when the same search arrives many times at once", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-key");
    const f = google((url) => Response.json(url.pathname.endsWith("/search") ? { items: [{ id: { videoId: ID } }] } : { items: [video()] }));
    const all = await Promise.all(Array.from({ length: 20 }, () => get("?q=together")));
    for (const r of all) expect((await r.json()).songs).toHaveLength(1);
    expect(f).toHaveBeenCalledTimes(2); // one search, one lookup
  });
  it("explains a used-up quota and refuses bad input", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "test-key");
    google(() => Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 }));
    const res = await get("?q=quota");
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/used up/);
    expect((await get("?id=nope")).status).toBe(400);
    expect((await get("?q=a")).status).toBe(400);
  });
});
