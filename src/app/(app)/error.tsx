"use client";
import { Button, Empty } from "@/components/ui";

/** One page broke. The menu and the player around it keep working. */
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return <Empty title="The needle skipped" action={<Button onClick={reset}>Try again</Button>}>Something broke on this page. Your data is safe, and your music keeps playing.</Empty>;
}
