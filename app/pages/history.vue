<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useHistory } from '~/composables/useHistory'
import { getFallbackThumbnailUrl } from '~/composables/useYouTubeMetadata'

const { entries, storageUnavailable, load, removeEntry, clearAll } = useHistory()
const confirmingClear = ref(false)
const brokenThumbs = reactive<Record<string, boolean>>({})

onMounted(() => {
  load()
})

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function handleClearAll() {
  clearAll()
  confirmingClear.value = false
}
</script>

<template>
  <div class="history-stack">
    <div class="history-header">
      <div>
        <h1>History</h1>
        <p class="muted">Saved locally on this device using localStorage.</p>
      </div>

      <div v-if="entries.length > 0" class="clear-wrap">
        <template v-if="!confirmingClear">
          <button type="button" class="btn btn-ghost" @click="confirmingClear = true">
            Clear all
          </button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-danger" @click="handleClearAll">
            Confirm clear
          </button>
          <button type="button" class="btn btn-ghost" @click="confirmingClear = false">
            Cancel
          </button>
        </template>
      </div>
    </div>

    <div v-if="storageUnavailable" class="alert alert-warn" role="alert">
      <span class="alert-title">Storage unavailable</span>
      <span>Your browser blocked localStorage, so history may not persist after you leave this page.</span>
    </div>

    <section v-if="entries.length === 0" class="card empty-history">
      <h2>No scores saved yet</h2>
      <p class="muted">
        Finish a karaoke session and your score will show up here automatically.
      </p>
      <NuxtLink to="/" class="btn btn-primary">Sing a song</NuxtLink>
    </section>

    <ul v-else class="history-list" aria-label="Past karaoke scores">
      <li v-for="entry in entries" :key="entry.id" class="card history-card">
        <div class="entry-main">
          <img
            v-if="!brokenThumbs[entry.id]"
            :src="entry.thumbnailUrl || getFallbackThumbnailUrl(entry.videoId)"
            :alt="entry.title || entry.videoId"
            class="entry-thumb"
            loading="lazy"
            @error="brokenThumbs[entry.id] = true"
          />
          <div class="entry-info">
            <h2 class="entry-title">{{ entry.title || entry.videoId }}</h2>
            <p class="subtle entry-date">{{ formatDate(entry.createdAt) }}</p>
            <div class="entry-breakdown mono">
              <span>Acc {{ entry.breakdown.accuracy }}</span>
              <span>Stab {{ entry.breakdown.stability }}</span>
              <span>Cons {{ entry.breakdown.consistency }}</span>
            </div>
          </div>

          <div class="entry-score-box">
            <span class="entry-score mono">{{ entry.total }}</span>
            <span class="subtle mono entry-denom">/100</span>
          </div>
        </div>

        <p class="muted entry-tip">{{ entry.tip }}</p>

        <div class="entry-actions">
          <NuxtLink :to="`/sing/${entry.videoId}`" class="btn btn-secondary">
            Sing again
          </NuxtLink>
          <button
            type="button"
            class="btn btn-ghost"
            :aria-label="`Delete score for ${entry.title || entry.videoId}`"
            @click="removeEntry(entry.id)"
          >
            Delete
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.history-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.history-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

.history-header h1 {
  font-size: clamp(1.7rem, 5vw, 2.2rem);
}

.clear-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}

.empty-history {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
}

.history-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.history-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
}

.entry-main {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 14px;
}

.entry-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.entry-thumb {
  width: 78px;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: #000;
  flex-shrink: 0;
}

.entry-title {
  font-size: 1rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.entry-date {
  font-size: 0.78rem;
}

.entry-breakdown {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 2px;
  font-size: 0.78rem;
  color: var(--text-muted);
}

.entry-score-box {
  display: flex;
  align-items: baseline;
  flex-shrink: 0;
}

.entry-score {
  font-size: 2rem;
  font-weight: 700;
  line-height: 1;
  color: var(--accent);
}

.entry-denom {
  font-size: 0.9rem;
}

.entry-tip {
  font-size: 0.88rem;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
}

.entry-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
</style>
