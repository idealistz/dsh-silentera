import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './logger'

/**
 * Owns the PTY sidecar: a Node process running node-pty, never Electron.
 *
 * Why a sidecar: node-pty is a native addon. Running it under Electron would force
 * an ABI-matched rebuild on every Electron upgrade; the sidecar keeps one Node ABI
 * for the terminal while the shell stays replaceable.
 */
export interface PtyEvent {
  type: 'data' | 'exit' | 'error' | 'ready'
  data?: string
  code?: number
  message?: string
}

export class PtySupervisor {
  private child: ChildProcess | null = null
  private readonly listeners = new Set<(event: PtyEvent) => void>()

  constructor(private readonly nodePath: string, private readonly hostScript: string) {}

  onEvent(listener: (event: PtyEvent) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  get running(): boolean {
    return this.child !== null
  }

  start(shell: string, args: string[], cwd: string, cols = 120, rows = 30): boolean {
    if (this.child !== null) return true
    if (!existsSync(this.hostScript)) {
      this.emit({ type: 'error', message: 'pty host missing: ' + this.hostScript })
      return false
    }
    const child = spawn(this.nodePath, [this.hostScript], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '0' },
    })
    this.child = child

    child.stdout?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/u)) {
        if (line.trim().length === 0) continue
        try {
          const message = JSON.parse(line) as { t: string; data?: string; code?: number; message?: string }
          if (message.t === 'data') this.emit({ type: 'data', data: message.data ?? '' })
          else if (message.t === 'exit') this.emit({ type: 'exit', code: message.code ?? 0 })
          else if (message.t === 'error') this.emit({ type: 'error', message: message.message ?? 'pty error' })
          else if (message.t === 'ready') this.emit({ type: 'ready' })
        } catch {
          this.emit({ type: 'data', data: line })
        }
      }
    })
    child.stderr?.on('data', (chunk: Buffer) => { log('pty', chunk.toString().trimEnd()) })
    child.on('exit', (code) => {
      this.child = null
      this.emit({ type: 'exit', code: code ?? 0 })
    })
    child.on('error', (error) => {
      this.child = null
      this.emit({ type: 'error', message: error.message })
    })

    this.send({ t: 'start', shell, args, cwd, cols, rows })
    return true
  }

  write(data: string): void {
    this.send({ t: 'write', data })
  }

  resize(cols: number, rows: number): void {
    this.send({ t: 'resize', cols, rows })
  }

  stop(): void {
    this.send({ t: 'stop' })
    this.child?.kill()
    this.child = null
  }

  private send(message: Record<string, unknown>): void {
    const child = this.child
    if (child?.stdin === null || child?.stdin === undefined) return
    child.stdin.write(JSON.stringify(message) + '\n')
  }

  private emit(event: PtyEvent): void {
    for (const listener of this.listeners) listener(event)
  }
}