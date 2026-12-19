import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function tail(path: string, lines: number): string {
  try {
    if (!existsSync(path)) return ''
    const text = readFileSync(path, 'utf8')
    return text.split(/\r?\n/u).slice(-lines).join('\n')
  } catch { return '' }
}

/** Ported from the shipped desktop's Export Diagnostics: one JSON file in the data root. */
export function writeDiagnostics(dataRoot: string, info: Record<string, unknown>): string {
  const dir = join(dataRoot, 'diagnostics')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const path = join(dir, `diagnostics-${stamp}.json`)
  const logs = {
    shell: tail(join(dataRoot, 'logs', 'shell.log'), 80),
    host: tail(join(dataRoot, 'logs', 'host.log'), 80),
  }
  writeFileSync(path, JSON.stringify({ generatedAt: new Date().toISOString(), ...info, logs }, null, 2), 'utf8')
  return path
}