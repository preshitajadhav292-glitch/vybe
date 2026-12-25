// Click-through of the main journeys with two people. Usage: node e2e/journey.mjs <baseUrl> <shotsDir> [--two-contexts]
// Demo mode shares one browser profile (two tabs); Supabase mode uses two separate browsers.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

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
const a = await ctxA.newPage(), b = await ctxB.newPage(); watch(a, "A"); watch(b, "B");
const run = Date.now().toString(36).slice(-5);
const step = async (name, fn) => { try { await fn(); console.log("ok   ", name); } catch (e) { failures.push(name); console.log("FAIL ", name, "-", e.message.split("\n").slice(0, 4).join(" | ")); await a.screenshot({ path: `${shots}/fail-${failures.length}.png` }).catch(() => {}); await b.screenshot({ path: `${shots}/fail-${failures.length}-b.png` }).catch(() => {}); } };
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` });

async function signup(p, name) {
  await p.goto(`${base}/signup`);
  await p.getByLabel("Name", { exact: true }).fill(name);
  await p.getByLabel("Username").fill(name.toLowerCase() + run);
  await p.getByLabel("Email").fill(`${name.toLowerCase()}${run}@example.test`);
  await p.getByLabel("Password", { exact: true }).fill("password123");
  await p.getByRole("button", { name: "Create account" }).click();
  await p.waitForURL(/onboarding/);
  for (const g of ["Dream Pop", "Soul", "Indie"]) await p.getByRole("button", { name: g, exact: true }).click();
  await p.getByRole("button", { name: "Next" }).click();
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
  for (const s of ["Porchlight", "Steam"]) { await a.getByRole("dialog").getByRole("textbox").fill(s); await a.getByRole("dialog").getByRole("button", { name: new RegExp(s) }).click(); await a.waitForTimeout(400); }
  await a.keyboard.press("Escape"); await a.getByRole("button", { name: "Move down" }).first().click(); await a.waitForTimeout(400);
  await a.getByRole("button", { name: "Share", exact: true }).click(); await a.getByLabel("Preview of your share card").waitFor(); await a.waitForTimeout(600); await shot(a, "04-share"); await a.keyboard.press("Escape");
});
await step("Music DNA", async () => { await a.goto(`${base}/dna`); await a.getByRole("heading", { name: "Favourite genres" }).waitFor(); await a.waitForTimeout(900); await shot(a, "05-dna"); });
await step("Find Your VYBE", async () => { await a.goto(`${base}/match`); await a.getByRole("button", { name: "Turn on matching" }).click(); await a.getByText("Matching is on").waitFor(); await a.waitForTimeout(2500); await shot(a, "06-match"); });
await step("discover search", async () => { await a.goto(`${base}/discover`); await shot(a, "07-discover"); await a.getByLabel("Search music").fill("halcyon"); await a.getByText("Low Tide").first().waitFor(); });
await step("profile and settings save", async () => {
  await a.goto(`${base}/settings`); await a.getByLabel("Bio").fill("bio " + run); await a.getByRole("button", { name: "Save profile" }).click(); await a.getByText("Profile saved").waitFor();
  await a.getByText("Not set up on this server").waitFor(); await shot(a, "08-settings");
  await a.goto(`${base}/profile`); await a.getByText("bio " + run).waitFor(); await shot(a, "09-profile");
});
await step("mobile layouts have no sideways scroll", async () => {
  await a.setViewportSize({ width: 375, height: 760 });
  const wide = [];
  for (const [i, path] of ["/home", "/discover", new URL(roomUrl).pathname, "/dna", "/match", "/library", "/messages", "/activity", "/profile", "/settings", "/"].entries()) {
    await a.goto(base + path); await a.waitForTimeout(1200);
    const over = await a.evaluate(() => { window.scrollTo(2000, 0); const x = window.scrollX; window.scrollTo(0, 0); return Math.max(x, document.documentElement.scrollWidth - window.innerWidth); });
    if (over > 1) wide.push(`${path} +${over}px`);
    await shot(a, `m${String(i).padStart(2, "0")}`);
  }
  if (wide.length) throw new Error(wide.join(", "));
});
await step("sign out and back in", async () => {
  await a.setViewportSize({ width: 1440, height: 900 }); await a.goto(`${base}/home`); await a.getByRole("button", { name: "Sign out" }).click(); await a.waitForURL(base + "/");
  await a.goto(`${base}/login`); await a.getByLabel("Email").fill(`maya${run}@example.test`); await a.getByLabel("Password", { exact: true }).fill("password123"); await a.getByRole("button", { name: "Log in" }).click(); await a.waitForURL(/home/);
});
console.log(`\n${failures.length} failed step(s)`);
console.log("console errors:", [...new Set(errors)].slice(0, 25));
await browser.close();
process.exit(failures.length ? 1 : 0);
