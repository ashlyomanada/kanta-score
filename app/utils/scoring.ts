import {
  MAX_SINGABLE_HZ,
  MIN_SINGABLE_HZ,
  analyzeFrequency,
  midiToNoteName,
} from './pitch'

export interface PitchSample {
  /** Monotonic timestamp in milliseconds. */
  timestampMs: number
  /** Detected pitch in Hz. */
  frequency: number
  /** pitchy clarity score in [0, 1]. */
  clarity: number
  /** Mic RMS amplitude in [0, 1]. */
  rms: number
}

export interface ScoringConfig {
  minRms: number
  minClarity: number
  minFrequency: number
  maxFrequency: number
  /** Max gap between consecutive valid samples before splitting a held note. */
  maxGapMs: number
  /** Max distance in cents from a segment's center MIDI to stay in the same note. */
  semitoneChangeCents: number
  /** Minimum samples required for a held-note segment. */
  minSegmentSamples: number
  /** Minimum duration (ms) required for a held-note segment. */
  minSegmentDurationMs: number
  /** Minimum total valid voiced samples needed to calculate a score. */
  minVoicedSamples: number
  /** Minimum total voiced singing duration (ms) needed to calculate a score. */
  minVoicedDurationMs: number
  /** Moving-average window (ms) used to isolate pitch drift from natural vibrato. */
  vibratoSmoothingMs: number
  /** Cents of oscillatory deviation tolerated with no stability penalty. */
  vibratoDeadZoneCents: number
  /** Cents of smoothed center drift tolerated with no stability penalty. */
  driftDeadZoneCents: number
  /** Default sample interval (ms) attributed to the first sample of a voiced run. */
  defaultFrameMs: number
}

export const SCORING_CONFIG: ScoringConfig = {
  minRms: 0.015,
  minClarity: 0.85,
  minFrequency: MIN_SINGABLE_HZ,
  maxFrequency: MAX_SINGABLE_HZ,
  maxGapMs: 180,
  semitoneChangeCents: 65,
  minSegmentSamples: 4,
  minSegmentDurationMs: 160,
  minVoicedSamples: 20,
  minVoicedDurationMs: 2500,
  vibratoSmoothingMs: 220,
  vibratoDeadZoneCents: 22,
  driftDeadZoneCents: 6,
  defaultFrameMs: 40,
}

export const SCORE_WEIGHTS = {
  accuracy: 0.5,
  stability: 0.3,
  consistency: 0.2,
} as const

export interface ValidPitchSample extends PitchSample {
  midiFloat: number
  nearestMidi: number
  noteName: string
  cents: number
}

export interface HeldNoteSegment {
  samples: ValidPitchSample[]
  startMs: number
  endMs: number
  durationMs: number
  medianMidi: number
  noteName: string
}

export interface ScoreBreakdown {
  /** 0–100 integer score (weight 50%). */
  accuracy: number
  /** 0–100 integer score (weight 30%). */
  stability: number
  /** 0–100 integer score (weight 20%). */
  consistency: number
}

export interface ScoringSuccessResult {
  enoughSinging: true
  total: number
  breakdown: ScoreBreakdown
  tip: string
  stats: {
    totalSamples: number
    voicedSamples: number
    voicedDurationMs: number
    heldNoteCount: number
    averageAbsCents: number
    averageClarity: number
  }
}

export interface ScoringInsufficientResult {
  enoughSinging: false
  message: 'Not enough singing'
  reason: string
  stats: {
    totalSamples: number
    voicedSamples: number
    voicedDurationMs: number
    heldNoteCount: number
  }
}

export type ScoringResult = ScoringSuccessResult | ScoringInsufficientResult

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function mean(values: number[]): number {
  if (values.length === 0) return 0
  let sum = 0
  for (const v of values) sum += v
  return sum / values.length
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0
  const avg = mean(values)
  let sumSq = 0
  for (const v of values) {
    const diff = v - avg
    sumSq += diff * diff
  }
  return Math.sqrt(sumSq / values.length)
}

/**
 * Filters out silence, low-clarity noise, invalid values, and non-singable pitches.
 */
