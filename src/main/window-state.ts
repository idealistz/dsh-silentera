import type { BrowserWindow, Rectangle } from 'electron'
import { log } from './logger'

export interface WindowState {
  bounds: Rectangle | null
  maximized: boolean
}

const DEFAULT = { width: 1280, height: 840 }

/** MUST-11: remember where the user left the window, like main-window-state.ts did. */
export function restoreState(saved: WindowState | null): { bounds: Rectangle | null; maximized: boolean } {
  return { bounds: saved?.bounds ?? null, maximized: saved?.maximized ?? false }
}

export function attachStatePersistence(window: BrowserWindow, save: (state: WindowState) => void): void {
  const persist = (): void => {
    if (window.isDestroyed()) return
    const maximized = window.isMaximized()
    save({ bounds: maximized ? null : window.getBounds(), maximized })
  }
  window.on('resized', persist)
  window.on('moved', persist)
  window.on('close', () => { persist(); log('shell', 'window state saved') })
}

export function defaults(): { width: number; height: number } {
  return DEFAULT
}