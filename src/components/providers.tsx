"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { Tooltip } from "radix-ui";
import { createContext, useContext, useEffect, useState } from "react";
import { Toaster } from "sonner";
import { db } from "@/lib/db";
import type { Preferences, Profile, ProfileDetails } from "@/lib/types";

type Session = { ready: boolean; userId: string | null };
const SessionContext = createContext<Session>({ ready: false, userId: null });
export const useSession = () => useContext(SessionContext);
export type Me = Profile & { details: ProfileDetails; prefs: Preferences };
export const MeContext = createContext<Me | null>(null);
/** The signed-in person. Only valid inside the app shell, which renders nothing until it has loaded. */
export const useMe = () => { const me = useContext(MeContext); if (!me) throw new Error("useMe outside the app shell"); return me; };

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: 3, retryDelay: (n) => 500 * 2 ** n } } }));
  const [session, setSession] = useState<Session>({ ready: false, userId: null });
  useEffect(() => {
    let last: string | null | undefined;
    const apply = (userId: string | null) => {
      if (last !== undefined && last !== userId) client.clear(); // never show one account's cache to another
      last = userId; setSession({ ready: true, userId });
    };
    void db().auth.userId().then(apply);
    return db().auth.onChange((id) => setTimeout(() => apply(id), 0));
  }, [client]);
  return (
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={session}>
        <MotionConfig reducedMotion="user">
          <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>
        </MotionConfig>
      </SessionContext.Provider>
      <Toaster theme="dark" position="top-center" toastOptions={{ style: { background: "#221e30", border: "1px solid #2c2740", color: "#f5f2ff" } }} />
    </QueryClientProvider>
  );
}
