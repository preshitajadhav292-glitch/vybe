"use client";
import { Copy, Download, Share2 } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { drawCard, FORMATS, type Format, type Share } from "@/lib/share";
import { errorText } from "@/lib/utils";
import { Button, Chip, Modal } from "./ui";

const link = "flex h-10 items-center justify-center rounded-full bg-raise text-sm font-semibold hover:bg-line";

export function ShareDialog({ share, onClose }: { share: Share; onClose: () => void }) {
  const [format, setFormat] = useState<Format>("story");
  const [file, setFile] = useState<File | null>(null);
  // Redraws when the dialog's canvas mounts or the format changes.
  const attach = useCallback((c: HTMLCanvasElement | null) => {
    if (!c) return;
    void document.fonts.ready.then(() => {
      drawCard(c, share, format);
      c.toBlob((b) => b && setFile(new File([b], `vybee-${share.kind}.png`, { type: "image/png" })), "image/png");
    });
  }, [share, format]);

  const { text, url } = shareText(share);
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast.success("Link copied"); } catch { toast.error("Couldn't copy. The link is " + url); } };
  const download = () => { if (!file) return; const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const native = async () => {
    const data: ShareData = file && navigator.canShare?.({ files: [file] }) ? { files: [file], text: `${text} ${url}` } : { title: "VYBEE", text, url };
    try { await navigator.share(data); } catch (e) { if ((e as Error).name !== "AbortError") toast.error(errorText(e)); }
  };
  const e = encodeURIComponent;
  return (
    <Modal open onClose={onClose} title="Share" wide>
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid place-items-center rounded-3xl bg-ink p-3">
          <canvas ref={attach} aria-label="Preview of your share card" className="max-h-[46dvh] w-auto max-w-full rounded-2xl" />
        </div>
        <div className="space-y-4">
          <div className="flex gap-2">{(Object.keys(FORMATS) as Format[]).map((f) => <Chip key={f} selected={f === format} onClick={() => setFormat(f)}>{FORMATS[f].label}</Chip>)}</div>
          {typeof navigator !== "undefined" && "share" in navigator && <Button className="w-full" onClick={native}><Share2 className="size-4" />Share with your apps</Button>}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="soft" onClick={download} disabled={!file}><Download className="size-4" />Image</Button>
            <Button variant="soft" onClick={copy}><Copy className="size-4" />Copy link</Button>
            <a className={link} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${e(`${text} ${url}`)}`}>WhatsApp</a>
            <a className={link} target="_blank" rel="noreferrer" href={`https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}`}>X</a>
            <a className={link} target="_blank" rel="noreferrer" href={`https://www.facebook.com/sharer/sharer.php?u=${e(url)}`}>Facebook</a>
          </div>
          <p className="text-[13px] leading-relaxed text-fog">Instagram doesn&apos;t let websites post for you. For a Story or a DM, save the image, then add it in Instagram. On most phones “Share with your apps” can hand it over directly.</p>
        </div>
      </div>
    </Modal>
  );
}
function shareText(s: Share): { text: string; url: string } {
  const origin = typeof location === "undefined" ? "" : location.origin;
  if (s.kind === "song") return { text: `Listening to ${s.song.title} by ${s.song.artist_name} on VYBEE.`, url: s.song.url ?? `${origin}/discover?q=${encodeURIComponent(s.song.title)}` };
  if (s.kind === "room") return { text: `Come listen with me in “${s.title}” on VYBEE.`, url: `${origin}/join/${s.code}` };
  if (s.kind === "dna") return { text: `My Music DNA: ${s.headline}.`, url: `${origin}/u/${s.username}` };
  if (s.kind === "playlist") return { text: `“${s.title}”, a playlist on VYBEE.`, url: `${origin}/playlist/${s.id}` };
  return { text: `${s.value} ${s.label} on VYBEE.`, url: origin };
}
