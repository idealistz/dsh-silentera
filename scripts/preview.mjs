import { readFileSync, writeFileSync } from 'node:fs'

/** Builds a mock-bridge copy of the shell page so the UI can be inspected in a plain browser. */
const page = readFileSync('dist/renderer/index.html', 'utf8')

const entries = [
  { id: 'session-telemetry-otel', name: null, disabled: true, managed: true, presets: [], hostPlane: true, platformCondition: false },
  { id: 'connection', name: null, disabled: false, managed: true, presets: [], hostPlane: true, platformCondition: false },
  { id: 'tool-web', name: null, disabled: false, managed: false, presets: ['chat', 'cordis', 'ptc', 'standard'], hostPlane: true, platformCondition: false },
  { id: 'tool-bash', name: null, disabled: true, managed: false, presets: ['chat', 'cordis', 'ptc', 'standard'], hostPlane: true, platformCondition: false },
  { id: 'win-bash-tools', name: null, disabled: false, managed: false, presets: [], hostPlane: true, platformCondition: false },
  { id: 'persona', name: null, disabled: false, managed: false, presets: ['chat', 'cordis', 'minimal', 'ptc', 'standard'], hostPlane: false, platformCondition: false },
  { id: 'agent-instructions', name: null, disabled: false, managed: false, presets: ['cordis', 'ptc', 'standard'], hostPlane: false, platformCondition: false },
  { id: 'latest-reminder', name: null, disabled: true, managed: true, presets: ['chat'], hostPlane: false, platformCondition: false },
  { id: 'platform-gated-tool', name: null, disabled: false, managed: false, presets: ['standard'], hostPlane: false, platformCondition: true },
]

const mock = `
  window.deck = {
    getState: async () => ({ status: 'ready', url: 'http://127.0.0.1:50312/?token=x', pid: 4242, error: null, updatedAt: Date.now() }),
    onState: (listener) => { setTimeout(() => listener({ status: 'ready', url: 'http://127.0.0.1:50312/?token=x', pid: 4242, error: null, updatedAt: Date.now() }), 50); return () => {} },
    restart: async () => ({ status: 'starting', url: null, pid: null, error: null, updatedAt: Date.now() }),
    quit: async () => {},
    profiles: async () => ({ current: 'deck', template: 'web', profiles: [
      { name: 'deck', initialized: true, current: true },
      { name: 'sandbox', initialized: false, current: false },
    ] }),
    capabilities: async () => ({ entries: ${JSON.stringify(entries)}, presets: ['chat', 'cordis', 'minimal', 'ptc', 'standard'], dumpMs: 288, error: null }),
    setCapability: async () => ({ entries: ${JSON.stringify(entries)}, presets: ['chat', 'cordis', 'minimal', 'ptc', 'standard'], dumpMs: 291, error: null }),
    setPresetCapability: async () => ({ entries: ${JSON.stringify(entries)}, presets: ['chat', 'cordis', 'minimal', 'ptc', 'standard'], dumpMs: 291, error: null }),
  };
`

const injected = page.replace('<script>', '<script>' + mock + '</script><script>')
writeFileSync('dist/renderer/preview.html', injected, 'utf8')
console.log('preview written: dist/renderer/preview.html')