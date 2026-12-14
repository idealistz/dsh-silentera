import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

let logFile: string | null = null

export function openLogger(dataRoot: string): void {
  mkdirSync(join(dataRoot, 'logs'), { recursive: true })
  logFile = join(dataRoot, 'logs', 'shell.log')
}

export function log(scope: string, message: string): void {
  const line = `${new Date().toISOString()} [${scope}] ${message}`
  if (logFile !== null) {
    try {
      appendFileSync(logFile, line + '\n')
    } catch {
      // A broken log file must never take the shell down.
    }
  }
  process.stdout.write(line + '\n')
}