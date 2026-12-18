import { app, Menu, Tray, nativeImage } from 'electron'
import { log } from './logger'

/** 1x1 blue PNG; the shell ships no binary assets yet, and a tray needs SOMETHING. */
const ICON = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

export interface TrayActions {
  show(): void
  openControls(page: 'general' | 'terminal' | 'profiles'): void
  restartHost(): void
  quit(): void
}

let tray: Tray | null = null

/** MUST-11 native surface, ported from the shipped shell's Tray usage. */
export function createTray(actions: TrayActions): void {
  if (tray !== null) return
  tray = new Tray(nativeImage.createFromBuffer(Buffer.from(ICON, 'base64')))
  tray.setToolTip('DSH SilentEra')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示窗口', click: () => { actions.show() } },
    { type: 'separator' },
    { label: '设置…\tCtrl+,', click: () => { actions.openControls('general') } },
    { label: 'DSH 终端', click: () => { actions.openControls('terminal') } },
    { label: '管理 Profile…', click: () => { actions.openControls('profiles') } },
    { type: 'separator' },
    { label: '重启内核宿主', click: () => { actions.restartHost() } },
    { label: '退出', click: () => { actions.quit() } },
  ]))
  tray.on('click', () => { actions.show() })
  tray.on('double-click', () => { actions.show() })
  log('shell', 'tray created')
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}

export function appReady(): boolean {
  return app.isReady()
}