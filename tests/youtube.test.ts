import { describe, expect, it } from 'vitest'
import { isValidYouTubeId, mapYouTubeError, parseYouTubeUrl } from '../app/utils/youtube'

describe('parseYouTubeUrl', () => {
  it('accepts standard watch URLs', () => {
    const res = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    expect(res).toEqual({
      ok: true,
      videoId: 'dQw4w9WgXcQ',
      source: 'watch',
      normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    })
  })

  it('accepts watch URLs with extra params and mobile/music hosts', () => {
    expect(
      parseYouTubeUrl('https://m.youtube.com/watch?list=PL123&v=abcDEF_12-3&t=42s'),
    ).toMatchObject({ ok: true, videoId: 'abcDEF_12-3', source: 'watch' })

    expect(
      parseYouTubeUrl('https://music.youtube.com/watch?v=abcDEF_12-3'),
    ).toMatchObject({ ok: true, videoId: 'abcDEF_12-3', source: 'watch' })
  })

  it('accepts youtu.be URLs with or without protocol', () => {
    expect(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?si=xyz')).toMatchObject({
      ok: true,
      videoId: 'dQw4w9WgXcQ',
      source: 'youtu.be',
    })
    expect(parseYouTubeUrl('youtu.be/dQw4w9WgXcQ')).toMatchObject({
      ok: true,
      videoId: 'dQw4w9WgXcQ',
      source: 'youtu.be',
    })
  })

  it('accepts shorts URLs', () => {
    expect(
      parseYouTubeUrl('https://www.youtube.com/shorts/9bZkp7q19f0?feature=share'),
    ).toMatchObject({
      ok: true,
      videoId: '9bZkp7q19f0',
      source: 'shorts',
    })
  })

  it('rejects empty or non-URL input', () => {
    expect(parseYouTubeUrl('')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('   ')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('not a url at all')).toMatchObject({ ok: false })
  })

  it('rejects non-YouTube domains and lookalike hosts', () => {
    expect(parseYouTubeUrl('https://vimeo.com/123456789')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ ok: false })
  })

  it('rejects unsupported YouTube paths and invalid IDs', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://www.youtube.com/@SomeChannel')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://www.youtube.com/playlist?list=PL123')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=short')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://youtu.be/')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://www.youtube.com/shorts/too_short')).toMatchObject({ ok: false })
    expect(parseYouTubeUrl('https://www.youtube.com/embed/dQw4w9WgXcQ')).toMatchObject({ ok: false })
  })
})

describe('isValidYouTubeId', () => {
  it('validates 11-character IDs', () => {
    expect(isValidYouTubeId('dQw4w9WgXcQ')).toBe(true)
    expect(isValidYouTubeId('abc_123-XYZ')).toBe(true)
    expect(isValidYouTubeId('short')).toBe(false)
    expect(isValidYouTubeId('bad$char123')).toBe(false)
    expect(isValidYouTubeId(null)).toBe(false)
  })
})

describe('mapYouTubeError', () => {
  it('maps embed-disabled error codes cleanly', () => {
    expect(mapYouTubeError(101).title).toBe('Video can’t be embedded')
    expect(mapYouTubeError(150).title).toBe('Video can’t be embedded')
    expect(mapYouTubeError(100).title).toBe('Video unavailable')
    expect(mapYouTubeError(2).title).toBe('Invalid video link')
    expect(mapYouTubeError(5).canRetry).toBe(true)
  })
})
