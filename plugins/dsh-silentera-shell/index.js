/**
 * DSH SilentEra 桌面壳能力插件（宿主半边）。
 *
 * 设计原则：壳不绘制任何界面，也不重写内核的组合。它只在官方 WebServer 上注册
 * 具名路由（`ctx.webServer.register` + Fetch `resource`），官方设置界面消费这些路由。
 * 所有读取均以 DSH_HOME（壳传入的数据根）为准，只读、无副作用。
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { join } from 'node:path'

export const name = 'silentera-shell'

export const inject = ['webServer', 'tools']

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }

function json(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), { status, headers: JSON_HEADERS })
}

function dataRoot() {
  return process.env['DSH_HOME'] ?? ''
}

function listProfiles() {
  const dir = join(dataRoot(), 'profiles')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      initialized: existsSync(join(dir, entry.name, 'package.json')),
    }))
}

function listBackups() {
  const dir = join(dataRoot(), 'backups')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, at: statSync(join(dir, entry.name)).mtime.toISOString() }))
    .sort((a, b) => (a.name < b.name ? 1 : -1))
}

function readOptional(file) {
  const path = join(dataRoot(), file)
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

export function apply(ctx) {
  const register = (path, body) => ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path,
    auth: 'anonymous',
    resource: async () => {
      try {
        return json(body())
      } catch (error) {
        return json({ ok: false, error: String(error?.message ?? error) }, 500)
      }
    },
  }))

  register('/api/silentera/status', () => ({
    ok: true,
    product: 'DSH SilentEra',
    pid: process.pid,
    dataRoot: dataRoot(),
    uptimeSeconds: Math.round(process.uptime()),
    at: new Date().toISOString(),
  }))

  register('/api/silentera/profiles', () => ({ ok: true, profiles: listProfiles() }))

  register('/api/silentera/backups', () => ({ ok: true, backups: listBackups() }))

  register('/api/silentera/layers', () => ({
    ok: true,
    userLayer: readOptional('deck.patch.yml'),
    capabilityLayer: readOptional('deck.capabilities.yml'),
  }))

  // 内核能力：把壳的只读状态注册成一个模型可调用的工具。
  // 工具定义在个别内核版本上需要额外的输出描述，注册失败不能连带路由失效。
  try {
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'silentera_status',
    host: 'independent',
    description: '报告 DSH SilentEra 壳状态：数据根、Profile 列表、快照数量。只读。',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          product: { type: 'string', required: true },
          dataRoot: { type: 'string', required: true },
          backups: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: 'DSH SilentEra：数据根 ' + value.dataRoot + '，快照 ' + value.backups + ' 份。',
      }],
    },
    execute: () => ({
      product: 'DSH SilentEra',
      dataRoot: dataRoot(),
      profiles: listProfiles(),
      backups: listBackups().length,
    }),
  })))
  } catch (error) {
    console.warn('[silentera-shell] tool registration skipped:', error?.message ?? error)
  }
}