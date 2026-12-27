export type YouTubeParseResult =
  | { ok: true; videoId: string; normalizedUrl: string; source: 'watch' | 'youtu.be' | 'shorts' }
  | { ok: false; error: string }

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
])

const SHORT_HOSTS = new Set([
  'youtu.be',
  'www.youtu.be',
])

function isValidVideoId(id: string | null | undefined): id is string {
  return typeof id === 'string' && VIDEO_ID_REGEX.test(id)
}

function buildSuccess(
  videoId: string,
  source: 'watch' | 'youtu.be' | 'shorts',
): YouTubeParseResult {
  return {
    ok: true,
    videoId,
    source,
    normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
  }
}

/**
 * Parses a user-supplied YouTube URL and extracts its 11-character video ID.
 * Accepts watch, youtu.be, and shorts URLs only.
 */
export function parseYouTubeUrl(input: string): YouTubeParseResult {
  const trimmed = input.trim()

  if (!trimmed) {
    return {
      ok: false,
      error: 'Please paste a YouTube karaoke link.',
    }
  }

  // Allow users to omit the scheme (e.g. "youtu.be/dQw4w9WgXcQ").
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return {
      ok: false,
      error: 'That doesn’t look like a valid URL. Paste a YouTube watch, youtu.be, or shorts link.',
    }
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      error: 'Only http and https YouTube links are supported.',
    }
  }

  const host = parsed.hostname.toLowerCase()
  const pathSegments = parsed.pathname.split('/').filter(Boolean)

  // youtu.be/<id>
  if (SHORT_HOSTS.has(host)) {
    const id = pathSegments[0]
    if (pathSegments.length !== 1 || !isValidVideoId(id)) {
      return {
        ok: false,
        error: 'That youtu.be link is missing a valid 11-character video ID.',
      }
    }
    return buildSuccess(id, 'youtu.be')
  }

  if (!YOUTUBE_HOSTS.has(host)) {
    return {
      ok: false,
      error: 'Please use a YouTube link (youtube.com/watch, youtu.be, or youtube.com/shorts).',
    }
  }

  // youtube.com/watch?v=<id>
  if (pathSegments[0] === 'watch' && pathSegments.length === 1) {
    const id = parsed.searchParams.get('v')
    if (!isValidVideoId(id)) {
      return {
        ok: false,
        error: 'That YouTube watch link is missing a valid 11-character video ID.',
      }
    }
    return buildSuccess(id, 'watch')
  }

  // youtube.com/shorts/<id>
  if (pathSegments[0] === 'shorts') {
    const id = pathSegments[1]
    if (pathSegments.length !== 2 || !isValidVideoId(id)) {
      return {
        ok: false,
        error: 'That YouTube Shorts link is missing a valid 11-character video ID.',
      }
    }
    return buildSuccess(id, 'shorts')
  }

  return {
    ok: false,
    error: 'Unsupported YouTube link format. Please paste a watch, youtu.be, or shorts URL.',
  }
}

export interface YouTubePlayerErrorInfo {
  code: number
  title: string
  message: string
  canRetry: boolean
}

/**
 * Maps YouTube IFrame Player API error codes to user-friendly messages.
 */
export function mapYouTubeError(code: number): YouTubePlayerErrorInfo {
  switch (code) {
    case 2:
      return {
        code,
        title: 'Invalid video link',
        message: 'YouTube rejected this video ID. Check the link and try another karaoke track.',
        canRetry: false,
      }
    case 5:
      return {
        code,
        title: 'Playback error',
        message: 'The HTML5 player could not play this video in your browser. Try reloading or using another link.',
        canRetry: true,
      }
    case 100:
      return {
        code,
        title: 'Video unavailable',
        message: 'This video was removed, set to private, or does not exist.',
        canRetry: false,
      }
    case 101:
    case 150:
      return {
        code,
        title: 'Video can’t be embedded',
        message: 'The video owner disabled playback on other websites. Please pick another karaoke upload.',
        canRetry: false,
      }
    default:
      return {
        code,
        title: 'Could not load video',
        message: 'Something went wrong while loading this YouTube video. Try again or pick another track.',
        canRetry: true,
      }
  }
}

export function isValidYouTubeId(id: string | null | undefined): id is string {
  return isValidVideoId(id)
}
