"use client";
// The design system: every button, field, dialog, menu and empty state comes from here.
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, X } from "lucide-react";
import Link from "next/link";
import { Dialog, DropdownMenu, Switch as RSwitch, Tooltip } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const button = cva("inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold transition active:scale-[0.97] disabled:opacity-45 disabled:active:scale-100", {
  variants: {
    variant: { primary: "bg-vio text-white hover:bg-[#7a45ec] shadow-[0_8px_30px_-10px_#8452f3]", light: "bg-paper text-ink hover:bg-white", soft: "bg-raise text-paper hover:bg-line", ghost: "text-fog hover:bg-raise hover:text-paper", danger: "bg-rose/15 text-rose hover:bg-rose/25" },
    size: { sm: "h-8 px-3 text-[13px]", md: "h-10 px-5 text-sm", lg: "h-12 px-7 text-base" },
  },
  defaultVariants: { variant: "primary", size: "md" },
});
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & { loading?: boolean };
export function Button({ className, variant, size, loading, children, disabled, type = "button", ...p }: ButtonProps) {
  return <button type={type} className={cn(button({ variant, size }), className)} disabled={disabled || loading} {...p}>{loading && <Loader2 className="size-4 animate-spin" aria-hidden />}{children}</button>;
}
export function LinkButton({ className, variant, size, ...p }: React.ComponentProps<typeof Link> & VariantProps<typeof button>) {
  return <Link className={cn(button({ variant, size }), className)} {...p} />;
}
export function IconButton({ label, className, active, children, type = "button", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button type={type} aria-label={label} aria-pressed={active} className={cn("grid size-9 shrink-0 place-items-center rounded-full transition hover:bg-raise active:scale-90 disabled:opacity-35 [&_svg]:size-[18px]", active ? "text-vio-soft" : "text-fog hover:text-paper", className)} {...p}>{children}</button>
      </Tooltip.Trigger>
      <Tooltip.Portal><Tooltip.Content sideOffset={6} className="z-[80] rounded-lg bg-paper px-2 py-1 text-xs font-semibold text-ink">{label}</Tooltip.Content></Tooltip.Portal>
    </Tooltip.Root>
  );
}

const field = "w-full rounded-2xl border border-line bg-slab px-4 text-[15px] text-paper placeholder:text-fog/60 transition focus:border-vio focus:outline-none";
export const Input = ({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) => <input className={cn(field, "h-11", className)} {...p} />;
export const Textarea = ({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cn(field, "py-3 resize-none", className)} {...p} />;
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>{children}
      {error ? <span role="alert" className="mt-1.5 block text-[13px] text-rose">{error}</span> : hint && <span className="mt-1.5 block text-[13px] text-fog">{hint}</span>}
    </label>
  );
}
export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center justify-between gap-4 py-2">
      <span><span className="block text-sm font-semibold">{label}</span>{hint && <span className="block text-[13px] text-fog">{hint}</span>}</span>
      <RSwitch.Root checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} className="relative h-6 w-11 shrink-0 rounded-full bg-line transition data-[state=checked]:bg-vio">
        <RSwitch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white transition data-[state=checked]:translate-x-[22px]" />
      </RSwitch.Root>
    </label>
  );
}
export function Chip({ selected, className, type = "button", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return <button type={type} aria-pressed={selected} className={cn("h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition active:scale-95", selected ? "border-transparent bg-paper text-ink" : "border-line text-fog hover:border-fog/50 hover:text-paper", className)} {...p} />;
}

export function Modal({ open, onClose, title, description, children, wide }: { open: boolean; onClose: () => void; title: string; description?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount><motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" /></Dialog.Overlay>
            <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center pb-[var(--dock-h,0px)] sm:items-center sm:px-4 sm:pt-4 sm:pb-[calc(var(--dock-h,0px)+1rem)]">
              <Dialog.Content asChild forceMount {...(description ? {} : { "aria-describedby": undefined })}>
                <motion.div data-modal="" initial={{ opacity: 0, y: 30, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30 }} transition={{ type: "spring", damping: 28, stiffness: 340 }}
                  className={cn("pointer-events-auto max-h-[calc(92dvh-var(--dock-h,0px))] w-full overflow-y-auto rounded-t-3xl border border-line bg-coal p-5 shadow-2xl sm:rounded-3xl sm:p-6", wide ? "sm:max-w-3xl" : "sm:max-w-md")}>
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div><Dialog.Title className="display text-xl font-bold">{title}</Dialog.Title>{description && <Dialog.Description className="mt-1 text-sm text-fog">{description}</Dialog.Description>}</div>
                    <Dialog.Close asChild><button aria-label="Close" className="grid size-8 place-items-center rounded-full bg-raise text-fog hover:text-paper"><X className="size-4" /></button></Dialog.Close>
                  </div>
                  {children}
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
export type MenuItem = { label: string; icon?: React.ReactNode; onSelect: () => void; danger?: boolean } | null | false;
/** How far the video player reaches up from the bottom of the screen, so menus don't open on top of it. */
function videoSpace() {
  if (typeof document === "undefined") return 0;
  const read = (name: string) => parseInt(document.documentElement.style.getPropertyValue(name)) || 0;
  const video = read("--dock-h");
  return video && video + read("--bar-h");
}
export function Menu({ trigger, items }: { trigger: React.ReactNode; items: MenuItem[] }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={{ top: 8, bottom: videoSpace() + 8 }} className="z-[70] max-h-80 min-w-48 overflow-y-auto rounded-2xl border border-line bg-raise p-1.5 shadow-2xl">
          {items.filter((i) => !!i).map((i) => (
            <DropdownMenu.Item key={i.label} onSelect={i.onSelect} className={cn("flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm outline-none data-[highlighted]:bg-line [&_svg]:size-4", i.danger && "text-rose")}>{i.icon}{i.label}</DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
export function Empty({ icon, title, children, action }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-12 text-center">
      {icon && <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-raise text-vio-soft [&_svg]:size-6">{icon}</div>}
      <h3 className="text-lg font-bold">{title}</h3>
      {children && <p className="mt-1.5 max-w-sm text-sm text-fog">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("skeleton", className)} />;
export const Loading = ({ rows = 4, className }: { rows?: number; className?: string }) => (
  <div role="status" aria-label="Loading" className={cn("space-y-3", className)}>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
);
export function Section({ title, hint, action, children, className }: { title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("mt-12", className)}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div><h2 className="text-xl font-bold sm:text-2xl">{title}</h2>{hint && <p className="mt-1 text-sm text-fog">{hint}</p>}</div>{action}
      </div>
      {children}
    </section>
  );
}
export const Badge = ({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) => (
  <span title={title} className={cn("inline-flex items-center gap-1 rounded-full bg-raise px-2.5 py-0.5 text-xs font-semibold text-fog", className)}>{children}</span>
);
export const SoonBadge = () => <Badge>Coming soon</Badge>;
