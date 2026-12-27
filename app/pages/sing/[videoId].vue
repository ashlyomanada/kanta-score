<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { PitchGraphPoint } from '~/components/LivePitchGraph.vue'
import { useDocumentPiP, type PiPHudState } from '~/composables/useDocumentPiP'
import { useHistory } from '~/composables/useHistory'
import { usePitchDetector } from '~/composables/usePitchDetector'
import { useSessionResult } from '~/composables/useSessionResult'
import { useYouTubeMetadata } from '~/composables/useYouTubeMetadata'
import { useYouTubePlayer } from '~/composables/useYouTubePlayer'
import { formatCents, getTuningCue } from '~/utils/pitch'
import { SCORING_CONFIG, calculateFreeSingScore, type PitchSample } from '~/utils/scoring'
import { isValidYouTubeId } from '~/utils/youtube'

const route = useRoute()
const router = useRouter()

const videoId = computed(() => String(route.params.videoId ?? ''))
const isValidId = computed(() => isValidYouTubeId(videoId.value))
const youtubeWatchUrl = computed(() => `https://www.youtube.com/watch?v=${videoId.value}`)

const playerMountRef = ref<HTMLElement | null>(null)
const hasConfirmedHeadphones = ref(false)
const hasFinished = ref(false)
const thumbBroken = ref(false)

// Mode: 'embed' (YouTube IFrame API) or 'manual' (open YouTube in separate tab & control here).
const mode = ref<'embed' | 'manual'>('embed')
const manualScoring = ref(false)
const manualHasStarted = ref(false)
const manualElapsedMs = ref(0)
let manualTimerId: number | null = null
let manualLastTickMs = 0

// Raw samples collected ONLY while scoring is active and mic is live.
const collectedSamples = shallowRef<PitchSample[]>([])
const voicedSampleCount = ref(0)
const graphPoints = shallowRef<PitchGraphPoint[]>([])

const { setResult } = useSessionResult()
const { addEntry } = useHistory()
const { metadata: ytMetadata, fetchMetadata } = useYouTubeMetadata()

const {
  status: playerStatus,
  videoTitle,
  error: playerError,
  apiLoadError,
  isPlaying: isPlayerPlaying,
  isPausedOrBuffering,
  init: initPlayer,
  pause: pausePlayer,
  destroy: destroyPlayer,
} = useYouTubePlayer(playerMountRef, videoId, {
  onEnded: () => {
    if (mode.value === 'embed') {
      void finishSession('ended')
    }
  },
})

const {
  status: micStatus,
  errorMessage: micError,
  rmsLevel,
  currentPitch,
  rawMicMode,
  sampleRate,
  isLowSampleRate,
  noiseGateRms,
  isCalibrating,
  calibrationProgress,
  hasCalibrated,
  isActive: isMicActive,
  start: startMic,
  stop: stopMic,
  setRawMicMode,
  calibrateNoise,
  resetCalibration,
} = usePitchDetector({
  onSample: (sample, pitch, voiced) => {
    const active =
      mode.value === 'manual' ? manualScoring.value : isPlayerPlaying.value
    if (!active || hasFinished.value) {
      return
    }

    collectedSamples.value.push(sample)
    if (voiced) {
      voicedSampleCount.value++
    }

    const nextPoints = graphPoints.value.slice(-160)
    nextPoints.push({
      timestampMs: sample.timestampMs,
      midiFloat: pitch ? pitch.midiFloat : null,
      cents: pitch ? pitch.cents : null,
    })
    graphPoints.value = nextPoints
  },
})

const displayTitle = computed(
  () => videoTitle.value || ytMetadata.value?.title || 'Karaoke Session',
)

const isScoringActive = computed(() => {
  if (!isMicActive.value || isCalibrating.value || hasFinished.value) return false
  return mode.value === 'manual' ? manualScoring.value : isPlayerPlaying.value
})

const isScoringPaused = computed(() => {
  if (!isMicActive.value || hasFinished.value) return false
  if (mode.value === 'manual') {
    return manualHasStarted.value && !manualScoring.value
  }
  return isPausedOrBuffering.value
})

