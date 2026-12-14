import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

const DEFAULT_DIR_NAME = '.harness-deck'

/**
 * The shell owns a data root distinct from the official ~/.dsh so that an
 * experimental build can never corrupt a user's live harness installation.
 * Override with HARNESS_DECK_HOME.
 */
export function resolveDataRoot(): string {
  const override = process.env['HARNESS_DECK_HOME']?.trim()
  const root = override !== undefined && override.length > 0
    ? (isAbsolute(override) ? override : resolve(override))
    : join(homedir(), DEFAULT_DIR_NAME)
  mkdirSync(root, { recursive: true })
  return root
}

export function profilesDir(dataRoot: string): string {
  const dir = join(dataRoot, 'profiles')
  mkdirSync(dir, { recursive: true })
  return dir
}