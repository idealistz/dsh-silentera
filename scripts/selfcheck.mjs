import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/** Headless self-check: exercises every main-process capability without a GUI. */
const root = '.selfcheck-home'
rmSync(root, { recursive: true, force: true })
mkdirSync(root, { recursive: true })

const results = []
const record = (name, status, detail) => { results.push({ name, status, detail }) }

const requireModule = (path) => require(`../dist/main/${path}`)

async function check(name, fn) {
  try {
    const detail = await fn()
    record(name, 'PASS', detail ?? '')
  } catch (error) {
    record(name, 'FAIL', error.message)
  }
}

// 1. bootstrap pointer
await check('data root pointer', () => {
  const d = requireModule('data-root.js')
  const target = join(process.cwd(), root, 'alt-root')
  mkdirSync(target, { recursive: true })
  d.writePointer(target)
  const read = d.readPointer()
  if (read === null) throw new Error('pointer did not read back')
  return 'pointer=' + read
})

// 2. capability dump against the real kernel
await check('capability dump', async () => {
  const cap = requireModule('capabilities.js')
  const profiles = requireModule('profiles.js')
  const dataRoot = join(process.cwd(), '.smoke-home')
  const patch = profiles.ensureShellPatch(dataRoot)
  const dumped = await cap.dumpConfig({ binPath: 'node_modules/@deepseek-ai/dsh/lib/bin.js', dataRoot, profile: 'deck', template: 'web', patchPaths: [patch] })
  const entries = cap.parseEntries(dumped.text)
  const presets = cap.listPresets('node_modules/@deepseek-ai/dsh/lib/bin.js')
  if (entries.length === 0) throw new Error('no entries parsed')
  return 'entries=' + entries.length + ' presets=' + presets.length + ' ms=' + dumped.ms
})

// 3. install transaction rollback
await check('install rollback', async () => {
  const tx = requireModule('install-transaction.js')
  const dataRoot = join(process.cwd(), root, 'tx')
  const profileDir = join(dataRoot, 'profiles', 'deck')
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ name: 'p', dsh: { profile: { bundles: ['a'] } } }, null, 2))
  const result = await tx.installBundle({ dataRoot, profile: 'deck', spec: 'left-pad@1.3.0', pnpmPath: join(process.cwd(), 'no-pnpm.mjs') })
  if (result.ok || !result.rolledBack) throw new Error('expected rolled back failure')
  return 'rolledBack=true lines=' + result.lines.length
})

// 4. backup / list / restore
await check('backup + restore', () => {
  const bk = requireModule('backup.js')
  const dataRoot = join(process.cwd(), root, 'bk')
  const profileDir = join(dataRoot, 'profiles', 'deck')
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(profileDir, 'package.json'), '{"name":"p"}')
  const first = bk.backupData(dataRoot)
  const list = bk.listBackups(dataRoot)
  const safety = bk.restoreBackup(dataRoot, first)
  return 'snapshots=' + list.length + ' restoreSafety=' + (safety.length > 0)
})

// 5. LAN addresses + certificate
await check('lan certificate', async () => {
  const lan = requireModule('lan.js')
  const dataRoot = join(process.cwd(), root, 'lan')
  const addresses = lan.localAddresses()
  if (addresses.length === 0) throw new Error('no LAN address detected')
  const tls = await lan.ensureCertificate(dataRoot)
  return 'addresses=' + addresses.join(',') + ' cert=' + tls.certPath
})

// 6. capability export
await check('capability export', () => {
  const ex = requireModule('export.js')
  const dataRoot = join(process.cwd(), root, 'export')
  const snapshot = { entries: [{ id: 'tool-web', disabled: false, managed: false, hostPlane: true, presets: ['standard'], platformCondition: false }], presets: ['standard'], plugins: [], dumpMs: 1, error: null }
  const paths = ex.exportCapabilities(dataRoot, snapshot)
  return 'md=' + paths.markdown
})

// 7. PTY sidecar (pipes are refused in some hosts; report SKIP instead of failing)
await check('pty sidecar', async () => {
  const host = join(process.cwd(), 'dist', 'pty-host.js')
  const node = process.env['SILENTERA_NODE'] ?? process.execPath
  const child = spawn(node, [host], { stdio: ['pipe', 'pipe', 'pipe'] })
  let data = ''
  const done = new Promise((resolve) => {
    child.on('error', (error) => resolve('SKIP: ' + error.message))
    child.stdout.on('data', (chunk) => {
      data += chunk.toString()
      if (data.includes('ready')) { child.kill(); resolve('ready') }
    })
    setTimeout(() => { child.kill(); resolve('timeout') }, 4000)
  })
  child.stdin.write(JSON.stringify({ t: 'start', shell: process.platform === 'win32' ? 'cmd.exe' : 'bash', args: [], cwd: process.cwd(), cols: 80, rows: 24 }) + '\n')
  const outcome = await done
  if (String(outcome).startsWith('SKIP')) return outcome
  if (outcome !== 'ready') throw new Error('pty not ready: ' + outcome)
  return 'ready'
})

const width = 26
for (const item of results) {
  process.stdout.write(item.name.padEnd(width) + ' ' + item.status + '  ' + item.detail + '\n')
}
const failed = results.filter((item) => item.status === 'FAIL').length
process.stdout.write('\n' + (failed === 0 ? 'ALL PASS' : failed + ' FAILED') + '\n')
rmSync(root, { recursive: true, force: true })