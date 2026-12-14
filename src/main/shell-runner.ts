import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Ported from desktop-terminal.ts, first step: a command surface the shell owns.
 *
 * Output is file-backed rather than piped, the same boundary the host supervisor
 * respects, so this also works in restricted hosts. An interactive PTY needs
 * node-pty and a native build; that is the documented upgrade path.
 */
export interface CommandResult {
  code: number | null
  out: string
  err: string
  ms: number
  logPath: string
}

const MAX_OUTPUT = 64 * 1024

export async function runCommand(options: { dataRoot: string; command: string; cwd: string }): Promise<CommandResult> {
  const logDir = join(options.dataRoot, 'logs')
  mkdirSync(logDir, { recursive: true })
  const stamp = Date.now()
  const outPath = join(logDir, 'cmd-' + stamp + '.log')
  const errPath = join(logDir, 'cmd-' + stamp + '.err.log')
  const outFd = openSync(outPath, 'w')
  const errFd = openSync(errPath, 'w')

  const isWindows = process.platform === 'win32'
  const file = isWindows ? 'powershell.exe' : 'bash'
  const args = isWindows ? ['-NoProfile', '-Command', options.command] : ['-lc', options.command]
  const startedAt = Date.now()
  const child = spawn(file, args, { cwd: options.cwd, stdio: ['ignore', outFd, errFd], windowsHide: true })
  closeSync(outFd)
  closeSync(errFd)

  const code = await new Promise<number | null>((resolvePromise) => {
    child.on('error', () => { resolvePromise(null) })
    child.on('exit', (exitCode) => { resolvePromise(exitCode) })
  })

  const read = (path: string): string => {
    try {
      const text = readFileSync(path, 'utf8')
      return text.length > MAX_OUTPUT ? text.slice(-MAX_OUTPUT) : text
    } catch {
      return ''
    }
  }
  return { code, out: read(outPath), err: read(errPath), ms: Date.now() - startedAt, logPath: outPath }
}