import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

const DEFAULT_DIR_NAME = '.dsh-silentera'
const LOCATION_FILE = 'location.json'

/** The bootstrap pointer lives at the DEFAULT location, never inside the root it names. */
function defaultRoot(): string {
  return join(homedir(), DEFAULT_DIR_NAME)
}

function pointer(): string {
  return join(defaultRoot(), LOCATION_FILE)
}

/**
 * Resolution order: SILENTERA_HOME, then the chosen-directory pointer, then the
 * default. The pointer is what makes "choose a data directory" a restart rather
 * than a migration: settings and profiles already live where the pointer says.
 */
export function resolveDataRoot(): string {
  const override = process.env['SILENTERA_HOME']?.trim()
  if (override !== undefined && override.length > 0) {
    const root = isAbsolute(override) ? override : resolve(override)
    mkdirSync(root, { recursive: true })
    return root
  }

  const chosen = readPointer()
  if (chosen !== null) {
    mkdirSync(chosen, { recursive: true })
    return chosen
  }

  const root = defaultRoot()
  mkdirSync(root, { recursive: true })
  return root
}

export function readPointer(): string | null {
  const path = pointer()
  if (!existsSync(path)) return null
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as { dataRoot?: unknown }
    const value = typeof raw.dataRoot === 'string' ? raw.dataRoot.trim() : ''
    if (value.length === 0) return null
    const root = isAbsolute(value) ? value : resolve(value)
    return existsSync(root) ? root : null
  } catch {
    return null
  }
}

/** Persist the choice; the caller restarts so the new root takes effect. */
export function writePointer(dataRoot: string): string {
  mkdirSync(defaultRoot(), { recursive: true })
  writeFileSync(pointer(), JSON.stringify({ dataRoot }, null, 2) + '\n', 'utf8')
  return dataRoot
}

export function profilesDir(dataRoot: string): string {
  const dir = join(dataRoot, 'profiles')
  mkdirSync(dir, { recursive: true })
  return dir
}