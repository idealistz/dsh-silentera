import { readFileSync, writeFileSync } from 'node:fs'

/** Builds a mock-bridge copy of the shell page so the UI can be inspected in a plain browser. */
const page = readFileSync('dist/renderer/index.html', 'utf8')

const entries = [
  { id: 'session-telemetry-otel', name: null, disabled: true, managed: true, presets: [], hostPlane: true, platformCondition: false },
  { id: 'connection', name: null, disabled: false, managed: true, presets: [], hostPlane: true, platformCondition: false },
  { id: 'tool-web', name: null, disabled: false, managed: false, presets: ['chat', 'cordis', 'ptc', 'standard'], hostPlane: true, platformCondition: false },
  { id: 'tool-bash', name: null, disabled: true, managed: false, presets: ['chat', 'cordis', 'ptc', 'standard'], hostPlane: true, platformCondition: false },
  { id: 'persona', name: null, disabled: false, managed: false, presets: ['chat', 'cordis', 'minimal', 'ptc', 'standard'], hostPlane: false, platformCondition: false },
  { id: 'agent-instructions', name: null, disabled: false, managed: false, presets: ['cordis', 'ptc', 'standard'], hostPlane: false, platformCondition: false },
  { id: 'latest-reminder', name: null, disabled: true, managed: true, presets: ['chat'], hostPlane: false, platformCondition: false },
  { id: 'platform-gated-tool', name: null, disabled: false, managed: false, presets: ['standard'], hostPlane: false, platformCondition: true },
]

const plugins = [
  { name: '@deepseek-ai/dsh-base', version: '0.3.0-rc.1', source: '0.3.0-rc.1', entries: 26, disabled: 0, hasClient: false, risks: [] },
  { name: '@deepseek-ai/dsh-web-app', version: '0.3.0-rc.1', source: '0.3.0-rc.1', entries: 25, disabled: 23, hasClient: true, risks: [] },
  { name: '@deepseek-ai/dsh-cua-bundle', version: '0.3.0-rc.1', source: '0.3.0-rc.1', entries: 4, disabled: 0, hasClient: true, risks: ['依赖原生件: koffi'] },
  { name: '@linxin666/dsh-client-ui-browser-view', version: '0.4.26', source: '^0.4.26', entries: 2, disabled: 0, hasClient: true, risks: [] },
  { name: '@linxin666/dsh-win-bash', version: '0.4.26', source: '^0.4.26', entries: 1, disabled: 0, hasClient: false, risks: ['依赖原生件: node-pty'] },
  { name: '@agents-anywhere/dsh-bridge-next', version: '2.2.0', source: 'file:../vendor/x.tgz', entries: 3, disabled: 0, hasClient: false, risks: ['安装期脚本'] },
]

const presets = ['chat', 'cordis', 'minimal', 'ptc', 'standard']

const snapshot = JSON.stringify({ entries, plugins, presets, dumpMs: 288, error: null })

const mock = [
  '  window.deck = {',
  "    getState: async () => ({ status: 'ready', url: 'http://127.0.0.1:50312/?token=x', pid: 4242, error: null, updatedAt: Date.now() }),",
  "    onState: (listener) => { setTimeout(() => listener({ status: 'ready', url: 'http://127.0.0.1:50312/?token=x', pid: 4242, error: null, updatedAt: Date.now() }), 50); return () => {} },",
  "    restart: async () => ({ status: 'starting', url: null, pid: null, error: null, updatedAt: Date.now() }),",
  '    quit: async () => {},',
  "    profiles: async () => ({ current: 'deck', template: 'web', profiles: [{ name: 'deck', initialized: true, current: true }, { name: 'sandbox', initialized: false, current: false }] }),",
  '    capabilities: async () => (' + snapshot + '),',
  '    setCapability: async () => (' + snapshot + '),',
  '    setPresetCapability: async () => (' + snapshot + '),',
  '    installPlugin: async () => ({ ok: true, spec: \'x\', rolledBack: false, lines: [\'stub\'] }),',
  '    createProfile: async () => (' + snapshot + '),',
  '    deleteProfile: async () => (' + snapshot + '),',
  '    cloneProfile: async () => (' + snapshot + '),',
  '    backup: async () => \'F:/00.project/01-DSH-DEKTOP/.mock-home/backups/2026-12-14T18-53-50-033Z\',',
  "    backups: async () => [{ path: 'p1', name: '2026-12-14T18-53-50-033Z', files: 4 }, { path: 'p2', name: '2026-12-14T18-20-11-001Z', files: 3 }],",
  '    restoreBackup: async () => \'safety-snapshot\',',
  "    checkUpdate: async () => ({ current: '0.0.2', latest: null, hasUpdate: false, url: null, message: '未配置更新源' }),",
  "    runCommand: async (cmd) => ({ code: 0, out: '2026-12-15T03:12:51+08:00\\n', err: '', ms: 1447, logPath: 'logs/cmd-1797272982329.log', command: cmd }),",
  "    ptyStart: async () => ({ ok: true, message: '已启动 cmd.exe' }),",
  '    ptyWrite: async () => {},',
  '    ptyStop: async () => {},',
  "    onPtyEvent: (listener) => { setTimeout(() => listener({ type: 'ready' }), 60); setTimeout(() => listener({ type: 'data', data: 'Microsoft Windows [版本 10.0]\\r\\nF:\\\\00.project\\\\01-DSH-DEKTOP> exit\\r\\n' }), 120); return () => {} },",
  "    lanStatus: async () => ({ enabled: true, port: 5173, addresses: ['192.168.0.181'], urls: ['https://192.168.0.181:5173/?token=abc'], certPath: 'certs/lan-cert.pem' }),",
  "    setLan: async () => ({ enabled: false, port: 5173, addresses: [], urls: [], certPath: null }),",
  "    systemPrefs: async () => ({ autostart: false, dataRoot: 'C:/Users/x/.dsh-silentera' }),",
  "    setAutostart: async () => ({ autostart: true, dataRoot: 'C:/Users/x/.dsh-silentera' }),",
  "    openDataDir: async () => 'C:/Users/x/.dsh-silentera',",
  "    exportCapabilities: async () => ({ json: 'exports/x-capabilities.json', markdown: 'exports/x-capabilities.md' }),",
  "    theme: async () => 'dark',",
  "    onTheme: () => () => {},",
  "    downloadUpdate: async () => ({ ok: true, path: 'updates/DSH-SilentEra-Setup.exe', message: '已下载并通过校验' }),",
  '  };',
].join('\n')

const injected = page.replace('<script>', '<script>' + mock + '</script><script>')
writeFileSync('dist/renderer/preview.html', injected, 'utf8')
console.log('preview written: dist/renderer/preview.html')