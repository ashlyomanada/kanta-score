import { ref } from 'vue'
import type { ScoreBreakdown } from '~/utils/scoring'

export interface HistoryEntry {
  id: string
  videoId: string
  title: string
  thumbnailUrl?: string
  total: number
  breakdown: ScoreBreakdown
  tip: string
  voicedDurationMs: number
  heldNoteCount: number
  createdAt: string
}

const STORAGE_KEY = 'kantascore:history:v1'
const MAX_ENTRIES = 100

function readFromStorage(): HistoryEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is HistoryEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.videoId === 'string' &&
        typeof item.total === 'number' &&
        typeof item.createdAt === 'string' &&
        item.breakdown &&
        typeof item.breakdown.accuracy === 'number' &&
        typeof item.breakdown.stability === 'number' &&
        typeof item.breakdown.consistency === 'number',
    )
  } catch {
    return []
  }
}

function writeToStorage(entries: HistoryEntry[]): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)))
    return true
  } catch {
    return false
  }
}

export function useHistory() {
  const entries = ref<HistoryEntry[]>([])
  const storageUnavailable = ref(false)

  function load() {
    entries.value = readFromStorage()
  }

  function addEntry(entry: Omit<HistoryEntry, 'id' | 'createdAt'>): HistoryEntry {
    const created: HistoryEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
    }
    const next = [created, ...readFromStorage()].slice(0, MAX_ENTRIES)
    entries.value = next
    storageUnavailable.value = !writeToStorage(next)
    return created
  }

  function removeEntry(id: string) {
    const next = entries.value.filter((entry) => entry.id !== id)
    entries.value = next
    storageUnavailable.value = !writeToStorage(next)
  }

  function clearAll() {
    entries.value = []
    storageUnavailable.value = !writeToStorage([])
  }

  if (typeof window !== 'undefined') {
    load()
  }

  return {
    entries,
    storageUnavailable,
    load,
    addEntry,
    removeEntry,
    clearAll,
  }
}
