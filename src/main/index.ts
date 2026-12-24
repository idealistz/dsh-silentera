import { app, BrowserWindow, Notification, dialog, ipcMain, session, shell } from 'electron'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { dumpConfig, listPresets, parseEntries, presetMembership, presetRows } from './capabilities'
import { capabilityPatchPath, ensureCapabilityPatch } from './capability-patch'
import { renderCapabilityPatch } from './capability-render'
import { readState, setHostSwitch, setPresetSwitch } from './capability-state'
import { resolveDataRoot, writePointer } from './data-root'
import { HostSupervisor } from './host-supervisor'
import { log, openLogger } from './logger'
import { assertProfileName, cloneProfile, createProfile, deleteProfile, ensureShellPatch, listProfiles, profileDirectory } from './profiles'
import { ensureShellPlugin } from './shell-plugin'
import { backupData, listBackups, pruneBackups, restoreBackup } from './backup'
import { exportCapabilities } from './export'
import { installBundle } from './install-transaction'
import { ensureCertificate, lanArgs, localAddresses } from './lan'
import { PtySupervisor } from './pty-supervisor'
import { runCommand } from './shell-runner'
import { currentTheme, watchTheme, windowChrome } from './theme'
import { downloadUpdate } from './updater-download'
import { installUpdate } from './updater-install'
import { checkForUpdate } from './updates'
import { describePlugins } from './plugins'
import { installApplicationMenu } from './menu'
import { patchSettings, readSettings, writeSettings } from './settings'
import { createTray, destroyTray, refreshTray, setTrayTheme } from './tray'
import { writeDiagnostics } from './diagnostics'
import { mergeProxyEnv, probeSystemProxy, proxyEnv } from './system-proxy'
import { attachRendererRecovery } from './renderer-recovery'
import { resolveLocale, tr, type Locale } from './i18n'
import { runRecoveryChecks } from './recovery-check'
import { ACTIONS, actionFor, conflicts, normalizeBindings } from './keybindings'

process.env['NODE_USE_ENV_PROXY'] ??= '1'
import { attachStatePersistence } from './window-state'
import { IPC } from '../shared/ipc'
import type { CapabilitySnapshot, HostState, InstallResult, LanStatus, ProfilesSnapshot } from '../shared/ipc'

const DEFAULT_PROFILE = (process.env['SILENTERA_PROFILE'] ?? 'deck').trim()
const TEMPLATE = (process.env['SILENTERA_TEMPLATE'] ?? 'web').trim() || null

// A GPU process that cannot start is fatal for Chromium; this shell renders a
// plain page, so software compositing is the safe default.
app.disableHardwareAcceleration()

// Safe mode (--safe-mode): isolated Electron data + no user/capability patches.
const safeMode = process.argv.includes('--safe-mode')
const proxyProbe = probeSystemProxy()

// Keep Chromium's own state inside OUR data root. The default AppData path is
// shared with any other Electron build of this app and produces
// "Lock file can not be created: 拒绝访问" when a leftover instance owns it.
const electronData = safeMode ? resolveSafeElectronDataDir() : resolveElectronDataDir()
if (safeMode) mkdirSync(electronData, { recursive: true })
app.setPath('userData', electronData)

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
let settings = initialSettings
let lanExtraArgs: string[] = []
let lanCertPath: string | null = null
let currentProfile = initialSettings.profile ?? DEFAULT_PROFILE
assertProfileName(currentProfile)
let locale: Locale = resolveLocale(app.getLocale(), initialSettings.locale)
let keybindings: Record<string, string> = normalizeBindings(initialSettings.keybindings)
let hostRetries = 0
let hostProxyEnv: Record<string, string> = proxyEnv(proxyProbe)
let activityTimer: NodeJS.Timeout | null = null
let lastTurnCount = 0

function stopActivityPolling(): void {
  if (activityTimer !== null) { clearInterval(activityTimer); activityTimer = null }
}

