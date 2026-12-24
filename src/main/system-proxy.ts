import { execFileSync } from 'node:child_process'
import { log } from './logger'

/**
 * System proxy discovery, the same surface the reference shell covers:
 *  - raw OS configuration (Windows Internet Settings / macOS SystemConfiguration)
 *  - PAC auto-config URL + bypass list (NO_PROXY)
 *  - the effective answer Chromium gives via session.resolveProxy (PAC/WPAD included)
 */
export interface SystemProxyProbe {
  configuration: 'configured' | 'none' | 'unknown'
  http?: string
  https?: string
  socks?: string
  noProxy?: string
  pacUrl?: string
}

function toUrl(value: string, defaultPort: string): string {
  return /^[a-z0-9+.-]+:\/\//iu.test(value) ? value : `http://${value.includes(':') ? value : value + ':' + defaultPort}`
}

export function parseScutil(out: string): SystemProxyProbe {
  if (!/^<dictionary> \{$/mu.test(out)) return { configuration: 'unknown' }
  const map = new Map<string, string>()
  for (const m of out.matchAll(/^ {2}([A-Za-z]+) : (.*)$/gmu)) map.set(m[1]!, m[2]!.trim())
  const on = (k: string): boolean => map.has(k) && map.get(k) !== '0'
  const switches = ['HTTPEnable', 'HTTPSEnable', 'SOCKSEnable', 'ProxyAutoConfigEnable', 'ProxyAutoDiscoveryEnable']
  const anyOn = switches.some(on)
  const http = on('HTTPEnable') && map.get('HTTPProxy') ? toUrl(`${map.get('HTTPProxy')}:${map.get('HTTPPort') ?? '80'}`, '80') : undefined
  const https = on('HTTPSEnable') && map.get('HTTPSProxy') ? toUrl(`${map.get('HTTPSProxy')}:${map.get('HTTPSPort') ?? '443'}`, '443') : undefined
  const socks = on('SOCKSEnable') && map.get('SOCKSProxy') ? `socks5://${map.get('SOCKSProxy')}:${map.get('SOCKSPort') ?? '1080'}` : undefined
  const pacUrl = on('ProxyAutoConfigEnable') ? map.get('ProxyAutoConfigURLString') : undefined
  if (!anyOn && !pacUrl) return { configuration: 'none' }
  return { configuration: 'configured', ...(http ? { http } : {}), ...(https ? { https } : {}), ...(socks ? { socks } : {}), ...(pacUrl ? { pacUrl } : {}) }
}

export function parseRegQuery(out: string): SystemProxyProbe {
  const enable = /ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/u.exec(out)
  const pac = /AutoConfigURL\s+REG_SZ\s+([^\r\n]+)/u.exec(out)
  const pacUrl = pac !== null && pac[1]!.trim().length > 0 ? pac[1]!.trim() : undefined
  const enabled = enable !== null && Number.parseInt(enable[1]!, 16) !== 0
  if (!enabled && pacUrl === undefined) return { configuration: 'none' }
  let http: string | undefined; let https: string | undefined; let socks: string | undefined
  const server = /ProxyServer\s+REG_SZ\s+([^\r\n]+)/u.exec(out)
  if (enabled && server !== null) {
    const raw = server[1]!.trim()
    if (raw.includes('=')) {
      for (const pair of raw.split(';')) {
        const [scheme, value] = pair.split('=') as [string, string]
        if (!value) continue
        if (scheme === 'http') http = toUrl(value, '80')
        else if (scheme === 'https') https = toUrl(value, '443')
        else if (scheme === 'socks') socks = toUrl(value, '1080').replace(/^http:/u, 'socks5:')
      }
    } else http = toUrl(raw, '80')
  }
  const override = /ProxyOverride\s+REG_SZ\s+([^\r\n]+)/u.exec(out)
  const noProxy = override !== null ? override[1]!.split(';').map((s) => s.trim()).filter((s) => s.length > 0 && s !== '<local>').join(',') : undefined
  return { configuration: 'configured', ...(http ? { http } : {}), ...(https ? { https } : {}), ...(socks ? { socks } : {}), ...(pacUrl ? { pacUrl } : {}), ...(noProxy ? { noProxy } : {}) }
}

function gs(args: string[]): string {
  return execFileSync('gsettings', ['get', ...args], { encoding: 'utf8', timeout: 1500 }).trim()
}

function unquote(value: string): string {
  return value.replace(/^['"]|['"]$/gu, '').trim()
}

/** Linux desktop proxy (GNOME gsettings): mode manual/auto + http/https/socks + ignore-hosts. */
export function probeGsettings(): SystemProxyProbe {
  try {
    const mode = unquote(gs(['org.gnome.system.proxy', 'mode']))
    if (mode === 'none') return { configuration: 'none' }
    const host = (schema: string): string => unquote(gs([schema, 'host']))
    const port = (schema: string): string => unquote(gs([schema, 'port']))
    const httpHost = host('org.gnome.system.proxy.http')
    const httpsHost = host('org.gnome.system.proxy.https')
    const socksHost = host('org.gnome.system.proxy.socks')
    const ignore = gs(['org.gnome.system.proxy', 'ignore-hosts'])
    const noProxy = (ignore.match(/'[^']*'/gu) ?? []).map((s) => unquote(s)).join(',') || undefined
    if (mode !== 'manual') return { configuration: 'configured', ...(noProxy ? { noProxy } : {}) }
    const http = httpHost ? `http://${httpHost}:${port('org.gnome.system.proxy.http') || '8080'}` : undefined
    const https = httpsHost ? `http://${httpsHost}:${port('org.gnome.system.proxy.https') || '8080'}` : undefined
    const socks = socksHost ? `socks5://${socksHost}:${port('org.gnome.system.proxy.socks') || '1080'}` : undefined
    if (!http && !https && !socks) return { configuration: 'unknown' }
    return { configuration: 'configured', ...(http ? { http } : {}), ...(https ? { https } : {}), ...(socks ? { socks } : {}), ...(noProxy ? { noProxy } : {}) }
  } catch {
    return { configuration: 'unknown' }
  }
}

/** Reads the OS proxy configuration (Windows registry / macOS scutil / Linux gsettings); never throws. */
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
    if (platform === 'linux') return probeGsettings()
  } catch (error) {
    log('proxy', 'probe failed: ' + String((error as Error).message))
  }
  return { configuration: 'unknown' }
}

/** Environment from the raw OS probe (used when Chromium has no proxy answer). */
export function proxyEnv(probe: SystemProxyProbe): Record<string, string> {
  const env: Record<string, string> = {}
  if (probe.configuration === 'configured') {
    if (probe.http) env['HTTP_PROXY'] = probe.http
    if (probe.https ?? probe.http) env['HTTPS_PROXY'] = (probe.https ?? probe.http)!
    if (probe.socks) env['ALL_PROXY'] = probe.socks
    if (probe.noProxy) { env['NO_PROXY'] = probe.noProxy; env['no_proxy'] = probe.noProxy }
    env['NODE_USE_ENV_PROXY'] = '1'
  }
  return env
}

/** Parse Chromium's session.resolveProxy answer, e.g. "PROXY 127.0.0.1:7897; DIRECT". */
export function envFromResolution(resolution: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const part of resolution.split(';')) {
    const [kind, host] = part.trim().split(/\s+/u) as [string, string | undefined]
    if (!kind || !host) continue
    const k = kind.toUpperCase()
    if (k === 'PROXY') { env['HTTP_PROXY'] = `http://${host}`; env['HTTPS_PROXY'] = env['HTTPS_PROXY'] ?? `http://${host}` }
    else if (k === 'HTTPS') { env['HTTPS_PROXY'] = `https://${host}` }
    else if (k === 'SOCKS' || k === 'SOCKS5' || k === 'SOCKS4') { env['ALL_PROXY'] = `${k.toLowerCase()}://${host}` }
  }
  if (env['HTTP_PROXY'] !== undefined || env['HTTPS_PROXY'] !== undefined || env['ALL_PROXY'] !== undefined) env['NODE_USE_ENV_PROXY'] = '1'
  return env
}

/** Merge resolution env over probe env (resolution wins; noProxy always kept). */
export function mergeProxyEnv(probe: SystemProxyProbe, resolution: string): Record<string, string> {
  const fromProbe = proxyEnv(probe)
  const fromResolution = envFromResolution(resolution)
  const merged: Record<string, string> = { ...fromProbe, ...fromResolution }
  if (fromProbe['NO_PROXY'] && !merged['NO_PROXY']) { merged['NO_PROXY'] = fromProbe['NO_PROXY']!; merged['no_proxy'] = fromProbe['NO_PROXY']! }
  return merged
}