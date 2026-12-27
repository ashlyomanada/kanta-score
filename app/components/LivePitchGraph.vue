<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { midiToNoteName } from '~/utils/pitch'

export interface PitchGraphPoint {
  timestampMs: number
  midiFloat: number | null
  cents: number | null
}

const props = defineProps<{
  points: PitchGraphPoint[]
  paused?: boolean
  windowMs?: number
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const containerRef = ref<HTMLElement | null>(null)
let resizeObserver: ResizeObserver | null = null

function getToneColor(absCents: number): string {
  if (absCents <= 15) return '#34d399'
  if (absCents <= 30) return '#fbbf24'
  return '#ff6b4a'
}

function draw() {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return

  const rect = container.getBoundingClientRect()
  const width = Math.max(200, Math.floor(rect.width))
  const height = Math.max(140, Math.floor(rect.height))
  const dpr = Math.min(window.devicePixelRatio || 1, 2)

  if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
    canvas.width = width * dpr
    canvas.height = height * dpr
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, width, height)

  const windowMs = props.windowMs ?? 5000
  const padLeft = 42
  const padRight = 12
  const padTop = 14
  const padBottom = 14
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const now = props.points.length > 0 ? props.points[props.points.length - 1]!.timestampMs : performance.now()
  const minTime = now - windowMs

  const visible = props.points.filter((p) => p.timestampMs >= minTime)
  const voicedMidis = visible
    .map((p) => p.midiFloat)
    .filter((v): v is number => v !== null && Number.isFinite(v))

  let minMidi = 53 // F3
  let maxMidi = 69 // A4
  if (voicedMidis.length > 0) {
    const low = Math.min(...voicedMidis)
    const high = Math.max(...voicedMidis)
    const center = (low + high) / 2
    const span = Math.max(12, high - low + 4)
    minMidi = Math.floor(center - span / 2)
    maxMidi = Math.ceil(center + span / 2)
  }

  const midiRange = Math.max(1, maxMidi - minMidi)

  const yForMidi = (midi: number) =>
    padTop + ((maxMidi - midi) / midiRange) * plotH
  const xForTime = (t: number) =>
    padLeft + ((t - minTime) / windowMs) * plotW

  // Horizontal semitone grid lines.
  ctx.font = '500 10px "JetBrains Mono", monospace'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'

  const labelStep = midiRange > 16 ? 3 : 2
  for (let m = minMidi; m <= maxMidi; m++) {
    const y = yForMidi(m)
    const isMajor = m % labelStep === 0 || m % 12 === 0
    ctx.beginPath()
    ctx.moveTo(padLeft, y)
    ctx.lineTo(width - padRight, y)
    ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.035)'
    ctx.lineWidth = 1
    ctx.stroke()

    if (isMajor) {
      ctx.fillStyle = '#69748f'
      ctx.fillText(midiToNoteName(m), padLeft - 8, y)
    }
  }

  // Empty/paused guidance line.
  if (voicedMidis.length === 0) {
    ctx.fillStyle = 'rgba(154, 164, 189, 0.7)'
    ctx.font = '500 13px "Inter", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(
      props.paused ? 'Scoring paused — press play to continue' : 'Sing a note to see your live pitch line',
      padLeft + plotW / 2,
      padTop + plotH / 2,
    )
    ctx.restore()
    return
  }

  // Draw pitch trace segments with gaps when unvoiced.
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  let prev: PitchGraphPoint | null = null
  for (const pt of visible) {
    if (pt.midiFloat === null || pt.cents === null) {
      prev = null
      continue
    }

    const x = xForTime(pt.timestampMs)
    const y = yForMidi(pt.midiFloat)
    const color = getToneColor(Math.abs(pt.cents))

    if (prev && prev.midiFloat !== null && pt.timestampMs - prev.timestampMs <= 200) {
      ctx.beginPath()
      ctx.moveTo(xForTime(prev.timestampMs), yForMidi(prev.midiFloat))
      ctx.lineTo(x, y)
      ctx.strokeStyle = color
      ctx.stroke()
    } else {
      ctx.beginPath()
      ctx.arc(x, y, 2.5, 0, Math.PI * 2)
      ctx.fillStyle = color
      ctx.fill()
    }

    prev = pt
  }

  // Highlight the latest voiced dot.
  const latest = [...visible].reverse().find((p) => p.midiFloat !== null && p.cents !== null)
  if (latest && latest.midiFloat !== null && latest.cents !== null) {
    const lx = xForTime(latest.timestampMs)
    const ly = yForMidi(latest.midiFloat)
    const color = getToneColor(Math.abs(latest.cents))
    ctx.beginPath()
    ctx.arc(lx, ly, 6, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(lx, ly, 4, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
  }

  ctx.restore()
}

watch(() => [props.points.length, props.paused], draw)

onMounted(() => {
  draw()
  if (containerRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(draw)
    resizeObserver.observe(containerRef.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})
</script>

<template>
  <div ref="containerRef" class="pitch-graph-wrap">
    <canvas ref="canvasRef" class="pitch-graph-canvas" aria-label="Live pitch graph" role="img" />
    <div class="pitch-legend" aria-hidden="true">
      <span class="legend-item"><i class="dot dot-mint" />In tune</span>
      <span class="legend-item"><i class="dot dot-amber" />Close</span>
      <span class="legend-item"><i class="dot dot-coral" />Off</span>
    </div>
  </div>
</template>

<style scoped>
.pitch-graph-wrap {
  position: relative;
  width: 100%;
  height: 170px;
  border-radius: var(--radius-md);
  background: #0d111b;
  border: 1px solid var(--border);
  overflow: hidden;
}

.pitch-graph-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.pitch-legend {
  position: absolute;
  top: 8px;
  right: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.7rem;
  color: var(--text-subtle);
  pointer-events: none;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.dot-mint {
  background: var(--mint);
}

.dot-amber {
  background: var(--amber);
}

.dot-coral {
  background: var(--accent);
}
</style>
