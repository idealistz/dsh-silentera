/** Create a repository through the GitHub App installation (needs Administration: write). */
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const appId = process.env['GH_APP_ID'] ?? ''
const keyPath = process.env['GH_APP_KEY'] ?? ''
const name = process.argv[2]
const isPrivate = (process.argv[3] ?? 'true') === 'true'
if (appId === '' || keyPath === '' || name === undefined) {
  console.error('usage: GH_APP_ID=.. GH_APP_KEY=.. node scripts/gh-create-repo.mjs <name> [private]')
  process.exit(2)
}

const b64url = (v) => Buffer.from(v).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }))
const body = header + '.' + payload
const signer = createSign('RSA-SHA256')
signer.update(body)
const jwt = body + '.' + signer.sign(readFileSync(keyPath, 'utf8'), 'base64url')

const H = { Authorization: 'Bearer ' + jwt, Accept: 'application/vnd.github+json', 'User-Agent': 'deepseek-deck' }
const installs = await (await fetch('https://api.github.com/app/installations', { headers: H })).json()
const minted = await (await fetch('https://api.github.com/app/installations/' + installs[0].id + '/access_tokens', { method: 'POST', headers: H })).json()
const TH = { ...H, Authorization: 'Bearer ' + minted.token, 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' }

const response = await fetch('https://api.github.com/user/repos', {
  method: 'POST',
  headers: TH,
  body: JSON.stringify({ name, private: isPrivate, auto_init: false, description: 'Independent desktop shell for the DeepSeek Harness plugin core' }),
})
const json = await response.json()
console.log('create ->', response.status, response.status === 201 ? json.full_name + ' private=' + json.private : JSON.stringify(json).slice(0, 220))