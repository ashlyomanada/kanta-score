import { describe, expect, it } from 'vitest'
import { midiToFrequency } from '../app/utils/pitch'
import {
  SCORING_CONFIG,
  calculateFreeSingScore,
  filterValidSamples,
  generateTip,
  segmentHeldNotes,
  type PitchSample,
} from '../app/utils/scoring'

function makeNoteSamples(options: {
  startMs: number
  durationMs: number
  stepMs?: number
  midi: number
  centsFn?: (tMs: number, index: number) => number
  clarity?: number
  rms?: number
}): PitchSample[] {
  const stepMs = options.stepMs ?? 40
  const samples: PitchSample[] = []
  let index = 0
  for (let t = options.startMs; t < options.startMs + options.durationMs; t += stepMs) {
    const cents = options.centsFn ? options.centsFn(t - options.startMs, index) : 0
    samples.push({
      timestampMs: t,
      frequency: midiToFrequency(options.midi + cents / 100),
      clarity: options.clarity ?? 0.96,
      rms: options.rms ?? 0.12,
    })
    index++
  }
  return samples
}

describe('filterValidSamples', () => {
  it('filters out silence, low clarity, and out-of-range frequencies', () => {
    const raw: PitchSample[] = [
      { timestampMs: 0, frequency: 440, clarity: 0.96, rms: 0.002 }, // silence
      { timestampMs: 40, frequency: 440, clarity: 0.5, rms: 0.1 }, // low clarity
      { timestampMs: 80, frequency: 30, clarity: 0.99, rms: 0.2 }, // too low
      { timestampMs: 120, frequency: 2500, clarity: 0.99, rms: 0.2 }, // too high
      { timestampMs: 160, frequency: Number.NaN, clarity: 0.99, rms: 0.2 }, // invalid
      { timestampMs: 200, frequency: 440, clarity: 0.95, rms: 0.1 }, // valid
    ]

    const valid = filterValidSamples(raw)
    expect(valid).toHaveLength(1)
    expect(valid[0]?.timestampMs).toBe(200)
  })
})

describe('segmentHeldNotes', () => {
  it('splits segments on silence gaps and semitone jumps', () => {
    const samples = [
      ...makeNoteSamples({ startMs: 0, durationMs: 1000, midi: 60 }),
      // 300ms gap
      ...makeNoteSamples({ startMs: 1300, durationMs: 1000, midi: 60 }),
      // Jump up a major third to E4 (64)
      ...makeNoteSamples({ startMs: 2340, durationMs: 1000, midi: 64 }),
    ]

    const segments = segmentHeldNotes(filterValidSamples(samples))
    expect(segments).toHaveLength(3)
    expect(segments[0]?.noteName).toBe('C4')
    expect(segments[1]?.noteName).toBe('C4')
    expect(segments[2]?.noteName).toBe('E4')
  })
})

