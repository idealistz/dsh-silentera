import { cpSync, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
cpSync('src/renderer', 'dist/renderer', { recursive: true })
console.log('copied renderer')