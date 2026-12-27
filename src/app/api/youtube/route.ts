import { z } from "zod";
import { caller } from "@/lib/server/guard";
import { search, videos, youtubeKey, YouTubeError } from "@/lib/server/youtube";

const Query = z.string().trim().min(2).max(120);
const Ids = z.array(z.string().regex(/^[A-Za-z0-9_-]{11}$/)).min(1).max(50);

/** GET ?q= searches, GET ?id=a,b looks videos up, and GET alone says whether a key is configured. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams, q = params.get("q"), id = params.get("id");
  if (q === null && id === null) return Response.json({ configured: !!youtubeKey() });
  const who = await caller(req, "youtube", 30);
  if (who instanceof Response) return who;
  try {
    if (id !== null) {
      const ids = Ids.safeParse(id.split(","));
      return ids.success ? Response.json({ songs: await videos(ids.data) }) : Response.json({ error: "That isn't a YouTube video." }, { status: 400 });
    }
    const term = Query.safeParse(q);
    if (!term.success) return Response.json({ error: "Search for at least two characters." }, { status: 400 });
    return Response.json({ songs: await search(term.data, who.id) });
  } catch (e) {
    if (e instanceof YouTubeError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
