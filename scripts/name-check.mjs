import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const candidates = process.argv.slice(2)
const appId = process.env['GH_APP_ID'] ?? '6213496'
const keyPath = process.env['GH_APP_KEY'] ?? ''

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
const H = { Authorization: 'Bearer ' + jwt(), Accept: 'application/vnd.github+json', 'User-Agent': 'name-check' }
const installs = await (await fetch('https://api.github.com/app/installations', { headers: H })).json()
const minted = await (await fetch('https://api.github.com/app/installations/' + installs[0].id + '/access_tokens', { method: 'POST', headers: H })).json()
const TH = { Authorization: 'Bearer ' + minted.token, Accept: 'application/vnd.github+json', 'User-Agent': 'name-check' }

for (const name of candidates) {
  const npm = await fetch('https://registry.npmjs.org/' + name)
  const gh = await fetch('https://api.github.com/repos/idealistz/' + name, { headers: TH })
  console.log([name, 'npm=' + npm.status, 'ghRepo=' + gh.status].join('\t'))
}