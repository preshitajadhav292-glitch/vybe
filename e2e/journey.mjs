// Click-through of the main journeys with two people. Usage: node e2e/journey.mjs <baseUrl> <shotsDir> [--two-contexts]
// Demo mode shares one browser profile (two tabs); Supabase mode uses two separate browsers.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import fixtures from "./fixtures.cjs";

const base = process.argv[2] ?? "http://localhost:3000", shots = process.argv[3] ?? "/tmp/shots", separate = process.argv.includes("--two-contexts");
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--autoplay-policy=no-user-gesture-required"] });
const errors = [], failures = [];
const watch = (p, who) => {
  p.on("response", (r) => r.status() >= 400 && errors.push(`${who} HTTP ${r.status()} ${r.url().replace(base, "").slice(0, 120)}`));
  p.setDefaultTimeout(10_000);
  p.on("console", (m) => m.type() === "error" && errors.push(`${who} ${new URL(p.url()).pathname}: ${m.text().slice(0, 200)}`));
  p.on("pageerror", (e) => errors.push(`${who} ${new URL(p.url()).pathname}: ${e.message}`));
};
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ctxB = separate ? await browser.newContext({ viewport: { width: 1280, height: 800 } }) : ctxA;
// The browser's own calls to Audius and YouTube get fixtures. The server's calls are faked by fake-sources.cjs.
for (const ctx of new Set([ctxA, ctxB])) {
  await ctx.route("https://api.audius.co/**", (route) => {
    const url = route.request().url();
    return url.includes("/stream")
      ? route.fulfill({ status: 200, contentType: "audio/wav", headers: { "accept-ranges": "none", "access-control-allow-origin": "*" }, body: fixtures.silence() })
      : route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(fixtures.audius(url)) });
  });
  await ctx.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: fixtures.iframeApi }));
  await ctx.route("https://challenges.cloudflare.com/turnstile/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: fixtures.turnstile }));
}
const a = await ctxA.newPage(), b = await ctxB.newPage(); watch(a, "A"); watch(b, "B");
// Everything Supabase asks a CAPTCHA answer for once that is switched on.
const guarded = [];
for (const p of [a, b]) p.on("request", (r) => {
  const kind = /\/auth\/v1\/(otp|recover|signup|token\?grant_type=password)/.exec(r.url())?.[1];
  if (kind && r.method() === "POST") guarded.push({ kind, answer: r.postDataJSON()?.gotrue_meta_security?.captcha_token });
});
const searches = [];
a.on("request", (r) => r.url().includes("/api/youtube?q=") && searches.push(r.url()));
/** Whether the video is on screen, big enough and with nothing on top of it. */
const videoShowing = (p) => p.evaluate(() => {
  const box = document.getElementById("fake-yt"); if (!box) return "no player";
  const r = box.getBoundingClientRect();
  if (r.width < 200 || r.height < 200) return `too small: ${r.width}x${r.height}`;
  if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return `off screen: ${JSON.stringify(r)}`;
  for (const [x, y] of [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + r.width / 2, r.top + r.height / 2], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]) {
    const top = document.elementFromPoint(x, y); if (top !== box) return `covered by ${top?.tagName} ${top?.className?.toString().slice(0, 80)}`;
  }
  return "ok";
});
const videoState = (p, state) => p.waitForFunction((s) => document.getElementById("fake-yt")?.dataset.state === s, state);
const expectShowing = async (p) => { await p.waitForTimeout(500); const v = await videoShowing(p); if (v !== "ok") throw new Error("video " + v); };
const hide = (p, hidden) => p.evaluate((h) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
const run = Date.now().toString(36).slice(-5);
const step = async (name, fn) => { try { await fn(); console.log("ok   ", name); } catch (e) { failures.push(name); console.log("FAIL ", name, "-", e.message.split("\n").slice(0, 4).join(" | ")); await a.screenshot({ path: `${shots}/fail-${failures.length}.png` }).catch(() => {}); await b.screenshot({ path: `${shots}/fail-${failures.length}-b.png` }).catch(() => {}); } };
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` });

/** The link in the newest email to an address, read from the local Supabase mailbox. */
async function emailedLink(to) {
  const mail = process.env.MAIL_URL ?? "http://127.0.0.1:54324";
  for (let i = 0; i < 50; i++) {
    const { messages } = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    if (messages?.length) return /href="([^"]*\/verify[^"]*)"/.exec((await (await fetch(`${mail}/api/v1/message/${messages[0].ID}`)).json()).HTML)[1].replace(/&amp;/g, "&");
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no email arrived for ${to}`);
}
async function signup(p, name) {
  const email = `${name.toLowerCase()}${run}@example.test`;
  await p.goto(`${base}/signup`);
  if (separate) { // with Supabase, the emailed link comes first and the password after it
    await p.getByLabel("Email").fill(email); await p.getByRole("button", { name: "Email me a link" }).click();
    await p.getByText("Check your email").waitFor(); await p.goto(await emailedLink(email)); await p.waitForURL(/finish-signup/);
  }
  await p.getByLabel("Name", { exact: true }).fill(name);
  await p.getByLabel("Username").fill(name.toLowerCase() + run);
  if (!separate) await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password", { exact: true }).fill("password123");
  await p.getByRole("button", { name: "Create account" }).click();
  await p.waitForURL(/onboarding/);
  for (const g of ["Dream Pop", "Soul", "Indie"]) await p.getByRole("button", { name: g, exact: true }).click();
  await p.getByRole("button", { name: "Next", exact: true }).click();
  await p.getByRole("button", { name: /Velvet Static/ }).click();
  await p.getByRole("button", { name: "Start listening" }).click();
  await p.waitForURL(/home/);
}

