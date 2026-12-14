import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The shell-managed capability layer.
 *
 * deck.patch.yml belongs to the USER and is never rewritten; this file is written
 * by the capability panel only. It is applied AFTER the user layer, so a switch
 * the user just clicked always wins over an older hand-written row.
 */
export const CAPABILITY_PATCH_FILE = 'deck.capabilities.yml'

export interface CapabilityOverride {
  id: string
  disabled: boolean
}

export function capabilityPatchPath(dataRoot: string): string {
  return join(dataRoot, CAPABILITY_PATCH_FILE)
}

export function ensureCapabilityPatch(dataRoot: string): string {
  const path = capabilityPatchPath(dataRoot)
  if (!existsSync(path)) {
    mkdirSync(dataRoot, { recursive: true })
    writeFileSync(path, render([]), { encoding: 'utf8', flag: 'wx' })
  }
  return path
}

export function readOverrides(dataRoot: string): CapabilityOverride[] {
  const path = capabilityPatchPath(dataRoot)
  if (!existsSync(path)) return []
  const overrides: CapabilityOverride[] = []
  let current: CapabilityOverride | null = null
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/u)) {
    const idMatch = /^- id:\s*(.+)$/u.exec(line)
    if (idMatch !== null) {
      current = { id: (idMatch[1] ?? '').trim(), disabled: false }
      overrides.push(current)
      continue
    }
    const disabledMatch = /^  disabled:\s*(true|false)$/u.exec(line)
    if (disabledMatch !== null && current !== null) current.disabled = disabledMatch[1] === 'true'
  }
  return overrides
}

export function setOverride(dataRoot: string, id: string, disabled: boolean): CapabilityOverride[] {
  const overrides = readOverrides(dataRoot)
  const found = overrides.find((entry) => entry.id === id)
  if (found === undefined) overrides.push({ id, disabled })
  else found.disabled = disabled
  writeFileSync(capabilityPatchPath(dataRoot), render(overrides), 'utf8')
  return overrides
}

function render(overrides: CapabilityOverride[]): string {
  const lines = [
    '# Written by the DSH SilentEra capability panel. Applied after deck.patch.yml.',
    '# Each row is an id-targeted switch over the official composed tree.',
  ]
  if (overrides.length === 0) lines.push('[]')
  for (const entry of overrides) {
    lines.push('- id: ' + entry.id, '  disabled: ' + (entry.disabled ? 'true' : 'false'))
  }
  lines.push('')
  return lines.join('\n')
}