const statusBadge = computed(() => {
  if (mode.value === 'embed' && playerStatus.value === 'error') {
    return { label: 'Video error', cls: 'badge-error' }
  }
  if (micStatus.value === 'unsupported') {
    return { label: 'Browser unsupported', cls: 'badge-error' }
  }
  if (micStatus.value === 'denied') {
    return { label: 'Mic denied', cls: 'badge-error' }
  }
  if (micStatus.value === 'disconnected') {
    return { label: 'Mic disconnected', cls: 'badge-error' }
  }
  if (micStatus.value === 'no-device' || micStatus.value === 'error') {
    return { label: 'Mic issue', cls: 'badge-error' }
  }
  if (isCalibrating.value) {
    return { label: 'Calibrating mic…', cls: 'badge-info' }
  }
  if (isScoringActive.value) {
    return { label: 'Listening & scoring', cls: 'badge-live' }
  }
  if (mode.value === 'manual') {
    if (manualHasStarted.value && !manualScoring.value) {
      return { label: 'Manual mode · Paused', cls: 'badge-paused' }
    }
    if (isMicActive.value) {
      return { label: 'Manual mode · Ready', cls: 'badge-info' }
    }
    return { label: 'Manual mode · Waiting for mic', cls: 'badge-muted' }
  }
  if (playerStatus.value === 'buffering' && isMicActive.value) {
    return { label: 'Scoring paused · Buffering', cls: 'badge-paused' }
  }
  if (playerStatus.value === 'paused' && isMicActive.value) {
    return { label: 'Scoring paused · Video paused', cls: 'badge-paused' }
  }
  if (isMicActive.value) {
    return { label: 'Mic ready · Press play', cls: 'badge-info' }
  }
  return { label: 'Waiting for mic', cls: 'badge-muted' }
})

