/** User-configurable desktop shortcuts (port of the reference keyboard.ts contract). */
export interface ActionDef { id: string; zh: string; en: string; default: string }

export const ACTIONS: ActionDef[] = [
  { id: 'settings', zh: '打开设置', en: 'Open settings', default: 'CommandOrControl+,' },
  { id: 'reload', zh: '热重载窗口', en: 'Reload window', default: 'F5' },
  { id: 'devtools', zh: '切换开发者工具', en: 'Toggle developer tools', default: 'CommandOrControl+Shift+I' },
  { id: 'terminal', zh: '打开 DSH 终端', en: 'Open DSH terminal', default: 'CommandOrControl+Shift+T' },
  { id: 'console', zh: '打开控制台窗口', en: 'Open console window', default: 'CommandOrControl+Shift+C' },
]

export function defaultBindings(): Record<string, string> {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, a.default]))
}

/** Merge saved overrides with defaults, dropping unknown ids and blanks. */
export function normalizeBindings(saved: Record<string, string> | null | undefined): Record<string, string> {
  const out = defaultBindings()
  if (saved !== null && saved !== undefined) {
    for (const action of ACTIONS) {
      const value = saved[action.id]
      if (typeof value === 'string' && value.trim().length > 0) out[action.id] = value.trim()
    }
  }
  return out
}

/** Returns an error message when two actions share the same accelerator. */
export function conflicts(bindings: Record<string, string>): string | null {
  const seen = new Map<string, string>()
  for (const [id, combo] of Object.entries(bindings)) {
    const key = combo.toLowerCase()
    const prev = seen.get(key)
    if (prev !== undefined) return `${prev} 与 ${id} 使用了相同的快捷键：${combo}`
    seen.set(key, id)
  }
  return null
}

export interface KeyInput { key: string; control: boolean; shift: boolean; alt: boolean; meta: boolean }

export function matches(combo: string, input: KeyInput): boolean {
  const parts = combo.split('+').map((p) => p.trim()).filter((p) => p.length > 0)
  if (parts.length === 0) return false
  const keyName = parts[parts.length - 1]!.toLowerCase()
  let needCtrl = false; let needShift = false; let needAlt = false; let needMeta = false
  for (const p of parts.slice(0, -1)) {
    const m = p.toLowerCase()
    if (m === 'commandorcontrol' || m === 'cmdorctrl' || m === 'commandorctrl') { if (process.platform === 'darwin') needMeta = true; else needCtrl = true }
    else if (m === 'control' || m === 'ctrl') needCtrl = true
    else if (m === 'command' || m === 'cmd' || m === 'meta' || m === 'super') needMeta = true
    else if (m === 'shift') needShift = true
    else if (m === 'alt' || m === 'option') needAlt = true
  }
  if (input.control !== needCtrl || input.shift !== needShift || input.alt !== needAlt || input.meta !== needMeta) return false
  const k = input.key.toLowerCase()
  const aliases: Record<string, string[]> = {
    ',': [','], 'plus': ['+'], 'space': [' '], 'escape': ['escape', 'esc'], 'return': ['enter', 'return'],
    'up': ['arrowup', 'up'], 'down': ['arrowdown', 'down'], 'left': ['arrowleft', 'left'], 'right': ['arrowright', 'right'],
  }
  const candidates = aliases[keyName] ?? [keyName]
  return candidates.includes(k)
}

export function actionFor(bindings: Record<string, string>, input: KeyInput): string | null {
  for (const [id, combo] of Object.entries(bindings)) if (matches(combo, input)) return id
  return null
}