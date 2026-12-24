// Headless Electron UI smoke: launches the real app, talks CDP to the splash renderer,
// and verifies the preload bridge + locale + theme APIs exist. Run under xvfb on Linux.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { WebSocket } from 'ws'

const require = createRequire(import.meta.url)
const electron = require('electron')
const port = 9333
const home = mkdtempSync(join(tmpdir(), 'silentera-ui-'))
const child = spawn(electron, ['.', '--no-sandbox', '--remote-debugging-port=' + port, '--remote-allow-origins=*'], {
  env: { ...process.env, SILENTERA_HOME: home, ELECTRON_ENABLE_LOGGING: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getTarget() {
  for (let i = 0; i < 90; i += 1) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/list')
      const list = await res.json()
      const page = list.find((t) => t.type === 'page' && String(t.url).includes('index.html'))
      if (page) return page
    } catch {}
    await sleep(500)
  }
  throw new Error('devtools target not found')
}

function cdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    let id = 0
    const pending = new Map()
    ws.on('open', () => resolve({
      send(method, params = {}) {
        return new Promise((ok, bad) => {
          id += 1; pending.set(id, { ok, bad })
          ws.send(JSON.stringify({ id, method, params }))
        })
      },
      close() { try { ws.close() } catch {} },
    }))
    ws.on('error', reject)
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw))
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id); pending.delete(msg.id)
        if (msg.error) p.bad(new Error(msg.error.message)); else p.ok(msg.result)
      }
    })
  })
}

let failed = false
try {
  const target = await getTarget()
  const client = await cdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ' ' + (result.exceptionDetails.exception?.description ?? ''))
    return result.result.value
  }
  const deckType = await evaluate('typeof window.deck')
  if (deckType !== 'object') throw new Error('preload bridge missing: typeof window.deck = ' + deckType)
  const hasFns = await evaluate("['theme','locale','onboarding','getState','recoveryCheck','keybindings'].every((k) => typeof window.deck[k] === 'function')")
  if (hasFns !== true) throw new Error('preload bridge is missing expected methods')
  const locale = await evaluate('window.deck.locale()')
  if (locale !== 'zh' && locale !== 'en') throw new Error('unexpected locale ' + String(locale))
  const theme = await evaluate('window.deck.theme()')
  if (theme !== 'dark' && theme !== 'light') throw new Error('unexpected theme ' + String(theme))
  const onboarding = await evaluate('window.deck.onboarding()')
  if (typeof onboarding.required !== 'boolean') throw new Error('unexpected onboarding shape')
  console.log('UI_SMOKE_OK', JSON.stringify({ locale, theme, onboardingRequired: onboarding.required }))
  client.close()
} catch (error) {
  failed = true
  console.error('UI_SMOKE_FAILED', error)
} finally {
  try { child.kill() } catch {}
  await sleep(500)
  try { rmSync(home, { recursive: true, force: true }) } catch {}
}
process.exit(failed ? 1 : 0)