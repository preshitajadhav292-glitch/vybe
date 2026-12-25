"use client";
export default function ErrorScreen({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div><h1 className="text-4xl font-extrabold">The needle skipped</h1><p className="mt-3 text-fog">Something broke on this screen. Your data is safe.</p>
        <button onClick={reset} className="mt-6 rounded-full bg-vio px-6 py-3 font-semibold">Try again</button></div>
    </main>
  );
}
