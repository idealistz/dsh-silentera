/**
 * PTY sidecar. Runs under a NODE runtime (not Electron) so node-pty matches the
 * Node ABI without an Electron rebuild step. Protocol: JSON lines in/out.
 *
 * in : {"t":"start", shell, args, cwd, cols, rows} | {"t":"write", data}
 *      | {"t":"resize", cols, rows} | {"t":"stop"}
 * out: {"t":"data", data} | {"t":"exit", code} | {"t":"error", message}
 */
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'

const nodeRequire = createRequire(__filename)

interface PtyProcess {
  onData(handler: (data: string) => void): void
  onExit(handler: (event: { exitCode: number }) => void): void
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(): void
}

interface PtyModule {
  spawn(file: string, args: string[], options: Record<string, unknown>): PtyProcess
}

let pty: PtyModule | null = null
try {
  pty = nodeRequire('node-pty') as PtyModule
} catch (error) {
  emit({ t: 'error', message: 'node-pty unavailable: ' + (error as Error).message })
}

let child: PtyProcess | null = null

function emit(message: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(message) + '\n')
}

const reader = createInterface({ input: process.stdin })

reader.on('line', (line) => {
  if (line.trim().length === 0) return
  let message: Record<string, unknown>
  try { message = JSON.parse(line) as Record<string, unknown> } catch { emit({ t: 'error', message: 'bad json' }); return }
  const type = message['t']

  if (type === 'start') {
    const module = pty
    if (module === null) { emit({ t: 'error', message: 'node-pty unavailable' }); return }
    if (child !== null) { emit({ t: 'error', message: 'pty already started' }); return }
    const shell = typeof message['shell'] === 'string' ? message['shell'] : defaultShell()
    const args = Array.isArray(message['args']) ? (message['args'] as string[]) : []
    const cwd = typeof message['cwd'] === 'string' ? message['cwd'] : process.cwd()
    const cols = typeof message['cols'] === 'number' ? message['cols'] : 120
    const rows = typeof message['rows'] === 'number' ? message['rows'] : 30
    let spawned: PtyProcess
    try {
      spawned = module.spawn(shell, args, { name: 'xterm-color', cols, rows, cwd, env: process.env })
    } catch (error) {
      emit({ t: 'error', message: 'spawn failed: ' + (error as Error).message })
      return
    }
    child = spawned
    spawned.onData((data) => { emit({ t: 'data', data }) })
    spawned.onExit((event) => { emit({ t: 'exit', code: event.exitCode }); child = null })
    emit({ t: 'ready', shell, cols, rows })
    return
  }

  if (type === 'write') {
    if (child === null) { emit({ t: 'error', message: 'no pty' }); return }
    child.write(String(message['data'] ?? ''))
    return
  }

  if (type === 'resize') {
    if (child === null) return
    child.resize(Number(message['cols'] ?? 120), Number(message['rows'] ?? 30))
    return
  }

  if (type === 'stop') {
    child?.kill()
    child = null
    return
  }
})

reader.on('close', () => { child?.kill() })

function defaultShell(): string {
  if (process.platform === 'win32') return process.env['COMSPEC'] ?? 'cmd.exe'
  return process.env['SHELL'] ?? '/bin/bash'
}