import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { CapabilitySnapshot, CommandResult, DeckBridge, HostState, InstallResult, LanStatus, Locale, ProfilesSnapshot, RecoveryCheck, UpdateProgress, UpdateStatus } from '../shared/ipc'

const bridge: DeckBridge = {
  getState: () => ipcRenderer.invoke(IPC.getState) as Promise<HostState>,
  onState: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, state: HostState): void => listener(state)
    ipcRenderer.on(IPC.stateEvent, handler)
    return () => { ipcRenderer.removeListener(IPC.stateEvent, handler) }
  },
  restart: () => ipcRenderer.invoke(IPC.restart) as Promise<HostState>,
  quit: () => ipcRenderer.invoke(IPC.quit) as Promise<void>,
  profiles: () => ipcRenderer.invoke(IPC.profiles) as Promise<ProfilesSnapshot>,
  selectProfile: (name: string) => ipcRenderer.invoke(IPC.selectProfile, name) as Promise<ProfilesSnapshot>,
  capabilities: () => ipcRenderer.invoke(IPC.capabilities) as Promise<CapabilitySnapshot>,
  setCapability: (id: string, disabled: boolean) => ipcRenderer.invoke(IPC.setCapability, id, disabled) as Promise<CapabilitySnapshot>,
  setPresetCapability: (preset: string, pluginId: string, disabled: boolean) => ipcRenderer.invoke(IPC.setPresetCapability, preset, pluginId, disabled) as Promise<CapabilitySnapshot>,
  installPlugin: (spec: string) => ipcRenderer.invoke(IPC.installPlugin, spec) as Promise<InstallResult>,
  createProfile: (name: string) => ipcRenderer.invoke(IPC.profileCreate, name) as Promise<ProfilesSnapshot>,
  deleteProfile: (name: string) => ipcRenderer.invoke(IPC.profileDelete, name) as Promise<ProfilesSnapshot>,
  cloneProfile: (from: string, to: string) => ipcRenderer.invoke(IPC.profileClone, from, to) as Promise<ProfilesSnapshot>,
  backup: () => ipcRenderer.invoke(IPC.backup) as Promise<string>,
  backups: () => ipcRenderer.invoke(IPC.backups) as Promise<Array<{ path: string; name: string; files: number }>>,
  restoreBackup: (path: string) => ipcRenderer.invoke(IPC.restoreBackup, path) as Promise<string>,
  checkUpdate: () => ipcRenderer.invoke(IPC.checkUpdate) as Promise<UpdateStatus>,
  lanStatus: () => ipcRenderer.invoke(IPC.lanStatus) as Promise<LanStatus>,
  setLan: (enabled: boolean) => ipcRenderer.invoke(IPC.setLan, enabled) as Promise<LanStatus>,
  systemPrefs: () => ipcRenderer.invoke(IPC.systemPrefs) as Promise<{ autostart: boolean; dataRoot: string }>,
  setAutostart: (enabled: boolean) => ipcRenderer.invoke(IPC.setAutostart, enabled) as Promise<{ autostart: boolean; dataRoot: string }>,
  openDataDir: () => ipcRenderer.invoke(IPC.openDataDir) as Promise<string>,
  onboarding: () => ipcRenderer.invoke(IPC.onboarding) as Promise<{ required: boolean }>,
  finishOnboarding: (choices?: Record<string, unknown> | null) => ipcRenderer.invoke(IPC.finishOnboarding, choices) as Promise<void>,
  exportCapabilities: () => ipcRenderer.invoke(IPC.exportCapabilities) as Promise<{ json: string; markdown: string }>,
  chooseDataDir: () => ipcRenderer.invoke(IPC.chooseDataDir) as Promise<string | null>,
  theme: () => ipcRenderer.invoke(IPC.theme) as Promise<'dark' | 'light'>,
  onTheme: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, theme: 'dark' | 'light'): void => listener(theme)
    ipcRenderer.on(IPC.themeEvent, handler)
    return () => { ipcRenderer.removeListener(IPC.themeEvent, handler) }
  },
  downloadUpdate: (url: string, sha256?: string) => ipcRenderer.invoke(IPC.downloadUpdate, url, sha256) as Promise<{ ok: boolean; path: string | null; message: string }>,
  installUpdate: (path: string) => ipcRenderer.invoke(IPC.installUpdate, path) as Promise<{ launched: boolean; message: string }>,
  exportDiagnostics: () => ipcRenderer.invoke(IPC.exportDiagnostics) as Promise<string>,
  relaunchSafeMode: (next: boolean) => ipcRenderer.invoke(IPC.relaunchSafeMode, next) as Promise<void>,
  onUpdateProgress: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: UpdateProgress): void => listener(progress)
    ipcRenderer.on(IPC.updateProgress, handler)
    return () => { ipcRenderer.removeListener(IPC.updateProgress, handler) }
  },
  keybindings: () => ipcRenderer.invoke(IPC.keybindings) as Promise<{ actions: Array<{ id: string; zh: string; en: string; default: string }>; bindings: Record<string, string> }>,
  setKeybindings: (bindings: Record<string, string>) => ipcRenderer.invoke(IPC.setKeybindings, bindings) as Promise<{ ok: boolean; error?: string }>,
  recoveryCheck: () => ipcRenderer.invoke(IPC.recoveryCheck) as Promise<RecoveryCheck[]>,
  repairProfile: () => ipcRenderer.invoke(IPC.repairProfile) as Promise<string>,
  locale: () => ipcRenderer.invoke(IPC.locale) as Promise<Locale>,
  setLocale: (locale: Locale) => ipcRenderer.invoke(IPC.setLocale, locale) as Promise<Locale>,
  onLocale: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, locale: Locale): void => listener(locale)
    ipcRenderer.on(IPC.localeEvent, handler)
    return () => { ipcRenderer.removeListener(IPC.localeEvent, handler) }
  },
  runCommand: (command: string) => ipcRenderer.invoke(IPC.runCommand, command) as Promise<CommandResult>,
  ptyStart: () => ipcRenderer.invoke(IPC.ptyStart) as Promise<{ ok: boolean; message: string }>,
  ptyWrite: (data: string) => ipcRenderer.invoke(IPC.ptyWrite, data) as Promise<void>,
  ptyStop: () => ipcRenderer.invoke(IPC.ptyStop) as Promise<void>,
  onPtyEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { type: string; data?: string; message?: string; code?: number }): void => listener(payload)
    ipcRenderer.on(IPC.ptyData, handler)
    return () => { ipcRenderer.removeListener(IPC.ptyData, handler) }
  },
}

contextBridge.exposeInMainWorld('deck', bridge)