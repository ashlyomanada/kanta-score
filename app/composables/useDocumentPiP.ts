import { onBeforeUnmount, ref } from 'vue'

export interface PiPHudState {
  statusLabel: string
  statusTone: 'live' | 'paused' | 'ready'
  noteName: string
  centsText: string
  cueText: string
  cueTone: 'good' | 'close' | 'off' | 'neutral'
  markerPercent: number
  rmsPercent: number
  timerText: string
  primaryActionLabel: string
  canToggleScoring: boolean
}

interface DocumentPiPAPI {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>
}

interface WindowWithPiP extends Window {
  documentPictureInPicture?: DocumentPiPAPI
}

function getPiPApi(): DocumentPiPAPI | null {
  if (typeof window === 'undefined') return null
  const api = (window as WindowWithPiP).documentPictureInPicture
  return api && typeof api.requestWindow === 'function' ? api : null
}

const PIP_STYLES = `
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: #0b0d14;
    color: #f3f5fa;
    font-family: 'Inter', system-ui, -apple-system, sans-serif;
    overflow: hidden;
  }
  .pip-shell {
    height: 100%;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
  }
  .pip-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
  }
  .pip-status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 999px;
    font-weight: 600;
  }
  .pip-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }
  .st-live { color: #34d399; background: rgba(52, 211, 153, 0.16); }
  .st-paused { color: #fbbf24; background: rgba(251, 191, 36, 0.16); }
  .st-ready { color: #38bdf8; background: rgba(56, 189, 248, 0.16); }
  .pip-timer {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    color: #9aa4bd;
    font-weight: 600;
  }
  .pip-note-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .pip-note {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 36px;
    font-weight: 700;
    line-height: 1;
  }
  .pip-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
  }
  .pip-cue {
    font-size: 13px;
    font-weight: 700;
  }
  .pip-cents {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 12px;
    color: #9aa4bd;
  }
  .tone-good { color: #34d399; }
  .tone-close { color: #fbbf24; }
  .tone-off { color: #ff6b4a; }
  .tone-neutral { color: #69748f; }
  .pip-track {
    position: relative;
    height: 10px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
  }
  .pip-center {
    position: absolute;
    left: 50%;
    top: 0;
    bottom: 0;
    width: 2px;
    transform: translateX(-50%);
    background: rgba(52, 211, 153, 0.65);
  }
  .pip-marker {
    position: absolute;
    top: 50%;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    box-shadow: 0 0 0 2px #0b0d14;
    transition: left 60ms linear;
  }
  .bg-good { background: #34d399; }
  .bg-close { background: #fbbf24; }
  .bg-off { background: #ff6b4a; }
  .pip-rms-track {
    height: 5px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  .pip-rms-fill {
    height: 100%;
    background: linear-gradient(90deg, #34d399, #fbbf24 72%, #ff6b4a);
    transition: width 60ms linear;
  }
  .pip-actions {
    display: flex;
    gap: 8px;
  }
  .pip-btn {
    flex: 1;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 9px;
    padding: 8px 10px;
    font: 600 12px 'Inter', system-ui, sans-serif;
    cursor: pointer;
    color: #f3f5fa;
    background: rgba(255, 255, 255, 0.08);
  }
  .pip-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .pip-btn-primary {
    background: #ff6b4a;
    border-color: transparent;
    color: #0b0d14;
  }
  .pip-btn-danger {
    background: rgba(248, 113, 113, 0.16);
    border-color: rgba(248, 113, 113, 0.35);
    color: #fecaca;
  }
`

