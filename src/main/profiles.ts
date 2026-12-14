import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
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

function shellPatchText(): string {
  const lines = [
    '# DeepSeek Deck shell layer. Applied on every boot via --patch, after the',
    '# bundle layers and the profile own layer. Declarative only: id-targeted',
    '# overrides, disables and inserts. Behaviour belongs in a plugin, not here.',
    '[]',
    '',
  ]
  return lines.join('\n')
}
