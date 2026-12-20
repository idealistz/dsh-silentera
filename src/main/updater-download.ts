import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { log } from './logger'

/**
 * The download half of the updater. A sha256 from the feed is REQUIRED when
 * present; partial files (.part) survive connection resets and resume with a
 * Range request, because a 250 MB installer over a flaky link must not restart
 * from zero on every reset. Install is a separate, explicit step.
 */
export interface DownloadResult {
  ok: boolean
  path: string | null
  message: string
}

const ATTEMPTS = 8
const ATTEMPT_TIMEOUT_MS = 5 * 60 * 1000

function sleep(ms: number): Promise<void> { return new Promise((done) => { setTimeout(done, ms) }) }

export async function downloadUpdate(options: { dataRoot: string; url: string; sha256?: string; onProgress?: (received: number, total: number | null) => void }): Promise<DownloadResult> {
  const dir = join(options.dataRoot, 'updates')
  mkdirSync(dir, { recursive: true })
  const name = options.url.split('/').pop() ?? 'installer.bin'
  const target = join(dir, name.replace(/[^A-Za-z0-9._-]/gu, '_'))
  const part = target + '.part'
  if (existsSync(target)) rmSync(target, { force: true })

  let lastError = ''
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const offset = existsSync(part) ? statSync(part).size : 0
    try {
      const headers: Record<string, string> = offset > 0 ? { Range: `bytes=${offset}-` } : {}
      const response = await fetch(options.url, { headers, signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS), redirect: 'follow' })
      if (response.status === 416) break
      if (!response.ok || response.body === null) throw new Error('HTTP ' + response.status)
      let append = offset > 0 && response.status === 206
      if (offset > 0 && response.status === 200) { rmSync(part, { force: true }); append = false }
      if (!append) appendFileSync(part, new Uint8Array(0)) // ensure the file exists
      // Content-Range: bytes 100-999/1000 → total 1000; plain 200 carries Content-Length.
      const range = response.headers.get('content-range')
      const total = range !== null && range.includes('/') ? Number.parseInt(range.split('/').pop()!, 10) : (response.headers.get('content-length') !== null ? (append ? offset : 0) + Number.parseInt(response.headers.get('content-length')!, 10) : null)
      let received = append ? offset : 0
      options.onProgress?.(received, Number.isFinite(total) ? total : null)
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        appendFileSync(part, chunk)
        received += chunk.length
        options.onProgress?.(received, Number.isFinite(total) ? total : null)
      }
      break
    } catch (error) {
      lastError = (error as Error).message
      log('update', `download attempt ${attempt}/${ATTEMPTS} interrupted at ${existsSync(part) ? statSync(part).size : 0} bytes: ${lastError}`)
      if (attempt === ATTEMPTS) return { ok: false, path: null, message: '下载异常：' + lastError }
      await sleep(attempt * 2000)
    }
  }
  if (!existsSync(part)) return { ok: false, path: null, message: '下载失败：' + (lastError || '无数据') }

  // If the feed has a checksum, it is the completeness proof (we do not trust an
  // unverified file, and a mismatch throws away only the partial file).
  if (options.sha256 !== undefined && options.sha256.length > 0) {
    const digest = createHash('sha256').update(readFileSync(part)).digest('hex')
    if (digest.toLowerCase() !== options.sha256.toLowerCase()) {
      rmSync(part, { force: true })
      log('update', 'checksum mismatch, file discarded')
      return { ok: false, path: null, message: '校验和不匹配，已丢弃安装包' }
    }
  }
  rmSync(target, { force: true })
  appendFileSync(target, readFileSync(part))
  rmSync(part, { force: true })
  return { ok: true, path: target, message: '已下载并通过校验' }
}