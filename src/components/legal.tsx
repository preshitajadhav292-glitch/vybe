import Link from "next/link";
import { Logo } from "./shell";

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 text-[15px] leading-relaxed [&_a]:text-vio-soft [&_a]:underline [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-bold [&_li]:mt-1 [&_p]:mt-3 [&_p]:text-paper/80 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:text-paper/80">
      <Link href="/" className="!no-underline"><Logo /></Link>
      <h1 className="mt-10 text-3xl font-extrabold">{title}</h1>
      {children}
    </main>
  );
}
/** Set NEXT_PUBLIC_CONTACT_EMAIL before inviting people, so they have a way to reach you. */
export function Contact() {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  return email ? <a href={`mailto:${email}`}>{email}</a> : <>the person who runs this copy of VYBEE</>;
}
