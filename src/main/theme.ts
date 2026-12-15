import { nativeTheme } from 'electron'
import { log } from './logger'

export type ThemeName = 'dark' | 'light'

/**
 * Ported from native-theme.ts, but far smaller: the shell reports the OS theme and
 * paints its own surfaces with the same tokens. The shipped build kept a 1,087-line
 * theme table AND a kernel theme registry, which is the duplication we avoid.
 */
export function currentTheme(): ThemeName {
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

export function watchTheme(listener: (theme: ThemeName) => void): () => void {
  const handler = (): void => {
    const theme = currentTheme()
    log('theme', 'system theme -> ' + theme)
    listener(theme)
  }
  nativeTheme.on('updated', handler)
  return () => { nativeTheme.removeListener('updated', handler) }
}

export function windowChrome(theme: ThemeName): { backgroundColor: string; symbolColor: string; captionColor: string } {
  return theme === 'dark'
    ? { backgroundColor: '#1b1b1c', symbolColor: '#f9fafb', captionColor: '#00000000' }
    : { backgroundColor: '#f9fafb', symbolColor: '#111214', captionColor: '#00000000' }
}