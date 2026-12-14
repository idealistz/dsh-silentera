/** Round-trip proof: render a preset block with one switch and check it in the official tree. */
import { writeFileSync } from 'node:fs'
import { dumpConfig, parseEntries } from '../main/capabilities'
import { renderCapabilityPatch } from '../main/capability-render'
import { setPresetSwitch, readState } from '../main/capability-state'
import { capabilityPatchPath } from '../main/capability-patch'

async function main(): Promise<void> {
  const binPath = process.argv[2] ?? ''
  const dataRoot = process.argv[3] ?? '.preset-home'
  const preset = process.argv[4] ?? 'standard'
  const pluginId = process.argv[5] ?? 'persona'

  const first = await dumpConfig({ binPath, dataRoot, profile: 'deck', template: 'web', patchPaths: [] })
  setPresetSwitch(dataRoot, preset, pluginId, true)
  const rendered = renderCapabilityPatch(first.text, readState(dataRoot))
  writeFileSync(capabilityPatchPath(dataRoot), rendered, 'utf8')
  const lines = rendered.split(/\r?\n/u)
  const at = lines.findIndex((line) => line === '- id: preset-' + preset)
  process.stdout.write('rendered preset block head:\n' + lines.slice(at, at + 14).join('\n') + '\n')

  const second = await dumpConfig({ binPath, dataRoot, profile: 'deck', template: 'web', patchPaths: [capabilityPatchPath(dataRoot)] })
  const found = second.text.split(/\r?\n/u)
    .slice(second.text.split(/\r?\n/u).findIndex((line) => line === '- id: preset-' + preset))
  const window = found.slice(0, 60).join('\n')
  const targetLine = new RegExp('- id: ' + pluginId + '[\\s\\S]{0,200}?disabled: (true|false)', 'u').exec(window)
  process.stdout.write('after re-dump, ' + pluginId + ' -> ' + (targetLine ? targetLine[1] : 'no flag in first 200 chars') + '\n')
}

void main()