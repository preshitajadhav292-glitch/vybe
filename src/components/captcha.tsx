"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { publicEnv } from "@/lib/env";

type Turnstile = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: Turnstile } }

let loading: Promise<Turnstile> | null = null;
function load() {
  return loading ??= new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    const failed = () => { loading = null; s.remove(); reject(new Error("The check didn't load.")); };
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : failed());
    s.onerror = failed;
    document.head.append(s);
  });
}

type Answer = { token: string } | "failed" | null;
const FAILED = "The check that you're a person didn't load. Turn off any ad blocker for this page, then reload it.";

/**
 * Cloudflare's "are you a person?" check. Supabase accepts each answer once, so call `renew` after every attempt.
 * Without NEXT_PUBLIC_TURNSTILE_SITE_KEY there is no check: `box` is null and `token()` gives undefined.
 */
export function useCaptcha() {
  const key = publicEnv.captcha, answer = useRef<Answer>(null);
  const [round, setRound] = useState(0);
  const onAnswer = useCallback((a: Answer) => { answer.current = a; }, []);
  return {
    box: key ? <Box key={round} siteKey={key} onAnswer={onAnswer} /> : null,
    /** Usually ready before anyone finishes typing. If not, this waits for it. */
    async token() {
      if (!key) return undefined;
      for (let i = 0; i < 200 && !answer.current; i++) await new Promise((r) => setTimeout(r, 100));
      if (answer.current === "failed") throw new Error(FAILED);
      if (!answer.current) throw new Error("Finish the check above the button, then try again.");
      return answer.current.token;
    },
    /** Leaves a check that is still running alone. */
    renew() { if (answer.current && answer.current !== "failed") { answer.current = null; setRound((n) => n + 1); } },
  };
}

function Box({ siteKey, onAnswer }: { siteKey: string; onAnswer: (a: Answer) => void }) {
  const el = useRef<HTMLDivElement>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true, remove = () => {};
    const set = (a: Answer) => { if (live) { onAnswer(a); setFailed(a === "failed"); } };
    set(null);
    load().then((t) => {
      if (!live || !el.current) return;
      const id = t.render(el.current, {
        sitekey: siteKey, theme: "dark", size: "flexible",
        callback: (token: string) => set({ token }),
        "expired-callback": () => set(null), // Cloudflare fetches a new one by itself
        "error-callback": () => set("failed"),
      });
      remove = () => t.remove(id);
    }).catch(() => set("failed"));
    return () => { set(null); live = false; remove(); };
  }, [siteKey, onAnswer]);
  return (
    <div>
      <div ref={el} data-testid="captcha" className="min-h-[65px]" />
      {failed && <p role="alert" className="mt-2 text-sm text-rose">{FAILED}</p>}
    </div>
  );
}
