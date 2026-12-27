"use client";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, WifiOff } from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import { Button } from "./ui";

/** Marks a query whose own screen already shows its error and a way to retry. */
export const OWN_RETRY = { ownRetry: true };

/** Appears on any screen when something on it couldn't load, with one button that tries all of it again. */
export function LoadTrouble() {
  const qc = useQueryClient();
  const missing = useCallback(() => qc.getQueryCache().findAll({ type: "active", predicate: (q) => q.state.status === "error" && q.state.data === undefined && !q.meta?.ownRetry }), [qc]);
  const watch = useCallback((changed: () => void) => {
    const later = () => queueMicrotask(changed); // the cache can change while something else is rendering
    const stops = [qc.getQueryCache().subscribe(later), onlineManager.subscribe(later)]; return () => stops.forEach((stop) => stop());
  }, [qc]);
  const state = useSyncExternalStore(watch, () => {
    if (!onlineManager.isOnline()) return "offline";
    const failed = missing(); return !failed.length ? "fine" : failed.some((q) => q.state.fetchStatus === "fetching") ? "retrying" : "failed";
  }, () => "fine");
  if (state === "fine") return null;
  return (
    <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-rose/15 px-4 py-3 text-sm">
      {state === "offline" ? <span className="flex items-center gap-2"><WifiOff className="size-4 shrink-0" />You&apos;re offline. This page catches up when you&apos;re back.</span> : <>
        <span>Some of this page couldn&apos;t load. Check your connection.</span>
        <Button size="sm" variant="soft" loading={state === "retrying"} onClick={() => missing().forEach((q) => void q.fetch())}><RefreshCw className="size-3.5" />Try again</Button>
      </>}
    </div>
  );
}
