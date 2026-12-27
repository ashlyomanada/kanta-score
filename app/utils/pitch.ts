export const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const

export const MIN_SINGABLE_HZ = 65 // ~C2
export const MAX_SINGABLE_HZ = 1100 // ~C#6

export interface PitchInfo {
  frequency: number
  midiFloat: number
  nearestMidi: number
  noteName: string
  pitchClass: string
  octave: number
  /** Signed distance from nearest semitone in cents, within [-50, 50]. */
  cents: number
}

export function frequencyToMidi(frequency: number): number {
  return 69 + 12 * Math.log2(frequency / 440)
}

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi)
  const index = ((rounded % 12) + 12) % 12
  const octave = Math.floor(rounded / 12) - 1
  return `${NOTE_NAMES[index]}${octave}`
}

export function isSingableFrequency(frequency: number): boolean {
  return (
    Number.isFinite(frequency) &&
    frequency >= MIN_SINGABLE_HZ &&
    frequency <= MAX_SINGABLE_HZ
  )
}

export function analyzeFrequency(frequency: number): PitchInfo | null {
  if (!Number.isFinite(frequency) || frequency <= 0) {
    return null
  }

  const midiFloat = frequencyToMidi(frequency)
  const nearestMidi = Math.round(midiFloat)
  const index = ((nearestMidi % 12) + 12) % 12
  const octave = Math.floor(nearestMidi / 12) - 1
  const pitchClass = NOTE_NAMES[index] ?? 'A'
  const cents = (midiFloat - nearestMidi) * 100

  return {
    frequency,
    midiFloat,
    nearestMidi,
    noteName: `${pitchClass}${octave}`,
    pitchClass,
    octave,
    cents,
  }
}

export function formatCents(cents: number): string {
  const rounded = Math.round(cents)
  if (rounded === 0) return '0¢'
  return `${rounded > 0 ? '+' : ''}${rounded}¢`
}

export type TuningDirection = 'flat' | 'in-tune' | 'sharp'

export interface TuningCue {
  direction: TuningDirection
  symbol: string
  label: string
}

/**
 * Converts signed cents offset into a beginner-friendly directional cue.
 */
export function getTuningCue(cents: number, toleranceCents = 12): TuningCue {
  if (Math.abs(cents) <= toleranceCents) {
    return { direction: 'in-tune', symbol: '✓', label: 'On pitch' }
  }
  if (cents < 0) {
    return { direction: 'flat', symbol: '↓', label: 'Flat' }
  }
  return { direction: 'sharp', symbol: '↑', label: 'Sharp' }
}

/**
 * Returns the median of positive finite frequency readings.
 */
export function medianFrequency(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b)
  if (clean.length === 0) return null
  const mid = Math.floor(clean.length / 2)
  if (clean.length % 2 === 1) return clean[mid] ?? null
  return ((clean[mid - 1] ?? 0) + (clean[mid] ?? 0)) / 2
}

/**
 * Lightweight 3-frame median smoother with single-frame octave-jump guard
 * to eliminate pitchy flicker on breathy or falsetto notes.
 */
export function createPitchSmoother(windowSize = 3) {
  const size = Math.max(1, Math.floor(windowSize))
  const buffer: number[] = []
  let lastOutput: number | null = null
  let pendingOctaveJump: number | null = null

  function isOctaveJump(freq: number, reference: number): boolean {
    const ratio = freq / reference
    return (ratio > 1.85 && ratio < 2.15) || (ratio > 0.465 && ratio < 0.54)
  }

  return {
    push(frequency: number): number {
      if (lastOutput !== null && isOctaveJump(frequency, lastOutput)) {
        // Hold off on an isolated 1-frame octave flip; accept if repeated.
        if (pendingOctaveJump !== null && Math.abs(Math.log2(frequency / pendingOctaveJump)) < 0.12) {
          buffer.length = 0
          pendingOctaveJump = null
        } else {
          pendingOctaveJump = frequency
          return lastOutput
        }
      } else {
        pendingOctaveJump = null
      }

      buffer.push(frequency)
      if (buffer.length > size) {
        buffer.shift()
      }

      const smoothed = medianFrequency(buffer) ?? frequency
      lastOutput = smoothed
      return smoothed
    },

    reset() {
      buffer.length = 0
      lastOutput = null
      pendingOctaveJump = null
    },
  }
}

/**
 * Derives a dynamic RMS silence/noise gate from ambient mic samples
 * recorded during a short calibration step.
 */
export function calibrateNoiseGate(
  rmsSamples: number[],
  options: {
    defaultMinRms?: number
    minBound?: number
    maxBound?: number
    multiplier?: number
  } = {},
): { noiseFloorRms: number; gateRms: number } {
  const defaultMinRms = options.defaultMinRms ?? 0.015
  const minBound = options.minBound ?? 0.008
  const maxBound = options.maxBound ?? 0.08
  const multiplier = options.multiplier ?? 1.9

  const clean = rmsSamples
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b)

  if (clean.length === 0) {
    return { noiseFloorRms: 0, gateRms: defaultMinRms }
  }

  // Use the 85th percentile to ignore occasional spikes while capturing room hum.
  const idx = Math.min(clean.length - 1, Math.floor(clean.length * 0.85))
  const noiseFloorRms = clean[idx] ?? 0
  const rawGate = noiseFloorRms * multiplier
  const gateRms = Math.min(maxBound, Math.max(minBound, Math.round(rawGate * 10000) / 10000))

  return {
    noiseFloorRms: Math.round(noiseFloorRms * 10000) / 10000,
    gateRms,
  }
}

