# VYBEE

**Music hits differently when it's shared.** A social music discovery and shared listening web app: live rooms, chat, a shared queue, collaborative playlists, direct messages, a music-only feed, Music DNA and taste matching.

## Quick start (no accounts or keys needed)

Requires Node 22+.

```bash
npm install
npm run dev          # http://localhost:3000
```

With no environment variables VYBEE runs in **demo mode**, clearly labelled in the app:

- Data lives in your browser (`localStorage`). Sample people, rooms and posts are included.
- Audius songs are real and need no key. YouTube needs a free key (below). A fictional catalogue of 72 songs, generated in the browser, works offline.
- Open a second tab and sign up as someone else to see rooms, chat and messages update live.
- Demo mode is for trying the product. It is not secure storage and it can't send email.

## Real backend (Supabase)

### Local

Needs Docker.

```bash
npx supabase start    # applies supabase/migrations and supabase/seed.sql
npx supabase status   # prints the URL and keys
cp .env.example .env.local   # fill in the three Supabase values
npm run dev
```

Sign-up and password reset emails from the local stack appear at http://127.0.0.1:54324.

### Hosted

1. Create a project at supabase.com.
2. `npx supabase login`, then `npx supabase link --project-ref <ref>`.
3. `npx supabase db push --remote --include-seed` creates the tables and adds the demo songs. Without `--remote` the command uses the database on your own machine.
4. **Authentication → URL configuration:** set the Site URL to your domain and add `https://your-domain/**` to the redirect URLs, or confirmation and reset links will not return to the app. Under **Sign In / Providers → Email**, set the minimum password length to 8.
5. **Realtime → Settings:** turn off "Allow public access". VYBEE uses private channels only.
6. Set the environment variables below.

## Environment variables

See [.env.example](.env.example).

| Variable | Where it's used | Needed for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | browser and server | real accounts and data |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | browser and server | CAPTCHA |
| `YOUTUBE_API_KEY` | server only | searching and playing YouTube |
| `NEXT_PUBLIC_AUDIUS_API_KEY` | browser and server | optional Audius key |
| `NEXT_PUBLIC_CONTACT_EMAIL` | browser and server | contact shown on Terms and Privacy |
| `SUPABASE_SECRET_KEY` | server only | saving YouTube, Audius and Apple Music song details |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | server only | Apple Music |
| `APPLE_TOKEN_ORIGINS` | server only | limiting which sites can use the developer token |
| `ANTHROPIC_API_KEY`, `VYBE_AI_MODEL` | server only | "Ask for a mood" and AI-written Music DNA |

`NEXT_PUBLIC_*` values are built into the browser bundle, so rebuild after changing them.

## Free music: Audius and YouTube

