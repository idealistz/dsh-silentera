import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const appId = process.argv[2]
const keyPath = process.argv[3]
if (appId === undefined || keyPath === undefined) {
  console.error('usage: gh-app-probe <appId> <private-key.pem>')
  process.exit(2)
}

const b64url = (value) => Buffer.from(value).toString('base64url')

function jwt() {
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }))
  const body = header + '.' + payload
  const signer = createSign('RSA-SHA256')
  signer.update(body)
  const signature = signer.sign(readFileSync(keyPath, 'utf8'), 'base64url')
  return body + '.' + signature
}

const H = { Authorization: 'Bearer ' + jwt(), Accept: 'application/vnd.github+json', 'User-Agent': 'deepseek-deck-probe', 'X-GitHub-Api-Version': '2022-11-28' }

async function api(path, init = {}) {
  const response = await fetch('https://api.github.com' + path, { ...init, headers: { ...H, ...(init.headers ?? {}) } })
  const text = await response.text()
  let body = null
  try { body = JSON.parse(text) } catch { body = text.slice(0, 200) }
  return { status: response.status, body }
}

const app = await api('/app')
console.log('1) /app ->', app.status, app.status === 200 ? (app.body.slug + ' | ' + app.body.name) : JSON.stringify(app.body))
if (app.status !== 200) process.exit(1)

const installs = await api('/app/installations')
console.log('2) /app/installations ->', installs.status, 'count=' + (Array.isArray(installs.body) ? installs.body.length : '?'))
if (!Array.isArray(installs.body) || installs.body.length === 0) {
  console.log('   NO INSTALLATION: install the app on your account/repo first.')
  process.exit(3)
}
for (const item of installs.body) {
  console.log('   installation', item.id, '| account=' + item.account.login, '| selection=' + item.repository_selection, '| type=' + item.target_type)
}

const installId = installs.body[0].id
const token = await api('/app/installations/' + installId + '/access_tokens', { method: 'POST' })
console.log('3) access_tokens ->', token.status, token.status === 201 ? 'expires ' + token.body.expires_at : JSON.stringify(token.body))
if (token.status !== 201) process.exit(1)

const repos = await api('/installation/repositories', { headers: { Authorization: 'Bearer ' + token.body.token } })
const list = Array.isArray(repos.body?.repositories) ? repos.body.repositories : []
console.log('4) installation/repositories ->', repos.status, 'count=' + list.length)
for (const repo of list) console.log('   ' + repo.full_name + ' | private=' + repo.private + ' | default=' + repo.default_branch)
if (list.length === 0) console.log('   (no repositories selected for this installation)')

console.log('OK')