import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import yaml from 'js-yaml'
import { collectIds } from './capabilities'

export interface PluginInfo {
  name: string
  version: string | null
  /** Where the package came from, as declared in the profile manifest. */
  source: string
  /** How many entries this bundle inserts into the composed tree. */
  entries: number
  /** How many of those are switched off in the tree the host will mount. */
  disabled: number
  /** The bundle also ships a browser half. */
  hasClient: boolean
  /** Signals that this package can execute native code or scripts. */
  risks: string[]
}

const JS_TAG = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: () => null })
const PLAIN_SCHEMA = yaml.DEFAULT_SCHEMA.extend([JS_TAG])

const NATIVE_HINTS = ['node-pty', 'koffi', 'sharp', 'onnxruntime', 'sherpa-onnx', '@napi-rs', 'node-gyp', 'prebuild', 'ffi-napi']

/** The profile manifest is the only authoritative list of what is installed. */
export function installedBundles(dataRoot: string, profile: string): Array<{ name: string; source: string }> {
  const dir = join(dataRoot, 'profiles', profile)
  const manifest = join(dir, 'package.json')
  if (!existsSync(manifest)) return []
  try {
    const raw = JSON.parse(readFileSync(manifest, 'utf8')) as { dependencies?: Record<string, string>; dsh?: { profile?: { bundles?: string[] } } }
    const declared = raw.dsh?.profile?.bundles ?? []
    const dependencies = raw.dependencies ?? {}
    return declared.map((name) => ({ name, source: dependencies[name] ?? 'unknown' }))
  } catch {
    return []
  }
}

/** Resolve a bundle package directory: the profile's own node_modules first. */
export function packageDirectory(dataRoot: string, profile: string, name: string): string | null {
  const candidates = [
    join(dataRoot, 'profiles', profile, 'node_modules', name),
    join(process.cwd(), 'node_modules', name),
  ]
  for (const candidate of candidates) if (existsSync(candidate)) return candidate
  return null
}

export function describePlugins(dataRoot: string, profile: string, disabledById: Map<string, boolean>): PluginInfo[] {
  const result: PluginInfo[] = []
  for (const bundle of installedBundles(dataRoot, profile)) {
    const dir = packageDirectory(dataRoot, profile, bundle.name)
    if (dir === null) {
      result.push({ name: bundle.name, version: null, source: bundle.source, entries: 0, disabled: 0, hasClient: false, risks: ['未安装（清单声明但本地缺失）'] })
      continue
    }
    let version: string | null = null
    let hasClient = false
    const risks: string[] = []
    try {
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        version?: string
        exports?: Record<string, unknown> | string
        dsh?: { client?: unknown; bundle?: { patch?: string } }
        dependencies?: Record<string, string>
        optionalDependencies?: Record<string, string>
        scripts?: Record<string, string>
      }
      version = manifest.version ?? null
      const declaredClient = manifest.dsh?.client !== undefined
      const exportsClient = typeof manifest.exports === 'object' && manifest.exports !== null && './client' in (manifest.exports as Record<string, unknown>)
      hasClient = declaredClient || exportsClient
      const deps = { ...(manifest.dependencies ?? {}), ...(manifest.optionalDependencies ?? {}) }
      for (const hint of NATIVE_HINTS) if (Object.keys(deps).some((dep) => dep.includes(hint))) risks.push('依赖原生件: ' + hint)
      const scripts = manifest.scripts ?? {}
      if (scripts['postinstall'] !== undefined || scripts['install'] !== undefined) risks.push('安装期脚本')
    } catch {
      risks.push('package.json 不可读')
    }

    let entries = 0
    let disabled = 0
    const patch = join(dir, 'cordis.patch.yml')
    if (existsSync(patch)) {
      try {
        const ids: string[] = []
        collectIds(yaml.load(readFileSync(patch, 'utf8'), { schema: PLAIN_SCHEMA }), ids)
        const unique = new Set(ids)
        entries = unique.size
        for (const id of unique) if (disabledById.get(id) === true) disabled += 1
      } catch { risks.push('cordis.patch.yml 不可解析') }
    }

    result.push({ name: bundle.name, version, source: bundle.source, entries, disabled, hasClient, risks })
  }
  return result
}

export function profileBundlesCount(dataRoot: string, profile: string): number {
  return installedBundles(dataRoot, profile).length
}

export function nodeModuleNames(dir: string): string[] {
  try { return readdirSync(dir) } catch { return [] }
}