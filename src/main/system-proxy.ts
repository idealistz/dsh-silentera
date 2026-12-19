import { execFileSync } from 'node:child_process'
import { log } from './logger'

export interface SystemProxyProbe {
  configuration: 'configured' | 'none' | 'unknown'
  http?: string
  https?: string
}

function parseScutil(out: string): SystemProxyProbe {
  if (!/^<dictionary> \{$/mu.test(out)) return { configuration: 'unknown' }
  const map = new Map<string, string>()
  for (const m of out.matchAll(/^ {2}([A-Za-z]+) : (.*)$/gmu)) map.set(m[1]!, m[2]!.trim())
  const enabled = ['HTTPEnable', 'HTTPSEnable', 'SOCKSEnable', 'ProxyAutoConfigEnable', 'ProxyAutoDiscoveryEnable']
    .some((k) => map.has(k) && map.get(k) !== '0')
  if (!enabled) return { configuration: 'none' }
  const http = map.get('HTTPEnable') === '1' && map.get('HTTPProxy') ? `http://${map.get('HTTPProxy')}:${map.get('HTTPPort') ?? '80'}` : undefined
  const https = map.get('HTTPSEnable') === '1' && map.get('HTTPSProxy') ? `http://${map.get('HTTPSProxy')}:${map.get('HTTPSPort') ?? '443'}` : undefined
  return { configuration: 'configured', ...(http ? { http } : {}), ...(https ? { https } : {}) }
}

function parseRegQuery(out: string): SystemProxyProbe {
  const enable = /ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/u.exec(out)
  if (enable === null) return { configuration: 'unknown' }
  if (Number.parseInt(enable[1]!, 16) === 0) return { configuration: 'none' }
  const server = /ProxyServer\s+REG_SZ\s+([^\r\n]+)/u.exec(out)
  if (server === null) return { configuration: 'configured' }
  const raw = server[1]!.trim()
  const parts = raw.includes('=') ? raw.split(';').map((p) => p.split('=') as [string, string]) : [['http', raw] as [string, string]]
  let http: string | undefined; let https: string | undefined
  for (const [scheme, value] of parts) {
    const v = value.trim(); if (!v) continue
    const url = /^https?:\/\//u.test(v) ? v : `http://${v}`
    if (scheme === 'http') http = url
    else if (scheme === 'https') https = url
  }
  return { configuration: 'configured', ...(http ? { http } : {}), ...(https ? { https } : {}) }
}

/** Reads whether the OS configures a proxy (Windows registry / macOS scutil), never throws. */
export function probeSystemProxy(platform: NodeJS.Platform = process.platform): SystemProxyProbe {
  try {
    if (platform === 'darwin') {
      const out = execFileSync('/usr/sbin/scutil', ['--proxy'], { encoding: 'utf8', timeout: 1500 })
      return parseScutil(out)
    }
    if (platform === 'win32') {
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], { encoding: 'utf8', timeout: 1500, windowsHide: true })
      return parseRegQuery(out)
    }
  } catch (error) {
    log('proxy', 'probe failed: ' + String((error as Error).message))
  }
  return { configuration: 'unknown' }
}

/** Proxy env for the host, so its HTTP clients follow the OS proxy like Chromium does. */
export function proxyEnv(probe: SystemProxyProbe): Record<string, string> {
  const env: Record<string, string> = {}
  if (probe.configuration === 'configured') {
    if (probe.http) env['HTTP_PROXY'] = probe.http
    if (probe.https ?? probe.http) env['HTTPS_PROXY'] = (probe.https ?? probe.http)!
    // Node 24 fetch only honours env proxies when explicitly enabled.
    env['NODE_USE_ENV_PROXY'] = '1'
  }
  return env
}