/**
 * Procedural Stadium Crowd Audio Engine (Web Audio API).
 * Generates organic roaring cheers ("WHOAAA / YEAHH"), awe gasps ("OHHH / AHHH"),
 * and applause bursts with zero external MP3 downloads or network lag.
 * Defaults OFF until the fan enables the speaker icon in the header.
 */
let audioCtx = null;
let noiseBuffer = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) audioCtx = new AC();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Create a 3.5-second cached pink-ish noise buffer (sounds much warmer & more crowd-like than white noise).
 */
function getCrowdNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 3.5);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
      b6 = white * 0.115926;
    }
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Plays a formant-swept noise layer resembling hundreds of voices shouting a vowel ("ooo", "aaa", "eee").
 */
function playCrowdFormant(ctx, buf, { start = 0, duration = 2.0, freqFrom, freqTo, q = 3.2, peak = 0.28, attack = 0.18 }) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = q;
  filter.frequency.setValueAtTime(freqFrom, ctx.currentTime + start);
  filter.frequency.exponentialRampToValueAtTime(freqTo, ctx.currentTime + start + duration * 0.45);
  filter.frequency.exponentialRampToValueAtTime(Math.max(220, freqFrom * 0.88), ctx.currentTime + start + duration);

  const gain = ctx.createGain();
  const t0 = ctx.currentTime + start;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + attack);
  gain.gain.setValueAtTime(peak * 0.85, t0 + duration * 0.58);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(t0, Math.random() * 1.2);
  src.stop(t0 + duration + 0.05);
}

/**
 * Subtle organic hand-clap bursts (crowd applause texture).
 */
function playApplauseCrackle(ctx, buf, { start = 0.1, duration = 1.8, peak = 0.18 }) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.value = 1850;
  hp.Q.value = 1.2;

  const gain = ctx.createGain();
  const t0 = ctx.currentTime + start;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + 0.14);

  // Create rapid applause flutter modulation
  const steps = 16;
  const stepDur = (duration - 0.14) / steps;
  for (let i = 1; i <= steps; i += 1) {
    const fade = Math.max(0.08, 1 - i / (steps + 2));
    const jitter = 0.68 + Math.random() * 0.55;
    gain.gain.linearRampToValueAtTime(peak * fade * jitter, t0 + 0.14 + i * stepDur);
  }
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  src.connect(hp);
  hp.connect(gain);
  gain.connect(ctx.destination);
  src.start(t0, Math.random() * 0.8);
  src.stop(t0 + duration + 0.05);
}

function playBatCrack(ctx, { pitch = 1.0 } = {}) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  const t0 = ctx.currentTime;
  osc.frequency.setValueAtTime(520 * pitch, t0);
  osc.frequency.exponentialRampToValueAtTime(160 * pitch, t0 + 0.055);
  gain.gain.setValueAtTime(0.001, t0);
  gain.gain.linearRampToValueAtTime(0.22, t0 + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.065);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.08);
}

function playStumpsClatter(ctx) {
  [360, 540, 810].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = ctx.currentTime + idx * 0.04;
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, t0 + 0.07);
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(0.08, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.1);
  });
}

export function playMatchSound(kind) {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const buf = getCrowdNoiseBuffer(ctx);

    if (kind === 'four') {
      // Bat crack -> swelling "WHOAAA / YEAHH" cheer + crisp applause
      playBatCrack(ctx, { pitch: 1.0 });
      playCrowdFormant(ctx, buf, { start: 0.06, duration: 1.65, freqFrom: 430, freqTo: 780, q: 2.6, peak: 0.25, attack: 0.18 });
      playCrowdFormant(ctx, buf, { start: 0.08, duration: 1.55, freqFrom: 950, freqTo: 1520, q: 2.8, peak: 0.16, attack: 0.22 });
      playApplauseCrackle(ctx, buf, { start: 0.12, duration: 1.6, peak: 0.18 });
    } else if (kind === 'six') {
      // Huge sweet-spot thwack -> massive rising stadium "WOOOOOAAAHHH!" roar + long applause
      playBatCrack(ctx, { pitch: 1.18 });
      playCrowdFormant(ctx, buf, { start: 0.04, duration: 2.75, freqFrom: 340, freqTo: 720, q: 2.2, peak: 0.34, attack: 0.24 });
      playCrowdFormant(ctx, buf, { start: 0.07, duration: 2.65, freqFrom: 760, freqTo: 1420, q: 2.6, peak: 0.26, attack: 0.28 });
      playCrowdFormant(ctx, buf, { start: 0.12, duration: 2.4, freqFrom: 1450, freqTo: 2400, q: 3.0, peak: 0.13, attack: 0.35 });
      playApplauseCrackle(ctx, buf, { start: 0.15, duration: 2.6, peak: 0.26 });
    } else if (kind === 'wicket') {
      // Stumps rattle -> stunned "OHHHH!" gasp swelling into dramatic "AHHHH!" roar
      playStumpsClatter(ctx);
      playCrowdFormant(ctx, buf, { start: 0.05, duration: 1.35, freqFrom: 620, freqTo: 340, q: 3.8, peak: 0.28, attack: 0.1 });
      playCrowdFormant(ctx, buf, { start: 0.18, duration: 2.15, freqFrom: 480, freqTo: 920, q: 2.5, peak: 0.27, attack: 0.25 });
      playApplauseCrackle(ctx, buf, { start: 0.3, duration: 1.9, peak: 0.2 });
    }
  } catch {
    // Gracefully ignore autoplay restrictions
  }
}
