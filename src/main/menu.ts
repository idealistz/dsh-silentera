import { Menu, app, type MenuItemConstructorOptions } from 'electron'

/**
 * Ported from desktop-menu.ts: macOS gets a real application menu (with Settings…)
 * and Windows keeps none because the window carries a hidden title bar overlay.
 * Linux keeps a minimal menu so Settings stays reachable without a tray.
 */
export function installApplicationMenu(openSettings: () => void, locale: 'zh' | 'en' = 'zh'): void {
  if (process.platform === 'win32') {
    Menu.setApplicationMenu(null)
    return
  }
  const en = locale === 'en'
  const settingsItem: MenuItemConstructorOptions = {
    label: en ? 'Settings…' : '设置…',
    accelerator: process.platform === 'darwin' ? 'Command+,' : 'Ctrl+,',
    click: () => { openSettings() },
  }
  const template: MenuItemConstructorOptions[] = process.platform === 'darwin'
    ? [
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { label: 'SilentEra', submenu: [settingsItem] },
        { role: 'windowMenu' },
      ]
    : [
        { label: 'SilentEra', submenu: [settingsItem, { type: 'separator' }, { role: 'quit' }] },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' },
      ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  if (process.platform === 'darwin') app.setAboutPanelOptions({ applicationName: 'DSH SilentEra' })
}