export function filterValidSamples(
  samples: PitchSample[],
  config: ScoringConfig = SCORING_CONFIG,
): ValidPitchSample[] {
  const valid: ValidPitchSample[] = []

  for (const sample of samples) {
    if (
      !Number.isFinite(sample.timestampMs) ||
      !Number.isFinite(sample.frequency) ||
      !Number.isFinite(sample.clarity) ||
      !Number.isFinite(sample.rms)
    ) {
      continue
    }

    if (sample.rms < config.minRms) continue
    if (sample.clarity < config.minClarity) continue
    if (sample.frequency < config.minFrequency || sample.frequency > config.maxFrequency) continue

    const info = analyzeFrequency(sample.frequency)
    if (!info) continue

    valid.push({
      ...sample,
      midiFloat: info.midiFloat,
      nearestMidi: info.nearestMidi,
      noteName: info.noteName,
      cents: info.cents,
    })
  }

  // Ensure monotonic order by timestamp.
  valid.sort((a, b) => a.timestampMs - b.timestampMs)
  return valid
}

/**
 * Estimates total active voiced singing time (ms), ignoring pauses longer than maxGapMs.
 */
export function calculateVoicedDurationMs(
  validSamples: ValidPitchSample[],
  config: ScoringConfig = SCORING_CONFIG,
): number {
  if (validSamples.length === 0) return 0
  if (validSamples.length === 1) return config.defaultFrameMs

  let duration = config.defaultFrameMs
  for (let i = 1; i < validSamples.length; i++) {
    const prev = validSamples[i - 1]!
    const curr = validSamples[i]!
    const dt = curr.timestampMs - prev.timestampMs
    if (dt > 0 && dt <= config.maxGapMs) {
      duration += dt
    } else if (dt > config.maxGapMs) {
      duration += config.defaultFrameMs
    }
  }
  return duration
}

/**
 * Groups consecutive valid samples into held-note segments.
 */
export function segmentHeldNotes(
  validSamples: ValidPitchSample[],
  config: ScoringConfig = SCORING_CONFIG,
): HeldNoteSegment[] {
  if (validSamples.length === 0) return []

  const rawGroups: ValidPitchSample[][] = []
  let current: ValidPitchSample[] = [validSamples[0]!]

  for (let i = 1; i < validSamples.length; i++) {
    const sample = validSamples[i]!
    const prev = current[current.length - 1]!
    const dt = sample.timestampMs - prev.timestampMs

    const anchorMidi = median(current.map((s) => s.midiFloat))
    const centsFromAnchor = Math.abs((sample.midiFloat - anchorMidi) * 100)

    if (dt > config.maxGapMs || centsFromAnchor > config.semitoneChangeCents) {
      rawGroups.push(current)
      current = [sample]
    } else {
      current.push(sample)
    }
  }
  rawGroups.push(current)

  const segments: HeldNoteSegment[] = []
  for (const group of rawGroups) {
    if (group.length < config.minSegmentSamples) continue
    const startMs = group[0]!.timestampMs
    const endMs = group[group.length - 1]!.timestampMs
    const durationMs = endMs - startMs
    if (durationMs < config.minSegmentDurationMs) continue

    const medianMidi = median(group.map((s) => s.midiFloat))
    segments.push({
      samples: group,
      startMs,
      endMs,
      durationMs,
      medianMidi,
      noteName: midiToNoteName(medianMidi),
    })
  }

  return segments
}

/**
 * Scores a single sample's pitch accuracy (0–100) from distance to nearest semitone.
 */
export function scoreSampleAccuracy(absCents: number): number {
  const cents = clamp(absCents, 0, 50)
  // Grace zone up to 8 cents for natural human pitch & mic jitter.
  if (cents <= 8) return 100
  const normalized = (cents - 8) / 42
  return clamp(100 - 90 * normalized ** 1.15, 0, 100)
}

/**
 * Computes overall pitch accuracy (0–100).
 */
export function calculateAccuracyScore(validSamples: ValidPitchSample[]): number {
  if (validSamples.length === 0) return 0
  const scores = validSamples.map((s) => scoreSampleAccuracy(Math.abs(s.cents)))
  return clamp(mean(scores), 0, 100)
}

/**
 * Smooths relative cent values across a time window so periodic vibrato
 * cancels out while genuine pitch drift remains visible.
 */
