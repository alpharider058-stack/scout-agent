/**
 * Pure client-side acoustic voiceprint utilities (zero raw audio stored or uploaded).
 * Extracts a compact normalized 16-band log-frequency envelope + median pitch (F0)
 * from voiced speech frames so calls can detect the enrolled owner locally in real time.
 */

export interface VoiceProfile {
  name: string;
  phrase: string;
  /** 16 L2-normalized log-spaced spectral band averages (80Hz -> 4200Hz) */
  bands: number[];
  /** Median fundamental frequency (Hz) across voiced frames */
  pitchHz: number;
  /** Standard deviation of fundamental frequency (Hz) */
  pitchStd: number;
  enrolledAt: string;
}

const BAND_COUNT = 16;
const MIN_FREQ = 85;
const MAX_FREQ = 4200;

/** Build log-spaced frequency edges between MIN_FREQ and MAX_FREQ. */
function buildBandEdges(): number[] {
  const edges: number[] = [];
  const logMin = Math.log(MIN_FREQ);
  const logMax = Math.log(MAX_FREQ);
  for (let i = 0; i <= BAND_COUNT; i++) {
    edges.push(Math.exp(logMin + (i / BAND_COUNT) * (logMax - logMin)));
  }
  return edges;
}

const BAND_EDGES = buildBandEdges();

/** Normalize a vector to unit L2 length (returns zero-vector if silent). */
export function normalizeVector(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-6) return vec.map(() => 0);
  return vec.map((v) => v / norm);
}

/** Cosine similarity between two equal-length normalized vectors in [0, 1]. */
function cosineSim(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-6) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

/** Compute 16 log-spaced spectral energy bands from FFT byte magnitudes (0..255). */
export function extractSpectralBands(
  freqData: Uint8Array,
  sampleRate: number,
  fftSize: number
): number[] {
  const nyquist = sampleRate / 2;
  const binCount = freqData.length;
  const bands = new Array<number>(BAND_COUNT).fill(0);

  for (let b = 0; b < BAND_COUNT; b++) {
    const fLow = BAND_EDGES[b];
    const fHigh = BAND_EDGES[b + 1];
    const iLow = Math.max(1, Math.floor((fLow / nyquist) * binCount));
    const iHigh = Math.min(binCount - 1, Math.max(iLow, Math.ceil((fHigh / nyquist) * binCount)));
    let sum = 0;
    let count = 0;
    for (let i = iLow; i <= iHigh; i++) {
      // slight gamma lifts subtle vocal formants cleanly
      sum += freqData[i] / 255;
      count++;
    }
    bands[b] = count > 0 ? sum / count : 0;
  }

  // Subtract mean per frame slightly to emphasize formant shape over mic gain
  const mean = bands.reduce((acc, v) => acc + v, 0) / BAND_COUNT;
  const shaped = bands.map((v) => Math.max(0, v - mean * 0.55));
  void fftSize;
  return shaped;
}

/** Estimate fundamental pitch (F0 Hz) via time-domain autocorrelation (75Hz..340Hz). */
export function estimatePitchHz(timeSamples: Float32Array, sampleRate: number): number | null {
  const n = timeSamples.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += timeSamples[i] * timeSamples[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.025) return null;

  const minLag = Math.max(1, Math.floor(sampleRate / 340));
  const maxLag = Math.min(n - 1, Math.floor(sampleRate / 75));
  if (maxLag <= minLag) return null;

  let bestLag = -1;
  let bestCorr = 0;
  const limit = Math.floor(n / 2);

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let e0 = 0;
    let e1 = 0;
    for (let i = 0; i < limit; i++) {
      const a = timeSamples[i];
      const b = timeSamples[i + lag];
      corr += a * b;
      e0 += a * a;
      e1 += b * b;
    }
    const denom = Math.sqrt(e0 * e1);
    const normCorr = denom > 1e-6 ? corr / denom : 0;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestLag = lag;
    }
  }

  if (bestLag === -1 || bestCorr < 0.45) return null;
  return sampleRate / bestLag;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stdDev(values: number[], mean: number): number {
  if (values.length < 2) return 24;
  const sumSq = values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0);
  return Math.max(14, Math.sqrt(sumSq / values.length));
}

/** Build a VoiceProfile from accumulated voiced spectral frames and pitch samples. */
export function buildVoiceProfile(
  name: string,
  phrase: string,
  bandFrames: number[][],
  pitchSamples: number[]
): VoiceProfile {
  const avg = new Array<number>(BAND_COUNT).fill(0);
  if (bandFrames.length > 0) {
    for (const frame of bandFrames) {
      for (let i = 0; i < BAND_COUNT; i++) avg[i] += frame[i] || 0;
    }
    for (let i = 0; i < BAND_COUNT; i++) avg[i] /= bandFrames.length;
  }

  const normalized = normalizeVector(avg);
  const validPitches = pitchSamples.filter((p) => p >= 75 && p <= 340);
  const medPitch = validPitches.length > 0 ? median(validPitches) : 145;
  const pitchStd = validPitches.length > 2 ? stdDev(validPitches, medPitch) : 28;

  return {
    name: name.trim(),
    phrase: phrase.trim(),
    bands: normalized,
    pitchHz: Math.round(medPitch * 10) / 10,
    pitchStd: Math.round(Math.min(60, Math.max(18, pitchStd)) * 10) / 10,
    enrolledAt: new Date().toISOString(),
  };
}

/**
 * Score how closely a live speech window matches the enrolled VoiceProfile.
 * Returns a confidence score in [0, 1]. Typically >= 0.72 indicates the enrolled speaker.
 */
export function scoreVoiceMatch(
  profile: VoiceProfile,
  liveBands: number[],
  livePitchHz: number | null
): number {
  const normLive = normalizeVector(liveBands);
  const spectral = cosineSim(profile.bands, normLive);

  if (livePitchHz === null || profile.pitchHz <= 0) {
    return spectral * 0.92;
  }

  // Soft Gaussian closeness in semitone-like ratio space
  const semitoneDiff = Math.abs(12 * Math.log2(livePitchHz / profile.pitchHz));
  const pitchScore = Math.exp(-(semitoneDiff * semitoneDiff) / 38);

  return spectral * 0.64 + pitchScore * 0.36;
}
