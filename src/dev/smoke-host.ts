/**
 * Process-level smoke test: exercises the real HostSupervisor against a real dsh
 * CLI, with no Electron window (this environment cannot open one).
 * Usage: smoke-host <binPath> <dataRoot> [profile]
 */
import { ensureCapabilityPatch } from '../main/capability-patch'
import { HostSupervisor } from '../main/host-supervisor'
import { ensureShellPatch } from '../main/profiles'

const binPath = process.argv[2] ?? ''
const dataRoot = process.argv[3] ?? '.smoke-home'
const profile = process.argv[4] ?? 'deck'
const nodeExecPath = process.env['ELECTRON_NODE']

if (binPath.length === 0) {
  console.error('usage: smoke-host <binPath> <dataRoot> [profile]')
  process.exit(2)
}

const patchPaths = [ensureShellPatch(dataRoot), ensureCapabilityPatch(dataRoot)]
process.stdout.write('PATCHES ' + patchPaths.join(' | ') + '\n')

const supervisor = new HostSupervisor({
  dataRoot,
  binPath,
  profile,
  template: 'web',
  patchPaths,
  ...(nodeExecPath === undefined ? {} : { nodeExecPath }),
})

const timer = setTimeout(() => { void shutdown(1, 'TIMEOUT_NO_READY') }, 120000)

supervisor.onState((state) => {
  process.stdout.write('STATE ' + JSON.stringify(state) + '\n')
  if (state.status === 'ready') {
    clearTimeout(timer)
    setTimeout(() => { void shutdown(0, 'READY_THEN_STOPPED') }, 800)
  }
})

supervisor.start()

async function shutdown(code: number, label: string): Promise<void> {
  const startedAt = Date.now()
  await supervisor.stop()
  process.stdout.write(label + ' stopMs=' + (Date.now() - startedAt) + '\n')
  process.exit(code)
}