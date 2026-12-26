// Stand-ins for Audius and YouTube, so the browser tests don't depend on either service or spend any quota.
const user = { id: "usr1", name: "Test Harbour", handle: "testharbour" };
const track = (id, title, genre) => ({ id, title, duration: 60, genre, user, permalink: `/testharbour/${id}`, artwork: null, is_streamable: true, access: { stream: true } });
const tracks = [track("aud1", "Harbour Lights", "Electronic"), track("aud2", "Paper Boats", "Folk"), track("aud3", "Slow Ferry", "Pop")];
const video = (id, title) => ({
  id, snippet: { title, channelTitle: "Test Channel - Topic", liveBroadcastContent: "none", thumbnails: {} },
  contentDetails: { duration: "PT2M" }, status: { embeddable: true, madeForKids: false, privacyStatus: "public" },
});
const videos = [video("vid00000001", "Night Signal (test video)"), video("vid00000002", "Morning Tide (test video)")];

/** 30 seconds of silence as a WAV file. */
function silence(seconds = 30, rate = 8000) {
  const b = Buffer.alloc(44 + seconds * rate, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + seconds * rate, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write("data", 36); b.writeUInt32LE(seconds * rate, 40);
  return b;
}
function audius(url) {
  const u = new URL(url), path = u.pathname.replace("/v1", "");
  if (path === "/users/search") return { data: [user] };
  if (/^\/users\/[^/]+$/.test(path)) return { data: user };
  if (path === "/tracks") return { data: tracks.filter((t) => u.searchParams.getAll("id").includes(t.id)) };
  return { data: tracks };
}
function youtube(url) {
  const u = new URL(url);
  if (u.pathname.endsWith("/search")) return { items: videos.map((v) => ({ id: { videoId: v.id } })) };
  return { items: videos.filter((v) => u.searchParams.get("id").split(",").includes(v.id)) };
}

/** A stand-in for YouTube's IFrame API with the parts VYBEE uses. */
const iframeApi = `window.YT = { Player: function (el, opts) {
  const box = document.createElement("div"); box.id = "fake-yt"; box.style.cssText = "width:100%;height:100%;background:#511;color:#fff;display:grid;place-items:center"; box.textContent = "test video"; el.replaceWith(box);
  let state = -1, t = 0, timer = 0;
  const emit = (s) => { state = s; box.dataset.state = s; opts.events.onStateChange({ data: s }); };
  const halt = () => clearInterval(timer);
  this.cueVideoById = (o) => { halt(); t = o.startSeconds || 0; box.dataset.video = o.videoId; emit(5); };
  this.playVideo = () => { halt(); timer = setInterval(() => (t += 0.25), 250); emit(1); };
  this.pauseVideo = () => { halt(); emit(2); };
  this.stopVideo = () => { halt(); t = 0; emit(5); };
  this.seekTo = (s) => (t = s); this.getCurrentTime = () => t; this.getPlayerState = () => state; this.setVolume = () => {};
  this.destroy = () => { halt(); box.remove(); };
  box.dataset.video = opts.videoId; t = opts.playerVars.start || 0;
  setTimeout(() => opts.events.onReady(), 50);
} };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;

module.exports = { audius, youtube, silence, iframeApi };
