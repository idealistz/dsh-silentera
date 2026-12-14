import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveDataRoot } from './data-root'
import { HostSupervisor } from './host-supervisor'
import { log, openLogger } from './logger'
import { assertProfileName, ensureShellPatch } from './profiles'
import { IPC, type HostState } from '../shared/ipc'

const PROFILE = (process.env['HARNESS_DECK_PROFILE'] ?? 'deck').trim()
const TEMPLATE = (process.env['HARNESS_DECK_TEMPLATE'] ?? 'web').trim() || null

if (!app.requestSingleInstanceLock()) {
  process.stdout.write('another instance already owns the shell; exiting\n')
  process.exit(0)
}

const dataRoot = resolveDataRoot()
openLogger(dataRoot)
assertProfileName(PROFILE)
const patchPath = ensureShellPatch(dataRoot)
const binPath = resolveHostBin()
log('shell', 'data root ' + dataRoot)
log('shell', 'host bin ' + binPath)
log('shell', 'shell patch ' + patchPath)

const supervisor = new HostSupervisor({ dataRoot, profile: PROFILE, template: TEMPLATE, binPath, patchPath })
let mainWindow: BrowserWindow | null = null
let quitting = false

app.on('second-instance', () => {
  if (mainWindow === null) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

app.whenReady().then(() => {
  mainWindow = createWindow()
  registerIpc()
  supervisor.onState((state) => {
    if (mainWindow === null || mainWindow.isDestroyed()) return
    mainWindow.webContents.send(IPC.stateEvent, state)
    if (state.status === 'ready' && state.url !== null) {
      void loadHostUi(mainWindow, state.url)
    }
  })
  supervisor.start()
}).catch((error: unknown) => {
  log('shell', 'ready failed: ' + String(error))
})

app.on('window-all-closed', () => { app.quit() })

app.on('before-quit', (event) => {
  if (quitting) return
  quitting = true
  event.preventDefault()
  void (async () => {
    await supervisor.stop()
    app.exit(0)
  })()
})

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Harness Deck',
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

/** MUST-5: only the shell own renderer may drive IPC. */
function assertTrusted(event: Electron.IpcMainInvokeEvent): void {
  if (mainWindow === null || event.sender !== mainWindow.webContents) {
    throw new Error('untrusted ipc sender')
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.getState, (event): HostState => {
    assertTrusted(event)
    return supervisor.getState()
  })
  ipcMain.handle(IPC.restart, async (event): Promise<HostState> => {
    assertTrusted(event)
    return supervisor.restart()
  })
  ipcMain.handle(IPC.quit, (event): void => {
    assertTrusted(event)
    app.quit()
  })
}

function resolveHostBin(): string {
  const override = process.env['HARNESS_DECK_BIN']?.trim()
  if (override !== undefined && override.length > 0 && existsSync(override)) return override
  const candidates = [
    join(app.getAppPath(), 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    join(__dirname, '..', '..', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error('@deepseek-ai/dsh is not installed; set HARNESS_DECK_BIN or run npm install')
}