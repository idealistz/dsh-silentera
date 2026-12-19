import { app, Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './logger'

/** Fallback 1x1 blue PNG when the shipped icon is missing. */
const FALLBACK = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

export interface TrayState {
  profile: string
  profiles: string[]
  hostStatus: string
  updateLabel: string | null
  safeMode: boolean
  hasBrowserUrl: boolean
}

export interface TrayActions {
  show(): void
  reload(): void
  restartApp(): void
  openControls(page: 'general' | 'terminal' | 'profiles'): void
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

function trayImage(): Electron.NativeImage {
  const file = join(app.getAppPath(), 'dist', 'renderer', 'vendor', 'tray.png')
  if (existsSync(file)) {
    const img = nativeImage.createFromPath(file)
    if (!img.isEmpty()) return img
  }
  return nativeImage.createFromBuffer(Buffer.from(FALLBACK, 'base64'))
}

function buildMenu(): Menu {
  const a = actions!
  const s = stateGetter!()
  const updateLabel = s.updateLabel ?? '检查更新'
  const template: MenuItemConstructorOptions[] = [
    { label: '打开 DSH SilentEra', click: () => a.show() },
    { label: '热重载', enabled: s.hostStatus === 'ready', click: () => a.reload() },
    { label: '退出并重启', click: () => a.restartApp() },
    { type: 'separator' },
    { label: '打开 DSH 终端', click: () => a.openControls('terminal') },
    { label: '导出诊断信息…', click: () => a.exportDiagnostics() },
    { label: s.safeMode ? '退出安全模式并重启…' : '进入安全模式…', click: () => a.toggleSafeMode() },
    { type: 'separator' },
    {
      label: 'Profile：' + s.profile,
      submenu: [
        ...s.profiles.map((name) => ({
          label: name,
          type: 'radio' as const,
          checked: name === s.profile,
          click: () => { if (name !== s.profile) a.switchProfile(name) },
        })),
        { type: 'separator' as const },
        { label: '新建 Profile…', click: () => a.openControls('profiles') },
        { label: '管理 Profile…', click: () => a.openControls('profiles') },
      ],
    },
    { type: 'separator' },
    { label: '设置…', accelerator: 'CmdOrCtrl+,', click: () => a.openControls('general') },
    { label: updateLabel, click: () => a.checkUpdate() },
    ...(s.hasBrowserUrl ? [{ label: '在浏览器中打开', click: () => a.openInBrowser() } as MenuItemConstructorOptions] : []),
    { label: '恢复助手…', click: () => a.openRecovery() },
    { type: 'separator' },
    { label: '退出', accelerator: 'CmdOrCtrl+Q', click: () => a.quit() },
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
  tray.setContextMenu(buildMenu())
  tray.on('click', () => { trayActions.show() })
  tray.on('double-click', () => { trayActions.show() })
  refreshTray()
  log('shell', 'tray created')
}

/** Rebuild the tray menu and tooltip after state (profile / host / update) changed. */
export function refreshTray(): void {
  if (tray === null || tray.isDestroyed() || actions === null || stateGetter === null) return
  const s = stateGetter()
  tray.setToolTip(`DSH SilentEra · ${s.profile} · ${s.hostStatus}` + (s.updateLabel ? ` · ${s.updateLabel}` : ''))
  tray.setContextMenu(buildMenu())
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
  actions = null
  stateGetter = null
}