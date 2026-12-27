<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useSessionResult, type SessionResultPayload } from '~/composables/useSessionResult'

const { getResult } = useSessionResult()
const payload = ref<SessionResultPayload | null>(null)
const thumbBroken = ref(false)

onMounted(() => {
  payload.value = getResult()
})

const scoreLabel = computed(() => {
  if (!payload.value || !payload.value.result.enoughSinging) return ''
  const s = payload.value.result.total
  if (s >= 90) return 'Outstanding control'
  if (s >= 78) return 'Solid performance'
  if (s >= 62) return 'Good start'
  return 'Keep practicing'
})

const breakdownRows = computed(() => {
  if (!payload.value || !payload.value.result.enoughSinging) return []
  const b = payload.value.result.breakdown
  return [
    { key: 'accuracy', label: 'Pitch accuracy', weight: '50%', value: b.accuracy },
    { key: 'stability', label: 'Stability', weight: '30%', value: b.stability },
    { key: 'consistency', label: 'Consistency', weight: '20%', value: b.consistency },
  ]
})

function barColor(value: number): string {
  if (value >= 80) return 'var(--mint)'
  if (value >= 60) return 'var(--amber)'
  return 'var(--accent)'
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000))
  return `${sec}s`
}
</script>

<template>
  <div v-if="!payload" class="card empty-card">
    <h1>No session result yet</h1>
    <p class="muted">Paste a YouTube karaoke link and sing along to see your score here.</p>
    <NuxtLink to="/" class="btn btn-primary">Go to Home</NuxtLink>
  </div>

  <div v-else class="results-stack">
    <section class="card score-hero">
      <img
        v-if="payload.thumbnailUrl && !thumbBroken"
        :src="payload.thumbnailUrl"
        :alt="payload.title"
        class="result-thumb"
        @error="thumbBroken = true"
      />
      <p class="subtle song-meta">
        {{ payload.title }}
        <span v-if="payload.mode === 'manual'" class="manual-tag">· Manual mode</span>
      </p>

      <template v-if="payload.result.enoughSinging">
        <span class="badge badge-live">{{ scoreLabel }}</span>
        <div class="score-display">
          <span class="score-number mono">{{ payload.result.total }}</span>
          <span class="score-denom mono">/100</span>
        </div>
        <p class="muted stats-line">
          {{ formatDuration(payload.result.stats.voicedDurationMs) }} voiced singing ·
          {{ payload.result.stats.heldNoteCount }} held notes ·
          avg offset {{ payload.result.stats.averageAbsCents }}¢
        </p>
      </template>

      <template v-else>
        <span class="badge badge-paused">Free Sing</span>
        <h1 class="insufficient-title">{{ payload.result.message }}</h1>
        <p class="muted insufficient-copy">{{ payload.result.reason }}</p>
        <p class="subtle stats-line mono">
          Captured {{ formatDuration(payload.result.stats.voicedDurationMs) }} of clear singing
        </p>
      </template>
    </section>

    <section v-if="payload.result.enoughSinging" class="card breakdown-card" aria-labelledby="breakdown-heading">
      <h2 id="breakdown-heading" class="section-title">Score breakdown</h2>
      <div class="bars-list">
        <div v-for="row in breakdownRows" :key="row.key" class="bar-row">
          <div class="bar-head">
            <span class="bar-label">
              {{ row.label }}
              <span class="subtle mono">({{ row.weight }})</span>
            </span>
            <span class="bar-value mono">{{ row.value }}</span>
          </div>
          <div class="bar-track" role="progressbar" :aria-valuenow="row.value" aria-valuemin="0" aria-valuemax="100">
            <div
              class="bar-fill"
              :style="{ width: `${row.value}%`, backgroundColor: barColor(row.value) }"
            />
          </div>
        </div>
      </div>
    </section>

    <section v-if="payload.result.enoughSinging" class="card-subtle tip-card" aria-labelledby="tip-heading">
      <h2 id="tip-heading" class="tip-title">One tip to improve</h2>
      <p class="tip-body">{{ payload.result.tip }}</p>
    </section>

    <div class="alert alert-info" role="note">
      <span class="alert-title">About Free Sing scoring</span>
      <span>
        This score measures pitch accuracy against the nearest semitone, held-note stability (with tolerance for natural vibrato), and consistency. It does <strong>not</strong> compare your singing with the song’s real melody.
      </span>
    </div>

    <div class="results-actions">
      <NuxtLink :to="`/sing/${payload.videoId}`" class="btn btn-primary">
        Sing again
      </NuxtLink>
      <NuxtLink to="/" class="btn btn-secondary">
        New song
      </NuxtLink>
      <NuxtLink to="/history" class="btn btn-ghost">
        View history
      </NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.results-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.empty-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
}

.score-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 12px;
  padding: 28px 20px;
}

.song-meta {
  font-size: 0.9rem;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.result-thumb {
  width: 136px;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: #000;
}

.manual-tag {
  color: var(--cyan);
  font-weight: 500;
}

.score-display {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 4px;
}

.score-number {
  font-size: clamp(4rem, 16vw, 5.5rem);
  font-weight: 700;
  line-height: 1;
  color: var(--accent);
}

.score-denom {
  font-size: 1.5rem;
  color: var(--text-subtle);
}

.insufficient-title {
  font-size: clamp(1.7rem, 6vw, 2.2rem);
}

.insufficient-copy {
  max-width: 44ch;
}

.stats-line {
  font-size: 0.84rem;
}

.section-title {
  font-size: 1.05rem;
  margin-bottom: 14px;
}

.bars-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.bar-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.bar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.92rem;
}

.bar-value {
  font-weight: 700;
}

.bar-track {
  width: 100%;
  height: 10px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  transition: width 0.35s ease;
}

.tip-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-color: rgba(255, 107, 74, 0.25);
}

.tip-title {
  font-size: 0.98rem;
  color: var(--accent);
}

.tip-body {
  color: var(--text);
  font-size: 0.95rem;
}

.results-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.results-actions .btn-primary,
.results-actions .btn-secondary {
  flex: 1;
  min-width: 140px;
}
</style>
