/**
 * Push without persisting a credential: mint a 1-hour installation token, hand it
 * to git through the environment (never argv, never .git/config), run the push.
 * stdio is inherited because piped child stdio is refused in restricted environments.
 */
import { spawn, execFileSync } from 'node:child_process'

const remote = process.env['GH_REMOTE'] ?? 'origin'
const refspec = process.env['GH_REFSPEC'] ?? 'main:main'
const extra = process.argv.slice(2)

const token = execFileSync(process.execPath, ['scripts/gh-token.mjs'], { encoding: 'utf8' }).trim()
if (token.length === 0) { console.error('no token'); process.exit(1) }

const basic = Buffer.from('x-access-token:' + token).toString('base64')
const env = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'credential.helper',
  GIT_CONFIG_VALUE_0: '',
  GIT_CONFIG_KEY_1: 'http.extraheader',
  GIT_CONFIG_VALUE_1: 'Authorization: Basic ' + basic,
}

console.log('pushing ' + refspec + ' to ' + remote + ' (token in env only)')
const child = spawn('git', ['push', remote, refspec, ...extra], { env, stdio: 'inherit' })
child.on('exit', (code) => {
  console.log('git push exit=' + String(code))
  process.exit(code ?? 1)
})