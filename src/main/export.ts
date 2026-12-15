import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CapabilitySnapshot } from '../shared/ipc'

/**
 * Audit export: the one artifact that answers "what can the model touch on this
 * machine" without asking anyone to read YAML. JSON for tools, Markdown for people.
 */
export function exportCapabilities(dataRoot: string, snapshot: CapabilitySnapshot): { json: string; markdown: string } {
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const dir = join(dataRoot, 'exports')
  mkdirSync(dir, { recursive: true })

  const jsonPath = join(dir, stamp + '-capabilities.json')
  writeFileSync(jsonPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8')

  const lines: string[] = [
    '# DSH SilentEra 能力清单',
    '',
    '- 生成时间：' + new Date().toISOString(),
    '- 条目总数：' + snapshot.entries.length,
    '- 关闭条目：' + snapshot.entries.filter((entry) => entry.disabled).length,
    '- 合成耗时：' + snapshot.dumpMs + ' ms',
    '- 官方 preset：' + (snapshot.presets.join(', ') || '无'),
    '',
    '## 插件（按来源）',
    '',
    '| 插件 | 版本 | 来源 | 条目 | 关闭 | 含前端 | 风险 |',
    '|---|---|---|---|---|---|---|',
  ]
  for (const plugin of snapshot.plugins) {
    const source = plugin.name.startsWith('@deepseek-ai/') ? '官方' : (plugin.source.includes('file:') ? '私有 vendor' : '第三方')
    lines.push('| ' + plugin.name + ' | ' + (plugin.version ?? '?') + ' | ' + source + ' | ' + plugin.entries + ' | ' + plugin.disabled + ' | ' + (plugin.hasClient ? '是' : '否') + ' | ' + (plugin.risks.join('；') || '-') + ' |')
  }
  lines.push('', '## 条目', '', '| 条目 | 状态 | 托管 | preset |', '|---|---|---|---|')
  for (const entry of snapshot.entries) {
    lines.push('| ' + entry.id + ' | ' + (entry.disabled ? '关闭' : '启用') + ' | ' + (entry.managed ? '壳层' : (entry.hostPlane ? '官方' : 'preset')) + ' | ' + (entry.presets.join('/') || '-') + ' |')
  }
  lines.push('')
  const markdownPath = join(dir, stamp + '-capabilities.md')
  writeFileSync(markdownPath, lines.join('\n'), 'utf8')
  return { json: jsonPath, markdown: markdownPath }
}