/** Poll the shell plugin's turn counter; notify when a turn ends while the window is unfocused. */
function startActivityPolling(hostUrl: string): void {
  stopActivityPolling()
  let origin = ''
  try { origin = new URL(hostUrl).origin } catch { return }
  activityTimer = setInterval(() => {
    const request = http.get(origin + '/api/silentera/activity', { timeout: 4000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return }
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { body += chunk })
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body) as { turns?: number }
          const turns = typeof parsed.turns === 'number' ? parsed.turns : 0
          if (turns < lastTurnCount) lastTurnCount = turns
          else if (turns > lastTurnCount) {
            lastTurnCount = turns
            if (mainWindow !== null && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
              const notice = new Notification({ title: 'DSH SilentEra', body: tr(locale, '本轮对话已完成。', 'The turn has finished.') })
              notice.on('click', () => { mainWindow?.show(); mainWindow?.focus() })
              notice.show()
            }
          }
        } catch {}
      })
    })
    request.on('timeout', () => { request.destroy() })
    request.on('error', () => {})
  }, 5000)
}
let supervisor: HostSupervisor | null = null
const pty = new PtySupervisor(resolveNode(), join(__dirname, '..', 'pty-host.js'))
pty.onEvent((event) => {
  if (mainWindow === null || mainWindow.isDestroyed()) return
  mainWindow.webContents.send(IPC.ptyData, event)
})
let mainWindow: BrowserWindow | null = null
let controlsWindow: BrowserWindow | null = null
let quitting = false
let confirmedQuit = false
let installingUpdate = false
let trayUpdateLabel: string | null = null
log('shell', `system proxy ${proxyProbe.configuration} safeMode=${safeMode}`)

log('shell', `data root ${dataRoot}`)
log('shell', `host bin ${binPath}`)
log('shell', `patches ${userPatchPath} -> ${capabilityPatchPathValue}`)
log('shell', `profile ${currentProfile}`)

/**
 * Ported from single-instance.ts with the part the shipped shell lacks: the second
 * invocation's ARGUMENTS are honoured. `dsh-deck myprofile` re-targets the running
 * shell instead of silently focusing a window on the old profile.
 */
app.on('second-instance', (_event, argv) => {
  if (mainWindow !== null) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
  const requested = profileFromArgv(argv)
  if (requested !== null && requested !== currentProfile) {
    try {
      assertProfileName(requested)
      currentProfile = requested
      patchSettings(dataRoot, { profile: requested })
      log('shell', 'second instance switched profile to ' + requested)
      startHost(currentProfile)
    } catch (error) {
      log('shell', 'second instance profile rejected: ' + String(error))
    }
  }
})

function profileFromArgv(argv: string[]): string | null {
  const args = argv.slice(1)
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index] ?? ''
    if (value === '--profile') {
      const next = args[index + 1]
      return next !== undefined && next.length > 0 ? next : null
    }
    if (value.startsWith('--profile=')) return value.slice('--profile='.length)
    if (!value.startsWith('-') && !value.endsWith('.js') && !value.endsWith('.asar') && index > 0) return value
  }
  return null
}

/** Ported from the shipped desktop's diagnostics export: one JSON file in the data root. */
function exportDiagnostics(): string {
  const state = supervisor?.getState() ?? null
  const path = writeDiagnostics(dataRoot, {
    version: app.getVersion(), platform: process.platform, arch: process.arch,
    dataRoot, electronData, profile: currentProfile, safeMode, host: state,
    settings: readSettings(dataRoot),
  })
  log('shell', 'diagnostics exported ' + path)
  void shell.showItemInFolder(path)
  new Notification({ title: 'DSH SilentEra', body: tr(locale, '诊断信息已导出：' + path, 'Diagnostics exported: ' + path) }).show()
  return path
}

async function runTrayUpdateCheck(): Promise<void> {
  try {
    const status = await checkForUpdate(app.getVersion())
    trayUpdateLabel = status.hasUpdate ? `发现新版本 ${status.latest}` : status.message
    refreshTray()
    const notification = new Notification({ title: 'DSH SilentEra', body: status.hasUpdate ? `发现新版本 v${status.latest}，点击打开更新面板。` : status.message })
    if (status.hasUpdate) notification.on('click', () => { openControls('general') })
    notification.show()
  } catch (error) {
    log('update', 'tray update check failed: ' + String((error as Error).message))
  }
}

function handleShortcut(event: { preventDefault(): void }, input: { key: string; control: boolean; shift: boolean; alt: boolean; meta: boolean }): void {
  const action = actionFor(keybindings, input)
  if (action === null) return
  event.preventDefault()
  if (action === 'settings') openControls('general')
  else if (action === 'reload') { if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.reload() }
  else if (action === 'devtools') { mainWindow?.webContents.toggleDevTools() }
  else if (action === 'terminal') openControls('terminal')
  else if (action === 'console') openControls('general')
}

