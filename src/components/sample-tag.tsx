"use client";
import { db } from "@/lib/db";
import { SAMPLE_IDS } from "@/lib/db/demo-seed";

/** Marks the made-up people that demo mode comes with, wherever they could be taken for real ones. */
export function SampleTag({ id }: { id?: string }) {
  if (!id || !SAMPLE_IDS.has(id) || db().mode !== "demo") return null;
  return <span title="A made-up person, so you can try VYBEE on your own" className="inline-block shrink-0 rounded-md bg-raise px-1.5 py-px align-middle text-[10px] leading-4 font-bold text-fog">Sample</span>;
}
