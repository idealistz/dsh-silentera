import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readSync, statSync } from 'node:fs'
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
  /** Declarative patch layers, applied in order after the profile own layer. */
  patchPaths: string[]
  /** Runtime that runs the host bin. Defaults to process.execPath (Electron in node mode). */
  nodeExecPath?: string
  /** Extra app-level flags appended verbatim (LAN bind, TLS, trusted hosts). */
  extraArgs?: string[]
  /** Extra environment entries merged over the sanitized inherited env. */
  extraEnv?: Record<string, string>
}

/**
 * Owns exactly one dsh host process: spawn, readiness detection, bounded shutdown.
 *
 * The host writes to a log FILE rather than a pipe on purpose: piped stdio is the
 * one process boundary that restricted environments refuse, and a file keeps the
 * host transcript on disk for support. Readiness is detected by polling the file.
 */
export class HostSupervisor {
  private child: ChildProcess | null = null
  private state: HostState = { status: 'idle', url: null, pid: null, error: null, updatedAt: Date.now() }
  private readonly listeners = new Set<(state: HostState) => void>()
  private pollTimer: NodeJS.Timeout | null = null
  private logPath = ''
  private readOffset = 0
  private stopping = false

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
    // A profile exists only when its manifest does: the shell creates the directory
    // itself (node_modules for its plugin), and an empty directory would make the
    // kernel refuse to boot with "profile does not exist".
    const initialized = existsSync(join(profileDir, 'package.json'))
    const args = ['--profile', this.options.profile]
    if (!initialized && this.options.template !== null) {
      args.push('--from-default-profile', this.options.template)
    }
    for (const patchPath of this.options.patchPaths) args.push('--patch', patchPath)
    // Ephemeral port: two shells, or a shell beside a user-run web host, must not
    // fight over the 3080 default. The bound port arrives in the printed URL.
    args.push('--port', '0')
    if (this.options.extraArgs !== undefined) args.push(...this.options.extraArgs)
    // The shell owns the window; the host must never open a system browser.
    args.push('--no-open')

    this.logPath = join(this.options.dataRoot, 'logs', 'host.log')
    mkdirSync(join(this.options.dataRoot, 'logs'), { recursive: true })
    // The kernel's spill store calls os.tmpdir(); under some launch tokens the
    // inherited TEMP is read-only (EPERM mkdtemp). Give the host its own temp.
    const hostTemp = join(this.options.dataRoot, 'tmp')
    mkdirSync(hostTemp, { recursive: true })
    const fd = openSync(this.logPath, 'a')
    this.readOffset = statSync(this.logPath).size

    log('host', 'spawn ' + JSON.stringify({ profile: this.options.profile, bin: this.options.binPath, args }))
    // The kernel hangs at startup when HTTP(S)_PROXY is present, so the shell's
    // system-proxy discovery (used by its own update fetch) must not leak here.
    const inherited: NodeJS.ProcessEnv = { ...process.env }
    for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'no_proxy', 'NODE_USE_ENV_PROXY']) delete inherited[key]
    const child = spawn(this.options.nodeExecPath ?? process.execPath, [this.options.binPath, ...args], {
      env: { ...inherited, ...(this.options.extraEnv ?? {}), ELECTRON_RUN_AS_NODE: '1', DSH_HOME: this.options.dataRoot, TMP: hostTemp, TEMP: hostTemp },
      // File-backed stdio: no pipes, no backpressure, transcript kept on disk.
      stdio: ['ignore', fd, fd],
    })
    closeSync(fd)
    this.child = child
    this.stopping = false
    this.publish({ status: 'starting', url: null, pid: child.pid ?? null, error: null })

    // Polling beats fs.watch here: a watcher on a file another process appends to
    // is not reliable across platforms, and a missed notification delays readiness
    // until exit. 250 ms costs nothing and cannot miss a write.
    this.pollTimer = setInterval(() => { this.drain() }, 250)

    child.on('error', (error) => {
      log('host', 'spawn error: ' + error.message)
      this.child = null
      this.publish({ status: 'failed', url: null, pid: null, error: error.message })
    })
    child.on('exit', (code, signal) => {
      this.drain()
      log('host', 'exit code=' + String(code) + ' signal=' + String(signal))
      this.child = null
      this.stopPolling()
      const expected = this.stopping || code === 0
      const status = this.state.status === 'ready' || this.stopping ? 'stopped' : 'failed'
      this.publish({ status, url: null, pid: null, error: expected ? null : 'host exited (' + String(code) + ')' })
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
    if (child === null) {
      this.stopPolling()
      return
    }
    this.child = null
    this.stopping = true
    await new Promise<void>((resolvePromise) => {
      let settled = false
      const done = (): void => { if (!settled) { settled = true; resolvePromise() } }
      const timer = setTimeout(() => { kill(child, 'SIGKILL'); done() }, SHUTDOWN_GRACE_MS)
      child.once('exit', () => { clearTimeout(timer); done() })
      kill(child, 'SIGTERM')
    })
    this.stopPolling()
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }

/** Read only the bytes appended since the previous drain. */
  private drain(): void {
    try {
      const size = statSync(this.logPath).size
      if (size <= this.readOffset) return
      const buffer = Buffer.alloc(size - this.readOffset)
      const fd = openSync(this.logPath, 'r')
      readSync(fd, buffer, 0, buffer.length, this.readOffset)
      closeSync(fd)
      this.readOffset = size
      this.consume(buffer.toString())
    } catch (error) {
      log('host', 'drain failed: ' + (error as Error).message)
    }
  }

  private consume(text: string): void {
    for (const line of text.split(/\r?\n/u)) {
      const trimmed = line.trim()
      if (trimmed.length === 0) continue
      log('host', trimmed)
      const match = WEB_URL.exec(trimmed)
      if (match !== null && this.state.status !== 'ready') {
        this.publish({ status: 'ready', url: match[1] ?? null, error: null })
      }
    }
  }

  private publish(patch: Partial<HostState>): void {
    this.state = { ...this.state, ...patch, updatedAt: Date.now() }
    for (const listener of this.listeners) listener(this.state)
  }
}

function kill(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    child.kill(signal)
  } catch (error) {
    log('host', 'kill failed: ' + (error as Error).message)
  }
}