window.__ModuleLoader__.load({
  id: 'dsh-silentera-shell',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const react = require('react')

    /** 设置页里的“壳状态”区块：只读渲染 /api/silentera/status。 */
    function ShellStatusPanel() {
      const [state, setState] = react.useState({ text: '读取中…' })
      react.useEffect(() => {
        let live = true
        fetch('/api/silentera/status', { headers: { accept: 'application/json' } })
          .then((response) => response.json())
          .then((body) => {
            if (!live) return
            setState({ text: body.product + ' · 数据根 ' + body.dataRoot + ' · 运行 ' + body.uptimeSeconds + 's' })
          })
          .catch((error) => { if (live) setState({ text: '读取失败：' + error.message }) })
        return () => { live = false }
      }, [])
      return react.createElement('div', { style: { fontSize: 13, opacity: 0.85 } }, state.text)
    }

    exports.name = 'silentera-shell'
    exports.inject = ['slots']
    exports.apply = (ctx) => {
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          key: 'shell-status',
          slot: 'settings.section',
          title: '壳状态',
          component: ShellStatusPanel,
        }))
      } catch (error) {
        console.warn('[silentera-shell] settings.section 未声明：', error?.message ?? error)
      }
    }

    return module.exports
  },
})