await step("landing", async () => { await a.goto(base); await a.getByRole("heading", { level: 1 }).waitFor(); await a.waitForTimeout(600); await shot(a, "01-landing"); });
await step("protected route redirects to login", async () => { await a.goto(`${base}/library`); await a.waitForURL(/login\?next/); });
await step("sign up and onboard (A)", () => signup(a, "Maya"));
await step("sign up and onboard (B)", () => signup(b, "Ravi"));
await step("home renders and plays", async () => {
  await a.goto(`${base}/home`); await a.getByRole("heading", { name: "Made for you" }).waitFor();
  await a.locator("#main").getByRole("button", { name: "Play", exact: true }).first().click();
  await a.getByLabel("Seek").first().waitFor(); await a.waitForTimeout(2500);
  const v = Number(await a.getByLabel("Seek").first().inputValue()); if (!(v > 0)) throw new Error("position did not advance: " + v);
  await shot(a, "02-home");
});
let roomUrl;
await step("A creates a room with a first song", async () => {
  await a.goto(`${base}/rooms`); await a.getByRole("button", { name: "Start a room" }).click();
  await a.getByLabel("Room name").fill("Test room " + run);
  await a.getByLabel("Optional: pick a song to open with").fill("Neon");
  await a.getByRole("button", { name: /Neon Lullaby/ }).click();
  await a.getByRole("button", { name: "Open the room" }).click();
  await a.waitForURL(/rooms\/[0-9a-f-]{36}/); roomUrl = a.url();
  await a.getByRole("button", { name: "Tune in" }).click();
});
await step("B joins and both see two listeners", async () => {
  await b.goto(roomUrl); await a.getByText("2 listeners").waitFor(); await b.getByText("2 listeners").waitFor();
  await b.getByRole("button", { name: "Tune in" }).click();
});
await step("chat, typing and reactions arrive live", async () => {
  await b.getByLabel("Message the room").fill("hel"); await a.getByText("Ravi is typing").waitFor();
  await b.getByLabel("Message the room").fill("hello from Ravi"); await b.getByRole("button", { name: "Send", exact: true }).click();
  await a.getByRole("log").getByText("hello from Ravi").waitFor();
  await b.getByRole("button", { name: "Send 🔥 to the room" }).click(); await a.getByText("Ravi reacted 🔥").waitFor({ state: "attached" });
});
await step("queue updates live and host skips for everyone", async () => {
  await b.locator("#main aside").getByRole("button", { name: /^Queue( \d+)?$/ }).click();
  await b.getByRole("button", { name: /Add a song|Suggest a song/ }).click();
  await b.getByRole("dialog").getByRole("textbox").fill("Amber"); await b.getByRole("button", { name: /Amber Hours/ }).click();
  await b.keyboard.press("Escape");
  await a.getByRole("button", { name: /^Queue 1$/ }).waitFor();
  await shot(a, "03-room");
  await a.getByRole("button", { name: "Skip for everyone" }).click();
  await b.locator("section").getByText("Amber Hours").waitFor();
  });