const formattedManualTime = computed(() => {
  const totalSec = Math.floor(manualElapsedMs.value / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
})

const tuningCue = computed(() => {
  if (!isScoringActive.value || !currentPitch.value) return null
  return getTuningCue(currentPitch.value.cents)
})

const centsMarkerPercent = computed(() => {
  if (!currentPitch.value) return 50
  const clamped = Math.max(-50, Math.min(50, currentPitch.value.cents))
  return 50 + clamped
})

const centsTone = computed<'good' | 'close' | 'off' | 'neutral'>(() => {
  if (!isScoringActive.value || !currentPitch.value) return 'neutral'
  const abs = Math.abs(currentPitch.value.cents)
  if (abs <= 15) return 'good'
  if (abs <= 30) return 'close'
  return 'off'
})

const rmsPercent = computed(() => {
  const scaled = Math.min(1, rmsLevel.value / 0.25)
  return Math.round(Math.pow(scaled, 0.7) * 100)
})

const calibrationPercent = computed(() => Math.round(calibrationProgress.value * 100))

function buildPiPState(): PiPHudState {
  let statusLabel = 'Ready'
  let statusTone: PiPHudState['statusTone'] = 'ready'
  if (isScoringActive.value) {
    statusLabel = 'Scoring'
    statusTone = 'live'
  } else if (isScoringPaused.value) {
    statusLabel = 'Paused'
    statusTone = 'paused'
  } else if (!isMicActive.value) {
    statusLabel = 'Mic off'
    statusTone = 'paused'
  }

  return {
    statusLabel,
    statusTone,
    noteName: isScoringActive.value && currentPitch.value ? currentPitch.value.noteName : '—',
    centsText:
      isScoringActive.value && currentPitch.value
        ? formatCents(currentPitch.value.cents)
        : '',
    cueText: tuningCue.value
      ? `${tuningCue.value.symbol} ${tuningCue.value.label}`
      : isScoringPaused.value
        ? 'Paused'
        : isMicActive.value
          ? 'Waiting'
          : 'Enable mic',
    cueTone: centsTone.value,
    markerPercent: centsMarkerPercent.value,
    rmsPercent: rmsPercent.value,
    timerText: formattedManualTime.value,
    primaryActionLabel: !manualScoring.value
      ? manualHasStarted.value
        ? 'Resume'
        : 'Start'
      : 'Pause',
    canToggleScoring: isMicActive.value && !isCalibrating.value,
  }
}

const pip = useDocumentPiP({
  onToggleScoring: () => {
    if (!isMicActive.value || isCalibrating.value) return
    if (manualScoring.value) {
      pauseManualScoring()
    } else {
      startOrResumeManualScoring()
    }
  },
  onFinish: () => {
    void finishSession('finished')
  },
})

const {
  isSupported: isPiPSupported,
  isOpen: isPiPOpen,
  error: pipError,
  open: openPiP,
  update: updatePiP,
  close: closePiP,
} = pip

watch(
  [
    isScoringActive,
    isScoringPaused,
    isMicActive,
    currentPitch,
    rmsPercent,
    formattedManualTime,
    manualScoring,
    manualHasStarted,
    isCalibrating,
  ],
  () => {
    if (isPiPOpen.value) {
      updatePiP(buildPiPState())
    }
  },
)

function stopManualTimer() {
  if (manualTimerId !== null) {
    window.clearInterval(manualTimerId)
    manualTimerId = null
  }
}

function startManualTimer() {
  stopManualTimer()
  manualLastTickMs = performance.now()
  manualTimerId = window.setInterval(() => {
    const now = performance.now()
    manualElapsedMs.value += now - manualLastTickMs
    manualLastTickMs = now
  }, 200)
}

function resetSessionData() {
  collectedSamples.value = []
  voicedSampleCount.value = 0
  graphPoints.value = []
  manualElapsedMs.value = 0
  manualHasStarted.value = false
  manualScoring.value = false
  stopManualTimer()
  hasFinished.value = false
}

function enterManualMode(openVideo = false) {
  pausePlayer()
  destroyPlayer()
  mode.value = 'manual'
  resetSessionData()

  if (openVideo && typeof window !== 'undefined') {
    window.open(youtubeWatchUrl.value, '_blank', 'noopener,noreferrer')
  }
}

async function exitManualMode() {
  closePiP()
  mode.value = 'embed'
  resetSessionData()
  await nextTick()
  if (isValidId.value) {
    void initPlayer()
  }
}

async function togglePiP() {
  if (isPiPOpen.value) {
    closePiP()
  } else {
    await openPiP(buildPiPState())
  }
}

async function enableMic() {
  hasConfirmedHeadphones.value = true
  await startMic()
}

async function handleCalibrate() {
  const wasManualScoring = manualScoring.value
  if (wasManualScoring) {
    pauseManualScoring()
  }
  await calibrateNoise(2500)
}

function startOrResumeManualScoring() {
  if (!isMicActive.value || isCalibrating.value) return
  manualHasStarted.value = true
  manualScoring.value = true
  startManualTimer()
}

function pauseManualScoring() {
  manualScoring.value = false
  stopManualTimer()
}

async function finishSession(reason: 'ended' | 'finished' = 'finished') {
  if (hasFinished.value) return
  hasFinished.value = true

  closePiP()
  stopManualTimer()
  manualScoring.value = false
  pausePlayer()
  stopMic()

  const scoreResult = calculateFreeSingScore(collectedSamples.value, {
    ...SCORING_CONFIG,
    minRms: noiseGateRms.value,
  })
  const title =
    videoTitle.value || ytMetadata.value?.title || `YouTube (${videoId.value})`
  const thumbnailUrl = ytMetadata.value?.thumbnailUrl

  setResult({
    videoId: videoId.value,
    title,
    thumbnailUrl,
    endedReason: reason,
    mode: mode.value,
    result: scoreResult,
    createdAt: new Date().toISOString(),
  })

  if (scoreResult.enoughSinging) {
    addEntry({
      videoId: videoId.value,
      title,
      thumbnailUrl,
      total: scoreResult.total,
      breakdown: scoreResult.breakdown,
      tip: scoreResult.tip,
      voicedDurationMs: scoreResult.stats.voicedDurationMs,
      heldNoteCount: scoreResult.stats.heldNoteCount,
    })
  }

  await router.push('/results')
}

function retryPlayer() {
  void initPlayer()
}

watch(videoId, () => {
  if (isValidId.value) {
    closePiP()
    thumbBroken.value = false
    mode.value = 'embed'
    resetSessionData()
    void initPlayer()
    void fetchMetadata(videoId.value)
  }
})

// Pause the manual timer automatically if the mic stops unexpectedly.
watch(isMicActive, (active) => {
  if (!active && manualScoring.value) {
    pauseManualScoring()
  }
})

onMounted(() => {
  if (isValidId.value) {
    void initPlayer()
    void fetchMetadata(videoId.value)
  }
})

onBeforeUnmount(() => {
  stopManualTimer()
  closePiP()
})
</script>

<template>
  <div v-if="!isValidId" class="card sing-error-card">
    <h1>Invalid YouTube video ID</h1>
    <p class="muted">
      The link you opened doesn’t contain a valid 11-character YouTube video ID.
    </p>
    <NuxtLink to="/" class="btn btn-primary">Back to Home</NuxtLink>
  </div>

  <div v-else class="sing-stack">
    <div class="sing-header">
      <div class="sing-title-group">
        <NuxtLink to="/" class="back-link">← Change song</NuxtLink>
        <h1 class="sing-title">
          {{ displayTitle }}
        </h1>
        <p v-if="ytMetadata?.authorName" class="subtle sing-author">
          {{ ytMetadata.authorName }}
        </p>
      </div>
      <span class="badge" :class="statusBadge.cls">
        <span class="badge-dot" aria-hidden="true" />
        {{ statusBadge.label }}
      </span>
    </div>

    <!-- EMBED MODE: YouTube player always visible, with NOTHING layered over it -->
    <template v-if="mode === 'embed'">
      <section class="player-shell" aria-label="YouTube karaoke player">
        <div ref="playerMountRef" class="player-frame" />
      </section>

      <!-- Player errors sit strictly OUTSIDE the player frame -->
      <div v-if="playerError" class="alert alert-error" role="alert">
        <span class="alert-title">{{ playerError.title }}</span>
        <span>{{ playerError.message }}</span>
        <div class="alert-actions">
          <button
            type="button"
            class="btn btn-primary"
            @click="enterManualMode(false)"
          >
            Use Manual Mode
          </button>
          <button
            v-if="playerError.canRetry"
            type="button"
            class="btn btn-secondary"
            @click="retryPlayer"
          >
            Try again
          </button>
          <NuxtLink to="/" class="btn btn-ghost">Pick another song</NuxtLink>
        </div>
      </div>

      <div v-else-if="apiLoadError" class="alert alert-error" role="alert">
        <span class="alert-title">Could not load YouTube player</span>
        <span>{{ apiLoadError }}</span>
        <div class="alert-actions">
          <button type="button" class="btn btn-primary" @click="enterManualMode(false)">
            Use Manual Mode
          </button>
          <button type="button" class="btn btn-secondary" @click="retryPlayer">Retry</button>
          <NuxtLink to="/" class="btn btn-ghost">Back to Home</NuxtLink>
        </div>
      </div>

      <div v-else class="mode-switch-row">
        <span class="subtle mode-hint">Video blocked or won’t play?</span>
        <button type="button" class="mode-switch-btn" @click="enterManualMode(false)">
          Switch to Manual Mode
        </button>
      </div>
    </template>

    <!-- MANUAL MODE: Open video on YouTube in a separate tab/window, score here -->
    <section v-else class="card manual-card" aria-labelledby="manual-title">
      <div class="manual-head">
        <div class="manual-title-wrap">
          <img
            v-if="ytMetadata?.thumbnailUrl && !thumbBroken"
            :src="ytMetadata.thumbnailUrl"
            :alt="displayTitle"
            class="manual-thumb"
            @error="thumbBroken = true"
          />
          <div>
            <span class="badge badge-info">No-embed · Manual Mode</span>
            <h2 id="manual-title" class="manual-title">Play on YouTube &amp; score here</h2>
            <p class="muted manual-copy">
              Open the karaoke video in another tab, wear headphones, then tap <strong>Start scoring</strong> when you sing.
            </p>
          </div>
        </div>
        <button type="button" class="btn btn-ghost manual-back-btn" @click="exitManualMode">
          Try embedded player
        </button>
      </div>

      <div class="manual-actions">
        <a
          :href="youtubeWatchUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-secondary manual-open-btn"
        >
          Open video on YouTube ↗
        </a>
        <button
          v-if="isPiPSupported"
          type="button"
          class="btn btn-secondary"
          @click="togglePiP"
        >
          {{ isPiPOpen ? 'Close mini-HUD' : 'Pop out mini-HUD' }}
        </button>
        <div class="manual-timer mono" aria-label="Active scoring time">
          <span class="subtle">Scored</span>
          <strong>{{ formattedManualTime }}</strong>
        </div>
      </div>

      <p v-if="pipError" class="pip-hint">{{ pipError }}</p>
      <p v-else-if="!isPiPSupported" class="subtle pip-hint">
        Tip: Use Chrome or Edge for a floating mini-HUD while singing on another tab.
      </p>

      <div v-if="isMicActive" class="manual-transport">
        <button
          v-if="!manualScoring"
          type="button"
          class="btn btn-primary manual-transport-btn"
          :disabled="isCalibrating"
          @click="startOrResumeManualScoring"
        >
          {{ manualHasStarted ? 'Resume scoring' : 'Start scoring' }}
        </button>
        <button
          v-else
          type="button"
          class="btn btn-secondary manual-transport-btn"
          @click="pauseManualScoring"
        >
          Pause scoring
        </button>
        <button
          type="button"
          class="btn btn-danger"
          @click="finishSession('finished')"
        >
          Finish &amp; score
        </button>
      </div>
    </section>

    <!-- Browser unsupported error -->
    <div v-if="micStatus === 'unsupported'" class="alert alert-error" role="alert">
      <span class="alert-title">Browser not supported</span>
      <span>{{ micError }}</span>
    </div>

    <!-- Step 1: Headphones reminder before asking for mic permission -->
    <section
      v-else-if="!hasConfirmedHeadphones || micStatus === 'idle'"
      class="card headphone-card"
      aria-labelledby="headphone-title"
    >
      <div class="headphone-copy">
        <span class="headphone-icon" aria-hidden="true">🎧</span>
        <div>
          <h2 id="headphone-title">Put on headphones first</h2>
          <p class="muted">
            Headphones keep the karaoke music out of your mic so we can use raw audio for cleaner pitch detection.
          </p>
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-full" @click="enableMic">
        I’m wearing headphones — Allow mic
      </button>
    </section>

    <!-- Mic requesting state -->
    <div v-else-if="micStatus === 'requesting'" class="card-subtle">
      <p class="muted">Waiting for microphone permission from your browser…</p>
    </div>

    <!-- Mic permission denied / missing / disconnected / error -->
    <div
      v-else-if="
        micStatus === 'denied' ||
        micStatus === 'no-device' ||
        micStatus === 'disconnected' ||
        micStatus === 'error'
      "
      class="alert alert-error"
      role="alert"
    >
      <span class="alert-title">
        {{
          micStatus === 'denied'
            ? 'Microphone permission denied'
            : micStatus === 'no-device'
              ? 'No microphone detected'
              : micStatus === 'disconnected'
                ? 'Microphone disconnected'
                : 'Microphone error'
        }}
      </span>
      <span>{{ micError }}</span>
      <div class="alert-actions">
        <button type="button" class="btn btn-secondary" @click="enableMic">
          Try mic again
        </button>
      </div>
    </div>

    <!-- Low sample rate warning (common with Bluetooth hands-free mode) -->
    <div v-if="isMicActive && isLowSampleRate" class="alert alert-warn" role="status">
      <span class="alert-title">Low mic sample rate ({{ sampleRate }} Hz)</span>
      <span>
        Your headset may be in Bluetooth call mode, which reduces pitch accuracy. A wired or laptop mic usually scores cleaner.
      </span>
    </div>

    <!-- Live pitch HUD -->
    <section class="card pitch-hud" aria-label="Live pitch monitor">
      <div class="hud-top">
        <div class="note-readout">
          <div class="note-primary">
            <span class="note-label">Current note</span>
            <span class="note-value mono" :class="`tone-${centsTone}`">
              {{ isScoringActive && currentPitch ? currentPitch.noteName : '—' }}
            </span>
          </div>
          <div class="note-sub">
            <span v-if="tuningCue" class="cue-pill" :class="`tone-${centsTone}`">
              {{ tuningCue.symbol }} {{ tuningCue.label }}
            </span>
            <span class="note-cents mono muted">
              {{
                isCalibrating
                  ? 'Calibrating…'
                  : isScoringActive && currentPitch
                    ? formatCents(currentPitch.cents)
                    : isScoringPaused
                      ? 'Paused'
                      : 'Waiting'
              }}
            </span>
          </div>
        </div>

        <div class="tuning-strip" aria-label="Cents from nearest semitone">
          <div class="tuning-scale mono">
            <span>↓ Flat</span>
            <span>On pitch</span>
            <span>Sharp ↑</span>
          </div>
          <div class="tuning-track">
            <div class="tuning-center" />
            <div
              v-if="isScoringActive && currentPitch"
              class="tuning-marker"
              :class="`bg-${centsTone}`"
              :style="{ left: `${centsMarkerPercent}%` }"
            />
          </div>
        </div>
      </div>

      <LivePitchGraph :points="graphPoints" :paused="isScoringPaused" />

      <MicLevelMeter :rms="rmsLevel" :active="isMicActive" :gate-rms="noiseGateRms" />

      <!-- Mic DSP & calibration controls -->
      <div v-if="isMicActive" class="mic-tools">
        <div class="dsp-toggle" role="group" aria-label="Microphone processing mode">
          <button
            type="button"
            class="dsp-btn"
            :class="{ 'is-selected': rawMicMode }"
            @click="setRawMicMode(true)"
          >
            Raw mic (headphones)
          </button>
          <button
            type="button"
            class="dsp-btn"
            :class="{ 'is-selected': !rawMicMode }"
            @click="setRawMicMode(false)"
          >
            Noise filter (speakers)
          </button>
        </div>

        <div class="calibrate-controls">
          <button
            type="button"
            class="btn btn-secondary calibrate-btn"
            :disabled="isCalibrating"
            @click="handleCalibrate"
          >
            {{ isCalibrating ? `Stay quiet (${calibrationPercent}%)` : hasCalibrated ? 'Recalibrate mic' : 'Calibrate noise' }}
          </button>
          <button
            v-if="hasCalibrated && !isCalibrating"
            type="button"
            class="btn btn-ghost reset-cal-btn"
            @click="resetCalibration"
          >
            Reset
          </button>
        </div>
      </div>

      <div v-if="isCalibrating" class="cal-bar-wrap" aria-live="polite">
        <div class="cal-bar-track">
          <div class="cal-bar-fill" :style="{ width: `${calibrationPercent}%` }" />
        </div>
        <span class="subtle cal-hint">Stay quiet for 2.5 seconds so we can measure your room noise floor.</span>
      </div>
      <p v-else-if="hasCalibrated && isMicActive" class="subtle cal-hint mono">
        Noise gate calibrated: {{ noiseGateRms.toFixed(4) }} RMS
      </p>

      <div class="hud-footer">
        <span class="subtle hud-meta mono">
          Voiced frames: {{ voicedSampleCount }}
        </span>
        <button type="button" class="btn btn-primary" @click="finishSession('finished')">
          Finish &amp; score
        </button>
      </div>
    </section>

    <div v-if="isScoringPaused" class="alert alert-warn" role="status">
      <span class="alert-title">Scoring paused</span>
      <span v-if="mode === 'manual'">
        Tap <strong>Resume scoring</strong> when you’re ready to keep singing.
      </span>
      <span v-else>
        {{ playerStatus === 'buffering' ? 'The video is buffering.' : 'The video is paused.' }}
        Scoring will resume automatically when playback continues.
      </span>
    </div>
  </div>
</template>

<style scoped>
.sing-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sing-error-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
}

