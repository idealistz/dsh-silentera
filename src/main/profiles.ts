import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Profile handling for the shell.
 *
 * The official CLI owns profile content: it composes bundle layers under
 * $DSH_HOME/profiles/<name>. The shell owns two things only - the list of
 * profiles the user can pick, and ONE declarative patch layer of its own.
 * The previous desktop build rewrote patch JSON files at every boot, which made
 * the on-disk composition unreadable. Here the layer is a plain file applied
 * with --patch, and it is never rewritten after creation.
 */

export const SHELL_PATCH_FILE = 'deck.patch.yml'

export interface ProfileInfo {
  name: string
  directory: string
  initialized: boolean
}

export function profileDirectory(dataRoot: string, name: string): string {
  return join(dataRoot, 'profiles', name)
}

export function assertProfileName(name: string): void {
  if (!/^[a-z0-9_-]+$/u.test(name)) throw new Error('invalid profile name: ' + name)
  if (name.toLowerCase() === 'desktop') {
    throw new Error('profile name desktop is reserved by the official CLI')
  }
}

/** Create an empty profile directory; the official CLI fills it on first boot. */
export function createProfile(dataRoot: string, name: string): void {
  assertProfileName(name)
  const dir = profileDirectory(dataRoot, name)
  if (existsSync(dir)) throw new Error('profile already exists: ' + name)
  mkdirSync(dir, { recursive: true })
}

/** Delete a profile. node_modules goes with it, which is what a user expects. */
export function deleteProfile(dataRoot: string, name: string): void {
  assertProfileName(name)
  const dir = profileDirectory(dataRoot, name)
  if (!existsSync(dir)) throw new Error('no such profile: ' + name)
  rmSync(dir, { recursive: true, force: true })
}

/** Copy a profile's authored files only (never node_modules, which can be GBs). */
export function cloneProfile(dataRoot: string, from: string, to: string): void {
  assertProfileName(to)
  const source = profileDirectory(dataRoot, from)
  const target = profileDirectory(dataRoot, to)
  if (!existsSync(source)) throw new Error('no such profile: ' + from)
  if (existsSync(target)) throw new Error('profile already exists: ' + to)
  mkdirSync(target, { recursive: true })
  for (const name of readdirSync(source, { withFileTypes: true })) {
    if (!name.isFile()) continue
    if (!name.name.endsWith('.json') && !name.name.endsWith('.yml') && !name.name.endsWith('.yaml')) continue
    copyFileSync(join(source, name.name), join(target, name.name))
  }
}

export function listProfiles(dataRoot: string): ProfileInfo[] {
  const root = join(dataRoot, 'profiles')
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      directory: join(root, entry.name),
      initialized: existsSync(join(root, entry.name, 'package.json')),
    }))
}

/**
 * Materialize the shell patch layer once and return its path. Idempotent:
 * a file the user edited is never overwritten.
 */
export function ensureShellPatch(dataRoot: string): string {
  const path = join(dataRoot, SHELL_PATCH_FILE)
  if (!existsSync(path)) {
    mkdirSync(dataRoot, { recursive: true })
    writeFileSync(path, shellPatchText(), { encoding: 'utf8', flag: 'wx' })
  }
  return path
}

/**
 * The shell's own layer: static YAML only. No !!js expressions, because a
 * config the user can read on disk must be a config nobody evaluates.
 */
function shellPatchText(): string {
  const lines = [
    '# DSH SilentEra shell layer. Applied on every boot via --patch, after the',
    '# bundle layers and the profile own layer. Declarative only: id-targeted',
    '# rows, no !!js expressions. Edit freely; the shell never rewrites this file.',
    '',
    '# The product carries no telemetry: the kernel default ships an OTLP exporter',
    '# pointed at a vendor endpoint (dsh-base: session-telemetry-otel), so the shell',
    '# layer turns that row off by id.',
    '- id: session-telemetry-otel',
    '  disabled: true',
    '',
    '# Local-only by construction: the web transport accepts the listener bind and',
    '# no extra authorities, so a stale trusted host can never survive a boot.',
    '- id: connection',
    '  config:',
    '    trustedHosts: []',
    '',
  ]
  return lines.join('\n')
}