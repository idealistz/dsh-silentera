import { app, BrowserWindow, Notification, dialog, ipcMain, shell } from 'electron'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dumpConfig, listPresets, parseEntries, presetMembership, presetRows } from './capabilities'
import { capabilityPatchPath, ensureCapabilityPatch } from './capability-patch'
import { renderCapabilityPatch } from './capability-render'
import { readState, setHostSwitch, setPresetSwitch } from './capability-state'
import { resolveDataRoot } from './data-root'
import { HostSupervisor } from './host-supervisor'
import { log, openLogger } from './logger'
import { assertProfileName, cloneProfile, createProfile, deleteProfile, ensureShellPatch, listProfiles } from './profiles'
import { backupData, listBackups, restoreBackup } from './backup'
import { installBundle } from './install-transaction'
import { runCommand } from './shell-runner'
import { checkForUpdate } from './updates'
import { describePlugins } from './plugins'
import { installApplicationMenu } from './menu'
import { patchSettings, readSettings, writeSettings } from './settings'
import { createTray, destroyTray } from './tray'
import { attachStatePersistence } from './window-state'
import { IPC } from '../shared/ipc'
import type { CapabilitySnapshot, HostState, InstallResult, ProfilesSnapshot } from '../shared/ipc'

const DEFAULT_PROFILE = (process.env['SILENTERA_PROFILE'] ?? 'deck').trim()
const TEMPLATE = (process.env['SILENTERA_TEMPLATE'] ?? 'web').trim() || null

if (!app.requestSingleInstanceLock()) {
  process.stdout.write('another instance already owns the shell; exiting\n')
  process.exit(0)
}

const dataRoot = resolveDataRoot()
openLogger(dataRoot)
const userPatchPath = ensureShellPatch(dataRoot)
const capabilityPatchPathValue = ensureCapabilityPatch(dataRoot)
const binPath = resolveHostBin()

const initialSettings = readSettings(dataRoot)
let currentProfile = initialSettings.profile ?? DEFAULT_PROFILE
assertProfileName(currentProfile)
let supervisor: HostSupervisor | null = null
let mainWindow: BrowserWindow | null = null
let quitting = false
let confirmedQuit = false

log('shell', `data root ${dataRoot}`)
log('shell', `host bin ${binPath}`)
log('shell', `patches ${userPatchPath} -> ${capabilityPatchPathValue}`)
log('shell', `profile ${currentProfile}`)

app.on('second-instance', () => {
  if (mainWindow === null) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

app.whenReady().then(() => {
  installApplicationMenu()
  mainWindow = createWindow()
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    createTray({
      show: () => { if (mainWindow !== null) { mainWindow.show(); mainWindow.focus() } },
      restartHost: () => { startHost(currentProfile) },
      quit: () => { app.quit() },
    })
  })
  registerIpc()
  startHost(currentProfile)
}).catch((error: unknown) => {
  log('shell', 'ready failed: ' + String(error))
})

app.on('window-all-closed', () => { app.quit() })

app.on('before-quit', (event) => {
  if (quitting) return
  // Ported from quit-confirmation.ts: confirm only while a host is alive.
  const hostAlive = supervisor?.getState().status === 'ready' || supervisor?.getState().status === 'starting'
  if (hostAlive && mainWindow !== null && !mainWindow.isDestroyed() && !confirmedQuit) {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['退出', '取消'],
      defaultId: 0,
      cancelId: 1,
      message: '内核宿主仍在运行，确定退出？',
      detail: '退出会先停止宿主（最多 5 秒）。',
    })
    if (choice === 1) {
      event.preventDefault()
      return
    }
    confirmedQuit = true
  }
  if (quitting) return
  quitting = true
  event.preventDefault()
  void (async () => {
    await supervisor?.stop()
    app.exit(0)
  })()
})

function patchPaths(): string[] {
  return [userPatchPath, capabilityPatchPathValue]
}

/** ONE host at a time: switching profiles stops the previous host first. */
function startHost(profile: string): HostState {
  const previous = supervisor
  supervisor = new HostSupervisor({ dataRoot, profile, template: TEMPLATE, binPath, patchPaths: patchPaths() })
  supervisor.onState((state) => {
    if (mainWindow === null || mainWindow.isDestroyed()) return
    mainWindow.webContents.send(IPC.stateEvent, state)
    if (state.status === 'ready' && state.url !== null) void loadHostUi(mainWindow, state.url)
    if (state.status === 'failed') {
      new Notification({ title: 'DSH SilentEra', body: '内核宿主启动失败：' + (state.error ?? 'unknown') }).show()
    }
  })
  const started = supervisor.start()
  if (previous !== null) void previous.stop()
  return started
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'DSH SilentEra',
    backgroundColor: '#111214',
    webPreferences: {
      preload: join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  })
  const splash = join(__dirname, '..', 'renderer', 'index.html')
  if (existsSync(splash)) void window.loadFile(splash)
  const restored = initialSettings.window
  if (restored?.bounds != null) window.setBounds(restored.bounds)
  if (restored?.maximized === true) window.maximize()
  attachStatePersistence(window, (state) => { patchSettings(dataRoot, { window: state }) })
  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  return window
}

