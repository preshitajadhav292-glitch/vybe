// Preloaded into the test server only (NODE_OPTIONS), so its calls to Audius and YouTube get fixtures.
const { audius, youtube } = require("./fixtures.cjs");
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (url.startsWith("https://api.audius.co/")) return Response.json(audius(url));
  if (url.startsWith("https://www.googleapis.com/youtube/")) return Response.json(youtube(url));
  return real(input, init);
};
