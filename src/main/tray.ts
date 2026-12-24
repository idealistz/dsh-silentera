import { app, Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './logger'

const FALLBACK = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

export interface TrayState {
  profile: string
  profiles: string[]
  hostStatus: string
  updateLabel: string | null
  safeMode: boolean
  hasBrowserUrl: boolean
  locale: 'zh' | 'en'
  bindings: Record<string, string>
}

export interface TrayActions {
  show(): void
  reload(): void
  restartApp(): void
  openControls(page: 'general' | 'terminal' | 'profiles' | 'recovery' | 'update' | 'network'): void
  exportDiagnostics(): void
  toggleSafeMode(): void
  switchProfile(name: string): void
  openInBrowser(): void
  openRecovery(): void
  checkUpdate(): void
  restartHost(): void
  quit(): void
}

let tray: Tray | null = null
let actions: TrayActions | null = null
let stateGetter: (() => TrayState) | null = null
let trayTheme: 'dark' | 'light' = 'light'

function iconFile(name: string): string {
  return join(app.getAppPath(), 'dist', 'renderer', 'vendor', name)
}

function trayImage(): Electron.NativeImage {
  const file = iconFile(trayTheme === 'dark' ? 'tray-dark.png' : 'tray.png')
  const fallback = iconFile('tray.png')
  for (const candidate of [file, fallback]) {
    if (existsSync(candidate)) {
      const img = nativeImage.createFromPath(candidate)
      if (!img.isEmpty()) return img
    }
  }
  return nativeImage.createFromBuffer(Buffer.from(FALLBACK, 'base64'))
}

function buildMenu(s: TrayState): Menu {
  const a = actions!
  const L = (zh: string, en: string): string => (s.locale === 'en' ? en : zh)
  const template: MenuItemConstructorOptions[] = [
    { label: L('打开 DSH SilentEra', 'Open DSH SilentEra'), click: () => a.show() },
    { label: L('热重载', 'Hot Reload'), accelerator: s.bindings.reload || undefined, enabled: s.hostStatus === 'ready', click: () => a.reload() },
    { label: L('退出并重启', 'Quit and Restart'), click: () => a.restartApp() },
    { type: 'separator' },
    { label: L('打开 DSH 终端', 'Open DSH Terminal'), accelerator: s.bindings.terminal || undefined, click: () => a.openControls('terminal') },
    { label: L('导出诊断信息…', 'Export Diagnostics…'), click: () => a.exportDiagnostics() },
    { label: s.safeMode ? L('退出安全模式并重启…', 'Exit Safe Mode and Restart…') : L('进入安全模式…', 'Enter Safe Mode…'), click: () => a.toggleSafeMode() },
    { type: 'separator' },
    {
      label: L('Profile：', 'Profile: ') + s.profile,
      submenu: [
        ...s.profiles.map((name) => ({
          label: name,
          type: 'radio' as const,
          checked: name === s.profile,
          click: () => { if (name !== s.profile) a.switchProfile(name) },
        })),
        { type: 'separator' as const },
        { label: L('新建 Profile…', 'New Profile…'), click: () => a.openControls('profiles') },
        { label: L('管理 Profile…', 'Manage Profiles…'), click: () => a.openControls('profiles') },
      ],
    },
    { type: 'separator' },
    { label: L('设置…', 'Settings…'), accelerator: s.bindings.settings || 'CmdOrCtrl+,', click: () => a.openControls('general') },
    { label: s.updateLabel ?? L('检查更新', 'Check for Updates'), click: () => a.checkUpdate() },
    ...(s.hasBrowserUrl ? [{ label: L('在浏览器中打开', 'Open in Browser'), click: () => a.openInBrowser() } as MenuItemConstructorOptions] : []),
    { label: L('恢复助手…', 'Recovery Assistant…'), click: () => a.openRecovery() },
    { type: 'separator' },
    { label: L('退出', 'Quit'), accelerator: 'CmdOrCtrl+Q', click: () => a.quit() },
  ]
  return Menu.buildFromTemplate(template)
}

/** MUST-11 native surface, ported from the shipped shell's Tray usage. */
export function createTray(trayActions: TrayActions, getState: () => TrayState): void {
  if (tray !== null) return
  actions = trayActions
  stateGetter = getState
  tray = new Tray(trayImage())
  tray.setToolTip('DSH SilentEra')
  tray.setContextMenu(buildMenu(getState()))
  tray.on('click', () => { trayActions.show() })
  tray.on('double-click', () => { trayActions.show() })
  refreshTray()
  log('shell', 'tray created')
}

/** Rebuild the tray menu and tooltip after state (profile / host / update / locale) changed. */
export function refreshTray(): void {
  if (tray === null || tray.isDestroyed() || actions === null || stateGetter === null) return
  const s = stateGetter()
  tray.setToolTip(`DSH SilentEra · ${s.profile} · ${s.hostStatus}` + (s.updateLabel ? ` · ${s.updateLabel}` : ''))
  tray.setContextMenu(buildMenu(s))
}

/** Follow the system theme with the tray artwork (light/dark renditions). */
export function setTrayTheme(theme: 'dark' | 'light'): void {
  trayTheme = theme
  if (tray !== null && !tray.isDestroyed()) tray.setImage(trayImage())
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
  actions = null
  stateGetter = null
}