**Audius** (full songs, mostly by independent artists) works with no setup. A free key from [api.audius.co/plans](https://api.audius.co/plans) is optional.

**YouTube** (well-known songs) needs a free API key. No card or billing account is required:

1. Create a project in the [Google Cloud Console](https://console.cloud.google.com/projectcreate).
2. Enable [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
3. Under [Credentials](https://console.cloud.google.com/apis/credentials), create an API key. Restrict it to YouTube Data API v3. Don't restrict it by website: only the server uses it.
4. Put `YOUTUBE_API_KEY=your-key` in `.env.local` (copy `.env.example`) and restart. On Vercel, add it as an environment variable.

The free quota is [about 100 searches a day for the whole app](https://developers.google.com/youtube/v3/determine_quota_cost), so VYBEE searches YouTube only when someone presses Enter or the button, shares each answer with everyone for a week (in demo mode, for a few hours in the server's memory), asks YouTube once when several people search the same thing, and limits each person. Pasting a video link doesn't use a search.

YouTube's [developer policies](https://developers.google.com/youtube/terms/developer-policies) shape how it works here. Keep these when you change the app:

- The video plays in YouTube's own player, on screen, at least 200×200, with nothing on top (`src/components/youtube-dock.tsx`).
- It pauses while the tab is hidden. There is no background playback.
- YouTube results are listed on their own and labelled. Nothing else is mixed in.
- Stored titles and thumbnails are fetched again after 30 days.
- "Made for Kids" videos are left out, because VYBEE records what people play.
- The Terms and Privacy pages carry the required YouTube and Google links.

Before a public launch, add YouTube's official logo from its [branding guidelines](https://developers.google.com/youtube/terms/branding-guidelines) (VYBEE uses a text label), and set `NEXT_PUBLIC_CONTACT_EMAIL`.

## Apple Music setup

1. Join the Apple Developer Program.
2. Under **Certificates, Identifiers & Profiles**, register a Media ID, then create a key with **MusicKit** enabled. Download the `.p8` file (Apple lets you download it once).
3. Set `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (the file's contents, with `\n` for line breaks). Set `APPLE_TOKEN_ORIGINS` to your domain.
4. Restart, then **Settings → Connect Apple Music**. Full-song playback needs an Apple Music subscription.

**Not yet verified:** the Apple integration is written against MusicKit JS v3 but has never run against Apple's servers, because no developer key was available. Token signing is checked; sign-in, search, library, recommendations, playback and playlist export are not. Test them first once you have a key.

## Shared listening

For Apple Music, read the current [Apple Developer Program License Agreement](https://developer.apple.com/support/terms/) (MusicKit section) before launching. The design assumes a careful reading:

- MusicKit JS is loaded from Apple's CDN. VYBEE never downloads, proxies, stores or relays audio.
- Each listener plays on their own subscription and presses play themselves.
- **YouTube, Audius and demo songs follow the room clock**, each listener from their own player. I found nothing in YouTube's developer policies or Audius's API documentation that forbids this, but neither grants it in so many words. To make those sources wait for each person's tap too, change `canSync` in `src/lib/player.ts`.
- **Apple songs are not time-synchronised between people.** The agreement says MusicKit content can't be synchronised with other content and Apple has not said that aligning separate listeners is allowed (a [developer asked](https://developer.apple.com/forums/thread/838157) and had no reply when this was built). Rooms share what's on and the queue. Ask Apple in writing before changing `canSync` in `src/lib/player.ts`.
- Share cards use VYBEE's own generated art, not Apple artwork.
- The agreement also restricts charging for, or indirectly monetising, access to Apple Music (including through ads or data collection). Get advice before adding any revenue model.
- The Music User Token stays in the browser with MusicKit and is never sent to VYBEE's database.

## Architecture

```
UI (Next.js App Router, React, Tailwind, Radix, Framer Motion)
  └─ domain hooks (src/lib/data.ts, src/lib/intel)
       ├─ Db interface (src/lib/db)         → Supabase  |  in-browser demo
       └─ Catalog/Engine (src/lib/music)    → YouTube player  |  Audius  |  MusicKit  |  demo synth
Next.js route handlers: YouTube search, Apple developer token, song caching, AI guide, auth callback
Supabase: Postgres + Row Level Security, Auth, Realtime, Storage
```

Decisions worth knowing:

- **The browser talks to Supabase directly; the database enforces the rules.** Every table has row level security, and anything with multi-step rules (rooms, queue, moderation, conversations) is a Postgres function. There is no separate API layer to keep in step with the policies.
- **Realtime is broadcast from database triggers** on private channels (`room:…`, `dm:…`, `user:…`). Clients treat an event as "refetch this", so a forged event can't inject data, and reconnecting simply refetches.
- **Two drivers behind one interface** keep the demo honest and the UI independent of the backend. The demo driver repeats the main rules in TypeScript, so change both together.
- **Friends are mutual follows** (a view), not a second relationship table.
- **Recommendations and matching are transparent rules** in `src/lib/intel`. Each recommendation category is a function that a model can later replace. Moods are estimated from genres; no audio or lyrics are analysed.
- **Plain React components on Radix** instead of the shadcn CLI: same primitives, one small file (`src/components/ui.tsx`).

## Testing

```bash
npm run typecheck && npm run lint
npm test               # demo backend and recommendation logic
npm run test:db        # also row level security and realtime, needs `supabase start`
npm run verify         # builds both modes and runs a two-person browser journey (needs supabase start)
```

GitHub runs all of these on every pull request (`.github/workflows/tests.yml`), against a throwaway Supabase and stand-ins for YouTube and Audius, so it needs no keys.

`verify` uses Playwright's Chromium (`npx playwright install chromium`), or set `CHROME_PATH`.

## Deployment

Any Node host that runs Next.js works; Vercel is the simplest. Import the repository, add the environment variables, deploy, then add the domain to Supabase's redirect URLs and `APPLE_TOKEN_ORIGINS`. Without Supabase variables the deployment is a demo site.

Before a public launch:

- **Rate limits:** database writes are limited by triggers. The limiter for `/api/*` is in memory per instance, so use a shared store (for example Upstash) if you run several.
- **Moderation:** moderators read reports at `/reports`, linked from their Settings. Add one from the Supabase SQL editor: `insert into private.moderators select id from public.profiles where username = 'your_username';`. They can take down a message, post, comment or room. Closing a person's account is done in the Supabase dashboard.
- **YouTube details:** a daily database timer (`pg_cron`) blanks any older than 30 days. Without that extension, call `public.tidy_youtube()` once a day another way.
- **Data export** is not built, and you will likely be legally required to offer it. People can delete their own account in Settings.
- Keep email confirmation on in Supabase Auth (it is by default) and turn on CAPTCHA: make a free [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) widget for your domain, set `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, deploy, and only then switch it on in Supabase with the widget's secret key. In the other order nobody can log in until the deploy finishes. People choose their password after opening the emailed link, and the database drops any password set before that.

## Not built yet

Weekly and monthly reports, global trends, communities, quizzes, challenges, games, leaderboards, anonymous recommendations, voice chat, scheduled listening parties and push notifications. Streaks, badges and the AI guide have first versions.
