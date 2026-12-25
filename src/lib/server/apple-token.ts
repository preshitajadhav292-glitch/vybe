import "server-only";
import { SignJWT, importPKCS8 } from "jose";

let cached: { token: string; expires: number } | null = null;
const env = () => {
  const { APPLE_TEAM_ID: team, APPLE_KEY_ID: kid, APPLE_PRIVATE_KEY: key } = process.env;
  return team && kid && key ? { team, kid, key: key.replace(/\\n/g, "\n") } : null;
};
export const appleConfigured = () => !!env();

/** ES256 developer token. The .p8 key stays on the server; the browser only receives the short-lived signed token. */
export async function developerToken() {
  const e = env(); if (!e) return null;
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.expires - now > 3600) return cached.token;
  const expires = now + 60 * 60 * 12; // Apple allows up to six months; short is safer
  const origins = process.env.APPLE_TOKEN_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean);
  const token = await new SignJWT(origins?.length ? { origin: origins } : {})
    .setProtectedHeader({ alg: "ES256", kid: e.kid }).setIssuer(e.team).setIssuedAt(now).setExpirationTime(expires)
    .sign(await importPKCS8(e.key, "ES256"));
  cached = { token, expires };
  return token;
}
