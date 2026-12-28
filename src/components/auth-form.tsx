"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { z } from "zod";
import { db } from "@/lib/db";
import { publicEnv } from "@/lib/env";
import { errorText } from "@/lib/utils";
import { Cover } from "./art";
import { useCaptcha } from "./captcha";
import { useSession } from "./providers";
import { Logo } from "./shell";
import { Button, Field, Input, LinkButton } from "./ui";

const email = z.email("Enter a valid email address.");
const password = z.string().min(8, "Use at least 8 characters.");
const profile = { displayName: z.string().trim().min(1, "What should people call you?").max(40), username: z.string().regex(/^[a-z0-9_]{3,20}$/, "3 to 20 letters, numbers or underscores.") };
const demo = !publicEnv.supabase; // known on the server too, so both render the same page
const schemas = {
  login: z.object({ email, password: z.string().min(1, "Enter your password.") }),
  signup: demo ? z.object({ ...profile, email, password }) : z.object({ email }),
  finish: z.object({ ...profile, password }),
  forgot: z.object({ email }),
  reset: z.object({ password }),
};
const COPY = {
  login: { title: "Welcome back", sub: "Your people are probably listening right now.", cta: "Log in" },
  signup: { title: "Join VYBEE", sub: demo ? "Make an account. It takes under a minute." : "We'll email you a link. You choose your password after opening it.", cta: demo ? "Create account" : "Email me a link" },
  finish: { title: "Almost there", sub: "Your email is confirmed. Choose your name and password.", cta: "Create account" },
  forgot: { title: "Forgot password", sub: "We'll email you a link to set a new one.", cta: "Send link" },
  reset: { title: "New password", sub: "Choose something you haven't used here.", cta: "Save password" },
};
const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") && !n.includes("\\") ? n : "/home");

