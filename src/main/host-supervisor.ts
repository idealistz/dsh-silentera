import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './logger'
import type { HostState } from '../shared/ipc'

const WEB_URL = /(http:\/\/127\.0\.0\.1:\d+[^\s"]*)/u
const SHUTDOWN_GRACE_MS = 5000

export interface HostOptions {
  dataRoot: string
  profile: string
  template: string | null
  binPath: string
  /** Declarative shell patch layer, applied after the profile own layer. */
  patchPath: string | null
}

/**
 * Owns exactly one dsh host process: spawn, readiness detection, bounded shutdown.
 * MUST-6 of the shell contract, kept deliberately small.
 */
export class HostSupervisor {
  private child: ChildProcessWithoutNullStreams | null = null
  private state: HostState = { status: 'idle', url: null, pid: null, error: null, updatedAt: Date.now() }
  private readonly listeners = new Set<(state: HostState) => void>()

  constructor(private readonly options: HostOptions) {}

  onState(listener: (state: HostState) => void): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => { this.listeners.delete(listener) }
  }

  getState(): HostState {
    return this.state
  }

  start(): HostState {
    if (this.child !== null) return this.state
    const profileDir = join(this.options.dataRoot, 'profiles', this.options.profile)
    const args = ['--profile', this.options.profile]
    if (!existsSync(profileDir) && this.options.template !== null) {
      args.push('--from-default-profile', this.options.template)
    }
    if (this.options.patchPath !== null) args.push('--patch', this.options.patchPath)
    // The shell owns the window; the host must never open a system browser.
    args.push('--no-open')

    log('host', 'spawn ' + JSON.stringify({ profile: this.options.profile, bin: this.options.binPath, args }))
    const child = spawn(process.execPath, [this.options.binPath, ...args], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: this.options.dataRoot },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.child = child
    this.publish({ status: 'starting', url: null, pid: child.pid ?? null, error: null })

    child.stdout.on('data', (chunk: Buffer) => { this.consume(chunk.toString()) })
    child.stderr.on('data', (chunk: Buffer) => { log('host.stderr', chunk.toString().trimEnd()) })
    child.on('error', (error) => {
      log('host', 'spawn error: ' + error.message)
      this.child = null
      this.publish({ status: 'failed', url: null, pid: null, error: error.message })
    })
    child.on('exit', (code, signal) => {
      log('host', 'exit code=' + String(code) + ' signal=' + String(signal))
      this.child = null
      const status = this.state.status === 'ready' ? 'stopped' : 'failed'
      this.publish({ status, url: null, pid: null, error: code === 0 ? null : 'host exited (' + String(code) + ')' })
    })
    return this.state
  }

  async restart(): Promise<HostState> {
    await this.stop()
    return this.start()
  }

  /** MUST-9: bounded, and never blocks the shell quit path. */
  async stop(): Promise<void> {
    const child = this.child
    if (child === null) return
    this.child = null
    await new Promise<void>((resolvePromise) => {
      let settled = false
      const done = (): void => { if (!settled) { settled = true; resolvePromise() } }
      const timer = setTimeout(() => { kill(child, 'SIGKILL'); done() }, SHUTDOWN_GRACE_MS)
      child.once('exit', () => { clearTimeout(timer); done() })
      kill(child, 'SIGTERM')
    })
  }

  private consume(text: string): void {
    for (const line of text.split(/\r?\n/u)) {
      const trimmed = line.trim()
      if (trimmed.length === 0) continue
      log('host', trimmed)
      const match = WEB_URL.exec(trimmed)
      if (match !== null && this.state.status !== 'ready') {
        this.publish({ status: 'ready', url: match[1] ?? null, pid: this.child?.pid ?? null, error: null })
      }
    }
  }

  private publish(patch: Partial<HostState>): void {
    this.state = { ...this.state, ...patch, updatedAt: Date.now() }
    for (const listener of this.listeners) listener(this.state)
  }
}

function kill(child: ChildProcessWithoutNullStreams, signal: NodeJS.Signals): void {
  try {
    child.kill(signal)
  } catch (error) {
    log('host', 'kill failed: ' + (error as Error).message)
  }
}