import { ref } from 'vue'
import { isValidYouTubeId } from '~/utils/youtube'

export interface YouTubeMetadata {
  title: string
  authorName: string
  thumbnailUrl: string
}

const metadataCache = new Map<string, YouTubeMetadata>()

export function getFallbackThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

/**
 * Fetches public title, channel name, and thumbnail URL from YouTube's oEmbed endpoint.
 * Pure metadata only — no audio or video is ever downloaded.
 */
export function useYouTubeMetadata() {
  const metadata = ref<YouTubeMetadata | null>(null)
  const loading = ref(false)

  async function fetchMetadata(videoId: string): Promise<YouTubeMetadata | null> {
    if (!isValidYouTubeId(videoId) || typeof window === 'undefined') {
      metadata.value = null
      return null
    }

    const cached = metadataCache.get(videoId)
    if (cached) {
      metadata.value = cached
      return cached
    }

    loading.value = true
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 6000)

    try {
      const watchUrl = `https://www.youtube.com/watch?v=${videoId}`
      const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`
      const response = await fetch(endpoint, { signal: controller.signal })
      if (!response.ok) {
        metadata.value = null
        return null
      }

      const data = (await response.json()) as {
        title?: unknown
        author_name?: unknown
        thumbnail_url?: unknown
      }

      const title = typeof data.title === 'string' ? data.title.trim() : ''
      if (!title) {
        metadata.value = null
        return null
      }

      const result: YouTubeMetadata = {
        title,
        authorName: typeof data.author_name === 'string' ? data.author_name.trim() : '',
        thumbnailUrl:
          typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')
            ? data.thumbnail_url
            : getFallbackThumbnailUrl(videoId),
      }

      metadataCache.set(videoId, result)
      metadata.value = result
      return result
    } catch {
      metadata.value = null
      return null
    } finally {
      window.clearTimeout(timeout)
      loading.value = false
    }
  }

  return {
    metadata,
    loading,
    fetchMetadata,
  }
}
