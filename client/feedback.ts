// Sound and vibration cues. Sounds are synthesized with Web Audio, so there are no audio files to load.
// Phones only allow audio after the player has touched the page, so App calls unlockAudio on the first tap.

const KEY = 'bluff:sound';
let enabled = localStorage.getItem(KEY) !== '0';
let ctx: AudioContext | null = null;

export const soundEnabled = () => enabled;
export function setSoundEnabled(on: boolean): void {
  enabled = on;
  localStorage.setItem(KEY, on ? '1' : '0');
  if (on) unlockAudio();
}

export function unlockAudio(): void {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', gain = 0.14): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  vol.gain.setValueAtTime(0.0001, t);
  vol.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  vol.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(vol).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** Vibration works on Android browsers; iPhones ignore it, so every cue also has a sound. */
const buzz = (pattern: number | number[]) => {
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
};

export type Cue = 'turn' | 'tick' | 'reveal' | 'lose' | 'finish' | 'pop';

export function cue(c: Cue): void {
  if (!enabled) return;
  switch (c) {
    case 'turn':
      tone(660, 0, 0.14);
      tone(880, 0.12, 0.2);
      buzz(120);
      break;
    case 'tick':
      tone(1100, 0, 0.06, 'square', 0.05);
      buzz(30);
      break;
    case 'reveal':
      tone(392, 0, 0.12, 'triangle');
      tone(523, 0.1, 0.22, 'triangle');
      buzz([60, 40, 60]);
      break;
    case 'lose':
      tone(330, 0, 0.18, 'sawtooth', 0.08);
      tone(247, 0.16, 0.32, 'sawtooth', 0.08);
      buzz([200, 80, 200]);
      break;
    case 'finish':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.22));
      buzz([60, 40, 60, 40, 120]);
      break;
    case 'pop':
      tone(900, 0, 0.08, 'sine', 0.06);
      break;
  }
}
