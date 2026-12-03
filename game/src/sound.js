// Small synthesised sounds: an engine hum that follows speed, a countdown beep,
// a lap chime and a scrape. Everything is guarded, so a browser with no audio
// (or a headless screenshot run) plays nothing and never throws.
export function makeSound() {
  return { ctx: null, engine: null, engineGain: null, muted: false };
}

/** Start the audio graph on the first user gesture; a no-op without one. */
export function ensureSound(sound) {
  if (sound.ctx || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctx) return;
    sound.ctx = new Ctx();
    sound.engine = sound.ctx.createOscillator();
    sound.engine.type = 'sawtooth';
    sound.engine.frequency.value = 60;
    const filter = sound.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    sound.engineGain = sound.ctx.createGain();
    sound.engineGain.gain.value = 0;
    sound.engine.connect(filter);
    filter.connect(sound.engineGain);
    sound.engineGain.connect(sound.ctx.destination);
    sound.engine.start();
  } catch {
    sound.ctx = null;
  }
}

function beep(sound, freq, seconds, gainValue, when) {
  if (!sound.ctx) return;
  try {
    const t = sound.ctx.currentTime + (when ?? 0);
    const osc = sound.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const gain = sound.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(gainValue, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain);
    gain.connect(sound.ctx.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.05);
  } catch {
    // Silence is fine.
  }
}

/** The engine hum follows the car's speed; off the road it growls lower. */
export function engineSound(sound, speed, offRoad, boost) {
  if (!sound.ctx || !sound.engineGain) return;
  try {
    const target = Math.min(0.05, Math.abs(speed) / 345 * 0.05) * (offRoad ? 0.7 : 1);
    sound.engineGain.gain.setTargetAtTime(target, sound.ctx.currentTime, 0.08);
    sound.engine.frequency.setTargetAtTime(55 + Math.abs(speed) * 0.55 + (boost > 0 ? 90 : 0), sound.ctx.currentTime, 0.08);
  } catch {
    // Silence is fine.
  }
}

export function countdownBeep(sound, final) {
  beep(sound, final ? 880 : 440, final ? 0.5 : 0.18, 0.12);
}

export function lapChime(sound) {
  beep(sound, 660, 0.16, 0.1);
  beep(sound, 990, 0.3, 0.1, 0.12);
}

export function finishFanfare(sound) {
  beep(sound, 523, 0.2, 0.12);
  beep(sound, 659, 0.2, 0.12, 0.15);
  beep(sound, 784, 0.4, 0.12, 0.3);
}
