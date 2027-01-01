/** Checks and cuts on raw 16 kHz audio, before it reaches the speech model. */
export const SAMPLE_RATE = 16000;
const FRAME = SAMPLE_RATE / 50; // 20 ms

const loudness = (samples: Float32Array) =>
  Array.from({ length: Math.floor(samples.length / FRAME) }, (_, i) => {
    let sum = 0;
    for (let k = i * FRAME; k < (i + 1) * FRAME; k++) sum += samples[k] ** 2;
    return Math.sqrt(sum / FRAME);
  });

/**
 * Whether anyone is talking: loud enough, and rising and falling the way
 * speech does. Given silence or a steady hum the model makes up foods.
 */
export const hasSpeech = (samples: Float32Array) => {
  const sorted = loudness(samples).sort((a, b) => a - b);
  if (sorted.length < 10) return false;
  const at = (p: number) => sorted[Math.floor((sorted.length - 1) * p)];
  return at(0.97) > 0.006 && at(0.97) > at(0.1) * 2;
};

/** Cuts long audio into pieces the model can take (30 s), at the quietest moment near each limit. */
export const splitAudio = (samples: Float32Array, maxSeconds = 28): Float32Array[] => {
  const max = maxSeconds * SAMPLE_RATE;
  const pieces: Float32Array[] = [];
  let from = 0;
  while (samples.length - from > max) {
    const searchFrom = from + max - 6 * SAMPLE_RATE;
    const levels = loudness(samples.subarray(searchFrom, from + max));
    // Averaged over 200 ms, so it lands in a pause and not inside a consonant.
    let quietest = 0, lowest = Infinity;
    for (let i = 0; i + 10 <= levels.length; i++) {
      const level = levels.slice(i, i + 10).reduce((a, b) => a + b, 0);
      if (level < lowest) { lowest = level; quietest = i + 5; }
    }
    const cut = searchFrom + quietest * FRAME;
    pieces.push(samples.slice(from, cut));
    from = cut;
  }
  pieces.push(samples.slice(from));
  return pieces;
};
