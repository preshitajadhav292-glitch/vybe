// The day's 100 YouTube searches are shared by everyone, so the database remembers answers. Needs a local Supabase.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, client, key, ok, ready, serviceKey, url, user, type User } from "./helpers";

const ID = "abcdefghijk", word = "shared" + Date.now().toString(36);
const caller = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/guard", async (real) => ({ ...(await real<object>()), caller: async () => ({ id: caller.id }) }));

/** Each call to server() is a fresh copy of the app, as after a restart or on a second machine. */
async function server() {
  vi.resetModules();
  const { GET } = await import("@/app/api/youtube/route");
  return (q: string) => GET(new Request(`http://localhost/api/youtube?q=${encodeURIComponent(q)}`));
}
let searches: string[] = [], respond: () => Response;
const found = () => Response.json({ items: [{ id: { videoId: ID } }] });

describe.skipIf(!ready)("sharing YouTube searches", () => {
  let a: User, b: User;
  beforeAll(async () => { [a, b] = await Promise.all([user("yara"), user("yusuf")]); });
  const start = () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url!); vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key!); vi.stubEnv("SUPABASE_SECRET_KEY", serviceKey!); vi.stubEnv("YOUTUBE_API_KEY", "test-key");
    searches = []; respond = found; caller.id = a.id;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const to = new URL(input instanceof Request ? input.url : String(input));
      if (to.hostname !== "www.googleapis.com") return real(input, init);
      if (to.pathname.endsWith("/search")) { searches.push(to.searchParams.get("q")!); await new Promise((r) => setTimeout(r, 150)); return respond(); }
      return Response.json({ items: [{ id: ID, snippet: { title: "Song", channelTitle: "Band", thumbnails: {} }, contentDetails: { duration: "PT3M" }, status: { embeddable: true, privacyStatus: "public" } }] });
    });
  };
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

  it("spends one search when many people ask at the same moment, on two servers", async () => {
    start();
    const [one, two] = [await server(), await server()];
    const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? one : two)(i % 3 ? word : `  ${word.toUpperCase()} `)));
    for (const r of answers) expect((await r.json()).songs).toHaveLength(1);
    expect(searches).toHaveLength(1);
  });

  it("still knows the answer after a restart, for someone else", async () => {
    start(); caller.id = b.id;
    expect((await (await (await server())(word)).json()).songs[0].id).toBe(`youtube:${ID}`);
    expect(searches).toHaveLength(0);
  });

  it("uses an older answer when the day's searches are gone, and lets others retry after a failure", async () => {
    start(); respond = () => Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 });
    const ask = await server();
    expect((await ask(word + " new")).status).toBe(429);
    respond = found; expect((await ask(word + " new")).status).toBe(200);
    // Ten days on, the saved answer is due for a fresh search, but there are none left.
    ok(await admin().from("youtube_searches").update({ found_at: new Date(Date.now() - 10 * 86_400_000).toISOString() }).eq("q", word));
    respond = () => Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 });
    const before = searches.length, old = await ask(word);
    expect(searches.length).toBe(before + 1); expect((await old.json()).songs).toHaveLength(1);
  });

  it("keeps each person's daily limit after a restart, and only the server can use it", async () => {
    start();
    const claims = [];
    for (let i = 0; i < 27; i++) claims.push(ok(await admin().rpc("youtube_search_begin", { p_user: b.id, p_q: `${word} day ${i}` })) as { state: string });
    expect(claims.filter((c) => c.state === "search")).toHaveLength(25);
    expect(claims.at(-1)!.state).toBe("limit");
    caller.id = b.id; expect((await (await server())(word + " another")).status).toBe(429);
    expect((await a.sb.rpc("youtube_search_begin", { p_user: a.id, p_q: "x" })).error).toBeTruthy();
    expect((await client().rpc("youtube_search_end", { p_q: "x", p_songs: [] })).error).toBeTruthy();
  });
});
