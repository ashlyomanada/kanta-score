import { PitchDetector } from 'pitchy'
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  analyzeFrequency,
  calibrateNoiseGate,
  createPitchSmoother,
  isSingableFrequency,
  type PitchInfo,
} from '~/utils/pitch'
import { SCORING_CONFIG, type PitchSample } from '~/utils/scoring'

export type MicStatus =
  | 'idle'
  | 'requesting'
  | 'active'
  | 'denied'
  | 'no-device'
  | 'disconnected'
  | 'unsupported'
  | 'error'

const FFT_SIZE = 2048

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null
  const win = window as Window & { webkitAudioContext?: typeof AudioContext }
  return window.AudioContext ?? win.webkitAudioContext ?? null
}

export function checkMicBrowserSupport(): { supported: boolean; reason: string | null } {
  if (typeof window === 'undefined') {
    return { supported: true, reason: null }
  }

  const hasAudioContext = Boolean(getAudioContextConstructor())
  const hasGetUserMedia = Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function',
  )

  if (!hasAudioContext && !hasGetUserMedia) {
    return {
      supported: false,
      reason:
        'Your browser does not support Web Audio or microphone access. Try the latest Chrome, Edge, Safari, or Firefox.',
    }
  }

  if (!hasGetUserMedia) {
    return {
      supported: false,
      reason:
        'Microphone access is unavailable in this browser or context (HTTPS or localhost is required).',
    }
  }

  if (!hasAudioContext) {
    return {
      supported: false,
      reason: 'Your browser does not support the Web Audio API needed for live pitch detection.',
    }
  }

  return { supported: true, reason: null }
}

function calculateRms(buffer: Float32Array<ArrayBuffer>): number {
  let sumSq = 0
  for (let i = 0; i < buffer.length; i++) {
    const val = buffer[i] ?? 0
    sumSq += val * val
  }
  return Math.sqrt(sumSq / buffer.length)
}

