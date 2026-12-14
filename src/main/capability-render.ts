import { readState, type CapabilityState } from './capability-state'

/**
 * Renders the shell-managed patch layer from state plus a fresh official dump.
 *
 * Preset rows are emitted as RAW TEXT slices of the dump, so platform conditions
 * (`disabled: !!js process.platform === 'win32'`) survive byte for byte; only the
 * switched row's `disabled` line is rewritten.
 */
export function renderCapabilityPatch(dump: string, state: CapabilityState): string {
  const lines = [
    '# Written by the DSH SilentEra capability panel. Applied after deck.patch.yml.',
    '# Rows marked preset-<name> are raw slices of the official composed tree with',
    '# one row changed; regenerate by switching in the panel, do not hand-merge.',
  ]
  for (const [id, disabled] of Object.entries(state.host)) {
    lines.push('- id: ' + id, '  disabled: ' + (disabled ? 'true' : 'false'))
  }
  for (const [preset, switches] of Object.entries(state.preset)) {
    const block = presetBlock(dump, preset)
    if (block === null) continue
    lines.push(...applyPresetSwitches(block, switches))
  }
  if (lines.length <= 3) lines.push('[]')
  lines.push('')
  return lines.join('\n')
}

/** Slice the dump between this preset row and the next top-level row or section. */
function presetBlock(dump: string, preset: string): string[] | null {
  const lines = dump.split(/\r?\n/u)
  const start = lines.findIndex((line) => line === '- id: preset-' + preset)
  if (start < 0) return null
  let end = start + 1
  while (end < lines.length) {
    const line = lines[end] ?? ''
    if (/^- id: /u.test(line) || /^# ==/u.test(line)) break
    end += 1
  }
  return lines.slice(start, end)
}

/** Rewrite (or insert) the disabled flag of the switched plugin rows inside a block. */
function applyPresetSwitches(block: string[], switches: Record<string, boolean>): string[] {
  const out: string[] = []
  const indentOfRow = /^(\s*)- id:/u
  let current: string | null = null
  let rowStart = -1
  const flush = (): void => {
    if (current === null || rowStart < 0) return
    const wanted = switches[current]
    if (wanted === undefined) return
    // Find the row's disabled line; replace it, or append right after the id line.
    let disabledIndex = -1
    for (let index = rowStart + 1; index < block.length; index += 1) {
      const line = block[index] ?? ''
      if (/^\s*- id:/u.test(line) && index > rowStart) break
      if (disabledIndex < 0 && /^\s*disabled:/u.test(line)) disabledIndex = index
    }
    const rowIndent = indentOfRow.exec(block[rowStart] ?? '')?.[1] ?? ''
    const flag = rowIndent + '  disabled: ' + (wanted ? 'true' : 'false')
    if (disabledIndex >= 0) block[disabledIndex] = flag
    else block.splice(rowStart + 1, 0, flag)
  }
  for (let index = 0; index < block.length; index += 1) {
    const line = block[index] ?? ''
    const match = /^\s*- id: (.+)$/u.exec(line)
    if (match === null) continue
    flush()
    current = (match[1] ?? '').trim()
    rowStart = index
  }
  flush()
  return block
}

export function stateFor(dataRoot: string): CapabilityState {
  return readState(dataRoot)
}