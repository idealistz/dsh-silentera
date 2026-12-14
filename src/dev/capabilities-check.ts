/** Prints the capability snapshot the panel would render. Usage: capabilities-check <binPath> <dataRoot> [profile] */
import { dumpConfig, listPresets, parseEntries, presetMembership } from '../main/capabilities'
import { ensureCapabilityPatch } from '../main/capability-patch'
import { ensureShellPatch } from '../main/profiles'

async function main(): Promise<void> {
  const binPath = process.argv[2] ?? ''
  const dataRoot = process.argv[3] ?? '.smoke-home'
  const profile = process.argv[4] ?? 'deck'

  const patchPaths = [ensureShellPatch(dataRoot), ensureCapabilityPatch(dataRoot)]
  const dumped = await dumpConfig({ binPath, dataRoot, profile, template: 'web', patchPaths })
  const entries = parseEntries(dumped.text)
  const off = entries.filter((entry) => entry.disabled)
  process.stdout.write('dumpMs=' + dumped.ms + ' entries=' + entries.length + ' disabled=' + off.length + '\n')
  const membership = presetMembership(binPath)
  const presetRows = Object.keys(membership).length
  process.stdout.write('presets=' + listPresets(binPath).join(',') + ' mappedRows=' + presetRows + '\n')
  const sample = Object.keys(membership).slice(0, 6).map((id) => id + '->' + (membership[id] ?? []).join('/')).join(', ')
  process.stdout.write('membership sample: ' + sample + '\n')
  process.stdout.write('sample disabled: ' + off.slice(0, 8).map((entry) => entry.id).join(',') + '\n')
  process.stdout.write('shell rows: ' + entries.filter((entry) => entry.id === 'session-telemetry-otel').map((entry) => entry.id + (entry.disabled ? '(off)' : '(on)')).join(',') + '\n')
}

void main()