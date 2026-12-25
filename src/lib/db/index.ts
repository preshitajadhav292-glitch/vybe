"use client";
import { createDemoDb } from "./demo";
import { createSupabaseDb } from "./supabase";
import { publicEnv } from "@/lib/env";
import type { Db } from "./types";

let instance: Db | null = null;
/** Browser-only. Picks Supabase when it is configured and the labelled demo backend otherwise. */
export function db(): Db {
  if (typeof window === "undefined") throw new Error("db() is only available in the browser");
  return (instance ??= publicEnv.supabase ? createSupabaseDb(publicEnv.supabase.url, publicEnv.supabase.key) : createDemoDb());
}
