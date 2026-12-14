import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
const appId = process.env['GH_APP_ID']
const keyPath = process.env['GH_APP_KEY']
const b64url = (v) => Buffer.from(v).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const h = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
const p = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }))
const body = h + '.' + p
const s = createSign('RSA-SHA256'); s.update(body)
const jwt = body + '.' + s.sign(readFileSync(keyPath, 'utf8'), 'base64url')
const H = { Authorization: 'Bearer ' + jwt, Accept: 'application/vnd.github+json', 'User-Agent': 'deepseek-deck' }
const installs = await (await fetch('https://api.github.com/app/installations', { headers: H })).json()
const t = await (await fetch('https://api.github.com/app/installations/' + installs[0].id + '/access_tokens', { method: 'POST', headers: H })).json()
const rl = await fetch('https://api.github.com/rate_limit', { headers: { ...H, Authorization: 'Bearer ' + t.token } })
const j = await rl.json()
console.log('status', rl.status)
console.log('core', JSON.stringify(j.resources?.core))
console.log('graphql', JSON.stringify(j.resources?.graphql))