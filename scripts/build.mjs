import { build } from 'esbuild'
import { cpSync, rmSync } from 'node:fs'

rmSync('dist', { recursive: true, force: true })

const common = { bundle: true, platform: 'node', target: 'node20', external: ['electron'], sourcemap: true, logLevel: 'info' }

await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.js', format: 'cjs' })
await build({ ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.js', format: 'cjs' })
await build({ ...common, entryPoints: ['scripts/smoke-host.ts'], outfile: 'dist/scripts/smoke-host.js', format: 'cjs' })
cpSync('src/renderer', 'dist/renderer', { recursive: true })