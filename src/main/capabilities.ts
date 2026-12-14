import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import yaml from 'js-yaml'
import { log } from './logger'

export interface CapabilityEntry {
  id: string
  name: string | null
  disabled: boolean
}

export interface CapabilitySnapshot {
  entries: CapabilityEntry[]
  presets: string[]
  /** Seconds the official CLI needed to compose the tree; the panel shows it. */
  dumpMs: number
}

interface DumpOptions {
  binPath: string
  dataRoot: string
  profile: string
  template: string | null
  patchPaths: string[]
  nodeExecPath?: string
}

/**
 * The capability list is derived from the OFFICIAL composed tree, never from our
 * own guess at what a layer means: `dsh --dump-config` prints the same tree a boot
 * would mount, so the panel and the runtime can never disagree.
 *
 * Capture is file-backed for the same reason host stdio is: piped child stdio is
 * refused in restricted environments.
 */
export async function dumpConfig(options: DumpOptions): Promise<{ text: string; ms: number }> {
  const logDir = join(options.dataRoot, 'logs')
  mkdirSync(logDir, { recursive: true })
  const outPath = join(logDir, 'dump-config.log')
  const args = ['--profile', options.profile]
  const profileDir = join(options.dataRoot, 'profiles', options.profile)
  if (!existsSync(profileDir) && options.template !== null) args.push('--from-default-profile', options.template)
  for (const patchPath of options.patchPaths) args.push('--patch', patchPath)
  args.push('--dump-config')

  const fd = openSync(outPath, 'w')
  const startedAt = Date.now()
  const child = spawn(options.nodeExecPath ?? process.execPath, [options.binPath, ...args], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", DSH_HOME: options.dataRoot },
    stdio: ['ignore', fd, fd],
  })
  closeSync(fd)
  const code = await new Promise<number | null>((resolvePromise) => {
    child.on('error', () => { resolvePromise(null) })
    child.on('exit', (exitCode) => { resolvePromise(exitCode) })
  })
  // DSH_HOME must point at the shell data root, so it is set through env after spawn is impossible;
  // the parent passes it below.
  const ms = Date.now() - startedAt
  const text = existsSync(outPath) ? readFileSync(outPath, 'utf8') : ''
  if (code !== 0) log('capabilities', 'dump-config exited ' + String(code))
  return { text, ms }
}

const JS_TAG = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: () => null })
const SCHEMA = yaml.DEFAULT_SCHEMA.extend([JS_TAG])

export function parseEntries(text: string): CapabilityEntry[] {
  const entries: CapabilityEntry[] = []
  try {
    const tree = yaml.load(text, { schema: SCHEMA })
    if (Array.isArray(tree)) {
      for (const row of tree) {
        if (row === null || typeof row !== 'object') continue
        const record = row as Record<string, unknown>
        const id = record['id']
        if (typeof id !== 'string') continue
        const name = record['name']
        entries.push({
          id,
          name: typeof name === 'string' ? name : null,
          disabled: record['disabled'] === true,
        })
      }
      if (entries.length > 0) return entries
    }
  } catch (error) {
    log('capabilities', 'yaml parse failed, falling back to line scan: ' + (error as Error).message)
  }
  // Fallback: a dump this shell cannot parse must not become a blank panel.
  let current: CapabilityEntry | null = null
  for (const line of text.split(/\r?\n/u)) {
    const idMatch = /^- id:\s*(.+)$/u.exec(line)
    if (idMatch !== null) {
      current = { id: (idMatch[1] ?? '').trim(), name: null, disabled: false }
      entries.push(current)
      continue
    }
    if (current !== null && /^  disabled:\s*true$/u.test(line)) current.disabled = true
    if (current !== null) {
      const nameMatch = /^  name:\s*(.+)$/u.exec(line)
      if (nameMatch !== null) current.name = (nameMatch[1] ?? '').trim()
    }
  }
  return entries
}

const PRESET_SUFFIX = '.patch.yml'

/**
 * Presets ship inside the web-app package, which is a sibling of the dsh CLI
 * package. binPath is .../node_modules/@deepseek-ai/dsh/lib/bin.js, so the scope
 * directory is three levels up; a packaged build may lay it out differently, hence
 * the candidate list instead of one derived path.
 */