export function AuthForm({ mode }: { mode: keyof typeof COPY }) {
  const router = useRouter(), params = useSearchParams(), { userId } = useSession();
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const captcha = useCaptcha();
  // Someone who already has an account can also ask for a sign-up link. It logs them in, and there's nothing left to finish.
  useEffect(() => {
    if (mode !== "finish" || !userId) return;
    let live = true;
    void db().list("profiles", { eq: { id: userId } }).then(([me]) => { if (live && me?.onboarded_at) router.replace("/home"); }).catch(() => {});
    return () => { live = false; };
  }, [mode, userId, router]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: k === "username" ? e.target.value.toLowerCase().replace(/\s/g, "") : e.target.value }));
  const field = (name: string) => ({ name, value: values[name] ?? "", onChange: set(name), "aria-invalid": !!errors[name] });

  const next = params.get("next"), onboarding = next ? `/onboarding?next=${encodeURIComponent(safeNext(next))}` : "/onboarding";
  const badLink = mode === "login" && params.get("error") === "link", needsSession = mode === "reset" || mode === "finish", naming = mode === "finish" || (mode === "signup" && demo);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErrors({});
    const parsed = schemas[mode].safeParse(values);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
    setBusy(true);
    try {
      const d = db(), v = parsed.data as Record<string, string>;
      if (mode === "login") { await d.auth.signIn(v.email, v.password, await captcha.token()); router.replace(safeNext(params.get("next"))); }
      else if (mode === "signup") {
        if (demo && !(await d.rpc("username_available", { name: v.username }))) return setErrors({ username: "That username is taken." });
        const { needsConfirmation } = await d.auth.signUp({ email: v.email, password: v.password, username: v.username, displayName: v.displayName, next: next ? safeNext(next) : undefined, captcha: await captcha.token() });
        if (needsConfirmation) setSent("Check your email and open the link in this browser to finish creating your account.");
        else router.replace(onboarding);
      } else if (mode === "finish") {
        const [me] = await d.list("profiles", { eq: { id: userId! } });
        if (me?.username !== v.username && !(await d.rpc("username_available", { name: v.username }))) return setErrors({ username: "That username is taken." });
        await d.update("profiles", { id: userId! }, { username: v.username, display_name: v.displayName });
        await d.auth.setPassword(v.password);
        router.replace(onboarding);
      } else if (mode === "forgot") { await d.auth.sendReset(v.email, await captcha.token()); setSent("If that address has an account, a reset link is on its way."); }
      else { await d.auth.setPassword(v.password); setSent("Your password has been changed."); }
    } catch (err) { setErrors({ form: errorText(err) }); if (!needsSession) captcha.renew(); } finally { setBusy(false); }
  }
  const c = COPY[mode], carry = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div aria-hidden className="relative hidden overflow-hidden bg-coal lg:block">
        <div className="absolute -inset-10 grid -rotate-6 grid-cols-3 gap-4 opacity-90">
          {Array.from({ length: 12 }, (_, i) => <Cover key={i} seed={`wall-${i}`} hue={[265, 320, 200, 285, 24, 240][i % 6]} className="aspect-square w-full animate-float rounded-3xl" />)}
        </div>
        <div className="absolute inset-0 bg-linear-to-t from-ink via-ink/40 to-transparent" />
        <p className="display absolute bottom-12 left-12 max-w-md text-4xl leading-tight font-extrabold">Music hits differently when it&apos;s shared.</p>
      </div>
      <div className="flex flex-col justify-center px-6 py-12 sm:px-16">
        <div className="mx-auto w-full max-w-sm">
          <Link href="/"><Logo /></Link>
          <h1 className="mt-10 text-3xl font-extrabold">{c.title}</h1>
          <p className="mt-2 text-fog">{c.sub}</p>
          {demo && <p className="mt-5 rounded-2xl border border-line bg-coal p-3 text-[13px] leading-relaxed text-fog"><b className="text-paper">Demo mode:</b> Supabase isn&apos;t configured, so this account lives only in this browser. Use a made-up password.</p>}
          {badLink && !sent && <p role="alert" className="mt-5 rounded-2xl bg-rose/15 p-3 text-sm text-rose">That email link didn&apos;t work. Links work once, for an hour, and in the browser you asked from. <Link href="/forgot-password" className="underline">Send a new link</Link></p>}
          {sent ? <div className="mt-8 space-y-4"><p role="status" className="rounded-2xl bg-slab p-4">{sent}</p><LinkButton href={mode === "reset" ? "/home" : "/login"}>{mode === "reset" ? "Open VYBEE" : "Back to log in"}</LinkButton></div>
            : needsSession && !userId ? <div className="mt-8 space-y-4"><p className="text-fog">Open this page from the link in your email, or log in first.</p><LinkButton href="/login">Log in</LinkButton></div>
            : (
              <form onSubmit={submit} noValidate className="mt-8 space-y-4">
                {naming && <><Field label="Name" error={errors.displayName}><Input {...field("displayName")} autoComplete="name" /></Field>
                  <Field label="Username" error={errors.username} hint="How friends find you."><Input {...field("username")} autoComplete="username" autoCapitalize="none" /></Field></>}
                {!needsSession && <Field label="Email" error={errors.email}><Input {...field("email")} type="email" autoComplete="email" /></Field>}
                {mode !== "forgot" && (mode !== "signup" || demo) && <Field label="Password" error={errors.password}><Input {...field("password")} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} /></Field>}
                {!needsSession && captcha.box}
                {errors.form && <p role="alert" className="rounded-2xl bg-rose/15 p-3 text-sm text-rose">{errors.form}</p>}
                <Button type="submit" size="lg" className="w-full" loading={busy}>{c.cta}</Button>
                {mode === "signup" && <p className="text-center text-xs text-fog">By creating an account you agree to the <Link href="/terms" target="_blank" className="underline">Terms</Link>, including YouTube&apos;s Terms of Service, and the <Link href="/privacy" target="_blank" className="underline">Privacy policy</Link>.</p>}
              </form>
            )}
          <div className="mt-6 flex justify-between gap-4 text-sm text-fog">
            {mode === "login" && <><Link href={`/signup${carry}`} className="hover:text-paper">New here? Create an account</Link><Link href="/forgot-password" className="hover:text-paper">Forgot password?</Link></>}
            {mode === "signup" && <Link href={`/login${carry}`} className="hover:text-paper">Already have an account? Log in</Link>}
            {mode === "forgot" && <Link href="/login" className="hover:text-paper">Back to log in</Link>}
          </div>
        </div>
      </div>
    </main>
  );
}
