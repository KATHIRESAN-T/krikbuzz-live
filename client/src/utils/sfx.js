/**
 * Lightweight Web Audio synthesizer for subtle optional stadium sound effects.
 * Zero external audio files required; defaults OFF until user clicks the speaker icon.
 */
let audioCtx = null;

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

function playTone(ctx, freq, startOffset, duration, type = 'triangle', peakGain = 0.08) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(peakGain, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playMatchSound(kind) {
  try {
    const ctx = getCtx();
    if (!ctx) return;

    if (kind === 'four') {
      // Crisp wooden bat-crack + bright rising two-note broadcast sting
      playTone(ctx, 523.25, 0, 0.16, 'triangle', 0.07);
      playTone(ctx, 659.25, 0.08, 0.24, 'triangle', 0.08);
    } else if (kind === 'six') {
      // Triumphant major triad fanfare
      playTone(ctx, 523.25, 0, 0.2, 'triangle', 0.08);
      playTone(ctx, 659.25, 0.08, 0.24, 'triangle', 0.08);
      playTone(ctx, 783.99, 0.16, 0.34, 'triangle', 0.09);
      playTone(ctx, 1046.5, 0.24, 0.42, 'sine', 0.07);
    } else if (kind === 'wicket') {
      // Low timber thump + tense descending alert
      playTone(ctx, 180, 0, 0.14, 'sawtooth', 0.08);
      playTone(ctx, 293.66, 0.05, 0.2, 'triangle', 0.06);
      playTone(ctx, 220, 0.18, 0.35, 'triangle', 0.08);
    }
  } catch {
    // Ignore autoplay/device audio restrictions gracefully
  }
}