describe('calculateFreeSingScore', () => {
  it('returns "Not enough singing" for silence, noise, or very short clips', () => {
    const silent = makeNoteSamples({ startMs: 0, durationMs: 6000, midi: 64, rms: 0.005 })
    const noisy = makeNoteSamples({ startMs: 0, durationMs: 6000, midi: 64, clarity: 0.4 })
    const tooShort = makeNoteSamples({ startMs: 0, durationMs: 1200, midi: 64 })

    for (const input of [[], silent, noisy, tooShort]) {
      const res = calculateFreeSingScore(input)
      expect(res.enoughSinging).toBe(false)
      if (!res.enoughSinging) {
        expect(res.message).toBe('Not enough singing')
      }
    }
  })

  it('gives a very high score for steady, in-tune singing', () => {
    const samples = [
      ...makeNoteSamples({ startMs: 0, durationMs: 1800, midi: 60, centsFn: (_, i) => (i % 2 === 0 ? 2 : -2) }),
      ...makeNoteSamples({ startMs: 1880, durationMs: 1800, midi: 64, centsFn: (_, i) => (i % 2 === 0 ? 3 : -1) }),
      ...makeNoteSamples({ startMs: 3760, durationMs: 1800, midi: 67 }),
    ]

    const res = calculateFreeSingScore(samples)
    expect(res.enoughSinging).toBe(true)
    if (res.enoughSinging) {
      expect(res.breakdown.accuracy).toBeGreaterThanOrEqual(95)
      expect(res.breakdown.stability).toBeGreaterThanOrEqual(95)
      expect(res.breakdown.consistency).toBeGreaterThanOrEqual(95)
      expect(res.total).toBeGreaterThanOrEqual(95)
    }
  })

  it('does not heavily penalize natural vibrato', () => {
    const vibratoRateHz = 5.5
    const vibratoDepthCents = 25
    const samples = [
      ...makeNoteSamples({
        startMs: 0,
        durationMs: 2200,
        stepMs: 25,
        midi: 64,
        centsFn: (tMs) => vibratoDepthCents * Math.sin((2 * Math.PI * vibratoRateHz * tMs) / 1000),
      }),
      ...makeNoteSamples({
        startMs: 2280,
        durationMs: 2200,
        stepMs: 25,
        midi: 67,
        centsFn: (tMs) => vibratoDepthCents * Math.sin((2 * Math.PI * vibratoRateHz * tMs) / 1000),
      }),
    ]

    const res = calculateFreeSingScore(samples)
    expect(res.enoughSinging).toBe(true)
    if (res.enoughSinging) {
      // Natural vibrato should retain strong stability score.
      expect(res.breakdown.stability).toBeGreaterThanOrEqual(88)
      expect(res.total).toBeGreaterThanOrEqual(78)
    }
  })

  it('penalizes drifting pitch much more than natural vibrato', () => {
    const vibrato = makeNoteSamples({
      startMs: 0,
      durationMs: 4000,
      stepMs: 25,
      midi: 64,
      centsFn: (tMs) => 25 * Math.sin((2 * Math.PI * 5.5 * tMs) / 1000),
    })

    const drifting = makeNoteSamples({
      startMs: 0,
      durationMs: 4000,
      stepMs: 25,
      midi: 64,
      // Slowly drifts flat and sharp by ±38 cents over the held note.
      centsFn: (tMs) => 38 * Math.sin((2 * Math.PI * 0.4 * tMs) / 1000),
    })

    const vibRes = calculateFreeSingScore(vibrato)
    const driftRes = calculateFreeSingScore(drifting)

    expect(vibRes.enoughSinging).toBe(true)
    expect(driftRes.enoughSinging).toBe(true)
    if (vibRes.enoughSinging && driftRes.enoughSinging) {
      expect(vibRes.breakdown.stability).toBeGreaterThan(driftRes.breakdown.stability + 25)
    }
  })

  it('penalizes off-pitch singing accurately', () => {
    const inTune = makeNoteSamples({ startMs: 0, durationMs: 3600, midi: 60, centsFn: () => 4 })
    const offPitch = makeNoteSamples({ startMs: 0, durationMs: 3600, midi: 60, centsFn: () => 38 })

    const goodRes = calculateFreeSingScore(inTune)
    const badRes = calculateFreeSingScore(offPitch)

    expect(goodRes.enoughSinging).toBe(true)
    expect(badRes.enoughSinging).toBe(true)
    if (goodRes.enoughSinging && badRes.enoughSinging) {
      expect(goodRes.breakdown.accuracy).toBeGreaterThan(badRes.breakdown.accuracy + 45)
      expect(goodRes.total).toBeGreaterThan(badRes.total + 35)
    }
  })

  it('ignores background noise interleaved with good singing', () => {
    const good = makeNoteSamples({ startMs: 0, durationMs: 3600, stepMs: 40, midi: 62 })
    const mixed: PitchSample[] = []
    for (const s of good) {
      mixed.push(s)
      mixed.push({
        timestampMs: s.timestampMs + 15,
        frequency: 1800,
        clarity: 0.3,
        rms: 0.008,
      })
    }

    const cleanRes = calculateFreeSingScore(good)
    const mixedRes = calculateFreeSingScore(mixed)
    expect(cleanRes.enoughSinging).toBe(true)
    expect(mixedRes.enoughSinging).toBe(true)
    if (cleanRes.enoughSinging && mixedRes.enoughSinging) {
      expect(mixedRes.total).toBe(cleanRes.total)
    }
  })

  it('uses the 50/30/20 weighting formula', () => {
    const samples = makeNoteSamples({
      startMs: 0,
      durationMs: 4000,
      midi: 65,
      centsFn: () => 22,
      clarity: 0.87,
    })

    const res = calculateFreeSingScore(samples, SCORING_CONFIG)
    expect(res.enoughSinging).toBe(true)
    if (res.enoughSinging) {
      const expectedApprox =
        res.breakdown.accuracy * 0.5 +
        res.breakdown.stability * 0.3 +
        res.breakdown.consistency * 0.2
      expect(Math.abs(res.total - expectedApprox)).toBeLessThanOrEqual(2)
    }
  })

  it('generates targeted tips for the weakest metric', () => {
    expect(generateTip({ accuracy: 92, stability: 90, consistency: 95 })).toMatch(/Strong control/i)
    expect(generateTip({ accuracy: 50, stability: 85, consistency: 80 })).toMatch(/pitch center/i)
    expect(generateTip({ accuracy: 85, stability: 45, consistency: 80 })).toMatch(/breath/i)
    expect(generateTip({ accuracy: 85, stability: 82, consistency: 50 })).toMatch(/focused and clear/i)
  })
})
