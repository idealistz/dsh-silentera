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
      const [loc, setLoc] = react.useState('zh')
      const T = (zh, en) => (loc === 'en' ? en : zh)
      react.useEffect(() => {
        const b = typeof window !== 'undefined' ? window.deck : null
        if (!b) return
        let alive = true
        b.locale?.().then((l) => { if (alive && l) setLoc(l) }).catch(() => {})
        const off = b.onLocale?.((l) => { if (l) setLoc(l) })
        return () => { alive = false; if (typeof off === 'function') off() }
      }, [])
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
        } catch (error) { setMessage(T("读取失败：","Read failed: ") + error.message) }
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
        h('div', { style: S.hint }, status ? (status.product + T(" · 数据根 "," · data root ") + status.dataRoot + ' · Profile ' + status.profile + T(" · 运行 "," · uptime ") + status.uptimeSeconds + 's') : T("读取中…","Loading…")),

        h('div', { style: S.h }, 'Profile'),
        h('ul', { style: S.list }, profiles.map((p) => h('li', { key: p.name, style: S.item },
          h('span', null, p.name + (p.name === current ? T("（当前）"," (current)") : '') + (p.initialized ? '' : T(" · 未初始化"," · uninitialized"))),
          p.name === current ? null : h('button', { style: S.button, onClick: () => run(async () => {
            if (bridge?.selectProfile) { await bridge.selectProfile(p.name) } else { setMessage(T("切换 Profile 需要桌面壳","Switching profiles needs the desktop shell")) }
            await refresh()
          }) }, T("切换","Switch")),
          p.name === current ? null : h('button', { style: S.button, onClick: () => run(() => api('/api/silentera/profiles/delete', { method: 'POST', body: JSON.stringify({ name: p.name }) })) }, T("删除","Delete")),
        ))),
        h('div', { style: S.row },
          h('input', { style: S.input, placeholder: T("新 profile 名（小写字母/数字/-_）","New profile name (lowercase/digits/-_)"), value: profileName, onChange: (e) => setProfileName(e.target.value) }),
          h('button', { style: S.button, onClick: () => run(async () => { await api('/api/silentera/profiles/create', { method: 'POST', body: JSON.stringify({ name: profileName.trim() }) }); setProfileName('') }) }, T("新建","Create")),
        ),

        bridge ? h('div', null,
          h('div', { style: S.h }, T("桌面壳设置（Electron）","Desktop shell settings (Electron)")),
          h('div', { style: S.row },
            h('button', { style: S.button, onClick: async () => { const next = !(lan && lan.enabled); const v = await bridge.setLan(next); setLan(v) } }, T("局域网访问：","LAN access: ") + (lan ? (lan.enabled ? T("开启","On") : T("关闭","Off")) : T("读取中","loading"))),
            h('button', { style: S.button, onClick: async () => { const v = await bridge.setAutostart(!(sys && sys.autostart)); setSys(v) } }, T("开机自启：","Autostart: ") + (sys ? (sys.autostart ? T("已开启","On") : T("已关闭","Off")) : T("读取中","loading"))),
            h('button', { style: S.button, onClick: async () => { await bridge.openDataDir() } }, T("打开数据目录","Open data directory")),
            bridge.chooseDataDir ? h('button', { style: S.button, onClick: async () => { try { const p = await bridge.chooseDataDir(); if (p) setMessage(T("已切换数据目录并重启：","Data directory switched; restarting: ") + p) } catch (e) { setMessage(e.message) } } }, T("选择数据目录（重启）","Choose data directory (restarts)")) : null,
          ),
          lan && lan.enabled && lan.urls.length > 0 ? h('pre', { style: S.pre }, T("手机/另一台电脑打开：\\n","Open on your phone / another computer:\\n") + lan.urls.join('\n')) : null,
        ) : null,

        h('div', { style: S.h }, T("快照","Snapshots")),
        h('div', { style: S.row }, h('button', { style: S.button, onClick: () => run(() => api('/api/silentera/backup', { method: 'POST', body: '{}' })) }, T("创建快照","Create snapshot"))),
        h('ul', { style: S.list }, backups.slice(0, 6).map((b) => h('li', { key: b.name, style: S.item },
          h('span', null, b.name),
          h('button', { style: S.button, onClick: () => run(() => api('/api/silentera/backup/restore', { method: 'POST', body: JSON.stringify({ path: b.path }) })) }, T("恢复","Restore")),
        ))),

        h('div', { style: S.h }, T("安装插件（事务化，重启后生效）","Install plugin (transactional, applies after restart)")),
        h('div', { style: S.row },
          h('input', { style: S.input, placeholder: T("包名@版本","package@version"), value: spec, onChange: (e) => setSpec(e.target.value) }),
          h('button', { style: S.button, onClick: () => run(async () => { const r = await api('/api/silentera/install', { method: 'POST', body: JSON.stringify({ spec: spec.trim() }) }); setMessage(r.ok ? T("安装成功：","Installed: ") + r.spec : T("安装失败，已回滚","Install failed; rolled back")) }) }, T("安装","Install")),
        ),

        h('div', { style: S.h }, T("更新检查","Update check")),
        h('div', { style: S.row },
          h('button', { style: S.button, onClick: async () => { try { if (bridge?.checkUpdate) { const v = await bridge.checkUpdate(); setUpdate(v); setMessage(v.message) } else { const v = await api('/api/silentera/update'); setMessage(v.message) } } catch (error) { setMessage(error.message) } } }, T("检查更新","Check for updates")),
          update && update.hasUpdate && bridge?.downloadUpdate ? h('button', { style: S.button, onClick: async () => { const r = await bridge.downloadUpdate(update.url, update.sha256); setMessage(r.message); if (r.ok && r.path) setDownloaded(r.path) } }, T("下载更新","Download update")) : null,
          downloaded && bridge?.installUpdate ? h('button', { style: S.button, onClick: async () => { const r = await bridge.installUpdate(downloaded); setMessage(r.message) } }, T("安装并重启","Install & restart")) : null,
        ),

        h('div', { style: S.h }, T("终端（PTY，交互）","Terminal (PTY, interactive)")),
        bridge ? h('div', null,
          h('div', { style: S.row },
            h('button', { style: S.button, onClick: async () => { await bridge.ptyStart(); setMessage(T("PTY 已启动","PTY started")) } }, T("启动终端","Start terminal")),
            h('button', { style: S.button, onClick: async () => { await bridge.ptyStop(); setMessage(T("PTY 已停止","PTY stopped")) } }, T("停止","Stop")),
            h('button', { style: S.button, onClick: () => setPty('') }, T("清屏","Clear")),
          ),
          h('pre', { style: S.pre }, pty || T("（PTY 输出）","(PTY output)")),
          h('div', { style: S.row },
            h('input', { style: S.input, placeholder: T("输入命令后回车","Type a command and press Enter"), value: ptyInput, onChange: (e) => setPtyInput(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') { bridge.ptyWrite(ptyInput + '\r'); setPtyInput('') } } }),
            h('button', { style: S.button, onClick: () => { bridge.ptyWrite(ptyInput + '\r'); setPtyInput('') } }, T("发送","Send")),
          ),
        ) : h('div', { style: S.hint }, T("仅在 Electron 桌面壳中可用","Available only in the Electron desktop shell")),

        h('div', { style: S.h }, T("命令（一次性）","Command (one-shot)")),
        h('div', { style: S.row },
          h('input', { style: S.input, placeholder: T("例如 echo hi","e.g. echo hi"), value: command, onChange: (e) => setCommand(e.target.value) }),
          h('button', { style: S.button, onClick: async () => { try { const r = await api('/api/silentera/exec', { method: 'POST', body: JSON.stringify({ command }) }); setCommandOut((r.out || '') + (r.err ? '\n[stderr] ' + r.err : '') + '\n[exit ' + r.code + ']') } catch (error) { setCommandOut(T("失败：","Failed: ") + error.message) } } }, T("运行","Run")),
        ),
        h('pre', { style: S.pre }, commandOut || T("（输出会显示在这里）","(output appears here)")),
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