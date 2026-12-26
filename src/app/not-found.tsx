import Link from "next/link";
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div><h1 className="text-5xl font-extrabold">Dead air</h1><p className="mt-3 text-fog">There&apos;s nothing playing at this address.</p>
        <Link href="/home" className="mt-6 inline-block rounded-full bg-vio px-6 py-3 font-semibold">Back to VYBEE</Link></div>
    </main>
  );
}