.sing-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}

.sing-title-group {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.back-link {
  font-size: 0.82rem;
  color: var(--text-muted);
}

.back-link:hover {
  color: var(--text);
}

.sing-title {
  font-size: clamp(1.15rem, 4vw, 1.5rem);
  word-break: break-word;
}

.sing-author {
  font-size: 0.82rem;
}

.player-shell {
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-lg);
  overflow: hidden;
  background: #000;
  border: 1px solid var(--border);
  box-shadow: var(--shadow-card);
}

.player-frame {
  width: 100%;
  height: 100%;
}

.player-frame :deep(iframe) {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}

.mode-switch-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  font-size: 0.82rem;
  margin-top: -4px;
}

.mode-switch-btn {
  background: none;
  border: 0;
  padding: 2px 4px;
  color: var(--cyan);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.mode-switch-btn:hover {
  color: #7dd3fc;
}

.manual-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  border-color: rgba(56, 189, 248, 0.28);
}

.manual-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.manual-title-wrap {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  min-width: 0;
  flex: 1;
}

.manual-thumb {
  width: 96px;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  flex-shrink: 0;
  background: #000;
}

.manual-title {
  font-size: 1.18rem;
  margin-top: 8px;
}

.manual-copy {
  font-size: 0.88rem;
  margin-top: 4px;
  max-width: 50ch;
}