function presetsDirectory(binPath: string): string | null {
  const scopeDir = dirname(dirname(dirname(binPath)))
  const candidates = [
    join(scopeDir, 'dsh-web-app', 'presets'),
    join(process.cwd(), 'node_modules', '@deepseek-ai', 'dsh-web-app', 'presets'),
  ]
  for (const candidate of candidates) if (existsSync(candidate)) return candidate
  return null
}

/** Preset names ship as `<name>.patch.yml` files beside the web-app package manifest. */
export function listPresets(binPath: string): string[] {
  try {
    const dir = presetsDirectory(binPath)
    if (dir === null) return []
    return readdirSync(dir)
      .filter((name) => name.endsWith(PRESET_SUFFIX))
      .map((name) => name.slice(0, -PRESET_SUFFIX.length))
  } catch {
    return []
  }
}

/**
 * Which presets mount which entry ids. This IS the official capability switch
 * semantics: on the Web surface a tool row is disabled at bundle level and then
 * mounted by the session's preset, so "who provides this" is a preset, not a bundle.
 */
/** Collect every `id: <string>` in a parsed YAML tree, at any depth. */
export function collectIds(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectIds(item, out)
    return
  }
  if (node === null || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  const id = record['id']
  if (typeof id === 'string') out.push(id)
  for (const [key, value] of Object.entries(record)) {
    if (key !== 'id') collectIds(value, out)
  }
}

/** A preset mounts its agent rows through `config.plugins`, so membership lives there. */
function collectPluginIds(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectPluginIds(item, out)
    return
  }
  if (node === null || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  const plugins = record['plugins']
  if (Array.isArray(plugins)) {
    for (const plugin of plugins) {
      if (plugin === null || typeof plugin !== 'object') continue
      const id = (plugin as Record<string, unknown>)['id']
      if (typeof id === 'string') out.push(id)
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (key !== 'plugins') collectPluginIds(value, out)
  }
}

/** Rows a preset mounts, plus whether the official row carries a !!js platform condition. */
export function presetRows(binPath: string): Array<{ id: string; disabled: boolean; platformCondition: boolean }> {
  const rows: Array<{ id: string; disabled: boolean; platformCondition: boolean }> = []
  const seen = new Set<string>()
  const dir = presetsDirectory(binPath)
  if (dir === null) return rows
  for (const preset of listPresets(binPath)) {
    let text = ''
    try { text = readFileSync(join(dir, preset + PRESET_SUFFIX), 'utf8') } catch { continue }
    let tree: unknown = null
    try { tree = yaml.load(text, { schema: SCHEMA }) } catch { continue }
    const ids: string[] = []
    try { collectPluginIds(tree, ids) } catch { continue }
    if (ids.length === 0) continue
    for (const id of ids) {
      if (seen.has(id)) continue
      seen.add(id)
      const platformCondition = new RegExp('- id: ' + id + '[^\\n]*\\n[\\s\\S]{0,160}?disabled: !!js', 'u').test(text)
      rows.push({ id, disabled: false, platformCondition })
    }
  }
  return rows
}

export function presetMembership(binPath: string): Record<string, string[]> {
  const membership: Record<string, string[]> = {}
  for (const preset of listPresets(binPath)) {
    const dir = presetsDirectory(binPath)
    if (dir === null) continue
    let text = ''
    try { text = readFileSync(join(dir, preset + PRESET_SUFFIX), 'utf8') } catch { continue }
    const ids: string[] = []
    try {
      collectPluginIds(yaml.load(text, { schema: SCHEMA }), ids)
    } catch (error) {
      log('capabilities', 'preset parse failed for ' + preset + ': ' + (error as Error).message)
      continue
    }
    for (const id of ids) {
      const owners = membership[id] ?? []
      if (!owners.includes(preset)) owners.push(preset)
      membership[id] = owners
    }
  }
  return membership
}

export function sizeOf(path: string): number {
  try { return statSync(path).size } catch { return 0 }
}