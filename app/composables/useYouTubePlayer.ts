import { computed, onBeforeUnmount, ref, shallowRef, type Ref } from 'vue'
import { mapYouTubeError, type YouTubePlayerErrorInfo } from '~/utils/youtube'

export type PlayerStatus =
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error'

let apiLoaderPromise: Promise<typeof YT> | null = null

function loadYouTubeIframeApi(): Promise<typeof YT> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube Player API requires a browser environment.'))
  }

  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT)
  }

  if (apiLoaderPromise) {
    return apiLoaderPromise
  }

  apiLoaderPromise = new Promise<typeof YT>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    )

    const timeout = window.setTimeout(() => {
      apiLoaderPromise = null
      reject(new Error('Timed out loading YouTube IFrame API. Check your internet connection.'))
    }, 15000)

    const prevCallback = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout)
      prevCallback?.()
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT)
      } else {
        apiLoaderPromise = null
        reject(new Error('YouTube IFrame API loaded without YT.Player.'))
      }
    }

    if (!existingScript) {
      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.async = true
      script.onerror = () => {
        window.clearTimeout(timeout)
        apiLoaderPromise = null
        reject(new Error('Failed to load YouTube IFrame API. It may be blocked by your network or ad blocker.'))
      }
      document.head.appendChild(script)
    }
  })

  return apiLoaderPromise
}

export function useYouTubePlayer(
  containerRef: Ref<HTMLElement | null>,
  videoId: Ref<string>,
  options: {
    onEnded?: () => void
  } = {},
) {
  const player = shallowRef<YT.Player | null>(null)
  const status = ref<PlayerStatus>('loading')
  const videoTitle = ref<string>('')
  const error = ref<YouTubePlayerErrorInfo | null>(null)
  const apiLoadError = ref<string | null>(null)

  const isPlaying = computed(() => status.value === 'playing')
  const isPausedOrBuffering = computed(
    () => status.value === 'paused' || status.value === 'buffering',
  )

  function syncTitle(instance: YT.Player) {
    try {
      const data = instance.getVideoData?.()
      if (data && typeof data.title === 'string' && data.title.trim()) {
        videoTitle.value = data.title.trim()
      }
    } catch {
      // Ignore cross-origin metadata timing errors.
    }
  }

  function destroy() {
    if (player.value) {
      try {
        player.value.destroy()
      } catch {
        // Ignore teardown issues.
      }
      player.value = null
    }
  }

  async function init() {
    destroy()
    error.value = null
    apiLoadError.value = null
    status.value = 'loading'
    videoTitle.value = ''

    const target = containerRef.value
    if (!target || !videoId.value) return

    let yt: typeof YT
    try {
      yt = await loadYouTubeIframeApi()
    } catch (err) {
      apiLoadError.value =
        err instanceof Error ? err.message : 'Unable to load the YouTube player.'
      status.value = 'error'
      return
    }

    if (!containerRef.value) return

    // Create a fresh mount node inside the wrapper so YT can replace it safely.
    target.innerHTML = ''
    const mountEl = document.createElement('div')
    mountEl.style.width = '100%'
    mountEl.style.height = '100%'
    target.appendChild(mountEl)

    player.value = new yt.Player(mountEl, {
      videoId: videoId.value,
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 0,
        controls: 1,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
        origin: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
      events: {
        onReady: (event) => {
          syncTitle(event.target)
          if (status.value === 'loading') {
            status.value = 'ready'
          }
        },
        onStateChange: (event) => {
          syncTitle(event.target)
          const state = event.data
          if (state === yt.PlayerState.PLAYING) {
            error.value = null
            status.value = 'playing'
          } else if (state === yt.PlayerState.PAUSED) {
            status.value = 'paused'
          } else if (state === yt.PlayerState.BUFFERING) {
            status.value = 'buffering'
          } else if (state === yt.PlayerState.ENDED) {
            status.value = 'ended'
            options.onEnded?.()
          } else if (state === yt.PlayerState.CUED) {
            if (status.value === 'loading') {
              status.value = 'ready'
            }
          }
        },
        onError: (event) => {
          error.value = mapYouTubeError(event.data)
          status.value = 'error'
        },
      },
    })
  }

  function play() {
    player.value?.playVideo?.()
  }

  function pause() {
    player.value?.pauseVideo?.()
  }

  function seekToStart() {
    player.value?.seekTo?.(0, true)
  }

  onBeforeUnmount(() => {
    destroy()
  })

  return {
    status,
    videoTitle,
    error,
    apiLoadError,
    isPlaying,
    isPausedOrBuffering,
    init,
    play,
    pause,
    seekToStart,
    destroy,
  }
}