app.whenReady().then(async () => {
  // Effective proxy: Chromium's resolveProxy covers PAC/WPAD; merge over the OS probe.
  try {
    const resolution = await session.defaultSession.resolveProxy('https://github.com').catch(() => '')
    hostProxyEnv = mergeProxyEnv(proxyProbe, resolution)
    log('proxy', `resolution="${resolution}" env=${Object.keys(hostProxyEnv).join(',')}`)
    for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'no_proxy']) {
      const value = hostProxyEnv[name]
      if (value !== undefined) process.env[name] = value
    }
  } catch (error) { log('proxy', 'resolveProxy failed: ' + String((error as Error).message)) }
  await refreshLanArgs()
  installApplicationMenu(() => { openControls('general') }, locale)
  mainWindow = createWindow()
  mainWindow.webContents.on('before-input-event', (event, input) => { handleShortcut(event, input) })
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    createTray({
      show: () => { if (mainWindow !== null) { mainWindow.show(); mainWindow.focus() } },
      reload: () => { if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.reload() },
      restartApp: () => { quitting = true; confirmedQuit = true; app.relaunch(); app.quit() },
      openControls: (page) => { openControls(page) },
      exportDiagnostics: () => { exportDiagnostics() },
      toggleSafeMode: () => { relaunchWithSafeMode(!safeMode) },
      switchProfile: (name) => { switchProfile(name) },
      openInBrowser: () => { const url = supervisor?.getState().url ?? null; if (url !== null) void shell.openExternal(url) },
      openRecovery: () => { void supervisor?.stop(); openControls('recovery') },
      checkUpdate: () => { void runTrayUpdateCheck() },
      restartHost: () => { startHost(currentProfile) },
      quit: () => { app.quit() },
    }, () => ({
      profile: currentProfile,
      profiles: listProfiles(dataRoot).map((entry) => entry.name),
      hostStatus: supervisor?.getState().status ?? 'idle',
      updateLabel: trayUpdateLabel,
      safeMode,
      hasBrowserUrl: Boolean(supervisor?.getState().url),
      locale,
      bindings: keybindings,
    }))
  })
  registerIpc()
  setTrayTheme(currentTheme())
  watchTheme((theme) => {
    setTrayTheme(theme)
    for (const window of [mainWindow, controlsWindow]) {
      if (window === null || window.isDestroyed()) continue
      const chrome = windowChrome(theme)
      window.setBackgroundColor(chrome.backgroundColor)
      if (process.platform !== 'darwin') { try { window.setIcon(windowIcon(theme)) } catch {} }
      if (process.platform === 'win32') {
        try { window.setTitleBarOverlay({ height: 40, color: chrome.captionColor, symbolColor: chrome.symbolColor }) } catch {}
      }
      window.webContents.send(IPC.themeEvent, theme)
    }
  })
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
      buttons: [tr(locale, '退出', 'Quit'), tr(locale, '取消', 'Cancel')],
      defaultId: 0,
      cancelId: 1,
      message: tr(locale, '内核宿主仍在运行，确定退出？', 'The kernel host is still running. Quit anyway?'),
      detail: tr(locale, '退出会先停止宿主（最多 5 秒）。', 'Quitting stops the host first (up to 5 seconds).'),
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

/**
 * LAN is opt-in and takes the first non-internal IPv4. The kernel rejects wildcard
 * binds, so a concrete address is a requirement, not a preference.
 */
async function refreshLanArgs(): Promise<void> {
  const lan = settings.lan
  if (lan === null || !lan.enabled) {
    lanExtraArgs = []
    lanCertPath = null
    return
  }
  const addresses = localAddresses()
  const address = addresses[0]
  if (address === undefined) {
    lanExtraArgs = []
    log('lan', 'no non-internal IPv4 address; LAN mode stays off')
    return
  }
  try {
    const tls = await ensureCertificate(dataRoot)
    lanCertPath = tls.certPath
    lanExtraArgs = lanArgs({ address, port: lan.port, tls })
    log('lan', 'LAN args ' + lanExtraArgs.join(' '))
  } catch (error) {
    lanExtraArgs = lanArgs({ address, port: lan.port, tls: null })
    lanCertPath = null
    log('lan', 'certificate failed, falling back to HTTP: ' + String(error))
  }
}

function lanSnapshot(): LanStatus {
  const lan = settings.lan
  const addresses = localAddresses()
  const port = lan?.port ?? 0
  const hostUrl = supervisor?.getState().url ?? null
  const urls: string[] = []
  if (hostUrl !== null && port !== 0) {
    const suffix = hostUrl.replace(/^http:\/\/127\.0\.0\.1:\d+/u, '')
    for (const address of addresses) {
      const scheme = lanCertPath === null ? 'http' : 'https'
      urls.push(scheme + '://' + address + ':' + port + suffix)
    }
  }
  return { enabled: lan?.enabled ?? false, port, addresses, urls, certPath: lanCertPath }
}