function smoothByTimeWindow(
  samples: { timestampMs: number; cents: number }[],
  windowMs: number,
): number[] {
  const halfWindow = windowMs / 2
  const smoothed: number[] = []

  for (let i = 0; i < samples.length; i++) {
    const center = samples[i]!.timestampMs
    let sum = 0
    let count = 0
    for (let j = 0; j < samples.length; j++) {
      if (Math.abs(samples[j]!.timestampMs - center) <= halfWindow) {
        sum += samples[j]!.cents
        count++
      }
    }
    smoothed.push(count > 0 ? sum / count : samples[i]!.cents)
  }

  return smoothed
}

/**
 * Scores a held-note segment's stability (0–100) without heavily penalizing natural vibrato.
 */
export function scoreSegmentStability(
  segment: HeldNoteSegment,
  config: ScoringConfig = SCORING_CONFIG,
): number {
  const total = segment.samples.length
  if (total < 2) return 100

  // Trim minor attack/release scoops on longer held notes.
  const trimCount = total >= 12 ? Math.max(1, Math.floor(total * 0.08)) : 0
  const core = segment.samples.slice(trimCount, total - trimCount)
  if (core.length < 2) return 100

  const centerMidi = median(core.map((s) => s.midiFloat))
  const relative = core.map((s) => ({
    timestampMs: s.timestampMs,
    cents: (s.midiFloat - centerMidi) * 100,
  }))

  const rawCents = relative.map((r) => r.cents)
  const rawStd = stdDev(rawCents)

  // Low-pass filter isolates drifting pitch centers from symmetrical vibrato.
  const smoothed = smoothByTimeWindow(relative, config.vibratoSmoothingMs)
  const driftStd = stdDev(smoothed)

  // Compute frame-to-frame jump penalty for erratic pitch jitter (unlike smooth vibrato).
  const frameJumps: number[] = []
  for (let i = 1; i < relative.length; i++) {
    const dt = relative[i]!.timestampMs - relative[i - 1]!.timestampMs
    if (dt > 0 && dt <= config.maxGapMs) {
      // Smooth 5.5 Hz ±30¢ vibrato moves at ~1.0 ¢/ms peak, ~0.66 ¢/ms average.
      const centsPerMs = Math.abs(relative[i]!.cents - relative[i - 1]!.cents) / dt
      frameJumps.push(centsPerMs)
    }
  }
  const avgJumpRate = mean(frameJumps)
  const excessJumpRate = Math.max(0, avgJumpRate - 0.95)

  // Natural vibrato (±25–30¢) sits largely inside the dead zone and cancels in driftStd.
  const excessRaw = Math.max(0, rawStd - config.vibratoDeadZoneCents)
  const excessDrift = Math.max(0, driftStd - config.driftDeadZoneCents)

  const rawPenalty = excessRaw * 1.4
  const driftPenalty = excessDrift * 3.1
  const jitterPenalty = excessJumpRate * 22

  return clamp(100 - rawPenalty - driftPenalty - jitterPenalty, 0, 100)
}

/**
 * Duration-weighted stability across all held-note segments (0–100).
 */
export function calculateStabilityScore(
  segments: HeldNoteSegment[],
  config: ScoringConfig = SCORING_CONFIG,
): number {
  if (segments.length === 0) return 0

  let weightedSum = 0
  let totalWeight = 0

  for (const segment of segments) {
    const weight = Math.max(segment.durationMs, config.defaultFrameMs)
    weightedSum += scoreSegmentStability(segment, config) * weight
    totalWeight += weight
  }

  return totalWeight > 0 ? clamp(weightedSum / totalWeight, 0, 100) : 0
}

/**
 * Measures how reliably held notes stay both clear and in tune (0–100).
 */
