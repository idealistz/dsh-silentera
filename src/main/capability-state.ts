import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The panel's own record of what the user switched.
 *
 * State lives in JSON, the patch file is RENDERED from state + a fresh official
 * dump. That keeps one authority: a rendered YAML block never has to be parsed
 * back, and preset blocks keep their raw text (including !!js platform conditions,
 * which a YAML round-trip would silently destroy).
 */
export interface CapabilityState {
  /** Host-plane rows: id -> disabled. */
  host: Record<string, boolean>
  /** Preset-inner rows: preset -> plugin id -> disabled. */
  preset: Record<string, Record<string, boolean>>
}

const FILE = 'deck.capability-state.json'

export function readState(dataRoot: string): CapabilityState {
  const path = join(dataRoot, FILE)
  if (!existsSync(path)) return { host: {}, preset: {} }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<CapabilityState>
    return { host: raw.host ?? {}, preset: raw.preset ?? {} }
  } catch {
    return { host: {}, preset: {} }
  }
}

export function writeState(dataRoot: string, state: CapabilityState): void {
  writeFileSync(join(dataRoot, FILE), JSON.stringify(state, null, 2) + '\n', 'utf8')
}

export function setHostSwitch(dataRoot: string, id: string, disabled: boolean): CapabilityState {
  const state = readState(dataRoot)
  state.host[id] = disabled
  writeState(dataRoot, state)
  return state
}

export function setPresetSwitch(dataRoot: string, preset: string, pluginId: string, disabled: boolean): CapabilityState {
  const state = readState(dataRoot)
  const group = state.preset[preset] ?? {}
  group[pluginId] = disabled
  state.preset[preset] = group
  writeState(dataRoot, state)
  return state
}