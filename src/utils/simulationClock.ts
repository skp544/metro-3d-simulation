export interface SimulationClock {
  playing: boolean;
  speed: number;
  clock: { simAtBase: number; realAtBase: number };
}

/** Simulated epoch seconds; speed/pause actions rebase this clock without discontinuities. */
export const simSeconds = (s: SimulationClock, now = performance.now()) =>
  s.clock.simAtBase + (s.playing ? ((now - s.clock.realAtBase) / 1000) * s.speed : 0);

const frames = new WeakMap<object, { frame: number; seconds: number }>();

/** All consumers of one rendered frame see the same time, even if callbacks take a long time. */
export function frameSimSeconds(s: SimulationClock, frameClock: { elapsedTime: number }, now = performance.now()) {
  const cached = frames.get(frameClock);
  if (cached?.frame === frameClock.elapsedTime) return cached.seconds;
  const seconds = simSeconds(s, now);
  frames.set(frameClock, { frame: frameClock.elapsedTime, seconds });
  return seconds;
}
