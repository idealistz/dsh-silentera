/**
 * DSH SilentEra 桌面壳能力插件（宿主半边）。
 *
 * 所有能力都注册在官方 ctx.webServer 上；只读接口用 anonymous resource，写接口走默认鉴权 handler。
 * 数据根来自 DSH_HOME。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync, openSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { WebSocketServer } from 'ws'
import * as ptyModule from 'node-pty'

export const name = 'silentera-shell'
export const inject = ['webServer', 'tools']

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const activity = { turns: 0, lastTurnAt: null, sessionId: null }
const AUTHORED = ['package.json', 'cordis.patch.yml', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']
const TOP_LEVEL = ['deck.patch.yml', 'deck.capabilities.yml', 'deck.capability-state.json', 'settings.json']

function dataRoot() { return process.env['DSH_HOME'] ?? '' }
function json(body, status = 200) { return new Response(JSON.stringify(body, null, 2), { status, headers: JSON_HEADERS }) }
function currentProfile() { const a = process.argv; const i = a.indexOf('--profile'); return i >= 0 && a[i + 1] ? a[i + 1] : 'deck' }
function assertProfileName(n) {
  if (!/^[a-z0-9_-]+$/u.test(n)) throw new Error('invalid profile name: ' + n)
  if (n.toLowerCase() === 'desktop') throw new Error('profile name desktop is reserved')
}

function listProfiles() {
  const dir = join(dataRoot(), 'profiles')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory())
    .map((e) => ({ name: e.name, initialized: existsSync(join(dir, e.name, 'package.json')) }))
}

function listBackups() {
  const dir = join(dataRoot(), 'backups')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory())
    .map((e) => ({ name: e.name, path: join(dir, e.name), at: statSync(join(dir, e.name)).mtime.toISOString() }))
    .sort((a, b) => (a.name < b.name ? 1 : -1))
}

function backupData() {
  const root = dataRoot()
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const target = join(root, 'backups', stamp)
  mkdirSync(target, { recursive: true })
  const settings = join(root, 'settings.json')
  if (existsSync(settings)) copyFileSync(settings, join(target, 'settings.json'))
  const profilesRoot = join(root, 'profiles')
  if (existsSync(profilesRoot)) {
    for (const entry of readdirSync(profilesRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const outDir = join(target, 'profiles', entry.name)
      mkdirSync(outDir, { recursive: true })
      for (const file of AUTHORED) {
        const source = join(profilesRoot, entry.name, file)
        if (existsSync(source)) copyFileSync(source, join(outDir, file))
      }
    }
  }
  for (const file of TOP_LEVEL) { const source = join(root, file); if (existsSync(source)) copyFileSync(source, join(target, file)) }
  return target
}

function restoreBackup(snapshotPath) {
  const root = dataRoot()
  const backupsRoot = join(root, 'backups')
  if (!snapshotPath || !snapshotPath.startsWith(backupsRoot) || !existsSync(snapshotPath)) throw new Error('invalid snapshot path')
  const safety = backupData()
  const profilesRoot = join(root, 'profiles')
  const backupProfiles = join(snapshotPath, 'profiles')
  if (existsSync(backupProfiles) && existsSync(profilesRoot)) {
    for (const entry of readdirSync(backupProfiles, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const target = join(profilesRoot, entry.name)
      mkdirSync(target, { recursive: true })
      for (const file of readdirSync(join(backupProfiles, entry.name), { withFileTypes: true })) {
        if (!file.isFile()) continue
        copyFileSync(join(backupProfiles, entry.name, file.name), join(target, file.name))
      }
    }
  }
  for (const file of TOP_LEVEL) { const source = join(snapshotPath, file); if (existsSync(source)) copyFileSync(source, join(root, file)) }
  return safety
}

function createProfile(name) {
  assertProfileName(name)
  const dir = join(dataRoot(), 'profiles', name)
  if (existsSync(dir)) throw new Error('profile already exists: ' + name)
  mkdirSync(dir, { recursive: true })
}

function cloneProfile(from, to) {
  assertProfileName(to)
  const source = join(dataRoot(), 'profiles', from)
  const target = join(dataRoot(), 'profiles', to)
  if (!existsSync(source)) throw new Error('no such profile: ' + from)
  if (existsSync(target)) throw new Error('profile already exists: ' + to)
  mkdirSync(target, { recursive: true })
  for (const file of readdirSync(source, { withFileTypes: true })) {
    if (!file.isFile()) continue
    if (!/\.(json|ya?ml)$/u.test(file.name)) continue
    copyFileSync(join(source, file.name), join(target, file.name))
  }
}

function deleteProfile(name, current) {
  assertProfileName(name)
  if (name === current) throw new Error('当前 profile 不能删除')
  const dir = join(dataRoot(), 'profiles', name)
  if (!existsSync(dir)) throw new Error('no such profile: ' + name)
  rmSync(dir, { recursive: true, force: true })
}

function pnpmPath() {
  const c = join(process.env['USERPROFILE'] ?? '', '.dsh', 'dsh-runtimes', 'dsh-next-primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
  return existsSync(c) ? c : 'pnpm'
}

function bundleNameOf(spec) {
  const withVersion = spec.startsWith('@') ? spec : spec
  const at = withVersion.lastIndexOf('@')
  return at > 0 ? withVersion.slice(0, at) : withVersion
}

function declareBundle(profileDir, bundle) {
  const manifestPath = join(profileDir, 'package.json')
  if (!existsSync(manifestPath)) return
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8'))
    raw.dsh = raw.dsh ?? {}; raw.dsh.profile = raw.dsh.profile ?? {}
    const bundles = Array.isArray(raw.dsh.profile.bundles) ? raw.dsh.profile.bundles : []
    if (!bundles.includes(bundle)) bundles.push(bundle)
    raw.dsh.profile.bundles = bundles
    writeFileSync(manifestPath, JSON.stringify(raw, null, 2) + '\n', 'utf8')
  } catch {}
}

function runPnpmAdd(profileDir, spec) {
  return new Promise((resolve) => {
    const logDir = join(dataRoot(), 'logs'); mkdirSync(logDir, { recursive: true })
    const logPath = join(logDir, 'install-' + Date.now() + '.log')
    const fd = openSync(logPath, 'w')
    const child = spawn(process.execPath, [pnpmPath(), 'add', spec, '--save-exact'], { cwd: profileDir, stdio: ['ignore', fd, fd] })
    closeSync(fd)
    child.on('error', () => resolve({ code: null, logPath }))
    child.on('exit', (code) => resolve({ code, logPath }))
  })
}

async function installBundle(spec) {
  if (!spec || typeof spec !== 'string' || /\s/u.test(spec)) throw new Error('invalid package spec')
  const profileDir = join(dataRoot(), 'profiles', currentProfile())
  const snapshot = {}
  for (const f of ['package.json', 'cordis.patch.yml', 'pnpm-lock.yaml']) {
    const p = join(profileDir, f); snapshot[f] = existsSync(p) ? readFileSync(p, 'utf8') : null
  }
  const { code, logPath } = await runPnpmAdd(profileDir, spec)
  const bundle = bundleNameOf(spec)
  let ok = false
  if (code === 0) {
    declareBundle(profileDir, bundle)
    const raw = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
    ok = Array.isArray(raw.dsh?.profile?.bundles) && raw.dsh.profile.bundles.includes(bundle)
  }
  if (!ok) {
    for (const [f, t] of Object.entries(snapshot)) if (t !== null) writeFileSync(join(profileDir, f), t, 'utf8')
    return { ok: false, rolledBack: true, spec, logPath }
  }
  return { ok: true, rolledBack: false, spec, logPath }
}

async function checkUpdate() {
  const feed = process.env['SILENTERA_UPDATE_URL']?.trim() || 'https://github.com/idealistz/dsh-silentera/releases/latest/download/update.json'
  try {
    const r = await fetch(feed, { signal: AbortSignal.timeout(8000) })
    if (!r.ok) return { configured: true, message: '更新源返回 ' + r.status }
    const body = await r.json()
    return { configured: true, latest: body.version ?? null, url: body.url ?? null, sha256: body.sha256 ?? null, message: '最新版本 ' + (body.version ?? '未知') }
  } catch (error) {
    return { configured: true, message: '检查失败：' + String(error?.message ?? error) }
  }
}

function execCommand(command) {
  return new Promise((resolve) => {
    const logDir = join(dataRoot(), 'logs'); mkdirSync(logDir, { recursive: true })
    const stamp = Date.now()
    const outPath = join(logDir, 'cmd-' + stamp + '.log'); const errPath = join(logDir, 'cmd-' + stamp + '.err.log')
    const outFd = openSync(outPath, 'w'); const errFd = openSync(errPath, 'w')
    const isWin = process.platform === 'win32'
    const file = isWin ? 'powershell.exe' : 'bash'
    const args = isWin ? ['-NoProfile', '-Command', command] : ['-lc', command]
    const started = Date.now()
    const child = spawn(file, args, { cwd: process.cwd(), stdio: ['ignore', outFd, errFd], windowsHide: true })
    closeSync(outFd); closeSync(errFd)
    child.on('error', () => resolve({ code: null, out: '', err: 'spawn error', ms: Date.now() - started }))
    child.on('exit', (code) => {
      const rd = (p) => { try { const t = readFileSync(p, 'utf8'); return t.length > 32768 ? t.slice(-32768) : t } catch { return '' } }
      resolve({ code, out: rd(outPath), err: rd(errPath), ms: Date.now() - started, logPath: outPath })
    })
  })
}

async function readBody(req) {
  let text = ''
  for await (const chunk of req) { text += chunk }
  if (text.length > 1024 * 1024) throw new Error('body too large')
  return text.length ? JSON.parse(text) : {}
}

function sendJson(res, body, status = 200) {
  res.writeHead(status, JSON_HEADERS)
  res.end(JSON.stringify(body, null, 2))
}

export function apply(ctx) {
  // 用户回合完成计数：订阅内核的 session/event（turn/end），供壳弹出系统通知。
  try {
    ctx.on('session/event', (session, event) => {
      try {
        if (event && event.type === 'turn/end') {
          activity.turns += 1
          activity.lastTurnAt = new Date().toISOString()
          activity.sessionId = session && session.id !== undefined ? String(session.id) : null
        }
      } catch {}
    })
  } catch (error) {
    console.warn('[silentera-shell] session/event hook skipped:', String(error?.message ?? error))
  }
  const registerResource = (path, body) => ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path, auth: 'anonymous',
    resource: async () => {
      try { const out = body(); return json(out instanceof Promise ? await out : out) }
      catch (error) { return json({ ok: false, error: String(error?.message ?? error) }, 500) }
    },
  }))
  const registerPost = (path, handler) => ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path, auth: 'required',
    handler: async (req, res) => {
      try {
        if (req.method !== 'POST') { res.writeHead(405, JSON_HEADERS); res.end('{}'); return }
        const body = await readBody(req)
        const out = await handler(body)
        sendJson(res, { ok: true, ...(out ?? {}) })
      } catch (error) { sendJson(res, { ok: false, error: String(error?.message ?? error) }, 400) }
    },
  }))

  registerResource('/api/silentera/status', () => ({ ok: true, product: 'DSH SilentEra', pid: process.pid, dataRoot: dataRoot(), profile: currentProfile(), uptimeSeconds: Math.round(process.uptime()), at: new Date().toISOString() }))
  registerResource('/api/silentera/activity', () => ({ ok: true, ...activity }))
  registerResource('/api/silentera/profiles', () => ({ ok: true, profiles: listProfiles(), current: currentProfile() }))
  registerResource('/api/silentera/backups', () => ({ ok: true, backups: listBackups() }))
  registerResource('/api/silentera/layers', () => ({ ok: true, userLayer: existsSync(join(dataRoot(), 'deck.patch.yml')) ? readFileSync(join(dataRoot(), 'deck.patch.yml'), 'utf8') : null }))
  registerResource('/api/silentera/update', () => checkUpdate())

  registerPost('/api/silentera/backup', async () => ({ path: backupData() }))
  registerPost('/api/silentera/backup/restore', async (b) => ({ safety: restoreBackup(b.path) }))
  registerPost('/api/silentera/profiles/create', async (b) => { createProfile(b.name); return { profiles: listProfiles() } })
  registerPost('/api/silentera/profiles/clone', async (b) => { cloneProfile(b.from, b.to); return { profiles: listProfiles() } })
  registerPost('/api/silentera/profiles/delete', async (b) => { deleteProfile(b.name, currentProfile()); return { profiles: listProfiles() } })
  registerPost('/api/silentera/install', async (b) => installBundle(b.spec))
  registerPost('/api/silentera/exec', async (b) => execCommand(String(b.command ?? '')))

  // WebSocket PTY: /api/silentera/pty
  try {
    const wss = new WebSocketServer({ noServer: true })
    const ptyLib = ptyModule.default ?? ptyModule
    ctx.effect(() => ctx.webServer.registerUpgrade({
      path: '/api/silentera/pty',
      handler: (req, socket, head) => {
        wss.handleUpgrade(req, socket, head, (ws) => {
          const isWin = process.platform === 'win32'
          const shell = isWin ? (process.env['COMSPEC'] ?? 'cmd.exe') : (process.env['SHELL'] ?? '/bin/bash')
          let term
          try { term = ptyLib.spawn(shell, isWin ? [] : ['-l'], { name: 'xterm-color', cols: 100, rows: 30, cwd: process.cwd(), env: process.env }) } catch (e) { ws.close(1011, String(e?.message ?? e)); return }
          term.onData((data) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'data', data })) })
          term.onExit((ev) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'exit', code: ev.exitCode })); ws.close() })
          ws.on('message', (raw) => {
            try { const m = JSON.parse(String(raw)); if (m.type === 'write') term.write(String(m.data ?? '')); else if (m.type === 'resize') term.resize(Number(m.cols ?? 100), Number(m.rows ?? 30)) } catch {}
          })
          ws.on('close', () => { try { term.kill() } catch {} })
        })
      },
    }))
  } catch (error) {
    console.warn('[silentera-shell] pty upgrade route skipped:', String(error?.message ?? error))
  }

  // 内核工具：silentera_status
  try {
    ctx.effect(() => ctx.tools.register(defineTool({
      name: 'silentera_status',
      host: 'independent',
      description: '报告 DSH SilentEra 壳状态：数据根、Profile 列表、快照数量。只读。',
      parameters: {},
      output: {
        schema: {
          type: 'object', additionalProperties: false,
          properties: {
            product: { type: 'string', required: true },
            dataRoot: { type: 'string', required: true },
            profile: { type: 'string', required: true },
            backups: { type: 'integer', required: true },
          },
        },
        render: (_args, value) => [{ type: 'text', text: 'DSH SilentEra：数据根 ' + value.dataRoot + '，Profile ' + value.profile + '，快照 ' + value.backups + ' 份。' }],
      },
      execute: () => ({ product: 'DSH SilentEra', dataRoot: dataRoot(), profile: currentProfile(), backups: listBackups().length }),
    })))
  } catch (error) {
    console.warn('[silentera-shell] tool registration skipped:', error?.message ?? error)
  }
}