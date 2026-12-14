import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { dumpConfig, listPresets, parseEntries, presetMembership, presetRows } from './capabilities'
import { ensureCapabilityPatch, readOverrides, setOverride } from './capability-patch'
import { resolveDataRoot } from './data-root'
import { HostSupervisor } from './host-supervisor'
import { log, openLogger } from './logger'
import { assertProfileName, ensureShellPatch, listProfiles } from './profiles'
import { readSettings, writeSettings } from './settings'
import { IPC } from '../shared/ipc'
import type { CapabilitySnapshot, HostState, ProfilesSnapshot } from '../shared/ipc'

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

let currentProfile = readSettings(dataRoot).profile ?? DEFAULT_PROFILE
assertProfileName(currentProfile)
let supervisor: HostSupervisor | null = null
let mainWindow: BrowserWindow | null = null
let quitting = false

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
  mainWindow = createWindow()
  registerIpc()
  startHost(currentProfile)
}).catch((error: unknown) => {
  log('shell', 'ready failed: ' + String(error))
})

app.on('window-all-closed', () => { app.quit() })

app.on('before-quit', (event) => {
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
  window.once('ready-to-show', () => { window.show() })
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

async function capabilitySnapshot(): Promise<CapabilitySnapshot> {
  try {
    const dumped = await dumpConfig({ binPath, dataRoot, profile: currentProfile, template: TEMPLATE, patchPaths: patchPaths() })
    const managed = new Set(readOverrides(dataRoot).map((entry) => entry.id))
    const membership = presetMembership(binPath)
    const host = parseEntries(dumped.text).map((entry) => ({
      ...entry,
      managed: managed.has(entry.id),
      presets: membership[entry.id] ?? [],
      hostPlane: true,
    }))
    const known = new Set(host.map((entry) => entry.id))
    const inner = presetRows(binPath)
      .filter((row) => !known.has(row.id))
      .map((row) => ({ id: row.id, name: null, disabled: row.disabled, managed: managed.has(row.id), presets: membership[row.id] ?? [], hostPlane: false }))
    const entries = [...host, ...inner]
    return { entries, presets: listPresets(binPath), dumpMs: dumped.ms, error: null }
  } catch (error) {
    log('capabilities', 'snapshot failed: ' + String(error))
    return { entries: [], presets: [], dumpMs: 0, error: String(error) }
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
    writeSettings(dataRoot, { profile: name })
    log('shell', 'profile switched to ' + name)
    startHost(name)
    return profilesSnapshot()
  })
  ipcMain.handle(IPC.capabilities, async (event): Promise<CapabilitySnapshot> => {
    assertTrusted(event)
    return capabilitySnapshot()
  })
  ipcMain.handle(IPC.setCapability, async (event, id: unknown, disabled: unknown): Promise<CapabilitySnapshot> => {
    assertTrusted(event)
    if (typeof id !== 'string' || id.length === 0) throw new Error('invalid capability id')
    if (typeof disabled !== 'boolean') throw new Error('invalid disabled flag')
    setOverride(dataRoot, id, disabled)
    log('shell', 'capability ' + id + ' disabled=' + String(disabled))
    startHost(currentProfile)
    return capabilitySnapshot()
  })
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