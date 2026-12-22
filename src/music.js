// Quiet music for the headphones, made note by note, so there is no sound file to ship.
const CHORDS = [[174.61, 220, 261.63, 329.63], [164.81, 196, 246.94, 293.66], [146.83, 174.61, 220, 329.63], [130.81, 196, 246.94, 293.66]];
const TUNE = [523.25, 587.33, 659.25, 783.99, 880];

export function createMusic() {
  let ctx = null, out = null, timer = 0, rest = 0, on = false, bar = 0;
  function open() {
    clearTimeout(rest);
    if (!ctx) {
      ctx = new AudioContext(); out = ctx.createGain(); out.gain.value = 0;
      const soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 1100; out.connect(soft).connect(ctx.destination);
    }
    ctx.resume();
  }
  function note(hz, at, long, loud, type, to = out) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = hz;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + Math.min(1.2, long * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, at + long);
    o.connect(g).connect(to); o.start(at); o.stop(at + long + 0.05);
    return o;
  }
  function play() {
    const at = ctx.currentTime + 0.05;
    for (const hz of CHORDS[bar % 4]) { note(hz, at, 6.4, 0.11, 'triangle'); note(hz * 1.003, at, 6.4, 0.06, 'sine'); }
    for (let i = 0; i < 6; i++) if (Math.random() < 0.55) note(TUNE[(Math.random() * 5) | 0], at + i * 0.8, 1.1, 0.07, 'sine');
    bar++; timer = setTimeout(play, 4800);
  }
  return {
    get on() { return on; },
    toggle() {
      on = !on; clearTimeout(timer);
      if (on) { open(); out.gain.setTargetAtTime(0.5, ctx.currentTime, 0.6); play(); }
      else { out.gain.setTargetAtTime(0, ctx.currentTime, 0.25); rest = setTimeout(() => ctx.suspend(), 1500); } // asleep, it costs nothing
      return on;
    },
    /** A pebble in the pond. */
    plop() {
      open(); const at = ctx.currentTime, o = note(420, at, 0.28, 0.16, 'sine', ctx.destination);
      o.frequency.exponentialRampToValueAtTime(130, at + 0.22);
      if (!on) rest = setTimeout(() => ctx.suspend(), 1500);
    },
  };
}
