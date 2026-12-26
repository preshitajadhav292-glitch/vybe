import Link from "next/link";
import { Contact, LegalPage } from "@/components/legal";

export const metadata = { title: "Terms" };

export default function Terms() {
  return (
    <LegalPage title="Terms of use">
      <p>VYBEE is a place to find music and listen to it with other people. By using it you agree to these terms.</p>
      <h2>Music from other services</h2>
      <ul>
        <li>VYBEE shows and plays videos using YouTube API Services. By using VYBEE you agree to be bound by the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a>.</li>
        <li>Audius tracks stream from Audius and belong to their artists.</li>
        <li>Apple Music, if you connect it, plays on your own subscription under Apple&apos;s terms.</li>
      </ul>
      <p>VYBEE doesn&apos;t host, copy or download any of that music.</p>
      <h2>Your part</h2>
      <ul>
        <li>Only post what you have the right to share.</li>
        <li>Don&apos;t harass, spam or impersonate anyone. Hosts and moderators can mute or remove people from rooms.</li>
        <li>Don&apos;t try to get around the limits or protections of VYBEE or of the services it uses.</li>
      </ul>
      <p>VYBEE is provided as it is, without warranty. Questions go to <Contact />. See also the <Link href="/privacy">privacy policy</Link>.</p>
    </LegalPage>
  );
}
