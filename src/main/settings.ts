import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface WindowState {
  bounds: { x: number; y: number; width: number; height: number } | null
  maximized: boolean
}

export interface LanSettings {
  enabled: boolean
  port: number
}

export interface Settings {
  /** Profile the user picked last; null means "use the default". */
  profile: string | null
  /** Window geometry, ported from the shipped shell's main-window-state.ts. */
  window: WindowState | null
  /** LAN access is opt-in; it widens the transport beyond loopback. */
  lan: LanSettings | null
  /** First-run onboarding completed (parity with the shipped desktop's onboarding). */
  onboardingDone?: boolean
  /** Native controls window geometry (its own memory, separate from the main window). */
  controlsWindow?: WindowState | null
  /** Choices made in the six-step onboarding wizard. */
  onboardingChoices?: Record<string, unknown> | null
}

const FILE = 'settings.json'

export function readSettings(dataRoot: string): Settings {
  const path = join(dataRoot, FILE)
  if (!existsSync(path)) return { profile: null, window: null, lan: null, onboardingDone: false, controlsWindow: null }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Settings>
    const profile = typeof raw.profile === 'string' && raw.profile.length > 0 ? raw.profile : null
    const window = raw.window !== null && typeof raw.window === 'object' ? raw.window : null
    const lan = raw.lan !== null && typeof raw.lan === 'object' ? raw.lan : null
    const onboardingDone = raw.onboardingDone === true
    const controlsWindow = raw.controlsWindow !== null && typeof raw.controlsWindow === 'object' ? raw.controlsWindow : null
    return { profile, window, lan, onboardingDone, controlsWindow }
  } catch {
    return { profile: null, window: null, lan: null, onboardingDone: false, controlsWindow: null }
  }
}

export function writeSettings(dataRoot: string, settings: Settings): void {
  mkdirSync(dataRoot, { recursive: true })
  const path = join(dataRoot, FILE)
  writeFileSync(path, JSON.stringify(settings, null, 2) + '\n', 'utf8')
}

export function patchSettings(dataRoot: string, patch: Partial<Settings>): Settings {
  const next = { ...readSettings(dataRoot), ...patch }
  writeSettings(dataRoot, next)
  return next
}