await step("a private room: cancel an invite, join with the new one, then get removed", async () => {
  await a.goto(`${base}/rooms`); await a.getByRole("button", { name: "Start a room" }).click();
  await a.getByLabel("Room name").fill("Private room " + run); await a.getByText("Private room", { exact: true }).click();
  await a.getByRole("button", { name: "Open the room" }).click(); await a.waitForURL(/rooms\/[0-9a-f-]{36}/);
  const link = async () => { // read from the share dialog's WhatsApp button
    await a.getByRole("button", { name: "Share", exact: true }).click();
    const href = await a.getByRole("link", { name: "WhatsApp" }).getAttribute("href"); await a.keyboard.press("Escape");
    return base + /\/join\/[A-Z0-9]+/.exec(decodeURIComponent(href))[0];
  };
  const old = await link();
  await a.getByRole("button", { name: "Invite friends" }).click(); await a.getByRole("button", { name: "Cancel it and make a new one" }).click();
  await a.getByText("New invite link ready").waitFor(); await shot(a, "13-invite"); await a.keyboard.press("Escape");
  await b.goto(old); await b.getByText("That invite doesn't work").waitFor();
  await b.goto(await link()); await b.getByRole("button", { name: "Join the room" }).click(); await a.getByText("2 listeners").waitFor();
  await a.getByRole("button", { name: "Manage Ravi" }).click(); await a.getByRole("menuitem", { name: "Remove from room" }).click();
  await b.getByText("You're no longer in this room").waitFor(); await a.getByText("1 listener").waitFor();
  await a.getByLabel("Message the room").fill("still live"); await a.getByRole("button", { name: "Send", exact: true }).click(); await a.getByRole("log").getByText("still live").waitFor();
  if (await a.getByText(/Reconnecting|Connecting/).count()) throw new Error("the host lost the live connection");
});
await step("leaving a room and coming straight back works", async () => {
  await b.goto(roomUrl); await a.goto(roomUrl); await a.getByText("2 listeners").waitFor(); await b.getByText("2 listeners").waitFor();
  await b.getByRole("button", { name: "Leave", exact: true }).click(); await b.waitForURL(/\/rooms$/); await a.getByText("1 listener").waitFor();
  await b.goBack(); await b.waitForURL(roomUrl); await b.getByLabel("Message the room").waitFor({ timeout: 3000 });
});
await step("direct message with unread badge", async () => {
  await b.goto(`${base}/u/maya${run}`); await b.getByRole("button", { name: "Follow", exact: true }).click();
  await b.getByRole("button", { name: "Following", exact: true }).waitFor();
  await b.getByRole("button", { name: "Message" }).click(); await b.waitForURL(/messages\?c=/);
  await a.goto(`${base}/home`);
  await b.getByLabel("Message Maya").fill("sending you a song later"); await b.getByRole("button", { name: "Send", exact: true }).click();
  await a.getByRole("link", { name: /Messages.*unread|Messages \d/ }).first().waitFor();
  await a.goto(`${base}/activity`); await a.getByText("started following you").first().waitFor();
});
await step("post to the feed, react and comment", async () => {
  await a.goto(`${base}/home`); await a.getByRole("button", { name: /What are you hearing/ }).click();
  await a.getByLabel("Post text").fill("first post " + run); await a.getByRole("button", { name: "Post", exact: true }).click();
  const card = a.locator("article", { hasText: "first post " + run }); await card.waitFor();
  await card.getByRole("button", { name: "React 🔥" }).click(); await card.getByText("1 reaction").waitFor();
  await card.getByRole("button", { name: "Comment" }).click(); await card.getByLabel("Add a comment").fill("nice"); await card.getByRole("button", { name: "Send" }).click(); await card.getByText("nice").waitFor();
});
await step("playlist: create, add, reorder, share card", async () => {
  await a.goto(`${base}/library`); await a.getByRole("button", { name: "New playlist" }).click();
  await a.getByLabel("Name").fill("Mix " + run); await a.getByRole("button", { name: "Create", exact: true }).click(); await a.waitForURL(/playlist\//);
  await a.getByRole("button", { name: "Add songs" }).click();
  for (const s of ["Porchlight", "Steam"]) { await a.getByRole("dialog").getByRole("textbox").fill(s); await a.getByRole("dialog").getByRole("button", { name: new RegExp(`^(?!Search).*${s}`) }).click(); await a.waitForTimeout(400); }
  await a.keyboard.press("Escape"); await a.getByRole("button", { name: "Move down" }).first().click(); await a.waitForTimeout(400);
  await a.getByRole("button", { name: "Share", exact: true }).click(); await a.getByLabel("Preview of your share card").waitFor(); await a.waitForTimeout(600); await shot(a, "04-share"); await a.keyboard.press("Escape");
});
await step("Music DNA", async () => { await a.goto(`${base}/dna`); await a.getByRole("heading", { name: "Favourite genres" }).waitFor(); await a.waitForTimeout(900); await shot(a, "05-dna"); });
await step("Find Your VYBEE", async () => { await a.goto(`${base}/match`); await a.getByRole("button", { name: "Turn on matching" }).click(); await a.getByText("Matching is on").waitFor(); await a.waitForTimeout(2500); await shot(a, "06-match"); });
await step("discover search", async () => { await a.goto(`${base}/discover`); await shot(a, "07-discover"); await a.getByLabel("Search music").fill("halcyon"); await a.getByText("Low Tide").first().waitFor(); });
await step("Audius results appear as you type and play", async () => {
  await a.goto(`${base}/discover`); await a.getByLabel("Search music").fill("harbour");
  await a.locator("#main").getByRole("button", { name: "Play Harbour Lights" }).first().click();
  await a.getByText("Test Harbour · Audius").waitFor();
  await a.waitForFunction(() => Number(document.querySelector('[aria-label="Seek"]').value) > 0);
});
await step("YouTube waits for Enter, then plays in a visible player", async () => {
  await a.goto(`${base}/discover`); await a.getByLabel("Search music").fill("night signal"); await a.waitForTimeout(900);
  if (searches.length) throw new Error("searched YouTube while typing");
  await a.getByLabel("Search music").press("Enter");
  await a.getByRole("button", { name: "Play Night Signal (test video)" }).click();
  await videoState(a, "1"); await expectShowing(a); await shot(a, "10-youtube");
  if (searches.length !== 1) throw new Error("searches: " + searches.length);
});
await step("video pauses while the tab is hidden and carries on after", async () => {
  await hide(a, true); await videoState(a, "2"); await hide(a, false); await videoState(a, "1");
});
await step("menus and dialogs don't cover the video", async () => {
  await a.getByRole("button", { name: "More options for Night Signal (test video)" }).click(); await expectShowing(a);
  await a.getByRole("menuitem", { name: "Song details" }).click(); await a.getByRole("dialog").getByText("Watch on YouTube").waitFor(); await expectShowing(a);
  await a.keyboard.press("Escape"); await a.getByRole("dialog").waitFor({ state: "detached" });
  await a.getByRole("button", { name: "Queue", exact: true }).click(); await expectShowing(a); await a.getByRole("button", { name: "Close queue" }).click();
});
await step("picking two videos quickly plays the second", async () => {
  await a.goto(`${base}/discover`); await a.getByLabel("Search music").fill("night signal"); await a.getByLabel("Search music").press("Enter");
  await a.getByRole("button", { name: "Play Night Signal (test video)" }).waitFor();
  await a.evaluate(() => { for (const t of ["Night Signal", "Morning Tide"]) document.querySelector(`[aria-label="Play ${t} (test video)"]`).click(); });
  await videoState(a, "1"); await a.waitForTimeout(600);
  const now = await a.evaluate(() => [document.querySelectorAll("#fake-yt").length, document.getElementById("fake-yt").dataset.video, document.getElementById("fake-yt").dataset.state].join());
  if (now !== "1,vid00000002,1") throw new Error(now);
  if (await a.getByText(/is not a function/).count()) throw new Error("player error shown");
});
await step("a room skips a video that can't be played", async () => {
  await a.goto(`${base}/rooms`); await a.getByRole("button", { name: "Start a room" }).click();
  await a.getByLabel("Room name").fill("Blocked room " + run);
  await a.getByLabel("Optional: pick a song to open with").fill("blocked bay"); await a.getByLabel("Optional: pick a song to open with").press("Enter");
  await a.getByRole("dialog").getByRole("button", { name: /^(?!Search).*Blocked Bay/ }).click();
  await a.getByRole("button", { name: "Open the room" }).click(); await a.waitForURL(/rooms\/[0-9a-f-]{36}/);
  await a.locator("#main aside").getByRole("button", { name: /^Queue( \d+)?$/ }).click(); await a.getByRole("button", { name: "Add a song" }).click();
  await a.getByRole("dialog").getByRole("textbox").fill("Amber"); await a.getByRole("button", { name: /Amber Hours/ }).click(); await a.keyboard.press("Escape");
  await a.getByRole("button", { name: "Tune in" }).click(); await a.getByText("doesn't allow this video to play outside YouTube").waitFor();
  await a.locator("section").getByText("Amber Hours").waitFor(); await shot(a, "14-skipped");
});
await step("a YouTube song plays for both people in a room", async () => {
  await a.goto(`${base}/rooms`); await a.getByRole("button", { name: "Start a room" }).click();
  await a.getByLabel("Room name").fill("Video room " + run);
  await a.getByLabel("Optional: pick a song to open with").fill("morning");
  await a.getByLabel("Optional: pick a song to open with").press("Enter");
  await a.getByRole("dialog").getByRole("button", { name: /^(?!Search).*Morning Tide/ }).click();
  await a.getByRole("button", { name: "Open the room" }).click(); await a.waitForURL(/rooms\/[0-9a-f-]{36}/);
  await a.getByRole("button", { name: "Tune in" }).click(); await videoState(a, "1"); await expectShowing(a);
  await b.goto(a.url()); await b.getByRole("button", { name: "Tune in" }).click(); await videoState(b, "1"); await expectShowing(b);
  await a.getByRole("button", { name: "Pause for everyone" }).click(); await videoState(b, "2");
  await a.getByRole("button", { name: "Resume for everyone" }).click(); await videoState(b, "1");
  await shot(a, "11-video-room");
  await a.setViewportSize({ width: 375, height: 760 }); await expectShowing(a); await shot(a, "12-video-room-mobile");
  await a.setViewportSize({ width: 1440, height: 900 });
  await a.getByRole("button", { name: "Close video" }).click();
});
await step("profile and settings save", async () => {
  await a.goto(`${base}/settings`);
  const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await a.getByLabel("Profile photo file").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: dot }); await a.getByText("Photo updated").waitFor();
  await a.waitForFunction(() => [...document.querySelectorAll('main img[alt="Maya"]')].some((i) => i.naturalWidth > 0));
  await a.getByLabel("Bio").fill("bio " + run); await a.getByRole("button", { name: "Save profile" }).click(); await a.getByText("Profile saved").waitFor();
  await a.getByText("Not set up on this server").waitFor(); await shot(a, "08-settings");
  await a.goto(`${base}/profile`); await a.getByText("bio " + run).waitFor(); await shot(a, "09-profile");
});
await step("mobile layouts have no sideways scroll", async () => {
  await a.setViewportSize({ width: 375, height: 760 });
  const wide = [];
  for (const [i, path] of ["/home", "/discover", new URL(roomUrl).pathname, "/dna", "/match", "/library", "/messages", "/activity", "/profile", "/settings", "/terms", "/privacy", "/"].entries()) {
    await a.goto(base + path); await a.waitForTimeout(1200);
    const over = await a.evaluate(() => { window.scrollTo(2000, 0); const x = window.scrollX; window.scrollTo(0, 0); return Math.max(x, document.documentElement.scrollWidth - window.innerWidth); });
    if (over > 1) wide.push(`${path} +${over}px`);
    await shot(a, `m${String(i).padStart(2, "0")}`);
  }
  if (wide.length) throw new Error(wide.join(", "));
});
if (!separate) await step("sample people are marked, and one broken post doesn't take the feed down", async () => {
  await a.setViewportSize({ width: 1440, height: 900 }); await a.goto(`${base}/home`);
  await a.getByRole("button", { name: "Everyone", exact: true }).click(); await a.locator("article").getByText("Sample", { exact: true }).first().waitFor();
  await a.evaluate(() => { const s = JSON.parse(localStorage.getItem("vybe.demo.v1")); s.social_posts.sort((x, y) => y.created_at.localeCompare(x.created_at))[0].payload = null; localStorage.setItem("vybe.demo.v1", JSON.stringify(s)); });
  const before = errors.length; await a.goto(`${base}/home`); await a.getByRole("button", { name: "Everyone", exact: true }).click();
  await a.getByText("This post stopped working").waitFor(); await a.locator("article").nth(2).waitFor(); // the other posts can arrive a moment later
  await a.getByText("This post stopped working").scrollIntoViewIfNeeded(); await shot(a, "16-contained"); errors.length = before; // the crash was on purpose
});
await step("sign out and back in", async () => {
  await a.setViewportSize({ width: 1440, height: 900 }); await a.goto(`${base}/home`); await a.getByRole("button", { name: "Sign out" }).click(); await a.waitForURL(base + "/");
  await a.goto(`${base}/login`); await a.getByLabel("Email").fill(`maya${run}@example.test`); await a.getByLabel("Password", { exact: true }).fill("password123"); await a.getByRole("button", { name: "Log in" }).click(); await a.waitForURL(/home/);
});
if (separate) await step("a page that couldn't load says so and recovers with one tap", async () => {
  await a.route("**/rest/v1/playlists*", (route) => route.abort()); await a.goto(`${base}/library`);
  await a.getByText("Some of this page couldn't load").waitFor(); await shot(a, "15-retry");
  await a.unroute("**/rest/v1/playlists*"); await a.getByRole("button", { name: "Try again" }).click();
  await a.getByText("Mix " + run).waitFor(); await a.getByText("Some of this page couldn't load").waitFor({ state: "detached" });
  await ctxA.setOffline(true); await a.getByText("You're offline").waitFor(); await ctxA.setOffline(false); await a.getByText("You're offline").waitFor({ state: "detached" });
});
await step("delete an account", async () => {
  await b.goto(`${base}/settings`); await b.getByRole("button", { name: "Delete my account" }).click();
  await b.getByLabel("Your password").fill("wrong-password"); await b.getByRole("button", { name: "Delete for good" }).click(); await b.getByText("That password isn't right").waitFor(); await shot(b, "17-delete");
  await b.getByLabel("Your password").fill("password123"); await b.getByRole("button", { name: "Delete for good" }).click(); await b.waitForURL(base + "/");
  await b.goto(`${base}/login`); await b.getByLabel("Email").fill(`ravi${run}@example.test`); await b.getByLabel("Password", { exact: true }).fill("password123"); await b.getByRole("button", { name: "Log in" }).click();
  await b.getByRole("alert").filter({ hasText: /match|Invalid/i }).first().waitFor();
  await a.goto(`${base}/messages`); await a.getByText("Deleted account").first().waitFor();
});
if (separate) await step("sign-up, log-in, reset and deletion each send a fresh CAPTCHA answer", async () => {
  await b.goto(`${base}/forgot-password`); await b.getByLabel("Email").fill(`maya${run}@example.test`); await b.getByRole("button", { name: "Send link" }).click(); await b.getByText("a reset link is on its way").waitFor();
  const kinds = new Set(guarded.map((g) => g.kind)), answers = guarded.map((g) => g.answer);
  if (kinds.size !== 3) throw new Error("expected otp, password log-in and recover, saw " + [...kinds]);
  if (answers.some((x) => !x?.startsWith("test-site-key:")) || new Set(answers).size !== answers.length) throw new Error("missing or repeated answers: " + JSON.stringify(guarded));
});
await step("the content security policy blocked nothing the app needs", async () => {
  const blocked = errors.filter((e) => /Content Security Policy|violates/i.test(e)); if (blocked.length) throw new Error(blocked.join(" | "));
});
console.log(`\n${failures.length} failed step(s)`);
console.log("console errors:", [...new Set(errors)].slice(0, 25));
await browser.close();
process.exit(failures.length ? 1 : 0);
