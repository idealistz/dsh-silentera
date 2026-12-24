import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Ported from data-backup.ts, narrowed to what actually matters: the authored
 * files that a bad edit can destroy. node_modules is excluded on purpose - it is
 * reproducible, and copying it would turn a backup into a multi-GB operation.
 */
const AUTHORED = ['package.json', 'cordis.patch.yml', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']
const TOP_LEVEL = ['deck.patch.yml', 'deck.capabilities.yml', 'deck.capability-state.json', 'settings.json']

export interface BackupEntry {
  path: string
  name: string
  files: number
}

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

  for (const file of TOP_LEVEL) {
    const source = join(dataRoot, file)
    if (existsSync(source)) copyFileSync(source, join(target, file))
  }
  return target
}

/** Newest first; the panel lists them so recovery is a choice, not a memory test. */
export function listBackups(dataRoot: string): BackupEntry[] {
  const root = join(dataRoot, 'backups')
  if (!existsSync(root)) return []
  const entries: BackupEntry[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const path = join(root, entry.name)
    let files = 0
    const walk = (dir: string): void => {
      for (const child of readdirSync(dir, { withFileTypes: true })) {
        if (child.isDirectory()) walk(join(dir, child.name))
        else files += 1
      }
    }
    walk(path)
    entries.push({ path, name: entry.name, files })
  }
  return entries.sort((a, b) => (a.name < b.name ? 1 : -1))
}

/**
 * Restore authored files from a snapshot. A fresh snapshot is taken first, so
 * restoring an old state is itself undoable.
 */
export function restoreBackup(dataRoot: string, snapshotPath: string): string {
  if (!existsSync(snapshotPath)) throw new Error('no such snapshot: ' + snapshotPath)
  const safety = backupData(dataRoot)
  const profilesRoot = join(dataRoot, 'profiles')
  const backupProfiles = join(snapshotPath, 'profiles')
  if (existsSync(backupProfiles) && existsSync(profilesRoot)) {
    for (const entry of readdirSync(backupProfiles, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const target = join(profilesRoot, entry.name)
      mkdirSync(target, { recursive: true })
      for (const file of readdirSync(join(backupProfiles, entry.name), { withFileTypes: true })) {
        if (!file.isFile()) continue
        copyFileSync(join(backupProfiles, entry.name, file.name), join(target, file.name))
      }
    }
  }
  for (const file of TOP_LEVEL) {
    const source = join(snapshotPath, file)
    if (existsSync(source)) copyFileSync(source, join(dataRoot, file))
  }
  return safety
}
/** Keep the newest `keep` snapshots, drop the rest (auto checkpoints accumulate). */
export function pruneBackups(dataRoot: string, keep: number): number {
  const dir = join(dataRoot, 'backups')
  if (!existsSync(dir)) return 0
  const names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort().reverse()
  let removed = 0
  for (const name of names.slice(keep)) {
    rmSync(join(dir, name), { recursive: true, force: true })
    removed += 1
  }
  return removed
}
