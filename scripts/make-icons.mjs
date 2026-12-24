/** Generate tray + app icons from the official SilentEra logo (sharp). */
import sharp from 'sharp'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const root = process.cwd()
const svg = join(root, 'src/renderer/vendor/logo.svg')
mkdirSync(join(root, 'build'), { recursive: true })
const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs = []
for (const size of sizes) {
  pngs.push(await sharp(svg, { density: 400 }).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer())
}
writeFileSync(join(root, 'build/icon.png'), await sharp(svg, { density: 400 }).resize(512, 512).png().toBuffer())
writeFileSync(join(root, 'src/renderer/vendor/icon.png'), await sharp(svg, { density: 400 }).resize(512, 512).png().toBuffer())
writeFileSync(join(root, 'src/renderer/vendor/icon-dark.png'), await sharp(join(root, 'src/renderer/vendor/logo-dark.svg'), { density: 400 }).resize(512, 512).png().toBuffer())
// ICO container with embedded PNGs (valid since Vista)
const icoHeader = Buffer.alloc(6); icoHeader.writeUInt16LE(0, 0); icoHeader.writeUInt16LE(1, 2); icoHeader.writeUInt16LE(sizes.length, 4)
const entries = []; const blobs = []; let offset = 6 + sizes.length * 16
for (let i = 0; i < sizes.length; i += 1) {
  const png = pngs[i]; const e = Buffer.alloc(16)
  e.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], 0); e.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], 1)
  e.writeUInt8(0, 2); e.writeUInt8(0, 3); e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6)
  e.writeUInt32LE(png.length, 8); e.writeUInt32LE(offset, 12)
  entries.push(e); blobs.push(png); offset += png.length
}
writeFileSync(join(root, 'build/icon.ico'), Buffer.concat([icoHeader, ...entries, ...blobs]))
// tray: 32px (and @2x 64) into renderer vendor so it ships inside dist/
writeFileSync(join(root, 'src/renderer/vendor/tray.png'), pngs[sizes.indexOf(32)])
writeFileSync(join(root, 'src/renderer/vendor/tray@2x.png'), pngs[sizes.indexOf(64)])
const darkSvg = join(root, 'src/renderer/vendor/logo-dark.svg')
const dark32 = await sharp(darkSvg, { density: 400 }).resize(32, 32, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
const dark64 = await sharp(darkSvg, { density: 400 }).resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
writeFileSync(join(root, 'src/renderer/vendor/tray-dark.png'), dark32)
writeFileSync(join(root, 'src/renderer/vendor/tray-dark@2x.png'), dark64)
console.log('icons written')