import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import selfsigned from 'selfsigned'

/** Non-internal IPv4 addresses: the ones a phone on the same Wi-Fi can reach. */
export function localAddresses(): string[] {
  const result: string[] = []
  for (const addresses of Object.values(networkInterfaces())) {
    if (addresses === undefined) continue
    for (const address of addresses) {
      if (address.internal || address.family !== 'IPv4') continue
      result.push(address.address)
    }
  }
  return result
}

/**
 * Self-signed certificate for LAN access. Unlike the shipped desktop, which
 * rewrites trust material on every boot, this is created ONCE and kept: a
 * certificate that changes each launch trains users to click through warnings.
 * Every current LAN address is baked in as a SAN so phones do not see a mismatch.
 */
export async function ensureCertificate(dataRoot: string): Promise<{ certPath: string; keyPath: string }> {
  const dir = join(dataRoot, 'certs')
  mkdirSync(dir, { recursive: true })
  const certPath = join(dir, 'lan-cert.pem')
  const keyPath = join(dir, 'lan-key.pem')
  if (existsSync(certPath) && existsSync(keyPath)) return { certPath, keyPath }

  const altNames = localAddresses().map((address) => ({ type: 7, ip: address }))
  const generated = await Promise.resolve(selfsigned.generate(
    [{ name: 'commonName', value: 'DSH SilentEra (LAN)' }],
    { keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames }] },
  ))
  writeFileSync(certPath, generated.cert, 'utf8')
  writeFileSync(keyPath, generated.private, 'utf8')
  return { certPath, keyPath }
}

/**
 * Flags for the official web app. `--host` binds one concrete address (the kernel
 * rejects wildcards), and every advertised authority must be trusted explicitly -
 * that is the kernel's own rule, not ours to bend.
 */
export function lanArgs(options: { address: string; port: number; tls: { certPath: string; keyPath: string } | null }): string[] {
  const args = ['--host', options.address, '--port', String(options.port), '--trusted-host', options.address]
  if (options.tls !== null) args.push('--tls-cert', options.tls.certPath, '--tls-key', options.tls.keyPath)
  return args
}