async function loadHostUi(window: BrowserWindow, url: string): Promise<void> {
  try {
    await window.loadURL(url)
    log('shell', 'host ui loaded')
  } catch (error) {
    log('shell', 'host ui load failed: ' + String(error))
  }
}

/** MUST-5: only this renderer may drive IPC. */
function assertTrusted(event: Electron.IpcMainInvokeEvent): void {
  if (mainWindow === null || event.sender !== mainWindow.webContents) {
    throw new Error('untrusted ipc sender')
  }
}

function profilesSnapshot(): ProfilesSnapshot {
  const known = listProfiles(dataRoot)
  const names = new Set(known.map((entry) => entry.name))
  names.add(currentProfile)
  const profiles = Array.from(names).map((name) => ({
    name,
    initialized: known.some((entry) => entry.name === name && entry.initialized),
    current: name === currentProfile,
  }))
  return { current: currentProfile, profiles, template: TEMPLATE }
}

/**
 * Regenerate the managed layer: official tree (no shell patches) provides the raw
 * text for preset blocks, state provides the switches. Raw text keeps platform
 * conditions intact; a YAML round-trip would not.
 */
async function rebuildCapabilityPatch(): Promise<void> {
  const raw = await dumpConfig({ binPath, dataRoot, profile: currentProfile, template: TEMPLATE, patchPaths: [] })
  writeFileSync(capabilityPatchPath(dataRoot), renderCapabilityPatch(raw.text, readState(dataRoot)), 'utf8')
}

