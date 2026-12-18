window.__ModuleLoader__.load({
  id: 'dsh-silentera-shell',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const react = require('react')

    /** 设置页“壳状态”区块：只读渲染 /api/silentera/status。 */
    function ShellStatusPanel() {
      const [text, setText] = react.useState('读取中…')
      react.useEffect(() => {
        let live = true
        fetch('/api/silentera/status', { headers: { accept: 'application/json' }, credentials: 'same-origin' })
          .then((response) => response.json())
          .then((body) => {
            if (live) setText(body.product + ' · 数据根 ' + body.dataRoot + ' · 运行 ' + body.uptimeSeconds + 's')
          })
          .catch((error) => { if (live) setText('读取失败：' + error.message) })
        return () => { live = false }
      }, [])
      return react.createElement('div', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } }, text)
    }

    exports.name = 'silentera-shell'
    exports.inject = ['slots']
    exports.apply = (ctx) => {
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'silentera-shell',
          order: 90,
          label: () => 'SilentEra',
          locale: 'settings.silenteraShell',
        }, ShellStatusPanel))
      } catch (error) {
        console.warn('[silentera-shell] settings.section 注册失败：', error?.message ?? error)
      }
    }

    return module.exports
  },
})