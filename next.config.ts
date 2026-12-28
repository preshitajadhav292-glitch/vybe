import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development", supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

/**
 * What a page may load and talk to. If you add an outside service, add it here too, or the browser blocks it.
 * Inline scripts stay allowed because Next.js starts its prerendered pages with them.
 */
const csp = Object.entries({
  "default-src": "'self'",
  "script-src": `'self' 'unsafe-inline' https://www.youtube.com https://js-cdn.music.apple.com https://challenges.cloudflare.com${dev ? " 'unsafe-eval'" : ""}`,
  "style-src": "'self' 'unsafe-inline'",
  "font-src": "'self' data:",
  "img-src": `'self' data: blob: https: ${supabase}`, // cover art comes from many Audius and Apple addresses
  "media-src": "'self' blob: https:", // so do Audius streams
  "connect-src": `'self' https://api.audius.co https://*.apple.com ${supabase} ${supabase.replace(/^http/, "ws")}${dev ? " ws:" : ""}`,
  "frame-src": "https://www.youtube.com https://www.youtube-nocookie.com https://*.apple.com https://challenges.cloudflare.com",
  "worker-src": "'self' blob:",
  "object-src": "'none'",
  "base-uri": "'self'",
  "form-action": "'self'",
  "frame-ancestors": "'none'",
}).map(([name, value]) => `${name} ${value.trim()}`).join("; ");

const nextConfig: NextConfig = {
  // The app is a signed-in, client-rendered experience, so Cache Components isn't used.
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
};
export default nextConfig;
