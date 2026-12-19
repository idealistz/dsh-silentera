import type { BrowserWindow } from 'electron'
import { log } from './logger'

const RETRY_DELAYS_MS = [0, 1000, 3000]
const STABLE_PERIOD_MS = 60000

/**
 * Ported from the shipped desktop's NextRendererRecovery: when the renderer dies or
 * fails to load, reload it at most three times (0 s / 1 s / 3 s); a page that stays
 * alive for a minute resets the counter. After exhaustion the caller decides.
 */
export interface RecoveryHooks {
  onAttempt?(attempt: number): void
  onExhausted?(detail: string): void
  /** Reload target (defaults to webContents.reload()). */
  reload?(): void
}

export function attachRendererRecovery(window: BrowserWindow, hooks: RecoveryHooks = {}): () => void {
  let attempts = 0
  let timer: NodeJS.Timeout | null = null
  let stableTimer: NodeJS.Timeout | null = null
  let disposed = false

  const clear = (): void => { if (timer !== null) { clearTimeout(timer); timer = null } }
  const clearStable = (): void => { if (stableTimer !== null) { clearTimeout(stableTimer); stableTimer = null } }

  const markStable = (): void => {
    clearStable()
    stableTimer = setTimeout(() => { attempts = 0; log('recovery', 'renderer stable, attempts reset') }, STABLE_PERIOD_MS)
  }

  const fail = (detail: string): void => {
    if (disposed || window.isDestroyed()) return
    clearStable()
    const delay = RETRY_DELAYS_MS[attempts]
    if (delay === undefined) {
      log('recovery', 'renderer recovery exhausted: ' + detail)
      hooks.onExhausted?.(detail)
      return
    }
    const next = attempts + 1
    log('recovery', `renderer failure (${detail}); reload #${next} in ${delay}ms`)
    timer = setTimeout(() => {
      timer = null
      if (disposed || window.isDestroyed()) return
      attempts = next
      hooks.onAttempt?.(next)
      try { if (hooks.reload) hooks.reload(); else window.webContents.reload() } catch (error) { fail(String((error as Error).message)) }
    }, delay)
  }

  const onGone = (_event: unknown, details: { reason?: string; exitCode?: number }): void => {
    if (details.reason === 'clean-exit') return
    fail(`process-gone ${details.reason ?? 'unknown'} exit ${details.exitCode ?? '?'}`)
  }
  const onFailLoad = (_event: unknown, code: number, desc: string, _url: string, isMainFrame: boolean): void => {
    if (isMainFrame && code !== -3) fail(`did-fail-load ${code} ${desc}`)
  }
  const onFinished = (): void => {
    clear()
    markStable()
  }

  window.webContents.on('render-process-gone', onGone)
  window.webContents.on('did-fail-load', onFailLoad)
  window.webContents.on('did-finish-load', onFinished)
  return () => {
    disposed = true; clear(); clearStable()
    if (!window.isDestroyed()) {
      window.webContents.removeListener('render-process-gone', onGone as never)
      window.webContents.removeListener('did-fail-load', onFailLoad as never)
      window.webContents.removeListener('did-finish-load', onFinished)
    }
  }
}