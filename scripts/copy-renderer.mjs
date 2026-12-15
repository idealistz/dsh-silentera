import { cpSync, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
cpSync('src/renderer', 'dist/renderer', { recursive: true })

// xterm ships prebuilt browser artifacts; the shell copies them instead of bundling,
// because a terminal renderer must not depend on our own build pipeline.
mkdirSync('dist/renderer/vendor', { recursive: true })
cpSync('node_modules/@xterm/xterm/lib/xterm.js', 'dist/renderer/vendor/xterm.js')
cpSync('node_modules/@xterm/xterm/css/xterm.css', 'dist/renderer/vendor/xterm.css')
console.log('copied renderer + xterm')