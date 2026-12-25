import type { Song } from "@/lib/types";
import { genre } from "./genres";
import { hash, rng } from "@/lib/utils";
import type { Engine } from "./types";

// Generates an original instrumental for each fictional demo song, so playback, seeking and listen-along can be
// exercised without any licensed audio. Everything is derived from the song id, so every listener hears the same piece.
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
const PROGRESSIONS = [[0, 4, 5, 3], [0, 5, 2, 6], [5, 3, 0, 4], [0, 2, 3, 1], [0, 3, 5, 4]];
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export function createSynth(): Engine {
  let ctx: AudioContext | null = null, out: GainNode, analyser: AnalyserNode, bus: GainNode, noise: AudioBuffer;
  let song: Song | null = null, timer = 0, volume = 0.8, ended: () => void = () => {};
  let offset = 0, startedAt = 0, playing = false, nextStep = 0;

  const audio = () => {
    if (ctx) return ctx;
    ctx = new AudioContext();
    out = ctx.createGain(); analyser = ctx.createAnalyser(); analyser.fftSize = 256;
    const limit = ctx.createDynamicsCompressor();
    out.connect(limit); limit.connect(analyser); analyser.connect(ctx.destination); out.gain.value = volume * 0.7;
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0), r = rng(7); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    return ctx;
  };
  function tone(f: number, at: number, len: number, type: OscillatorType, gain: number, attack = 0.01, cutoff = 4000) {
    const c = ctx!, o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    o.type = type; o.frequency.value = f; lp.type = "lowpass"; lp.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(lp); lp.connect(g); g.connect(bus); o.start(at); o.stop(at + len + 0.05);
  }
  function hit(at: number, len: number, gain: number, freq: number) {
    const c = ctx!, s = c.createBufferSource(), g = c.createGain(), hp = c.createBiquadFilter();
    s.buffer = noise; hp.type = "highpass"; hp.frequency.value = freq;
    g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(hp); hp.connect(g); g.connect(bus); s.start(at, 0, len + 0.02);
  }
  function kick(at: number) {
    const c = ctx!, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(45, at + 0.12);
    g.gain.setValueAtTime(0.7, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    o.connect(g); g.connect(bus); o.start(at); o.stop(at + 0.25);
  }

  /** Schedules one eighth-note step of the current song. */
  function step(n: number, at: number, eighth: number) {
    const seed = hash(song!.id), g = genre(song!.genres[0])!, scale = seed % 3 ? SCALES.minor : SCALES.major;
    const root = 45 + (seed % 7), prog = PROGRESSIONS[(seed >>> 4) % PROGRESSIONS.length];
    const bar = Math.floor(n / 8), beat = n % 8, section = Math.floor(bar / 8), degree = prog[bar % 4];
    const note = (d: number, oct = 0) => root + scale[((d % 7) + 7) % 7] + 12 * (Math.floor(d / 7) + oct);
    const soft = g.feel === "none", r = rng(seed + n * 31 + 1), motif = rng(seed + (bar % 4) * 97 + beat * 13 + (section % 2));
    if (beat === 0) [0, 2, 4, 6].forEach((i) => tone(hz(note(degree + i, 1)), at, eighth * 8.4, soft ? "sine" : "triangle", 0.075, soft ? 0.9 : 0.08, 2200));
    if (bar >= 2 && (soft ? beat === 0 : [0, 3, 4, 6].includes(beat))) tone(hz(note(degree)), at, eighth * (soft ? 7 : 1.6), "sine", 0.26, 0.02, 600);
    if (bar >= 4 && motif() < (soft ? 0.28 : 0.45)) tone(hz(note(degree + [0, 2, 4, 6, 7, 9][Math.floor(motif() * 6)], 2)), at + (g.feel === "swing" && beat % 2 ? eighth * 0.2 : 0), eighth * (soft ? 4 : 1.8), seed & 1 ? "triangle" : "sine", 0.1, 0.015, 3200);
    if (soft || bar < 2) return;
    const kicks = { four: [0, 2, 4, 6], swing: [0, 5], break: [0, 3, 5], halftime: [0, 7] }[g.feel as "four"];
    if (kicks.includes(beat)) kick(at);
    if (g.feel === "halftime" ? beat === 4 : beat === 2 || beat === 6) hit(at, 0.14, 0.2, 1500);
    const late = g.feel === "swing" && beat % 2 ? eighth * 0.2 : 0;
    if (g.feel !== "four" || beat % 2) hit(at + late, 0.04, 0.05 + r() * 0.04, 7000);
  }

  const eighth = () => 60 / (genre(song!.genres[0])!.bpm + ((hash(song!.id) >>> 8) % 9) - 4) / 2;
  const position = () => (playing && ctx ? Math.min(offset + (ctx.currentTime - startedAt) * 1000, song!.duration_ms) : offset);
  function silence() {
    window.clearInterval(timer);
    if (bus) { const old = bus; old.gain.setTargetAtTime(0, ctx!.currentTime, 0.02); setTimeout(() => old.disconnect(), 150); }
  }
  function start() {
    const c = audio(); silence();
    bus = c.createGain(); bus.connect(out);
    bus.gain.setValueAtTime(0, c.currentTime); bus.gain.linearRampToValueAtTime(1, c.currentTime + 0.05);
    playing = true; startedAt = c.currentTime;
    const e = eighth(), origin = startedAt - offset / 1000;
    nextStep = Math.ceil(offset / 1000 / e);
    const pump = () => {
      // A wide lookahead keeps audio continuous when a background tab throttles timers to once a second.
      while (origin + nextStep * e < c.currentTime + 1.5 && nextStep * e * 1000 < song!.duration_ms - 400) {
        const at = origin + nextStep * e; if (at >= c.currentTime - 0.02) step(nextStep, at, e); nextStep++;
      }
      if (position() >= song!.duration_ms) { playing = false; offset = song!.duration_ms; silence(); ended(); }
    };
    pump(); timer = window.setInterval(pump, 200);
  }
  return {
    async load(s, startMs, onEnded) { silence(); playing = false; song = s; offset = Math.max(0, startMs); ended = onEnded; },
    async play() { if (!song || playing) return; const c = audio(); if (c.state !== "running") await c.resume(); if (c.state !== "running") throw new Error("Tap play to start audio."); start(); },
    pause() { if (!playing) return; offset = position(); playing = false; silence(); },
    async seek(ms) { if (!song) return; const was = playing; this.pause(); offset = Math.min(Math.max(ms, 0), song.duration_ms); if (was) start(); },
    position,
    setVolume(v) { volume = v; if (ctx) out.gain.setTargetAtTime(v * 0.7, ctx.currentTime, 0.03); },
    stop() { silence(); playing = false; offset = 0; song = null; },
    level() {
      if (!playing || !analyser) return 0;
      const d = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(d);
      return Math.min(1, Math.sqrt(d.reduce((a, v) => a + ((v - 128) / 128) ** 2, 0) / d.length) * 4);
    },
  };
}
