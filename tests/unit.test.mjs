import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const proxy = require('../dist/main/system-proxy.js')
const keys = require('../dist/main/keybindings.js')
const updater = require('../dist/main/updater-download.js')
const diagnostics = require('../dist/main/diagnostics.js')

test('system proxy: windows registry parser handles per-protocol + PAC + override', () => {
  const out = [
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
    '    ProxyEnable    REG_DWORD    0x1',
    '    ProxyServer    REG_SZ    http=127.0.0.1:7890;https=127.0.0.1:7891;socks=127.0.0.1:7892',
    '    ProxyOverride    REG_SZ    localhost;127.0.0.1;*.internal;<local>',
    '    AutoConfigURL    REG_SZ    http://pac.example/proxy.pac',
  ].join('\n')
  const p = proxy.parseRegQuery(out)
  assert.equal(p.configuration, 'configured')
  assert.equal(p.http, 'http://127.0.0.1:7890')
  assert.equal(p.https, 'http://127.0.0.1:7891')
  assert.equal(p.socks, 'socks5://127.0.0.1:7892')
  assert.equal(p.pacUrl, 'http://pac.example/proxy.pac')
  assert.equal(p.noProxy, 'localhost,127.0.0.1,*.internal')
})

test('system proxy: macOS scutil parser', () => {
  const out = ['<dictionary> {', '  HTTPEnable : 1', '  HTTPProxy : 10.0.0.5', '  HTTPPort : 8080', '  ProxyAutoConfigEnable : 1', '  ProxyAutoConfigURLString : http://pac/proxy.pac', '}'].join('\n')
  const p = proxy.parseScutil(out)
  assert.equal(p.configuration, 'configured')
  assert.equal(p.http, 'http://10.0.0.5:8080')
  assert.equal(p.pacUrl, 'http://pac/proxy.pac')
  assert.equal(proxy.parseScutil('<dictionary> {\n  HTTPEnable : 0\n}').configuration, 'none')
})

test('system proxy: Chromium resolution env + merge keeps NO_PROXY', () => {
  const env = proxy.envFromResolution('PROXY 127.0.0.1:7897; DIRECT')
  assert.equal(env.HTTP_PROXY, 'http://127.0.0.1:7897')
  assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:7897')
  assert.equal(env.NODE_USE_ENV_PROXY, '1')
  const merged = proxy.mergeProxyEnv({ configuration: 'configured', noProxy: 'localhost' }, 'DIRECT')
  assert.equal(merged.NO_PROXY, 'localhost')
  const socks = proxy.envFromResolution('SOCKS5 127.0.0.1:1080; DIRECT')
  assert.equal(socks.ALL_PROXY, 'socks5://127.0.0.1:1080')
})

test('keybindings: normalization, matching (platform-aware) and conflict detection', () => {
  const d = keys.normalizeBindings(null)
  assert.equal(d.settings, 'CommandOrControl+,')
  const input = { key: ',', control: process.platform !== 'darwin', shift: false, alt: false, meta: process.platform === 'darwin' }
  assert.equal(keys.actionFor(d, input), 'settings')
  assert.equal(keys.actionFor(d, { key: 'F5', control: false, shift: false, alt: false, meta: false }), 'reload')
  assert.equal(keys.actionFor(d, { key: 'i', control: true, shift: true, alt: false, meta: false }) !== null, process.platform !== 'darwin')
  assert.match(keys.conflicts({ settings: 'CommandOrControl+,', reload: 'CommandOrControl+,' }), /相同|same|settings/)
  assert.equal(keys.conflicts(d), null)
  assert.equal(keys.normalizeBindings({ settings: 'CommandOrControl+K' }).settings, 'CommandOrControl+K')
})

test('updater: interrupted download resumes via Range and verifies sha256', async () => {
  const body = Buffer.alloc(1024 * 1024, 11)
  const sha = crypto.createHash('sha256').update(body).digest('hex')
  let requests = 0
  const server = http.createServer((req, res) => {
    requests += 1
    const range = req.headers.range ? Number(String(req.headers.range).replace(/bytes=/, '').replace(/-.*/, '')) : 0
    if (requests === 1) { res.writeHead(200, { 'content-length': body.length }); res.write(body.subarray(0, 400 * 1024)); setTimeout(() => res.destroy(), 80); return }
    res.writeHead(206, { 'content-range': 'bytes ' + range + '-' + (body.length - 1) + '/' + body.length, 'content-length': body.length - range }); res.end(body.subarray(range))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'silerena-test-'))
  const progress = []
  const r = await updater.downloadUpdate({ dataRoot: dir, url: 'http://127.0.0.1:' + server.address().port + '/installer.exe', sha256: sha, onProgress: (received, total) => progress.push({ received, total }) })
  server.close()
  assert.equal(r.ok, true)
  assert.equal(requests >= 2, true)
  assert.equal(fs.statSync(r.path).size, body.length)
  assert.equal(progress.length > 0, true)
  assert.equal(progress[progress.length - 1].received, body.length)
})

test('updater: checksum mismatch discards the file', async () => {
  const body = Buffer.from('not-the-real-installer')
  const server = http.createServer((_req, res) => { res.writeHead(200, { 'content-length': body.length }); res.end(body) })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'silenra-test-'))
  const r = await updater.downloadUpdate({ dataRoot: dir, url: 'http://127.0.0.1:' + server.address().port + '/installer.exe', sha256: '0'.repeat(64) })
  server.close()
  assert.equal(r.ok, false)
  assert.match(r.message, /校验和/)
})

test('diagnostics: writes one JSON file with host/shell log tails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'silenera-diag-'))
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'logs', 'shell.log'), 'hello')
  const out = diagnostics.writeDiagnostics(dir, { version: '1.2.3' })
  const body = JSON.parse(fs.readFileSync(out, 'utf8'))
  assert.equal(body.version, '1.2.3')
  assert.match(body.logs.shell, /hello/)
})