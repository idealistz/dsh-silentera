import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const appId = process.argv[2]
const keyPath = process.argv[3]
const candidates = process.argv.slice(4)

const b64url = (v) => Buffer.from(v).toString('base64url')
function jwt() {
  const now = Math.floor(Date.now() / 1000)
  const h = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const p = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }))
  const body = h + '.' + p
  const s = createSign('RSA-SHA256')
  s.update(body)
  return body + '.' + s.sign(readFileSync(keyPath, 'utf8'), 'base64url')
}
const H = { Authorization: 'Bearer ' + jwt(), Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-silentera', 'X-GitHub-Api-Version': '2022-11-28' }

const app = await (await fetch('https://api.github.com/app', { headers: H })).json()
console.log('permissions:', JSON.stringify(app.permissions))

const installs = await (await fetch('https://api.github.com/app/installations', { headers: H })).json()
const installationId = installs[0].id
const tokenResponse = await fetch('https://api.github.com/app/installations/' + installationId + '/access_tokens', { method: 'POST', headers: H })
const token = (await tokenResponse.json()).token
const TH = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-silentera', 'X-GitHub-Api-Version': '2022-11-28' }

for (const full of candidates) {
  const response = await fetch('https://api.github.com/repos/' + full, { headers: TH })
  console.log('repo ' + full + ' -> ' + response.status)
}
console.log('installation_id=' + installationId)