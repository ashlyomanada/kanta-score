import type { ScoringResult } from '~/utils/scoring'

export interface SessionResultPayload {
  videoId: string
  title: string
  thumbnailUrl?: string
  endedReason: 'ended' | 'finished'
  mode?: 'embed' | 'manual'
  result: ScoringResult
  createdAt: string
}

const SESSION_KEY = 'kantascore:last-result:v1'

export function useSessionResult() {
  const state = useState<SessionResultPayload | null>('kantascore-last-result', () => null)

  function setResult(payload: SessionResultPayload) {
    state.value = payload
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload))
      } catch {
        // Ignore storage errors.
      }
    }
  }

  function getResult(): SessionResultPayload | null {
    if (state.value) return state.value
    if (typeof window !== 'undefined') {
      try {
        const raw = window.sessionStorage.getItem(SESSION_KEY)
        if (raw) {
          const parsed = JSON.parse(raw) as SessionResultPayload
          state.value = parsed
          return parsed
        }
      } catch {
        // Ignore malformed cache.
      }
    }
    return null
  }

  function clearResult() {
    state.value = null
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(SESSION_KEY)
      } catch {
        // Ignore storage errors.
      }
    }
  }

  return {
    result: state,
    setResult,
    getResult,
    clearResult,
  }
}