.manual-back-btn {
  font-size: 0.82rem;
  padding: 6px 10px;
}

.manual-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.manual-open-btn {
  flex: 1;
  min-width: 200px;
}

.manual-timer {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  min-height: 46px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  font-size: 0.92rem;
}

.pip-hint {
  font-size: 0.8rem;
  color: var(--text-subtle);
}

.manual-transport {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}

.manual-transport-btn {
  flex: 1;
  min-width: 150px;
}

.alert-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.headphone-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  border-color: rgba(56, 189, 248, 0.25);
}

.headphone-copy {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.headphone-icon {
  font-size: 1.7rem;
  line-height: 1;
  flex-shrink: 0;
}

.headphone-copy h2 {
  font-size: 1.08rem;
  margin-bottom: 4px;
}

.headphone-copy p {
  font-size: 0.9rem;
}

.pitch-hud {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hud-top {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.note-readout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.note-primary {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.note-sub {
  display: flex;
  align-items: center;
  gap: 8px;
}

.note-label {
  font-size: 0.78rem;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.note-value {
  font-size: 2.05rem;
  font-weight: 700;
  line-height: 1;
  min-width: 2.6ch;
}

.cue-pill {
  font-size: 0.8rem;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.06);
}

.note-cents {
  font-size: 0.92rem;
}

.tone-good {
  color: var(--mint);
}

.tone-close {
  color: var(--amber);
}

.tone-off {
  color: var(--accent);
}

.tone-neutral {
  color: var(--text-subtle);
}

.tuning-strip {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}

.tuning-scale {
  display: flex;
  justify-content: space-between;
  font-size: 0.7rem;
  color: var(--text-subtle);
}

.tuning-track {
  position: relative;
  height: 12px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.08);
}

.tuning-center {
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  transform: translateX(-50%);
  background: rgba(52, 211, 153, 0.55);
}

.tuning-marker {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  transition: left 60ms linear;
  box-shadow: 0 0 0 2px #0b0d14;
}

.bg-good {
  background: var(--mint);
}

.bg-close {
  background: var(--amber);
}

.bg-off {
  background: var(--accent);
}

.mic-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.dsp-toggle {
  display: inline-flex;
  padding: 3px;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  gap: 3px;
}

.dsp-btn {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  padding: 7px 10px;
  border-radius: 7px;
  font-size: 0.78rem;
  font-weight: 600;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.dsp-btn.is-selected {
  background: rgba(255, 255, 255, 0.12);
  color: var(--text);
}

.calibrate-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.calibrate-btn {
  min-height: 36px;
  padding: 6px 12px;
  font-size: 0.8rem;
}

.reset-cal-btn {
  font-size: 0.78rem;
}

.cal-bar-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cal-bar-track {
  height: 6px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.cal-bar-fill {
  height: 100%;
  background: var(--cyan);
  transition: width 80ms linear;
}

.cal-hint {
  font-size: 0.78rem;
}

.hud-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 4px;
}

.hud-meta {
  font-size: 0.8rem;
}

@media (max-width: 480px) {
  .manual-title-wrap {
    flex-direction: column;
    gap: 10px;
  }

  .manual-thumb {
    width: 128px;
  }
}

@media (min-width: 640px) {
  .hud-top {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
  }

  .note-readout {
    justify-content: flex-start;
    gap: 16px;
  }

  .tuning-strip {
    max-width: 280px;
  }
}
</style>