function patchPaths(): string[] {
  return safeMode ? [] : [userPatchPath, capabilityPatchPathValue]
}

function switchProfile(name: string): void {
  assertProfileName(name)
  currentProfile = name
  patchSettings(dataRoot, { profile: name })
  log('shell', 'profile switched to ' + name)
  startHost(name)
  refreshTray()
}

function relaunchWithSafeMode(next: boolean): void {
  const args = process.argv.slice(app.isPackaged ? 0 : 1).filter((a) => a !== '--safe-mode')
  if (next) args.push('--safe-mode')
  quitting = true
  confirmedQuit = true
  app.relaunch({ args })
  app.quit()
}

function startHost(profile: string): HostState {
  // Safe mode boots a clean 'safe' profile: no user plugins, no shell patches.
  const hostProfile = safeMode ? 'safe' : profile
  const profileDir = profileDirectory(dataRoot, hostProfile)
  // Ship the shell's own plugin before the host composes the tree. A brand-new
  // profile has no manifest yet, so the kernel creates it on this boot and the
  // plugin is added on the ready edge followed by one more boot.
  if (!safeMode) ensureShellPlugin({ profileDir, sourceDir: join(app.getAppPath(), 'plugins', 'dsh-silentera-shell') })
  const previous = supervisor
  const next = new HostSupervisor({ dataRoot, profile: hostProfile, template: TEMPLATE, binPath, patchPaths: patchPaths(), extraArgs: lanExtraArgs, nodeExecPath: resolveNode() })
  supervisor = next
  let pluginChecked = false
  let checkpointTaken = false
  let slowNotice: Notification | null = null
  let failureHandled = false
  let slowTimer: NodeJS.Timeout | null = null
  let startupTimer: NodeJS.Timeout | null = null
  const clearTimers = (): void => {
    if (slowTimer !== null) { clearTimeout(slowTimer); slowTimer = null }
    if (startupTimer !== null) { clearTimeout(startupTimer); startupTimer = null }
  }
  const handleFailure = (detail: string): void => {
    if (failureHandled || quitting) return
    failureHandled = true
    clearTimers()
    stopActivityPolling()
    log('host', 'failure: ' + detail)
    if (safeMode) {
      new Notification({ title: 'DSH SilentEra', body: tr(locale, '安全模式下内核仍启动失败：' + detail, 'The kernel still failed in safe mode: ' + detail) }).show()
      return
    }
    if (hostRetries < 1) {
      hostRetries += 1
      log('host', 'auto retry #' + hostRetries + ' in 1s')
      setTimeout(() => { if (!quitting) startHost(profile) }, 1000)
      return
    }
    new Notification({ title: 'DSH SilentEra', body: tr(locale, '内核宿主多次启动失败，自动进入安全模式：' + detail, 'The kernel failed repeatedly; entering safe mode: ' + detail) }).show()
    setTimeout(() => { if (!quitting) relaunchWithSafeMode(true) }, 1500)
  }
  slowTimer = setTimeout(() => {
    if (next.getState().status !== 'starting' || slowNotice !== null) return
    slowNotice = new Notification({ title: 'DSH SilentEra', body: tr(locale, '内核启动已超过 1 分钟，仍在启动（点此查看）。', 'The kernel has been starting for over a minute (click to view).') })
    slowNotice.on('click', () => { if (mainWindow !== null) { mainWindow.show(); mainWindow.focus() } })
    slowNotice.show()
  }, 60000)
  startupTimer = setTimeout(() => {
    if (next.getState().status !== 'starting') return
    log('host', 'startup timeout after 180s; stopping host')
    void next.stop().finally(() => { handleFailure('startup timeout (180s)') })
  }, 180000)
  next.onState((state) => {
    if (state.status !== 'starting' && slowNotice !== null) { slowNotice.close(); slowNotice = null }
    if (state.status !== 'starting' && slowTimer !== null) { clearTimeout(slowTimer); slowTimer = null }
    if (state.status === 'ready') { clearTimers(); hostRetries = 0; if (state.url !== null) startActivityPolling(state.url) }
    else if (state.status !== 'starting') stopActivityPolling()
    if (state.status === 'ready' && !checkpointTaken && !safeMode) {
      checkpointTaken = true
      try { backupData(dataRoot); pruneBackups(dataRoot, 10); log('shell', 'auto checkpoint written') } catch (error) { log('shell', 'auto checkpoint failed: ' + String((error as Error).message)) }
    }
    refreshTray()
    if (mainWindow === null || mainWindow.isDestroyed()) return
    mainWindow.webContents.send(IPC.stateEvent, state)
    if (state.status === 'ready' && state.url !== null) void loadHostUi(mainWindow, state.url)
    if (state.status === 'ready' && !pluginChecked && !safeMode) {
      pluginChecked = true
      const added = ensureShellPlugin({ profileDir, sourceDir: join(app.getAppPath(), 'plugins', 'dsh-silentera-shell') })
      if (added) {
        log('shell', 'shell plugin installed after profile init; restarting host')
        startHost(profile)
      }
    }
    if (state.status === 'failed') handleFailure(state.error ?? 'unknown')
  })
  const started = next.start()
  if (previous !== null) void previous.stop()
  return started
}