async function capabilitySnapshot(): Promise<CapabilitySnapshot> {
  try {
    const dumped = await dumpConfig({ binPath, dataRoot, profile: currentProfile, template: TEMPLATE, patchPaths: patchPaths() })
    const state = readState(dataRoot)
    const membership = presetMembership(binPath)
    const host = parseEntries(dumped.text).map((entry) => ({
      ...entry,
      managed: state.host[entry.id] !== undefined,
      presets: membership[entry.id] ?? [],
      hostPlane: true,
      platformCondition: false,
    }))
    const known = new Set(host.map((entry) => entry.id))
    const inner = presetRows(binPath)
      .filter((row) => !known.has(row.id))
      .map((row) => {
        const presets = membership[row.id] ?? []
        const switched = presets.some((preset) => state.preset[preset]?.[row.id] !== undefined)
        const disabled = presets.some((preset) => (state.preset[preset]?.[row.id] ?? false) === true)
        return { id: row.id, name: null, disabled, managed: switched, presets, hostPlane: false, platformCondition: row.platformCondition }
      })
    const entries = [...host, ...inner]
    const disabledById = new Map(host.map((entry) => [entry.id, entry.disabled]))
    const plugins = describePlugins(dataRoot, currentProfile, disabledById)
    return { entries, presets: listPresets(binPath), plugins, dumpMs: dumped.ms, error: null }
  } catch (error) {
    log('capabilities', 'snapshot failed: ' + String(error))
    return { entries: [], presets: [], plugins: [], dumpMs: 0, error: String(error) }
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.getState, (event): HostState => {
    assertTrusted(event)
    return supervisor?.getState() ?? { status: 'idle', url: null, pid: null, error: null, updatedAt: Date.now() }
  })
  ipcMain.handle(IPC.restart, async (event): Promise<HostState> => {
    assertTrusted(event)
    return startHost(currentProfile)
  })
  ipcMain.handle(IPC.quit, (event): void => {
    assertTrusted(event)
    app.quit()
  })
  ipcMain.handle(IPC.profiles, (event): ProfilesSnapshot => {
    assertTrusted(event)
    return profilesSnapshot()
  })
  ipcMain.handle(IPC.selectProfile, (event, name: unknown): ProfilesSnapshot => {
    assertTrusted(event)
    if (typeof name !== 'string' || name.length === 0) throw new Error('invalid profile name')
    assertProfileName(name)
    currentProfile = name
    patchSettings(dataRoot, { profile: name })
    log('shell', 'profile switched to ' + name)
    startHost(name)
    return profilesSnapshot()
  })
  ipcMain.handle(IPC.profileCreate, (event, name: unknown): ProfilesSnapshot => {
    assertTrusted(event)
    if (typeof name !== 'string') throw new Error('invalid profile name')
    createProfile(dataRoot, name)
    log('shell', 'profile created ' + name)
    return profilesSnapshot()
  })
  ipcMain.handle(IPC.profileDelete, (event, name: unknown): ProfilesSnapshot => {
    assertTrusted(event)
    if (typeof name !== 'string') throw new Error('invalid profile name')
    if (name === currentProfile) throw new Error('当前 profile 不能删除')
    deleteProfile(dataRoot, name)
    log('shell', 'profile deleted ' + name)
    return profilesSnapshot()
  })
  ipcMain.handle(IPC.profileClone, (event, from: unknown, to: unknown): ProfilesSnapshot => {
    assertTrusted(event)
    if (typeof from !== 'string' || typeof to !== 'string') throw new Error('invalid profile names')
    cloneProfile(dataRoot, from, to)
    log('shell', 'profile cloned ' + from + ' -> ' + to)
    return profilesSnapshot()
  })
  ipcMain.handle(IPC.backup, (event): string => {
    assertTrusted(event)
    const target = backupData(dataRoot)
    log('shell', 'backup written ' + target)
    return target
  })
  ipcMain.handle(IPC.backups, (event) => {
    assertTrusted(event)
    return listBackups(dataRoot)
  })
  ipcMain.handle(IPC.restoreBackup, (event, path: unknown): string => {
    assertTrusted(event)
    if (typeof path !== 'string' || path.length === 0) throw new Error('invalid snapshot path')
    const safety = restoreBackup(dataRoot, path)
    log('shell', 'restored snapshot ' + path + ' (safety copy ' + safety + ')')
    startHost(currentProfile)
    return safety
  })
  ipcMain.handle(IPC.checkUpdate, async (event) => {
    assertTrusted(event)
    return checkForUpdate(app.getVersion())
  })
  ipcMain.handle(IPC.runCommand, async (event, command: unknown) => {
    assertTrusted(event)
    if (typeof command !== 'string' || command.trim().length === 0) throw new Error('invalid command')
    log('terminal', 'run: ' + command)
    return runCommand({ dataRoot, command, cwd: app.getAppPath() })
  })
  ipcMain.handle(IPC.installPlugin, async (event, spec: unknown): Promise<InstallResult> => {
    assertTrusted(event)
    if (typeof spec !== 'string' || spec.trim().length === 0 || /\s/u.test(spec)) throw new Error('invalid package spec')
    const pnpmPath = resolvePnpm()
    log('install', 'install ' + spec + ' via ' + pnpmPath)
    const result = await installBundle({
      dataRoot,
      profile: currentProfile,
      spec: spec.trim(),
      pnpmPath,
      verify: async () => {
        const dumped = await dumpConfig({ binPath, dataRoot, profile: currentProfile, template: TEMPLATE, patchPaths: patchPaths() })
        const entries = parseEntries(dumped.text).length
        return { ok: entries > 0, detail: 'entries=' + entries + ' in ' + dumped.ms + ' ms' }
      },
    })
    if (result.ok) startHost(currentProfile)
    return result
  })
  ipcMain.handle(IPC.capabilities, async (event): Promise<CapabilitySnapshot> => {
    assertTrusted(event)
    return capabilitySnapshot()
  })
  ipcMain.handle(IPC.setCapability, async (event, id: unknown, disabled: unknown): Promise<CapabilitySnapshot> => {
    assertTrusted(event)
    if (typeof id !== 'string' || id.length === 0) throw new Error('invalid capability id')
    if (typeof disabled !== 'boolean') throw new Error('invalid disabled flag')
    setHostSwitch(dataRoot, id, disabled)
    log('shell', 'host capability ' + id + ' disabled=' + String(disabled))
    await rebuildCapabilityPatch()
  startHost(currentProfile)
    return capabilitySnapshot()
  })
  ipcMain.handle(IPC.setPresetCapability, async (event, preset: unknown, pluginId: unknown, disabled: unknown): Promise<CapabilitySnapshot> => {
    assertTrusted(event)
    if (typeof preset !== 'string' || preset.length === 0) throw new Error('invalid preset name')
    if (typeof pluginId !== 'string' || pluginId.length === 0) throw new Error('invalid plugin id')
    if (typeof disabled !== 'boolean') throw new Error('invalid disabled flag')
    setPresetSwitch(dataRoot, preset, pluginId, disabled)
    log('shell', 'preset ' + preset + ' row ' + pluginId + ' disabled=' + String(disabled))
    await rebuildCapabilityPatch()
  startHost(currentProfile)
    return capabilitySnapshot()
  })
}

/** pnpm ships with the official runtime; the shell never assumes a global one. */
function resolvePnpm(): string {
  const override = process.env['SILENTERA_PNPM']?.trim()
  if (override !== undefined && override.length > 0 && existsSync(override)) return override
  const candidate = join(process.env['USERPROFILE'] ?? '', '.dsh', 'dsh-runtimes', 'dsh-next-primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
  if (existsSync(candidate)) return candidate
  return 'pnpm'
}

function resolveHostBin(): string {
  const override = process.env['SILENTERA_BIN']?.trim()
  if (override !== undefined && override.length > 0 && existsSync(override)) return override
  const candidates = [
    join(app.getAppPath(), 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    join(__dirname, '..', '..', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error('@deepseek-ai/dsh is not installed; set SILENTERA_BIN or run npm install')
}