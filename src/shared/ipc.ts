/** Channels and payloads shared by the Electron main process, preload and the renderer. */
export const IPC = {
  getState: 'deck:get-state',
  stateEvent: 'deck:state',
  restart: 'deck:restart',
  quit: 'deck:quit',
  profiles: 'deck:profiles',
  selectProfile: 'deck:select-profile',
  capabilities: 'deck:capabilities',
  setCapability: 'deck:set-capability',
  setPresetCapability: 'deck:set-preset-capability',
  installPlugin: 'deck:install-plugin',
  profileCreate: 'deck:profile-create',
  profileDelete: 'deck:profile-delete',
  profileClone: 'deck:profile-clone',
  backup: 'deck:backup',
  backups: 'deck:backups',
  restoreBackup: 'deck:restore-backup',
  checkUpdate: 'deck:check-update',
  runCommand: 'deck:run-command',
  ptyStart: 'deck:pty-start',
  ptyWrite: 'deck:pty-write',
  ptyResize: 'deck:pty-resize',
  ptyStop: 'deck:pty-stop',
  ptyData: 'deck:pty-data',
  lanStatus: 'deck:lan-status',
  setLan: 'deck:set-lan',
  systemPrefs: 'deck:system-prefs',
  setAutostart: 'deck:set-autostart',
  openDataDir: 'deck:open-data-dir',
  onboarding: 'deck:onboarding',
  finishOnboarding: 'deck:finish-onboarding',
  exportCapabilities: 'deck:export-capabilities',
  chooseDataDir: 'deck:choose-data-dir',
  theme: 'deck:theme',
  themeEvent: 'deck:theme-changed',
  downloadUpdate: 'deck:download-update',
  installUpdate: 'deck:install-update',
  exportDiagnostics: 'deck:export-diagnostics',
  relaunchSafeMode: 'deck:relaunch-safe-mode',
  updateProgress: 'deck:update-progress',
  keybindings: 'deck:keybindings',
  setKeybindings: 'deck:set-keybindings',
  locale: 'deck:locale',
  setLocale: 'deck:set-locale',
  localeEvent: 'deck:locale-changed',
  recoveryCheck: 'deck:recovery-check',
  repairProfile: 'deck:repair-profile',
} as const

export type HostStatus = 'idle' | 'starting' | 'ready' | 'failed' | 'stopped'

export interface HostState {
  status: HostStatus
  /** Web UI URL reported by the official dsh host, including its access token. */
  url: string | null
  pid: number | null
  error: string | null
  updatedAt: number
}

export interface ProfileInfo {
  name: string
  initialized: boolean
  current: boolean
}

export interface ProfilesSnapshot {
  current: string
  profiles: ProfileInfo[]
  template: string | null
}

export interface CapabilityEntry {
  id: string
  name: string | null
  /** Effective state in the composed tree the host will mount. */
  disabled: boolean
  /** True when this row is switched by the shell layer rather than a bundle. */
  managed: boolean
  /** Official presets that mount this row, when the row belongs to the agent plane. */
  presets: string[]
  /** False for rows that exist only inside a preset (their switch rewrites that preset). */
  hostPlane: boolean
  /** True when the official row carries a platform condition (!!js); never switched here. */
  platformCondition: boolean
}

export interface PluginInfo {
  name: string
  version: string | null
  source: string
  entries: number
  disabled: number
  hasClient: boolean
  risks: string[]
}

export interface CapabilitySnapshot {
  entries: CapabilityEntry[]
  presets: string[]
  plugins: PluginInfo[]
  dumpMs: number
  error: string | null
}

export interface InstallResult {
  ok: boolean
  spec: string
  rolledBack: boolean
  lines: string[]
}

export interface LanStatus {
  enabled: boolean
  port: number
  addresses: string[]
  urls: string[]
  certPath: string | null
}

export interface UpdateStatus {
  current: string
  latest: string | null
  hasUpdate: boolean
  url: string | null
  sha256?: string | null
  message: string
}

export interface CommandResult {
  code: number | null
  out: string
  err: string
  ms: number
  logPath: string
}

export interface DeckBridge {
  getState(): Promise<HostState>
  onState(listener: (state: HostState) => void): () => void
  restart(): Promise<HostState>
  quit(): Promise<void>
  profiles(): Promise<ProfilesSnapshot>
  selectProfile(name: string): Promise<ProfilesSnapshot>
  capabilities(): Promise<CapabilitySnapshot>
  setCapability(id: string, disabled: boolean): Promise<CapabilitySnapshot>
  setPresetCapability(preset: string, pluginId: string, disabled: boolean): Promise<CapabilitySnapshot>
  installPlugin(spec: string): Promise<InstallResult>
  createProfile(name: string): Promise<ProfilesSnapshot>
  deleteProfile(name: string): Promise<ProfilesSnapshot>
  cloneProfile(from: string, to: string): Promise<ProfilesSnapshot>
  backup(): Promise<string>
  backups(): Promise<Array<{ path: string; name: string; files: number }>>
  restoreBackup(path: string): Promise<string>
  checkUpdate(): Promise<UpdateStatus>
  lanStatus(): Promise<LanStatus>
  setLan(enabled: boolean): Promise<LanStatus>
  systemPrefs(): Promise<{ autostart: boolean; dataRoot: string }>
  setAutostart(enabled: boolean): Promise<{ autostart: boolean; dataRoot: string }>
  openDataDir(): Promise<string>
  onboarding(): Promise<{ required: boolean }>
  finishOnboarding(choices?: Record<string, unknown> | null): Promise<void>
  exportCapabilities(): Promise<{ json: string; markdown: string }>
  chooseDataDir(): Promise<string | null>
  theme(): Promise<'dark' | 'light'>
  onTheme(listener: (theme: 'dark' | 'light') => void): () => void
  downloadUpdate(url: string, sha256?: string): Promise<{ ok: boolean; path: string | null; message: string }>
  installUpdate(path: string): Promise<{ launched: boolean; message: string }>
  runCommand(command: string): Promise<CommandResult>
  ptyStart(): Promise<{ ok: boolean; message: string }>
  ptyWrite(data: string): Promise<void>
  ptyStop(): Promise<void>
  onPtyEvent(listener: (event: { type: string; data?: string; message?: string; code?: number }) => void): () => void
  exportDiagnostics(): Promise<string>
  relaunchSafeMode(next: boolean): Promise<void>
  onUpdateProgress(listener: (progress: UpdateProgress) => void): () => void
  keybindings(): Promise<{ actions: Array<{ id: string; zh: string; en: string; default: string }>; bindings: Record<string, string> }>
  setKeybindings(bindings: Record<string, string>): Promise<{ ok: boolean; error?: string }>
  locale(): Promise<Locale>
  setLocale(locale: Locale): Promise<Locale>
  onLocale(listener: (locale: Locale) => void): () => void
  recoveryCheck(): Promise<RecoveryCheck[]>
  repairProfile(): Promise<string>
}

export interface RecoveryCheck {
  id: string
  level: 'ok' | 'warn' | 'fail'
  zh: string
  en: string
  detail: string
}

export type Locale = 'zh' | 'en'

export interface UpdateProgress {
  received: number
  total: number | null
  phase: 'downloading' | 'verifying' | 'done' | 'error'
}