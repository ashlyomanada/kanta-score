<script setup lang="ts">
import { computed } from 'vue'
import { SCORING_CONFIG } from '~/utils/scoring'

const props = defineProps<{
  rms: number
  active?: boolean
  gateRms?: number
}>()

// Perceptual scaling so normal singing sits comfortably across the meter.
const percent = computed(() => {
  const scaled = Math.min(1, props.rms / 0.25)
  return Math.round(Math.pow(scaled, 0.7) * 100)
})

const effectiveGate = computed(() => props.gateRms ?? SCORING_CONFIG.minRms)

const gatePercent = computed(() => {
  const scaled = Math.min(1, effectiveGate.value / 0.25)
  return Math.round(Math.pow(scaled, 0.7) * 100)
})

const aboveGate = computed(() => props.rms >= effectiveGate.value)
</script>

<template>
  <div class="meter-wrap">
    <div class="meter-header">
      <span class="meter-label">Mic level</span>
      <span class="meter-state mono" :class="{ 'is-live': active && aboveGate }">
        {{ !active ? 'Off' : aboveGate ? 'Signal detected' : 'Quiet' }}
      </span>
    </div>
    <div
      class="meter-track"
      role="meter"
      aria-label="Microphone level"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="percent"
    >
      <div
        class="meter-fill"
        :class="{ 'is-loud': percent >= 90 }"
        :style="{ width: `${percent}%` }"
      />
      <div
        class="meter-gate"
        :style="{ left: `${gatePercent}%` }"
        title="Minimum singing threshold"
      />
    </div>
  </div>
</template>

<style scoped>
.meter-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.meter-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.78rem;
}

.meter-label {
  color: var(--text-muted);
  font-weight: 500;
}

.meter-state {
  color: var(--text-subtle);
  font-size: 0.72rem;
}

.meter-state.is-live {
  color: var(--mint);
}

.meter-track {
  position: relative;
  width: 100%;
  height: 10px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.meter-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: linear-gradient(90deg, #34d399 0%, #fbbf24 72%, #ff6b4a 100%);
  transition: width 60ms linear;
}

.meter-fill.is-loud {
  background: linear-gradient(90deg, #fbbf24 0%, #f87171 100%);
}

.meter-gate {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: rgba(255, 255, 255, 0.5);
}
</style>
