// Browser-side safety: request origins, the content policy and where profile photos may come from.
import { describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import { avatarSrc } from "@/lib/utils";
import { ok, ready, rows, user } from "./helpers";

describe("requests from other websites", () => {
  const ask = async (origin: string) => { vi.stubEnv("YOUTUBE_API_KEY", ""); return (await import("@/app/api/youtube/route")).GET(new Request("http://localhost/api/youtube?q=song", { headers: { host: "localhost", origin } })); };
  it("are refused, including ones that hide where they come from", async () => {
    for (const origin of ["https://evil.example", "null", "nonsense"]) expect((await ask(origin)).status).toBe(403);
    expect((await ask("http://localhost")).status).not.toBe(403);
  });
});

describe("content security policy", () => {
  it("is sent with every page and names only the services VYBEE uses", async () => {
    const [{ source, headers }] = await nextConfig.headers!();
    const csp = headers.find((h) => h.key === "Content-Security-Policy")!.value, rule = (name: string) => csp.split("; ").find((r) => r.startsWith(name + " "))!;
    expect(source).toBe("/:path*");
    expect(rule("default-src")).toBe("default-src 'self'"); expect(rule("object-src")).toBe("object-src 'none'"); expect(rule("frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(rule("frame-src")).toContain("https://www.youtube.com"); expect(rule("connect-src")).toContain("https://api.audius.co");
    expect(rule("script-src")).not.toMatch(/ https:( |$)|\*( |$)/); expect(rule("connect-src")).not.toMatch(/ https:( |$)|\*( |$)/);
  });
});

describe("profile photos", () => {
  it("only ever load from VYBEE's own storage", () => {
    const id = "11111111-2222-3333-4444-555555555555", storage = "https://project.supabase.co";
    expect(avatarSrc(`${id}/1700000000000.webp`, storage)).toBe(`${storage}/storage/v1/object/public/avatars/${id}/1700000000000.webp`);
    for (const bad of ["https://evil.example/storage/v1/object/public/avatars/x.webp", `${id}/../../x`, "//evil.example/a.webp", "javascript:alert(1)", null]) expect(avatarSrc(bad, storage)).toBeNull();
    expect(avatarSrc("data:image/webp;base64,AAAA", null)).toMatch(/^data:image/); // demo mode keeps the photo in the browser
    expect(avatarSrc("data:image/webp;base64,AAAA", storage)).toBeNull();
  });

  it.skipIf(!ready)("can't be pointed at another website or another person's folder in the database", async () => {
    const [me, other] = await Promise.all([user("pia"), user("omar")]);
    const set = (avatar_url: string) => me.sb.from("profiles").update({ avatar_url }).eq("id", me.id);
    for (const bad of ["https://evil.example/storage/v1/object/public/avatars/x.webp", `${other.id}/1700000000000.webp`, `${me.id}/../x.webp`]) expect((await set(bad)).error, bad).toBeTruthy();
    ok(await set(`${me.id}/1700000000000.webp`));
    expect((await rows(other, "profiles", "id", me.id))[0].avatar_url).toBe(`${me.id}/1700000000000.webp`);
  });
});
