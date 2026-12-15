import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './logger'

/**
 * Ships the shell's own capability plugin into a profile, the way the reference
 * desktop ships its webserver plugin: one row inserted into the composition,
 * never a rewrite of the kernel's files.
 */
export const SHELL_PLUGIN = 'dsh-silentera-shell'

export function ensureShellPlugin(options: { profileDir: string; sourceDir: string }): boolean {
  // Never touch a profile the kernel has not created yet.
  if (!existsSync(join(options.profileDir, 'package.json'))) return false
  const target = join(options.profileDir, 'node_modules', SHELL_PLUGIN)
  if (!existsSync(options.sourceDir)) {
    log('shell', 'shell plugin source missing: ' + options.sourceDir)
    return false
  }
  if (!existsSync(target)) {
    mkdirSync(join(options.profileDir, 'node_modules'), { recursive: true })
    cpSync(options.sourceDir, target, { recursive: true })
  }
  const manifestPath = join(options.profileDir, 'package.json')
  if (!existsSync(manifestPath)) return false
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
    const dsh = (raw['dsh'] ?? {}) as Record<string, unknown>
    const profile = (dsh['profile'] ?? {}) as Record<string, unknown>
    const bundles = Array.isArray(profile['bundles']) ? (profile['bundles'] as string[]) : []
    if (bundles.includes(SHELL_PLUGIN)) return false
    bundles.push(SHELL_PLUGIN)
    profile['bundles'] = bundles
    dsh['profile'] = profile
    raw['dsh'] = dsh
    writeFileSync(manifestPath, JSON.stringify(raw, null, 2) + '\n', 'utf8')
    log('shell', 'shell plugin declared in ' + manifestPath)
    return true
  } catch (error) {
    log('shell', 'shell plugin declaration failed: ' + String(error))
    return false
  }
}