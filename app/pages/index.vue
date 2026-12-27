<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useHistory } from '~/composables/useHistory'
import { getFallbackThumbnailUrl } from '~/composables/useYouTubeMetadata'
import { parseYouTubeUrl } from '~/utils/youtube'

const router = useRouter()
const urlInput = ref('')
const errorMessage = ref<string | null>(null)
const hasAttempted = ref(false)
const brokenThumbs = reactive<Record<string, boolean>>({})

const { entries, load } = useHistory()
const recentEntries = computed(() => entries.value.slice(0, 3))

onMounted(() => {
  load()
})

function onInput() {
  if (hasAttempted.value && errorMessage.value) {
    const check = parseYouTubeUrl(urlInput.value)
    errorMessage.value = check.ok ? null : check.error
  }
}

async function handleSubmit() {
  hasAttempted.value = true
  const parsed = parseYouTubeUrl(urlInput.value)

  if (!parsed.ok) {
    errorMessage.value = parsed.error
    return
  }

  errorMessage.value = null
  await router.push({
    path: `/sing/${parsed.videoId}`,
  })
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText()
    if (text) {
      urlInput.value = text
      errorMessage.value = null
    }
  } catch {
    errorMessage.value = 'Could not read clipboard. Paste the link directly into the box above.'
  }
}
</script>

<template>
  <div class="home-stack">
    <section class="hero">
      <span class="badge badge-info">Free Sing Mode · 100% Browser</span>
      <h1 class="hero-title">Paste a karaoke link.<br />Sing and get scored.</h1>
      <p class="hero-copy">
        Play any YouTube karaoke video, sing along with your mic, and get live pitch feedback plus a score out of 100.
      </p>
    </section>

    <section class="card" aria-labelledby="link-form-heading">
      <h2 id="link-form-heading" class="sr-only">Start a karaoke session</h2>
      <form class="url-form" novalidate @submit.prevent="handleSubmit">
        <label for="youtube-url" class="form-label">YouTube karaoke link</label>
        <div class="input-row">
          <input
            id="youtube-url"
            v-model="urlInput"
            type="url"
            inputmode="url"
            autocomplete="off"
            spellcheck="false"
            placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
            class="input-field"
            :class="{ 'is-invalid': Boolean(errorMessage) }"
            :aria-invalid="Boolean(errorMessage)"
            :aria-describedby="errorMessage ? 'url-error' : 'url-hint'"
            @input="onInput"
          />
        </div>

        <p v-if="!errorMessage" id="url-hint" class="field-hint">
          Supports <span class="mono">watch</span>, <span class="mono">youtu.be</span>, and <span class="mono">shorts</span> links.
        </p>

        <div v-else id="url-error" class="alert alert-error" role="alert">
          <span class="alert-title">Invalid link</span>
          <span>{{ errorMessage }}</span>
        </div>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary btn-full">
            Start singing
          </button>
          <button type="button" class="btn btn-secondary" @click="pasteFromClipboard">
            Paste
          </button>
        </div>
      </form>
    </section>

    <section class="features-grid" aria-label="How KantaScore works">
      <div class="card-subtle feature-item">
        <span class="feature-num mono">01</span>
        <h3>Pitch Accuracy (50%)</h3>
        <p>Measures how close your voice lands to the nearest semitone in cents.</p>
      </div>
      <div class="card-subtle feature-item">
        <span class="feature-num mono">02</span>
        <h3>Stability (30%)</h3>
        <p>Tracks how steady held notes stay while forgiving natural vibrato.</p>
      </div>
      <div class="card-subtle feature-item">
        <span class="feature-num mono">03</span>
        <h3>Consistency (20%)</h3>
        <p>Rewards held notes that stay clear and in tune from start to finish.</p>
      </div>
    </section>

    <section v-if="recentEntries.length > 0" class="card" aria-labelledby="recent-heading">
      <div class="section-head">
        <h2 id="recent-heading" class="section-title">Recent scores</h2>
        <NuxtLink to="/history" class="nav-link">View all</NuxtLink>
      </div>
      <ul class="recent-list">
        <li v-for="entry in recentEntries" :key="entry.id" class="recent-item">
          <img
            v-if="!brokenThumbs[entry.id]"
            :src="entry.thumbnailUrl || getFallbackThumbnailUrl(entry.videoId)"
            :alt="entry.title || entry.videoId"
            class="recent-thumb"
            loading="lazy"
            @error="brokenThumbs[entry.id] = true"
          />
          <div class="recent-meta">
            <span class="recent-title">{{ entry.title || entry.videoId }}</span>
            <span class="subtle recent-date">{{ new Date(entry.createdAt).toLocaleDateString() }}</span>
          </div>
          <div class="recent-right">
            <span class="recent-score mono">{{ entry.total }}</span>
            <NuxtLink :to="`/sing/${entry.videoId}`" class="btn btn-ghost">Sing</NuxtLink>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.home-stack {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.hero {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding-top: 8px;
}

.hero-title {
  font-size: clamp(2rem, 7vw, 3rem);
  font-weight: 700;
}

.hero-copy {
  color: var(--text-muted);
  font-size: 1rem;
  max-width: 54ch;
}

.url-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.form-label {
  font-weight: 600;
  font-size: 0.95rem;
}

.field-hint {
  font-size: 0.82rem;
  color: var(--text-subtle);
}

.form-actions {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}

.features-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
}

.feature-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.feature-num {
  color: var(--accent);
  font-size: 0.78rem;
  font-weight: 600;
}

.feature-item h3 {
  font-size: 1rem;
}

.feature-item p {
  color: var(--text-muted);
  font-size: 0.88rem;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.section-title {
  font-size: 1.05rem;
}

.recent-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.recent-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
}

.recent-meta {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.recent-thumb {
  width: 56px;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: #000;
  flex-shrink: 0;
}

.recent-title {
  font-weight: 500;
  font-size: 0.92rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recent-date {
  font-size: 0.78rem;
}

.recent-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.recent-score {
  font-size: 1.2rem;
  font-weight: 700;
  color: var(--accent);
}

@media (min-width: 640px) {
  .features-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}
</style>
