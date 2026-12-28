import { Contact, LegalPage } from "@/components/legal";
import { publicEnv } from "@/lib/env";

export const metadata = { title: "Privacy" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy">
      <p>This says what VYBEE collects, what it does with it, and what you can control.</p>
      <h2>What VYBEE keeps</h2>
      <ul>
        <li>Your account: email, name, username, and anything you add to your profile.</li>
        <li>Your activity: songs you play, save and rate, playlists, posts, comments, messages and rooms.</li>
        <li>Details of songs, such as title, artist and artwork address. Details from YouTube are fetched again or blanked after 30 days.</li>
      </ul>
      <p>It&apos;s used to run the features you see, including Music DNA, recommendations and matching. VYBEE doesn&apos;t sell it and shows no ads of its own. Other people see it according to your privacy settings.</p>
      <h2>Other services</h2>
      <ul>
        <li>VYBEE uses <b>YouTube API Services</b>. Google handles information when you search or play YouTube videos, including through cookies and similar technology, as described in the <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>. VYBEE never asks for access to your Google or YouTube account; you can review access you&apos;ve given any app on <a href="https://security.google.com/settings/security/permissions" target="_blank" rel="noopener">Google&apos;s permissions page</a>.</li>
        <li>Audius receives your searches and streaming requests when you use Audius music.</li>
        <li>If you connect Apple Music, Apple handles the sign-in and playback. Your Apple Music token stays in your browser.</li>
        <li>Accounts and data are stored with Supabase when this copy of VYBEE is connected to it. In demo mode everything stays in your browser.</li>
        {publicEnv.captcha && <li>Cloudflare Turnstile checks that you&apos;re a person when you sign up, log in, reset your password or delete your account. It receives technical details of your browser, as described in the <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener">Cloudflare Privacy Policy</a>.</li>}
        <li>If the AI guide is switched on, your question and a summary of your taste are sent to Anthropic. YouTube data is not.</li>
      </ul>
      <h2>Your choices</h2>
      <p>In Settings you can change who sees your music, stop recording what you play, and leave matching. You can also delete your account there, which removes it and everything you made at once. To get a copy of your data, contact <Contact />.</p>
    </LegalPage>
  );
}