export function useDocumentPiP(callbacks: {
  onToggleScoring: () => void
  onFinish: () => void
}) {
  const isSupported = ref(Boolean(getPiPApi()))
  const isOpen = ref(false)
  const error = ref<string | null>(null)

  let pipWindow: Window | null = null
  let els: {
    status: HTMLElement
    statusLabel: HTMLElement
    timer: HTMLElement
    note: HTMLElement
    cue: HTMLElement
    cents: HTMLElement
    marker: HTMLElement
    rms: HTMLElement
    toggleBtn: HTMLButtonElement
  } | null = null

  function close() {
    if (pipWindow) {
      try {
        pipWindow.close()
      } catch {
        // Ignore close errors.
      }
      pipWindow = null
    }
    els = null
    isOpen.value = false
  }

  function update(state: PiPHudState) {
    if (!els || !pipWindow || pipWindow.closed) return

    els.status.className = `pip-status st-${state.statusTone}`
    els.statusLabel.textContent = state.statusLabel
    els.timer.textContent = state.timerText
    els.note.textContent = state.noteName
    els.note.className = `pip-note tone-${state.cueTone}`
    els.cue.textContent = state.cueText
    els.cue.className = `pip-cue tone-${state.cueTone}`
    els.cents.textContent = state.centsText

    if (state.cueTone === 'neutral') {
      els.marker.style.display = 'none'
    } else {
      els.marker.style.display = 'block'
      els.marker.style.left = `${state.markerPercent}%`
      els.marker.className = `pip-marker bg-${state.cueTone}`
    }

    els.rms.style.width = `${state.rmsPercent}%`
    els.toggleBtn.textContent = state.primaryActionLabel
    els.toggleBtn.disabled = !state.canToggleScoring
  }

  async function open(initialState: PiPHudState): Promise<boolean> {
    error.value = null
    const api = getPiPApi()
    if (!api) {
      isSupported.value = false
      error.value = 'Floating mini-HUD requires Chrome or Edge (Document Picture-in-Picture).'
      return false
    }

    if (pipWindow && !pipWindow.closed) {
      update(initialState)
      return true
    }

    try {
      const win = await api.requestWindow({ width: 320, height: 215 })
      const doc = win.document
      doc.title = 'KantaScore Mini-HUD'

      const style = doc.createElement('style')
      style.textContent = PIP_STYLES
      doc.head.appendChild(style)

      doc.body.innerHTML = `
        <div class="pip-shell">
          <div class="pip-top">
            <span class="pip-status st-ready" data-el="status">
              <span class="pip-dot"></span>
              <span data-el="statusLabel">Ready</span>
            </span>
            <span class="pip-timer" data-el="timer">0:00</span>
          </div>
          <div class="pip-note-row">
            <span class="pip-note tone-neutral" data-el="note">—</span>
            <div class="pip-meta">
              <span class="pip-cue tone-neutral" data-el="cue">Waiting</span>
              <span class="pip-cents" data-el="cents"></span>
            </div>
          </div>
          <div class="pip-track">
            <div class="pip-center"></div>
            <div class="pip-marker bg-good" data-el="marker" style="display:none;left:50%"></div>
          </div>
          <div class="pip-rms-track">
            <div class="pip-rms-fill" data-el="rms" style="width:0%"></div>
          </div>
          <div class="pip-actions">
            <button type="button" class="pip-btn pip-btn-primary" data-el="toggleBtn">Start</button>
            <button type="button" class="pip-btn pip-btn-danger" data-el="finishBtn">Finish</button>
          </div>
        </div>
      `

      const q = <T extends HTMLElement>(key: string) =>
        doc.querySelector<T>(`[data-el="${key}"]`)!

      const toggleBtn = q<HTMLButtonElement>('toggleBtn')
      const finishBtn = q<HTMLButtonElement>('finishBtn')

      toggleBtn.addEventListener('click', () => callbacks.onToggleScoring())
      finishBtn.addEventListener('click', () => callbacks.onFinish())

      win.addEventListener('pagehide', () => {
        pipWindow = null
        els = null
        isOpen.value = false
      })

      pipWindow = win
      els = {
        status: q('status'),
        statusLabel: q('statusLabel'),
        timer: q('timer'),
        note: q('note'),
        cue: q('cue'),
        cents: q('cents'),
        marker: q('marker'),
        rms: q('rms'),
        toggleBtn,
      }
      isOpen.value = true
      update(initialState)
      return true
    } catch (err) {
      error.value =
        err instanceof Error
          ? `Could not open mini-HUD: ${err.message}`
          : 'Could not open floating mini-HUD.'
      return false
    }
  }

  onBeforeUnmount(() => {
    close()
  })

  return {
    isSupported,
    isOpen,
    error,
    open,
    update,
    close,
  }
}
