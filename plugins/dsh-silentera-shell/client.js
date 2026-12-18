window.__ModuleLoader__.load({
  id: 'dsh-silentera-shell',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const react = require('react')
    const h = react.createElement

    const S = {
      row: { display: 'flex', gap: 8, alignItems: 'center', margin: '6px 0', flexWrap: 'wrap' },
      input: { flex: 1, minWidth: 160, height: 28, padding: '0 8px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-label-primary)', fontSize: 12 },
      button: { height: 28, padding: '0 10px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', fontSize: 12 },
      list: { margin: '4px 0', padding: 0, listStyle: 'none', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
      item: { display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0' },
      hint: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', margin: '4px 0 14px' },
      h: { fontSize: 13, margin: '16px 0 4px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      pre: { margin: '6px 0', padding: 8, borderRadius: 6, background: 'var(--dsw-alias-bg-layer-2)', fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 140, overflow: 'auto' },
    }

    async function api(path, init) {
      const response = await fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) }, ...init })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || body.ok === false) throw new Error(body.error || ('HTTP ' + response.status))
      return body
    }

    const bridge = typeof window !== 'undefined' && window.deck ? window.deck : null

    function SilentEraPanel() {
      const [status, setStatus] = react.useState(null)
      const [profiles, setProfiles] = react.useState([])
      const [current, setCurrent] = react.useState('')
      const [backups, setBackups] = react.useState([])
      const [message, setMessage] = react.useState('')
      const [profileName, setProfileName] = react.useState('')
      const [spec, setSpec] = react.useState('')
      const [command, setCommand] = react.useState('')
      const [commandOut, setCommandOut] = react.useState('')
      const [lan, setLan] = react.useState(null)
      const [sys, setSys] = react.useState(null)
      const [update, setUpdate] = react.useState(null)
      const [downloaded, setDownloaded] = react.useState(null)
      const [pty, setPty] = react.useState('')
      const [ptyInput, setPtyInput] = react.useState('')

      const refresh = react.useCallback(async () => {
        try {
          const [s, p, b] = await Promise.all([api('/api/silentera/status'), api('/api/silentera/profiles'), api('/api/silentera/backups')])
          setStatus(s); setProfiles(p.profiles); setCurrent(p.current); setBackups(b.backups)
        } catch (error) { setMessage('读取失败：' + error.message) }
      }, [])

      react.useEffect(() => { refresh() }, [refresh])

      react.useEffect(() => {
        if (!bridge) return
        let alive = true
        bridge.lanStatus?.().then((v) => { if (alive) setLan(v) }).catch(() => {})
        bridge.systemPrefs?.().then((v) => { if (alive) setSys(v) }).catch(() => {})
        const off = bridge.onPtyEvent?.((ev) => { if (ev.type === 'data') setPty((t) => (t + (ev.data || '')).slice(-4000)) })
        return () => { alive = false; if (typeof off === 'function') off() }
      }, [])

      const run = async (fn) => { try { setMessage('…'); await fn(); await refresh() } catch (error) { setMessage(error.message) } }

      return h('div', { style: { fontSize: 13 } },
        h('div', { style: S.hint }, status ? (status.product + ' · 数据根 ' + status.dataRoot + ' · Profile ' + status.profile + ' · 运行 ' + status.uptimeSeconds + 's') : '读取中…'),

        h('div', { style: S.h }, 'Profile'),
        h('ul', { style: S.list }, profiles.map((p) => h('li', { key: p.name, style: S.item },
          h('span', null, p.name + (p.name === current ? '（当前）' : '') + (p.initialized ? '' : ' · 未初始化')),
          p.name === current ? null : h('button', { style: S.button, onClick: () => run(async () => {
            if (bridge?.selectProfile) { await bridge.selectProfile(p.name) } else { setMessage('切换 Profile 需要桌面壳') }
            await refresh()
          }) }, '切换'),
          p.name === current ? null : h('button', { style: S.button, onClick: () => run(() => api('/api/silentera/profiles/delete', { method: 'POST', body: JSON.stringify({ name: p.name }) })) }, '删除'),
        ))),
        h('div', { style: S.row },
          h('input', { style: S.input, placeholder: '新 profile 名（小写字母/数字/-_）', value: profileName, onChange: (e) => setProfileName(e.target.value) }),
          h('button', { style: S.button, onClick: () => run(async () => { await api('/api/silentera/profiles/create', { method: 'POST', body: JSON.stringify({ name: profileName.trim() }) }); setProfileName('') }) }, '新建'),
        ),

        bridge ? h('div', null,
          h('div', { style: S.h }, '桌面壳设置（Electron）'),
          h('div', { style: S.row },
            h('button', { style: S.button, onClick: async () => { const next = !(lan && lan.enabled); const v = await bridge.setLan(next); setLan(v) } }, '局域网访问：' + (lan ? (lan.enabled ? '开启' : '关闭') : '读取中')),
            h('button', { style: S.button, onClick: async () => { const v = await bridge.setAutostart(!(sys && sys.autostart)); setSys(v) } }, '开机自启：' + (sys ? (sys.autostart ? '已开启' : '已关闭') : '读取中')),
            h('button', { style: S.button, onClick: async () => { await bridge.openDataDir() } }, '打开数据目录'),
            bridge.chooseDataDir ? h('button', { style: S.button, onClick: async () => { try { const p = await bridge.chooseDataDir(); if (p) setMessage('已切换数据目录并重启：' + p) } catch (e) { setMessage(e.message) } } }, '选择数据目录（重启）') : null,
          ),
          lan && lan.enabled && lan.urls.length > 0 ? h('pre', { style: S.pre }, '手机/另一台电脑打开：\n' + lan.urls.join('\n')) : null,
        ) : null,

        h('div', { style: S.h }, '快照'),
        h('div', { style: S.row }, h('button', { style: S.button, onClick: () => run(() => api('/api/silentera/backup', { method: 'POST', body: '{}' })) }, '创建快照')),
        h('ul', { style: S.list }, backups.slice(0, 6).map((b) => h('li', { key: b.name, style: S.item },
          h('span', null, b.name),
          h('button', { style: S.button, onClick: () => run(() => api('/api/silentera/backup/restore', { method: 'POST', body: JSON.stringify({ path: b.path }) })) }, '恢复'),
        ))),

        h('div', { style: S.h }, '安装插件（事务化，重启后生效）'),
        h('div', { style: S.row },
          h('input', { style: S.input, placeholder: '包名@版本', value: spec, onChange: (e) => setSpec(e.target.value) }),
          h('button', { style: S.button, onClick: () => run(async () => { const r = await api('/api/silentera/install', { method: 'POST', body: JSON.stringify({ spec: spec.trim() }) }); setMessage(r.ok ? '安装成功：' + r.spec : '安装失败，已回滚') }) }, '安装'),
        ),

        h('div', { style: S.h }, '更新检查'),
        h('div', { style: S.row },
          h('button', { style: S.button, onClick: async () => { try { if (bridge?.checkUpdate) { const v = await bridge.checkUpdate(); setUpdate(v); setMessage(v.message) } else { const v = await api('/api/silentera/update'); setMessage(v.message) } } catch (error) { setMessage(error.message) } } }, '检查更新'),
          update && update.hasUpdate && bridge?.downloadUpdate ? h('button', { style: S.button, onClick: async () => { const r = await bridge.downloadUpdate(update.url, update.sha256); setMessage(r.message); if (r.ok && r.path) setDownloaded(r.path) } }, '下载更新') : null,
          downloaded && bridge?.installUpdate ? h('button', { style: S.button, onClick: async () => { const r = await bridge.installUpdate(downloaded); setMessage(r.message) } }, '安装并重启') : null,
        ),

        h('div', { style: S.h }, '终端（PTY，交互）'),
        bridge ? h('div', null,
          h('div', { style: S.row },
            h('button', { style: S.button, onClick: async () => { await bridge.ptyStart(); setMessage('PTY 已启动') } }, '启动终端'),
            h('button', { style: S.button, onClick: async () => { await bridge.ptyStop(); setMessage('PTY 已停止') } }, '停止'),
            h('button', { style: S.button, onClick: () => setPty('') }, '清屏'),
          ),
          h('pre', { style: S.pre }, pty || '（PTY 输出）'),
          h('div', { style: S.row },
            h('input', { style: S.input, placeholder: '输入命令后回车', value: ptyInput, onChange: (e) => setPtyInput(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') { bridge.ptyWrite(ptyInput + '\r'); setPtyInput('') } } }),
            h('button', { style: S.button, onClick: () => { bridge.ptyWrite(ptyInput + '\r'); setPtyInput('') } }, '发送'),
          ),
        ) : h('div', { style: S.hint }, '仅在 Electron 桌面壳中可用'),

        h('div', { style: S.h }, '命令（一次性）'),
        h('div', { style: S.row },
          h('input', { style: S.input, placeholder: '例如 echo hi', value: command, onChange: (e) => setCommand(e.target.value) }),
          h('button', { style: S.button, onClick: async () => { try { const r = await api('/api/silentera/exec', { method: 'POST', body: JSON.stringify({ command }) }); setCommandOut((r.out || '') + (r.err ? '\n[stderr] ' + r.err : '') + '\n[exit ' + r.code + ']') } catch (error) { setCommandOut('失败：' + error.message) } } }, '运行'),
        ),
        h('pre', { style: S.pre }, commandOut || '（输出会显示在这里）'),
        h('div', { style: S.hint }, message),
      )
    }

    exports.name = 'silentera-shell'
    exports.inject = ['slots']
    exports.apply = (ctx) => {
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'silentera-shell', order: 90,
          label: () => 'SilentEra', locale: 'settings.silenteraShell',
        }, SilentEraPanel))
      } catch (error) {
        console.warn('[silentera-shell] settings.section 注册失败：', error?.message ?? error)
      }
    }

    return module.exports
  },
})