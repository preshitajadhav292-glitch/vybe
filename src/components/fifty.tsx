"use client";
import { useState } from "react";
import { Button } from "./ui";

/** Shows a long list 50 at a time. `more` is the button to put under it. */
export function useFifty<T>(list: T[]) {
  const [limit, setLimit] = useState(50);
  return { shown: list.slice(0, limit), more: list.length > limit && <Button variant="soft" className="mt-3 w-full" onClick={() => setLimit(limit + 50)}>Show 50 more</Button> };
}
