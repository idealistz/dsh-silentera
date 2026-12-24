import { existsSync, readdirSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface RecoveryCheck {
  id: string
  level: 'ok' | 'warn' | 'fail'
  zh: string
  en: string
  detail: string
}

export interface RecoveryInput {
  dataRoot: string
  profile: string
  hostStatus: string
  hostError: string | null
  proxy: string
}

/** Recovery assistant 体检: data dir, profile manifest, host log, snapshots, disk space, proxy. */
export function runRecoveryChecks(input: RecoveryInput): RecoveryCheck[] {
  const checks: RecoveryCheck[] = []
  const push = (id: string, level: RecoveryCheck['level'], zh: string, en: string, detail: string): void => { checks.push({ id, level, zh, en, detail }) }

  try {
    const probe = join(input.dataRoot, `.write-test-${process.pid}`)
    writeFileSync(probe, 'ok')
    rmSync(probe, { force: true })
    push('data-root', 'ok', '数据目录可写', 'Data directory is writable', input.dataRoot)
  } catch (error) {
    push('data-root', 'fail', '数据目录不可写', 'Data directory is not writable', String((error as Error).message))
  }

  const manifest = join(input.dataRoot, 'profiles', input.profile, 'package.json')
  if (existsSync(manifest)) push('profile', 'ok', 'Profile 清单存在', 'Profile manifest exists', manifest)
  else push('profile', 'fail', 'Profile 清单缺失（可用恢复助手恢复最新快照）', 'Profile manifest missing (restore the latest snapshot)', manifest)

  const hostLog = join(input.dataRoot, 'logs', 'host.log')
  if (existsSync(hostLog)) push('host-log', 'ok', '宿主日志存在', 'Host log exists', `${hostLog} (${statSync(hostLog).size} bytes)`)
  else push('host-log', 'warn', '尚无宿主日志', 'No host log yet', hostLog)

  const backupsDir = join(input.dataRoot, 'backups')
  const snapshots = existsSync(backupsDir) ? readdirSync(backupsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort().reverse() : []
  if (snapshots.length > 0) push('backups', 'ok', `快照 ${snapshots.length} 份`, `${snapshots.length} snapshot(s)`, snapshots[0]!)
  else push('backups', 'warn', '还没有快照', 'No snapshots yet', backupsDir)

  try {
    const fsInfo = statfsSync(input.dataRoot)
    const freeGb = (fsInfo.bavail * fsInfo.bsize) / 1024 ** 3
    push('disk', freeGb >= 1 ? 'ok' : 'warn', `磁盘剩余 ${freeGb.toFixed(1)} GB`, `Disk free ${freeGb.toFixed(1)} GB`, '')
  } catch {
    push('disk', 'warn', '无法读取磁盘空间', 'Disk space unavailable', '')
  }

  push('host', input.hostStatus === 'ready' ? 'ok' : input.hostStatus === 'failed' ? 'fail' : 'warn', `宿主状态：${input.hostStatus}`, `Host status: ${input.hostStatus}`, input.hostError ?? '')
  push('proxy', 'ok', `系统代理：${input.proxy}`, `System proxy: ${input.proxy}`, '')
  return checks
}