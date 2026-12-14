import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Ported from data-backup.ts, narrowed to what actually matters: the authored
 * files that a bad edit can destroy. node_modules is excluded on purpose - it is
 * reproducible, and copying it would turn a backup into a multi-GB operation.
 */
const AUTHORED = ['package.json', 'cordis.patch.yml', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']

export function backupData(dataRoot: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const target = join(dataRoot, 'backups', stamp)
  mkdirSync(target, { recursive: true })

  const settings = join(dataRoot, 'settings.json')
  if (existsSync(settings)) copyFileSync(settings, join(target, 'settings.json'))

  const profilesRoot = join(dataRoot, 'profiles')
  if (existsSync(profilesRoot)) {
    for (const entry of readdirSync(profilesRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const outDir = join(target, 'profiles', entry.name)
      mkdirSync(outDir, { recursive: true })
      for (const file of AUTHORED) {
        const source = join(profilesRoot, entry.name, file)
        if (existsSync(source)) copyFileSync(source, join(outDir, file))
      }
    }
  }

  for (const file of ['deck.patch.yml', 'deck.capabilities.yml', 'deck.capability-state.json']) {
    const source = join(dataRoot, file)
    if (existsSync(source)) copyFileSync(source, join(target, file))
  }
  return target
}