/**
 * Update check, ported from update-*.ts but deliberately boring: the shell asks a
 * feed the deployment owns (SILENTERA_UPDATE_URL) and never trusts a channel it
 * cannot verify. No installer runs until release signing exists.
 */
export interface UpdateStatus {
  current: string
  latest: string | null
  hasUpdate: boolean
  url: string | null
  sha256: string | null
  message: string
}

const TIMEOUT_MS = 20000

function compare(a: string, b: string): number {
  const pa = a.split(/[.-]/u).map((part) => Number.parseInt(part, 10))
  const pb = b.split(/[.-]/u).map((part) => Number.parseInt(part, 10))
  for (let index = 0; index < Math.max(pa.length, pb.length); index += 1) {
    const left = pa[index] ?? 0
    const right = pb[index] ?? 0
    if (Number.isNaN(left) || Number.isNaN(right)) continue
    if (left !== right) return left > right ? 1 : -1
  }
  return 0
}

/** GitHub Releases 上的默认更新源；SILENTERA_UPDATE_URL 可覆盖。 */
const DEFAULT_UPDATE_FEED = 'https://github.com/idealistz/dsh-silentera/releases/latest/download/update.json'

export async function checkForUpdate(current: string): Promise<UpdateStatus> {
  const feed = (process.env['SILENTERA_UPDATE_URL']?.trim() || DEFAULT_UPDATE_FEED)
  let lastError = ''
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      // GitHub 在不稳定链路上会偶发重置；检查这一步多试两次，不把网络抖动当「已是最新」。
      const response = await fetch(feed, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' })
    if (response.status !== 200) {
      return { current, latest: null, hasUpdate: false, url: feed, sha256: null, message: '更新源返回 ' + response.status }
    }
    const body = (await response.json()) as { version?: unknown; url?: unknown; sha256?: unknown; notes?: unknown }
    const latest = typeof body.version === 'string' ? body.version : null
    if (latest === null) {
      return { current, latest: null, hasUpdate: false, url: feed, sha256: null, message: '更新源缺少 version 字段' }
    }
    const hasUpdate = compare(latest, current) > 0
    return {
      current,
      latest,
      hasUpdate,
      url: typeof body.url === 'string' ? body.url : null,
      sha256: typeof body.sha256 === 'string' ? body.sha256 : null,
      message: hasUpdate ? '发现新版本 ' + latest : '已是最新版本',
    }
    } catch (error) {
      lastError = (error as Error).message
      if (attempt < 3) await new Promise((done) => { setTimeout(done, attempt * 1500) })
    }
  }
  return { current, latest: null, hasUpdate: false, url: feed, sha256: null, message: '检查失败：' + lastError }
}