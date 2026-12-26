"use client";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { AuthGate, Logo } from "@/components/shell";
import { Button, Empty, LinkButton, Skeleton } from "@/components/ui";
import { db } from "@/lib/db";
import { errorText, plural } from "@/lib/utils";

function Join() {
  const code = decodeURIComponent(useParams<{ code: string }>().code), router = useRouter();
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ["invite", code], queryFn: () => db().rpc("room_by_invite", { p_code: code }), retry: false });
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-sm text-center">
        <Logo />
        {isLoading ? <Skeleton className="mt-8 h-64" /> : !data ? <Empty title={error ? "Couldn't open that invite" : "That invite doesn't work"} action={<span className="flex justify-center gap-2">{error && <Button onClick={() => refetch()}>Try again</Button>}<LinkButton href="/rooms">Browse rooms</LinkButton></span>}>{error ? errorText(error) : "The room may have ended, or the link was cancelled, has expired or is mistyped."}</Empty> : (
          <div className="mt-8 rounded-[2rem] p-8" style={{ background: `linear-gradient(160deg, hsl(${data.hue} 55% 30%), #100e17)` }}>
            <p className="text-sm text-paper/70">{data.host} invited you to</p><h1 className="mt-1 text-3xl font-extrabold break-words">{data.title}</h1>
            <p className="mt-2 text-sm text-paper/70">{data.description}</p><p className="mt-2 text-sm">{plural(data.member_count, "listener")}</p>
            <Button variant="light" size="lg" className="mt-6 w-full" onClick={() => router.push(`/rooms/${data.id}?code=${encodeURIComponent(code)}`)}>Join the room</Button>
          </div>
        )}
      </div>
    </main>
  );
}
export default function Page() { return <AuthGate bare><Join /></AuthGate>; }
