import Link from "next/link";
import type { Album, Artist } from "@/lib/types";
import { Cover } from "./art";

export const ArtistCard = ({ artist }: { artist: Artist }) => (
  <Link href={`/artist/${encodeURIComponent(artist.id)}`} className="group min-w-0 text-center">
    <span className="block aspect-square overflow-hidden rounded-full">{artist.artwork_url
      /* eslint-disable-next-line @next/next/no-img-element */
      ? <img src={artist.artwork_url} alt="" loading="lazy" className="size-full object-cover transition group-hover:scale-105" /> : <Cover seed={artist.id} className="size-full transition group-hover:scale-105" />}</span>
    <span className="mt-2 block truncate font-semibold">{artist.name}</span>
  </Link>
);
export const AlbumCard = ({ album }: { album: Album }) => (
  <Link href={`/album/${encodeURIComponent(album.id)}`} className="group min-w-0">
    <span className="block aspect-square overflow-hidden rounded-3xl">{album.artwork_url
      /* eslint-disable-next-line @next/next/no-img-element */
      ? <img src={album.artwork_url} alt="" loading="lazy" className="size-full object-cover transition group-hover:scale-105" /> : <Cover seed={album.id} className="size-full transition group-hover:scale-105" />}</span>
    <span className="mt-2 block truncate font-semibold">{album.title}</span><span className="block truncate text-[13px] text-fog">{album.artist_name}{album.year && ` · ${album.year}`}</span>
  </Link>
);
