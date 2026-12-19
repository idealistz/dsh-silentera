import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { log } from './logger'

/**
 * The download half of the updater, ported from update-download.ts with two
 * deliberate changes: a sha256 from the feed is REQUIRED when present, and the
 * shell never launches the installer silently - it opens it so the OS shows its
 * own trust prompt. Silent install of an unsigned package is how supply chains die.
 */
export interface DownloadResult {
  ok: boolean
  path: string | null
  message: string
}

export async function downloadUpdate(options: { dataRoot: string; url: string; sha256?: string }): Promise<DownloadResult> {
  const dir = join(options.dataRoot, 'updates')
  mkdirSync(dir, { recursive: true })
  const name = options.url.split('/').pop() ?? 'installer.bin'
  const target = join(dir, name.replace(/[^A-Za-z0-9._-]/gu, '_'))
  if (existsSync(target)) rmSync(target, { force: true })

  try {
    // A packaged installer is hundreds of MB; 60 s aborted the stream mid-body on slow links.
    const response = await fetch(options.url, { signal: AbortSignal.timeout(30 * 60 * 1000) })
    if (!response.ok || response.body === null) return { ok: false, path: null, message: '下载失败 HTTP ' + response.status }
    const stream = createWriteStream(target)
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      stream.write(chunk)
    }
    await new Promise<void>((resolvePromise) => { stream.end(() => { resolvePromise() }) })
  } catch (error) {
    return { ok: false, path: null, message: '下载异常：' + (error as Error).message }
  }

  if (options.sha256 !== undefined && options.sha256.length > 0) {
    const digest = createHash('sha256').update(readFileSync(target)).digest('hex')
    if (digest.toLowerCase() !== options.sha256.toLowerCase()) {
      rmSync(target, { force: true })
      log('update', 'checksum mismatch, file discarded')
      return { ok: false, path: null, message: '校验和不匹配，已丢弃安装包' }
    }
  }
  return { ok: true, path: target, message: '已下载并通过校验' }
}