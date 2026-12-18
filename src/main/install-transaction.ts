import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './logger'

/**
 * A plugin install is a TRANSACTION, not a command.
 *
 * The shipped desktop recovers only after a successful start and never covers
 * node_modules, so a broken install is discovered on the next launch. Here every
 * install snapshots the profile's authored files, verifies the composed tree
 * afterwards, and restores the snapshot when the verification fails.
 *
 * Process output is file-backed: piped child stdio is refused in restricted hosts.
 */
export interface TransactionResult {
  ok: boolean
  spec: string
  rolledBack: boolean
  lines: string[]
}

const AUTHORED = ['package.json', 'cordis.patch.yml', 'pnpm-lock.yaml']

interface Snapshot {
  files: Record<string, string | null>
}

export function takeSnapshot(profileDir: string): Snapshot {
  const files: Record<string, string | null> = {}
  for (const name of AUTHORED) {
    const path = join(profileDir, name)
    files[name] = existsSync(path) ? readFileSync(path, 'utf8') : null
  }
  return { files }
}

export function restoreSnapshot(profileDir: string, snapshot: Snapshot): void {
  for (const [name, text] of Object.entries(snapshot.files)) {
    if (text === null) continue
    writeFileSync(join(profileDir, name), text, 'utf8')
  }
}

export function bundleNameOf(spec: string): string {
  const withoutVersion = spec.startsWith('@') ? spec.replace(/(@[^/]+)$/u, '$1') : spec
  const at = withoutVersion.lastIndexOf('@')
  return at > 0 ? withoutVersion.slice(0, at) : withoutVersion
}

/**
 * pnpm only writes dependencies; the COMPOSITION lives in dsh.profile.bundles.
 * A package that is installed but undeclared is installed-and-invisible, which is
 * exactly the failure mode this transaction exists to prevent.
 */
export function declareBundle(profileDir: string, name: string): boolean {
  const manifestPath = join(profileDir, 'package.json')
  if (!existsSync(manifestPath)) return false
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
    const dsh = (raw['dsh'] ?? {}) as Record<string, unknown>
    const profile = (dsh['profile'] ?? {}) as Record<string, unknown>
    const bundles = Array.isArray(profile['bundles']) ? (profile['bundles'] as string[]) : []
    if (bundles.includes(name)) return false
    bundles.push(name)
    profile['bundles'] = bundles
    dsh['profile'] = profile
    raw['dsh'] = dsh
    writeFileSync(manifestPath, JSON.stringify(raw, null, 2) + '\n', 'utf8')
    return true
  } catch {
    return false
  }
}

export function declaredBundles(profileDir: string): string[] {
  try {
    const raw = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8')) as { dsh?: { profile?: { bundles?: string[] } } }
    return raw.dsh?.profile?.bundles ?? []
  } catch {
    return []
  }
}

export async function installBundle(options: {
  dataRoot: string
  profile: string
  spec: string
  pnpmPath: string
  /** Node runtime for pnpm; Electron's bundled Node is not a supported kernel runtime. */
  nodeExecPath?: string
  /** Optional post-check: composes the tree and reports whether it still parses. */
  verify?: () => Promise<{ ok: boolean; detail: string }>
}): Promise<TransactionResult> {
  const profileDir = join(options.dataRoot, 'profiles', options.profile)
  mkdirSync(profileDir, { recursive: true })
  const logDir = join(options.dataRoot, 'logs')
  mkdirSync(logDir, { recursive: true })
  const outputPath = join(logDir, 'install-' + Date.now() + '.log')
  const snapshot = takeSnapshot(profileDir)
  const lines: string[] = []

  const fd = openSync(outputPath, 'w')
  const child = spawn(options.nodeExecPath ?? process.execPath, [options.pnpmPath, 'add', options.spec, '--save-exact'], {
    cwd: profileDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', fd, fd],
  })
  closeSync(fd)
  const code = await new Promise<number | null>((resolvePromise) => {
    child.on('error', () => { resolvePromise(null) })
    child.on('exit', (exitCode) => { resolvePromise(exitCode) })
  })
  lines.push('pnpm add exit=' + String(code) + ' log=' + outputPath)

  // pnpm writes dependencies only; the composition list must be updated explicitly.
  const name = bundleNameOf(options.spec)
  const declaredNow = code === 0 ? declareBundle(profileDir, name) : false
  const bundles = declaredBundles(profileDir)
  const declared = bundles.includes(name)
  lines.push('declared bundle=' + String(declared) + ' (' + name + (declaredNow ? ', added' : '') + ')')

  let verified = code === 0 && declared
  if (verified && options.verify !== undefined) {
    const check = await options.verify()
    verified = check.ok
    lines.push('tree verification: ' + (check.ok ? 'ok' : 'failed') + ' ' + check.detail)
  }

  if (!verified) {
    restoreSnapshot(profileDir, snapshot)
    lines.push('rolled back authored files: ' + Object.keys(snapshot.files).join(', '))
    log('install', 'rolled back ' + options.spec)
    return { ok: false, spec: options.spec, rolledBack: true, lines }
  }
  lines.push('install committed')
  return { ok: true, spec: options.spec, rolledBack: false, lines }
}