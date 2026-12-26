// A stranger must not be able to choose the password for an account that belongs to someone else's email.
// Needs `npx supabase start`. Emails are read from the local mailbox, so nothing is really sent. Run with `npm run test:db`.
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

const url = process.env.SUPABASE_TEST_URL, key = process.env.SUPABASE_TEST_ANON_KEY, mail = process.env.SUPABASE_TEST_MAIL_URL;
const run = Date.now().toString(36).slice(-6);
const browser = () => createClient(url!, key!, { auth: { persistSession: false } });
const canLogIn = async (email: string, password: string) => !(await browser().auth.signInWithPassword({ email, password })).error;

/** Opens the newest link sent to an address, the way its owner would, and returns the signed-in session tokens. */
async function openLink(email: string, count = 1) {
  let messages: { ID: string }[] = [];
  await expect.poll(async () => {
    messages = ((await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as { messages: { ID: string }[] }).messages;
    return messages.length;
  }, { timeout: 10_000 }).toBeGreaterThanOrEqual(count);
  const { HTML } = (await (await fetch(`${mail}/api/v1/message/${messages[0].ID}`)).json()) as { HTML: string };
  const link = /href="([^"]*\/verify[^"]*)"/.exec(HTML)![1].replace(/&amp;/g, "&");
  const to = (await fetch(link, { redirect: "manual" })).headers.get("location")!;
  const parts = new URLSearchParams(new URL(to).hash.slice(1));
  expect(parts.get("access_token"), `the link should work: ${to}`).toBeTruthy();
  return { access_token: parts.get("access_token")!, refresh_token: parts.get("refresh_token")! };
}

describe.skipIf(!url || !key || !mail)("sign-up takeover", () => {
  const stranger = "strangers-password", owner = "owners-password";

  it("drops a stranger's password when the owner confirms the email", async () => {
    const email = `maya${run}@example.test`;
    expect((await browser().auth.signUp({ email, password: stranger })).error).toBeNull();
    expect(await canLogIn(email, stranger)).toBe(false); // not confirmed yet
    await openLink(email);
    expect(await canLogIn(email, stranger)).toBe(false);
  });

  it("lets the owner choose the password after opening the link", async () => {
    const email = `noor${run}@example.test`, sb = browser();
    await browser().auth.signUp({ email, password: stranger });
    await new Promise((r) => setTimeout(r, 1100)); // at most one email a second to the same address
    expect((await sb.auth.signInWithOtp({ email })).error).toBeNull(); // what VYBEE's sign-up form does
    expect((await sb.auth.setSession(await openLink(email, 2))).error).toBeNull();
    expect((await sb.auth.updateUser({ password: owner })).error).toBeNull();
    expect(await canLogIn(email, owner)).toBe(true);
    expect(await canLogIn(email, stranger)).toBe(false);
  });

  it("drops it when the owner uses a password-reset link instead", async () => {
    const email = `zoya${run}@example.test`;
    await browser().auth.signUp({ email, password: stranger });
    await new Promise((r) => setTimeout(r, 1100));
    expect((await browser().auth.resetPasswordForEmail(email)).error).toBeNull();
    await openLink(email, 2);
    expect(await canLogIn(email, stranger)).toBe(false);
  });
});
