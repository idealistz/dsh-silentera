import { Menu, app, type MenuItemConstructorOptions } from 'electron'

/**
 * Ported from desktop-menu.ts: macOS gets a real application menu, Windows keeps
 * none because the window carries a hidden title bar with its own overlay.
 */
export function installApplicationMenu(): void {
  if (process.platform === 'win32') {
    Menu.setApplicationMenu(null)
    return
  }
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  app.setAboutPanelOptions({ applicationName: 'DSH SilentEra' })
}