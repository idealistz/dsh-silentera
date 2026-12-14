/** Mint a short-lived GitHub App installation token. Prints ONLY the token value. */
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const appId = process.env['GH_APP_ID'] ?? ''
const keyPath = process.env['GH_APP_KEY'] ?? join(homedir(), '.dsh-secrets', 'gh-app.pem')

const b64url = (v) => Buffer.from(v).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }))
const body = header + '.' + payload
const signer = createSign('RSA-SHA256')
signer.update(body)
const jwt = body + '.' + signer.sign(readFileSync(keyPath, 'utf8'), 'base64url')

const headers = { Authorization: 'Bearer ' + jwt, Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-silentera' }
const installations = await (await fetch('https://api.github.com/app/installations', { headers })).json()
if (!Array.isArray(installations) || installations.length === 0) {
  console.error('no installation for this app')
  process.exit(3)
}
const response = await fetch('https://api.github.com/app/installations/' + installations[0].id + '/access_tokens', { method: 'POST', headers })
const json = await response.json()
if (response.status !== 201) {
  console.error('token mint failed: ' + response.status)
  process.exit(1)
}
process.stdout.write(json.token)