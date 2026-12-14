import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Settings {
  /** Profile the user picked last; null means "use the default". */
  profile: string | null
}

const FILE = 'settings.json'

export function readSettings(dataRoot: string): Settings {
  const path = join(dataRoot, FILE)
  if (!existsSync(path)) return { profile: null }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Settings>
    const profile = typeof raw.profile === 'string' && raw.profile.length > 0 ? raw.profile : null
    return { profile }
  } catch {
    // A corrupt settings file must not block boot; fall back to the default.
    return { profile: null }
  }
}

export function writeSettings(dataRoot: string, settings: Settings): void {
  mkdirSync(dataRoot, { recursive: true })
  const path = join(dataRoot, FILE)
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', 'utf8')
  writeFileSync(path, readFileSync(tmp, 'utf8'), 'utf8')
}