function windowIcon(theme: 'dark' | 'light'): string {
  return join(__dirname, '..', 'renderer', 'vendor', theme === 'dark' ? 'icon-dark.png' : 'icon.png')
}

function createWindow(): BrowserWindow {
  const theme = currentTheme()
  const chrome = windowChrome(theme)
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'DSH SilentEra',
    backgroundColor: chrome.backgroundColor,
    ...(process.platform !== 'darwin' ? { icon: windowIcon(theme) } : {}),
    // Ported from main.js:9176: a hidden title bar with the native overlay keeps
    // the OS window controls while letting our own header own the strip below them.
    ...(process.platform === 'win32'
      ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { height: 40, color: chrome.captionColor, symbolColor: chrome.symbolColor } }
      : process.platform === 'darwin'
        ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 18 }, acceptFirstMouse: true }
        : {}),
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
  // Renderer crash recovery (0 s / 1 s / 3 s reload attempts, 60 s stable reset).
  attachRendererRecovery(window, {
    onAttempt: (n) => { log('recovery', 'renderer reload attempt ' + n) },
    onExhausted: (detail) => {
      if (window.isDestroyed()) return
      const choice = dialog.showMessageBoxSync(window, {
        type: 'error',
        buttons: [tr(locale, '重试', 'Retry'), tr(locale, '打开控制台', 'Open Console'), tr(locale, '忽略', 'Ignore')],
        defaultId: 0,
        cancelId: 2,
        message: tr(locale, '界面渲染失败', 'Renderer failed'),
        detail: detail + tr(locale, '（已自动重试 3 次）', ' (auto-retried 3 times)'),
      })
      if (choice === 0) { const state = supervisor?.getState(); if (state?.status === 'ready' && state.url) void window.loadURL(state.url); else window.webContents.reload() }
      else if (choice === 1) openControls('general')
    },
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

/** MUST-5: only our own renderers (main window, controls window) may drive IPC. */
function assertTrusted(event: Electron.IpcMainInvokeEvent): void {
  const allowed = (mainWindow !== null && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents)
    || (controlsWindow !== null && !controlsWindow.isDestroyed() && event.sender === controlsWindow.webContents)
  if (!allowed) throw new Error('untrusted ipc sender')
}

/** Native shell control window: the shipped desktop's controls window pattern. */
function openControls(page: 'general' | 'terminal' | 'profiles' | 'recovery' | 'update' | 'network' = 'general'): void {
  const file = join(__dirname, '..', 'renderer', 'controls.html')
  if (controlsWindow !== null && !controlsWindow.isDestroyed()) {
    controlsWindow.show()
    controlsWindow.focus()
    void controlsWindow.loadFile(file, { query: { page, locale } })
    return
  }
  const theme = currentTheme()
  const chrome = windowChrome(theme)
  const window = new BrowserWindow({
    width: 940,
    height: 700,
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: 'DSH SilentEra',
    backgroundColor: chrome.backgroundColor,
    ...(process.platform !== 'darwin' ? { icon: windowIcon(theme) } : {}),
    ...(process.platform === 'win32'
      ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { height: 40, color: chrome.captionColor, symbolColor: chrome.symbolColor } }
      : process.platform === 'darwin'
        ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 18 }, acceptFirstMouse: true }
        : {}),
    webPreferences: { preload: join(__dirname, '..', 'preload', 'index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  controlsWindow = window
  window.webContents.on('before-input-event', (event, input) => { handleShortcut(event, input) })
  const saved = readSettings(dataRoot).controlsWindow
  if (saved?.bounds != null) window.setBounds(saved.bounds)
  if (saved?.maximized === true) window.maximize()
  attachStatePersistence(window, (state) => { patchSettings(dataRoot, { controlsWindow: state }) })
  window.once('ready-to-show', () => { window.show() })
  window.on('closed', () => { if (controlsWindow === window) controlsWindow = null })
  void window.loadFile(file, { query: { page, locale } })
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
  const raw = await dumpConfig({ binPath, dataRoot, profile: currentProfile, template: TEMPLATE, patchPaths: [], nodeExecPath: resolveNode() })
  writeFileSync(capabilityPatchPath(dataRoot), renderCapabilityPatch(raw.text, readState(dataRoot)), 'utf8')
}

async function capabilitySnapshot(): Promise<CapabilitySnapshot> {
  try {
    const dumped = await dumpConfig({ binPath, dataRoot, profile: currentProfile, template: TEMPLATE, patchPaths: patchPaths(), nodeExecPath: resolveNode() })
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
    switchProfile(name)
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
    const status = await checkForUpdate(app.getVersion())
    trayUpdateLabel = status.hasUpdate ? `发现新版本 ${status.latest}` : status.message
    refreshTray()
    if (status.hasUpdate) {
      const notification = new Notification({ title: 'DSH SilentEra', body: `发现新版本 v${status.latest}，点击打开更新面板。` })
      notification.on('click', () => { openControls('general') })
      notification.show()
    }
    return status
  })
  ipcMain.handle(IPC.exportCapabilities, async (event) => {
    assertTrusted(event)
    const snapshot = await capabilitySnapshot()
    const paths = exportCapabilities(dataRoot, snapshot)
    log('shell', 'capabilities exported to ' + paths.json)
    return paths
  })
  ipcMain.handle(IPC.chooseDataDir, async (event): Promise<string | null> => {
    assertTrusted(event)
    const picked = await dialog.showOpenDialog({
      title: tr(locale, '选择数据目录（迁移后重启生效）', 'Choose data directory (migrates, then restarts)'),
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: dataRoot,
    })
    if (picked.canceled || picked.filePaths.length === 0) return null
    const target = picked.filePaths[0] ?? null
    if (target === null) return null
    if (target === dataRoot) return null
    // Migrate the authored data root (profiles without node_modules, backups excluded).
    const skip = /(^|\/)(node_modules|logs|updates|tmp|diagnostics|backups)(\/|$)/u
    let before: Set<string> | null = null
    try {
      before = new Set(existsSync(target) ? readdirSync(target) : [])
      let bytes = 0
      const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const path = join(dir, entry.name)
          if (skip.test(path.replace(/\\/gu, '/'))) continue
          if (entry.isDirectory()) walk(path)
          else if (entry.isFile()) bytes += statSync(path).size
        }
      }
      walk(dataRoot)
      const fsInfo = statfsSync(target)
      const free = fsInfo.bavail * fsInfo.bsize
      if (free < bytes + 64 * 1024 * 1024) throw new Error(tr(locale, `目标磁盘空间不足（需要约 ${Math.ceil(bytes / 1048576)} MB）`, `Not enough disk space (needs ~${Math.ceil(bytes / 1048576)} MB)`))
      cpSync(dataRoot, target, {
        recursive: true,
        filter: (source) => !skip.test(source.replace(/\\/gu, '/')),
      })
      log('shell', 'data migrated ' + dataRoot + ' -> ' + target)
    } catch (error) {
      log('shell', 'data migration failed: ' + String((error as Error).message))
      // Roll back only the entries this migration created in the target directory.
      try { if (before !== null) for (const name of readdirSync(target)) if (!before.has(name)) rmSync(join(target, name), { recursive: true, force: true }) } catch {}
      throw error
    }
    writePointer(target)
    log('shell', 'data directory chosen ' + target + ' (restarting)')
    app.relaunch()
    app.exit(0)
    return target
  })
  ipcMain.handle(IPC.theme, (event): 'dark' | 'light' => {
    assertTrusted(event)
    return currentTheme()
  })
  ipcMain.handle(IPC.downloadUpdate, async (event, url: unknown, sha256: unknown) => {
    assertTrusted(event)
    if (typeof url !== 'string' || !/^https?:\/\//u.test(url)) throw new Error('invalid update url')
    let lastPct = -1
    const result = await downloadUpdate({
      dataRoot, url, ...(typeof sha256 === 'string' ? { sha256 } : {}),
      onProgress: (received, total) => {
        const pct = total !== null && total > 0 ? Math.floor((received / total) * 100) : -1
        if (pct === lastPct) return
        lastPct = pct
        trayUpdateLabel = pct >= 0 ? tr(locale, `正在下载 ${pct}%`, `Downloading ${pct}%`) : tr(locale, '正在下载…', 'Downloading…')
        refreshTray()
        for (const window of [mainWindow, controlsWindow]) {
          if (window === null || window.isDestroyed()) continue
          window.webContents.send(IPC.updateProgress, { received, total, phase: 'downloading' })
        }
      },
    })
    trayUpdateLabel = result.ok ? tr(locale, '下载完成，可安装', 'Downloaded — install ready') : tr(locale, '下载失败', 'Download failed')
    refreshTray()
    for (const window of [mainWindow, controlsWindow]) {
      if (window === null || window.isDestroyed()) continue
      window.webContents.send(IPC.updateProgress, { received: 0, total: null, phase: result.ok ? 'done' : 'error' })
    }
    return result
  })
  ipcMain.handle(IPC.installUpdate, (event, path: unknown) => {
    assertTrusted(event)
    if (typeof path !== 'string' || path.length === 0) throw new Error('invalid installer path')
    const result = installUpdate(dataRoot, path)
    if (result.launched) {
      installingUpdate = true
      confirmedQuit = true
      setTimeout(() => { app.quit() }, 600)
    }
    return result
  })
  ipcMain.handle(IPC.exportDiagnostics, (event): string => {
    assertTrusted(event)
    return exportDiagnostics()
  })
  ipcMain.handle(IPC.recoveryCheck, (event) => {
    assertTrusted(event)
    const state = supervisor?.getState() ?? null
    return runRecoveryChecks({ dataRoot, profile: currentProfile, hostStatus: state?.status ?? 'idle', hostError: state?.error ?? null, proxy: proxyProbe.configuration })
  })
  ipcMain.handle(IPC.repairProfile, (event): string => {
    assertTrusted(event)
    const latest = listBackups(dataRoot)[0]
    if (latest === undefined) throw new Error(tr(locale, '没有可用的快照', 'No snapshot available'))
    const safety = restoreBackup(dataRoot, latest.path)
    startHost(currentProfile)
    return safety
  })
  ipcMain.handle(IPC.relaunchSafeMode, (event, next: unknown): void => {
    assertTrusted(event)
    if (typeof next === 'boolean') relaunchWithSafeMode(next)
  })
  ipcMain.handle(IPC.keybindings, (event) => {
    assertTrusted(event)
    return { actions: ACTIONS, bindings: keybindings }
  })
  ipcMain.handle(IPC.setKeybindings, (event, input: unknown) => {
    assertTrusted(event)
    if (input === null || typeof input !== 'object') return { ok: false, error: 'invalid keybindings' }
    const next = normalizeBindings(input as Record<string, string>)
    const conflict = conflicts(next)
    if (conflict !== null) return { ok: false, error: conflict }
    keybindings = next
    patchSettings(dataRoot, { keybindings: next })
    return { ok: true }
  })
  ipcMain.handle(IPC.locale, (event): Locale => {
    assertTrusted(event)
    return locale
  })
  ipcMain.handle(IPC.setLocale, (event, input: unknown): Locale => {
    assertTrusted(event)
    if (input !== 'zh' && input !== 'en') throw new Error('invalid locale')
    locale = input
    patchSettings(dataRoot, { locale: input })
    refreshTray()
    for (const window of [mainWindow, controlsWindow]) {
      if (window === null || window.isDestroyed()) continue
      window.webContents.send(IPC.localeEvent, locale)
    }
    return locale
  })
  ipcMain.handle(IPC.systemPrefs, (event) => {
    assertTrusted(event)
    return { autostart: app.getLoginItemSettings().openAtLogin, dataRoot }
  })
  ipcMain.handle(IPC.setAutostart, (event, enabled: unknown) => {
    assertTrusted(event)
    if (typeof enabled !== 'boolean') throw new Error('invalid autostart flag')
    app.setLoginItemSettings({ openAtLogin: enabled })
    log('shell', 'autostart ' + String(enabled))
    return { autostart: app.getLoginItemSettings().openAtLogin, dataRoot }
  })
  ipcMain.handle(IPC.onboarding, (event): { required: boolean } => {
    assertTrusted(event)
    return { required: readSettings(dataRoot).onboardingDone !== true }
  })
  ipcMain.handle(IPC.finishOnboarding, (event, choices: unknown): void => {
    assertTrusted(event)
    patchSettings(dataRoot, { onboardingDone: true, ...(choices !== null && typeof choices === 'object' ? { onboardingChoices: choices as Record<string, unknown> } : {}) })
  })
  ipcMain.handle(IPC.openDataDir, async (event): Promise<string> => {
    assertTrusted(event)
    await shell.openPath(dataRoot)
    return dataRoot
  })
  ipcMain.handle(IPC.lanStatus, (event): LanStatus => {
    assertTrusted(event)
    return lanSnapshot()
  })
  ipcMain.handle(IPC.setLan, async (event, enabled: unknown): Promise<LanStatus> => {
    assertTrusted(event)
    if (typeof enabled !== 'boolean') throw new Error('invalid lan flag')
    settings = patchSettings(dataRoot, { lan: { enabled, port: settings.lan?.port ?? 5173 } })
    await refreshLanArgs()
    startHost(currentProfile)
    log('lan', 'LAN mode ' + (enabled ? 'on' : 'off'))
    return lanSnapshot()
  })
  ipcMain.handle(IPC.ptyStart, (event) => {
    assertTrusted(event)
    const isWindows = process.platform === 'win32'
    const shell = isWindows ? (process.env['COMSPEC'] ?? 'cmd.exe') : (process.env['SHELL'] ?? '/bin/bash')
    const ok = pty.start(shell, isWindows ? [] : ['-l'], app.getAppPath())
    log('pty', 'start ' + shell + ' ok=' + String(ok))
    return { ok, message: ok ? '已启动 ' + shell : '启动失败' }
  })
  ipcMain.handle(IPC.ptyWrite, (event, data: unknown): void => {
    assertTrusted(event)
    if (typeof data !== 'string') throw new Error('invalid pty payload')
    pty.write(data)
  })
  ipcMain.handle(IPC.ptyResize, (event, cols: unknown, rows: unknown): void => {
    assertTrusted(event)
    pty.resize(Number(cols), Number(rows))
  })
  ipcMain.handle(IPC.ptyStop, (event): void => {
    assertTrusted(event)
    pty.stop()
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
      nodeExecPath: resolveNode(),
      verify: async () => {
        const dumped = await dumpConfig({ binPath, dataRoot, profile: currentProfile, template: TEMPLATE, patchPaths: patchPaths(), nodeExecPath: resolveNode() })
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

/**
 * Chromium needs a writable userData directory. Prefer our own data root, then the
 * repository tree, then temp: an elevated or restricted launcher can be denied
 * mkdir in the user profile, and a hard failure here kills the whole app at load.
 */
function resolveSafeElectronDataDir(): string {
  const candidates = [join(app.getAppPath(), '.electron-safe'), join(resolveDataRoot(), 'safe-electron'), join(tmpdir(), 'dsh-silentera-safe')]
  for (const candidate of candidates) {
    try { mkdirSync(candidate, { recursive: true }); return candidate } catch { /* next */ }
  }
  return join(tmpdir(), 'dsh-silentera-safe')
}

function resolveElectronDataDir(): string {
  const candidates = [join(homedir(), '.dsh-silentera', 'electron'), join(app.getAppPath(), '.electron-data'), join(tmpdir(), 'dsh-silentera-electron')]
  for (const candidate of candidates) {
    try {
      mkdirSync(candidate, { recursive: true })
      return candidate
    } catch {
      // try the next candidate
    }
  }
  return app.getPath('userData')
}

/** The PTY sidecar runs under a plain Node runtime so node-pty matches the Node ABI. */
function resolveNode(): string {
  const override = process.env['SILENTERA_NODE']?.trim()
  if (override !== undefined && override.length > 0 && existsSync(override)) return override
  const candidate = join(process.env['USERPROFILE'] ?? '', '.dsh', 'dsh-runtimes', 'dsh-next-primary-runtime', 'dependencies', 'node', 'bin', 'node.exe')
  if (existsSync(candidate)) return candidate
  return process.platform === 'win32' ? 'node.exe' : 'node'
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
  const manifest = (() => {
    try { return JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { dshSilentEra?: { hostBin?: string } } } catch { return {} }
  })()
  const baked = manifest.dshSilentEra?.hostBin
  const candidates = [
    ...(baked !== undefined ? [baked] : []),
    join(app.getAppPath(), 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    join(__dirname, '..', '..', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    join(process.resourcesPath, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error('@deepseek-ai/dsh is not installed; set SILENTERA_BIN or run npm install')
}