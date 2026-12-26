import { ArrowRight, Dna, MessageCircle, Radio } from "lucide-react";
import Link from "next/link";
import { Cover } from "@/components/art";
import { Logo } from "@/components/shell";
import { LinkButton } from "@/components/ui";

const WALL = [265, 320, 20, 200, 285, 44, 160, 340, 230, 275];

export default function Landing() {
  return (
    <div className="overflow-x-clip">
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <div className="flex items-center gap-2"><LinkButton href="/login" variant="ghost">Log in</LinkButton><LinkButton href="/signup" variant="light">Sign up</LinkButton></div>
      </header>

      <section className="relative mx-auto max-w-6xl px-5 pt-10 text-center sm:pt-20">
        <div aria-hidden className="pointer-events-none absolute top-0 left-1/2 h-[34rem] w-[60rem] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,#5b21b655,transparent)]" />
        <h1 className="relative mx-auto max-w-4xl text-[2.7rem] leading-[1.02] font-black sm:text-7xl lg:text-8xl">Music hits differently when it&apos;s shared.</h1>
        <p className="relative mx-auto mt-6 max-w-xl text-lg text-fog">Open a room, line up songs with your friends, talk over the good parts and find the people who hear music the way you do.</p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-3">
          <LinkButton href="/signup" size="lg">Start listening together <ArrowRight className="size-5" /></LinkButton>
          <LinkButton href="/login" size="lg" variant="soft">I have an account</LinkButton>
        </div>
      </section>

      <div aria-hidden className="relative mt-16 -rotate-3 space-y-4 py-4">
        {[0, 1].map((row) => (
          <div key={row} className="flex w-max gap-4" style={{ marginLeft: row ? "-6rem" : "-2rem" }}>
            {WALL.map((h, i) => <Cover key={i} seed={`land-${row}-${i}`} hue={WALL[(i + row * 3) % WALL.length]} className="size-32 animate-float rounded-3xl sm:size-48" />)}
          </div>
        ))}
      </div>

      <section className="mx-auto mt-20 grid max-w-6xl gap-5 px-5 lg:grid-cols-5">
        <div className="rounded-[2.5rem] bg-linear-to-br from-plum to-coal p-8 sm:p-12 lg:col-span-3">
          <Radio className="size-8 text-vio-soft" />
          <h2 className="mt-4 text-3xl font-extrabold sm:text-4xl">A room for every mood</h2>
          <p className="mt-3 max-w-md text-paper/75">One shared queue, live chat and reactions that float up the screen. You play on your own speakers, with your own account.</p>
          <div className="mt-8 space-y-2">
            {[["Priya", "who put this on, I'm obsessed", 318], ["Alex", "guilty. wait for the second half", 265], ["Hana", "headphones on. tea made.", 200]].map(([n, t, h]) => (
              <p key={n} className="w-fit max-w-full rounded-2xl bg-ink/50 px-4 py-2 text-sm"><b style={{ color: `hsl(${h} 90% 80%)` }}>{n}</b> {t}</p>
            ))}
            <p className="pt-1 text-xs text-paper/45">Example chat</p>
          </div>
        </div>
        <div className="flex flex-col gap-5 lg:col-span-2">
          <div className="flex-1 rounded-[2.5rem] bg-coal p-8"><Dna className="size-8 text-vio-soft" /><h2 className="mt-4 text-2xl font-extrabold">Your Music DNA</h2><p className="mt-2 text-fog">See your genres, moods and listening hours, then share the card. Match with people whose taste overlaps yours.</p></div>
          <div className="flex-1 rounded-[2.5rem] bg-paper p-8 text-ink"><MessageCircle className="size-8" /><h2 className="mt-4 text-2xl font-extrabold">Send the song, not a link</h2><p className="mt-2 text-ink/70">Messages, playlists you build together and a feed that&apos;s only about music.</p></div>
        </div>
      </section>

      <footer className="mx-auto mt-24 max-w-6xl px-5 pb-12 text-sm text-fog">
        <p>VYBEE plays music through YouTube&apos;s own player and Audius, or your own Apple Music subscription, and includes a fictional demo catalogue. VYBEE is not affiliated with Google, Audius or Apple.</p>
        <p className="mt-3 flex gap-4"><Link href="/signup" className="hover:text-paper">Create account</Link><Link href="/login" className="hover:text-paper">Log in</Link><Link href="/terms" className="hover:text-paper">Terms</Link><Link href="/privacy" className="hover:text-paper">Privacy</Link></p>
      </footer>
    </div>
  );
}