export function usePitchDetector(options: {
  onSample?: (sample: PitchSample, pitch: PitchInfo | null, isVoiced: boolean) => void
} = {}) {
  const status = ref<MicStatus>('idle')
  const errorMessage = ref<string | null>(null)
  const rmsLevel = ref(0)
  const currentPitch = ref<PitchInfo | null>(null)
  const currentClarity = ref(0)
  const isVoiced = ref(false)

  // Headphones / raw mic mode avoids browser DSP from distorting singing harmonics.
  const rawMicMode = ref(true)
  const sampleRate = ref<number | null>(null)
  const isLowSampleRate = computed(
    () => sampleRate.value !== null && sampleRate.value < 24000,
  )

  // Dynamic noise gate (updated by optional ambient calibration).
  const noiseGateRms = ref<number>(SCORING_CONFIG.minRms)
  const isCalibrating = ref(false)
  const calibrationProgress = ref(0)
  const hasCalibrated = ref(false)
  const calibratedNoiseFloor = ref<number | null>(null)

  const isSupported = computed(() => status.value !== 'unsupported')
  const isActive = computed(() => status.value === 'active')

  const smoother = createPitchSmoother(3)
  let stream: MediaStream | null = null
  let audioContext: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let sourceNode: MediaStreamAudioSourceNode | null = null
  let detector: PitchDetector<Float32Array<ArrayBuffer>> | null = null
  let timeDomainBuffer: Float32Array<ArrayBuffer> | null = null
  let rafId: number | null = null
  let lastFrameMs = 0
  let unvoicedStreak = 0
  let calibrationSamples: number[] = []
  let calibrationStartMs = 0
  let calibrationDurationMs = 2500
  let calibrationResolve: ((result: { noiseFloorRms: number; gateRms: number } | null) => void) | null = null
  let isTearingDown = false

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  function finishCalibration(cancelled: boolean) {
    if (!isCalibrating.value) return
    isCalibrating.value = false
    calibrationProgress.value = cancelled ? 0 : 1

    const resolver = calibrationResolve
    calibrationResolve = null

    if (cancelled || calibrationSamples.length === 0) {
      calibrationSamples = []
      resolver?.(null)
      return
    }

    const result = calibrateNoiseGate(calibrationSamples, {
      defaultMinRms: SCORING_CONFIG.minRms,
    })
    noiseGateRms.value = result.gateRms
    calibratedNoiseFloor.value = result.noiseFloorRms
    hasCalibrated.value = true
    calibrationSamples = []
    resolver?.(result)
  }

  function releaseAudio() {
    isTearingDown = true
    stopLoop()
    finishCalibration(true)
    smoother.reset()
    unvoicedStreak = 0

    if (sourceNode) {
      try {
        sourceNode.disconnect()
      } catch {
        // Ignore teardown issues.
      }
      sourceNode = null
    }

    if (analyser) {
      try {
        analyser.disconnect()
      } catch {
        // Ignore teardown issues.
      }
      analyser = null
    }

    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null
        track.stop()
      }
      stream = null
    }

    if (audioContext) {
      void audioContext.close().catch(() => {})
      audioContext = null
    }

    detector = null
    timeDomainBuffer = null
    sampleRate.value = null
    rmsLevel.value = 0
    currentPitch.value = null
    currentClarity.value = 0
    isVoiced.value = false
    isTearingDown = false
  }

  function loop(nowMs: number) {
    if (!analyser || !detector || !timeDomainBuffer || !audioContext) {
      return
    }

    // Throttle detection to ~30 fps for low CPU usage on mobile.
    if (nowMs - lastFrameMs >= 32) {
      lastFrameMs = nowMs
      analyser.getFloatTimeDomainData(timeDomainBuffer)

      const rms = calculateRms(timeDomainBuffer)
      rmsLevel.value = rms

      if (isCalibrating.value) {
        calibrationSamples.push(rms)
        const elapsed = nowMs - calibrationStartMs
        calibrationProgress.value = Math.min(1, elapsed / calibrationDurationMs)
        if (elapsed >= calibrationDurationMs) {
          finishCalibration(false)
        }
        currentPitch.value = null
        isVoiced.value = false
        rafId = requestAnimationFrame(loop)
        return
      }

      const [rawFrequency, clarity] = detector.findPitch(
        timeDomainBuffer,
        audioContext.sampleRate,
      )
      currentClarity.value = clarity

      const validVoice =
        rms >= noiseGateRms.value &&
        clarity >= SCORING_CONFIG.minClarity &&
        isSingableFrequency(rawFrequency)

      let frequency = rawFrequency
      let pitchInfo: PitchInfo | null = null

      if (validVoice) {
        unvoicedStreak = 0
        frequency = smoother.push(rawFrequency)
        pitchInfo = analyzeFrequency(frequency)
      } else {
        unvoicedStreak++
        if (unvoicedStreak >= 2) {
          smoother.reset()
        }
      }

      currentPitch.value = pitchInfo
      isVoiced.value = validVoice

      options.onSample?.(
        {
          timestampMs: nowMs,
          frequency,
          clarity,
          rms,
        },
        pitchInfo,
        validVoice,
      )
    }

    rafId = requestAnimationFrame(loop)
  }

  async function start(): Promise<boolean> {
    errorMessage.value = null

    const support = checkMicBrowserSupport()
    if (!support.supported) {
      status.value = 'unsupported'
      errorMessage.value = support.reason
      return false
    }

    if (status.value === 'active' && audioContext) {
      if (audioContext.state === 'suspended') {
        await audioContext.resume().catch(() => {})
      }
      return true
    }

    status.value = 'requesting'
    releaseAudio()

    try {
      const useNoiseFilter = !rawMicMode.value
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: useNoiseFilter,
          noiseSuppression: useNoiseFilter,
          autoGainControl: false,
        },
        video: false,
      })

      const AudioCtx = getAudioContextConstructor()!
      const ctx = new AudioCtx()
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }

      // Detect unplugged headsets or Bluetooth disconnects gracefully.
      const [audioTrack] = mediaStream.getAudioTracks()
      if (audioTrack) {
        audioTrack.onended = () => {
          if (isTearingDown) return
          releaseAudio()
          status.value = 'disconnected'
          errorMessage.value =
            'Your microphone was disconnected. Reconnect it and tap Try mic again.'
        }
      }

      const source = ctx.createMediaStreamSource(mediaStream)
      const analyserNode = ctx.createAnalyser()
      analyserNode.fftSize = FFT_SIZE
      analyserNode.smoothingTimeConstant = 0

      source.connect(analyserNode)

      stream = mediaStream
      audioContext = ctx
      sourceNode = source
      analyser = analyserNode
      sampleRate.value = ctx.sampleRate
      timeDomainBuffer = new Float32Array(new ArrayBuffer(analyserNode.fftSize * 4))
      detector = PitchDetector.forFloat32Array(analyserNode.fftSize)

      status.value = 'active'
      lastFrameMs = 0
      rafId = requestAnimationFrame(loop)
      return true
    } catch (err) {
      releaseAudio()
      const name = err instanceof Error ? err.name : ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        status.value = 'denied'
        errorMessage.value =
          'Microphone permission was denied. Allow mic access in your browser site settings and try again.'
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        status.value = 'no-device'
        errorMessage.value =
          'No microphone was found on this device. Connect a mic or headset and try again.'
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        status.value = 'error'
        errorMessage.value =
          'Your microphone is busy or being used by another app. Close it and try again.'
      } else {
        status.value = 'error'
        errorMessage.value =
          err instanceof Error
            ? `Could not start microphone: ${err.message}`
            : 'Could not start microphone. Please try again.'
      }
      return false
    }
  }

  async function setRawMicMode(enabled: boolean): Promise<boolean> {
    if (rawMicMode.value === enabled) return true
    rawMicMode.value = enabled
    if (status.value === 'active') {
      releaseAudio()
      status.value = 'idle'
      return start()
    }
    return true
  }

  function calibrateNoise(durationMs = 2500): Promise<{ noiseFloorRms: number; gateRms: number } | null> {
    if (status.value !== 'active') {
      return Promise.resolve(null)
    }

    finishCalibration(true)
    calibrationSamples = []
    calibrationDurationMs = durationMs
    calibrationStartMs = performance.now()
    calibrationProgress.value = 0
    isCalibrating.value = true

    return new Promise((resolve) => {
      calibrationResolve = resolve
    })
  }

  function resetCalibration() {
    finishCalibration(true)
    noiseGateRms.value = SCORING_CONFIG.minRms
    calibratedNoiseFloor.value = null
    hasCalibrated.value = false
  }

  function stop() {
    releaseAudio()
    if (status.value === 'active' || status.value === 'requesting') {
      status.value = 'idle'
    }
  }

  if (typeof window !== 'undefined') {
    const support = checkMicBrowserSupport()
    if (!support.supported) {
      status.value = 'unsupported'
      errorMessage.value = support.reason
    }
  }

  onBeforeUnmount(() => {
    releaseAudio()
  })

  return {
    status,
    errorMessage,
    rmsLevel,
    currentPitch,
    currentClarity,
    isVoiced,
    rawMicMode,
    sampleRate,
    isLowSampleRate,
    noiseGateRms,
    isCalibrating,
    calibrationProgress,
    hasCalibrated,
    calibratedNoiseFloor,
    isSupported,
    isActive,
    start,
    stop,
    setRawMicMode,
    calibrateNoise,
    resetCalibration,
  }
}
