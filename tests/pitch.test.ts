import { describe, expect, it } from 'vitest'
import {
  analyzeFrequency,
  calibrateNoiseGate,
  createPitchSmoother,
  formatCents,
  frequencyToMidi,
  getTuningCue,
  isSingableFrequency,
  medianFrequency,
  midiToFrequency,
  midiToNoteName,
} from '../app/utils/pitch'

describe('pitch helpers', () => {
  it('converts between frequency and MIDI accurately', () => {
    expect(frequencyToMidi(440)).toBeCloseTo(69, 6)
    expect(midiToFrequency(69)).toBeCloseTo(440, 6)
    expect(frequencyToMidi(261.6256)).toBeCloseTo(60, 3)
  })

  it('converts MIDI to note names', () => {
    expect(midiToNoteName(69)).toBe('A4')
    expect(midiToNoteName(60)).toBe('C4')
    expect(midiToNoteName(61)).toBe('C#4')
    expect(midiToNoteName(48)).toBe('C3')
  })

  it('analyzes pitch with signed cents offset', () => {
    const exact = analyzeFrequency(440)
    expect(exact).not.toBeNull()
    expect(exact?.noteName).toBe('A4')
    expect(exact?.cents).toBeCloseTo(0, 4)

    const sharp25 = analyzeFrequency(440 * 2 ** (25 / 1200))
    expect(sharp25?.noteName).toBe('A4')
    expect(sharp25?.cents).toBeCloseTo(25, 2)

    const flat15 = analyzeFrequency(440 * 2 ** (-15 / 1200))
    expect(flat15?.noteName).toBe('A4')
    expect(flat15?.cents).toBeCloseTo(-15, 2)
  })

  it('handles invalid frequencies safely', () => {
    expect(analyzeFrequency(0)).toBeNull()
    expect(analyzeFrequency(-100)).toBeNull()
    expect(analyzeFrequency(Number.NaN)).toBeNull()
  })

  it('checks singable vocal frequency bounds', () => {
    expect(isSingableFrequency(220)).toBe(true)
    expect(isSingableFrequency(440)).toBe(true)
    expect(isSingableFrequency(40)).toBe(false)
    expect(isSingableFrequency(2000)).toBe(false)
  })

  it('formats cents nicely', () => {
    expect(formatCents(0)).toBe('0¢')
    expect(formatCents(12.4)).toBe('+12¢')
    expect(formatCents(-8.7)).toBe('-9¢')
  })

  it('produces beginner-friendly tuning cues', () => {
    expect(getTuningCue(0)).toEqual({ direction: 'in-tune', symbol: '✓', label: 'On pitch' })
    expect(getTuningCue(10)).toEqual({ direction: 'in-tune', symbol: '✓', label: 'On pitch' })
    expect(getTuningCue(-18)).toEqual({ direction: 'flat', symbol: '↓', label: 'Flat' })
    expect(getTuningCue(25)).toEqual({ direction: 'sharp', symbol: '↑', label: 'Sharp' })
  })

  it('smooths frequencies and guards isolated octave jumps', () => {
    expect(medianFrequency([440, 446, 442])).toBe(442)
    expect(medianFrequency([])).toBeNull()

    const smoother = createPitchSmoother(3)
    expect(smoother.push(440)).toBe(440)
    expect(smoother.push(442)).toBe(441)
    // Isolated octave jump up to 880 Hz should be ignored on the first frame.
    expect(smoother.push(880)).toBe(441)
    // Back to normal singing pitch stays smooth.
    expect(smoother.push(444)).toBe(442)

    // Confirmed octave jump (2 consecutive frames) is accepted cleanly.
    expect(smoother.push(880)).toBe(442)
    expect(smoother.push(884)).toBe(884)

    smoother.reset()
    expect(smoother.push(261.63)).toBe(261.63)
  })

  it('calibrates noise gate within sensible bounds', () => {
    expect(calibrateNoiseGate([]).gateRms).toBe(0.015)

    // Very quiet headset mic floors at minBound.
    const quiet = calibrateNoiseGate([0.001, 0.002, 0.002, 0.0015, 0.0025])
    expect(quiet.gateRms).toBe(0.008)

    // Noisy room lifts the gate above default 0.015.
    const noisy = calibrateNoiseGate([0.02, 0.022, 0.025, 0.024, 0.026, 0.023, 0.021])
    expect(noisy.gateRms).toBeGreaterThan(0.035)
    expect(noisy.gateRms).toBeLessThanOrEqual(0.08)

    // Extremely loud room clamps at maxBound.
    const loud = calibrateNoiseGate([0.12, 0.14, 0.15, 0.11])
    expect(loud.gateRms).toBe(0.08)
  })
})