export function calculateConsistencyScore(
  segments: HeldNoteSegment[],
  config: ScoringConfig = SCORING_CONFIG,
): number {
  if (segments.length === 0) return 0

  let weightedSampleReliability = 0
  let totalDurationWeight = 0
  let reliableSegmentWeight = 0

  for (const segment of segments) {
    const weight = Math.max(segment.durationMs, config.defaultFrameMs)
    const sampleScores: number[] = []

    for (const sample of segment.samples) {
      const absCents = Math.abs(sample.cents)
      // In-tune factor: 1.0 within 20¢, tapers gently to 0 at 45¢.
      const inTuneFactor =
        absCents <= 20 ? 1 : clamp(1 - (absCents - 20) / 25, 0, 1)
      // Clarity factor: 1.0 at >= 0.93, scales down toward minClarity.
      const clarityFactor =
        sample.clarity >= 0.93
          ? 1
          : clamp(
              0.4 + 0.6 * ((sample.clarity - config.minClarity) / Math.max(0.01, 0.93 - config.minClarity)),
              0,
              1,
            )
      sampleScores.push(inTuneFactor * clarityFactor)
    }

    const segmentSampleMean = mean(sampleScores)
    weightedSampleReliability += segmentSampleMean * weight

    const segmentMedianAbsCents = Math.abs(
      median(segment.samples.map((s) => s.cents)),
    )
    const segmentMedianClarity = median(segment.samples.map((s) => s.clarity))
    if (segmentMedianAbsCents <= 26 && segmentMedianClarity >= config.minClarity + 0.03) {
      reliableSegmentWeight += weight
    }

    totalDurationWeight += weight
  }

  if (totalDurationWeight === 0) return 0
  const samplePart = weightedSampleReliability / totalDurationWeight
  const segmentPart = reliableSegmentWeight / totalDurationWeight

  return clamp((samplePart * 0.7 + segmentPart * 0.3) * 100, 0, 100)
}

/**
 * Generates one concise, actionable tip based on the breakdown.
 */
export function generateTip(breakdown: ScoreBreakdown): string {
  const { accuracy, stability, consistency } = breakdown

  if (accuracy >= 88 && stability >= 88 && consistency >= 88) {
    return 'Strong control across the board! Try stepping up to a tougher phrase or practicing smooth transitions between chest and head voice.'
  }

  if (accuracy <= stability && accuracy <= consistency) {
    return 'Focus on pitch center: slow down on tricky phrases and hold the first note of each line squarely on tune before moving on.'
  }

  if (stability <= accuracy && stability <= consistency) {
    return 'Support held notes with steady breath pressure from your diaphragm so your tone stays centered without drifting at the end of phrases.'
  }

  return 'Keep your voice focused and clear throughout each held note—avoid letting your volume or pitch drop off on longer words.'
}

/**
 * Main Free Sing scoring function.
 * Never compares against the song's real melody—evaluates pitch accuracy
 * against the nearest semitone, vibrato-tolerant stability, and consistency.
 */
export function calculateFreeSingScore(
  samples: PitchSample[],
  config: ScoringConfig = SCORING_CONFIG,
): ScoringResult {
  const validSamples = filterValidSamples(samples, config)
  const voicedDurationMs = calculateVoicedDurationMs(validSamples, config)
  const segments = segmentHeldNotes(validSamples, config)

  if (
    validSamples.length < config.minVoicedSamples ||
    voicedDurationMs < config.minVoicedDurationMs
  ) {
    return {
      enoughSinging: false,
      message: 'Not enough singing',
      reason:
        'We didn’t pick up enough clear singing to calculate a reliable score. Sing a little longer or closer to your mic.',
      stats: {
        totalSamples: samples.length,
        voicedSamples: validSamples.length,
        voicedDurationMs: Math.round(voicedDurationMs),
        heldNoteCount: segments.length,
      },
    }
  }

  const accuracyRaw = calculateAccuracyScore(validSamples)
  const stabilityRaw = calculateStabilityScore(segments, config)
  const consistencyRaw = calculateConsistencyScore(segments, config)

  const breakdown: ScoreBreakdown = {
    accuracy: Math.round(accuracyRaw),
    stability: Math.round(stabilityRaw),
    consistency: Math.round(consistencyRaw),
  }

  const total = clamp(
    Math.round(
      accuracyRaw * SCORE_WEIGHTS.accuracy +
        stabilityRaw * SCORE_WEIGHTS.stability +
        consistencyRaw * SCORE_WEIGHTS.consistency,
    ),
    0,
    100,
  )

  const averageAbsCents = mean(validSamples.map((s) => Math.abs(s.cents)))
  const averageClarity = mean(validSamples.map((s) => s.clarity))

  return {
    enoughSinging: true,
    total,
    breakdown,
    tip: generateTip(breakdown),
    stats: {
      totalSamples: samples.length,
      voicedSamples: validSamples.length,
      voicedDurationMs: Math.round(voicedDurationMs),
      heldNoteCount: segments.length,
      averageAbsCents: Math.round(averageAbsCents * 10) / 10,
      averageClarity: Math.round(averageClarity * 100) / 100,
    },
  }
}
