# 壳的能力，按官方的方式做（插件，不是自制面板）

## 一、为什么把控制面板删掉

官方桌面端的控制面**不是壳自己画的**：窗口加载的是官方 Web UI，设置页、插件管理、会话都在里面；
壳只在启动时用 patch 注入自己的插件行（现值桌面端注入 `desktop-next-webserver`）。

所以我们把自制面板删了，改成同样的结构：**壳只留启动页（官方 logo + 状态），控制面作为插件进入官方设置页。**

## 二、目标形态

```
DSH SilentEra.exe        ← Electron 壳：窗口、托盘、宿主监护、更新
        │ spawn
        ▼
dsh 内核（profile）       ← 官方 Web UI + 我们的壳插件
        ├─ @deepseek-ai/*               官方能力
        └─ dsh-silentera-shell          壳能力插件（新增）
              ├─ node 半边：/api/silentera/* 路由（profile/备份/终端/更新/LAN）
              └─ client 半边：settings.section 里的一块设置页
```

## 三、插件清单（最小实现）

| 文件 | 作用（已实现） |
|---|---|
| `package.json` | `dsh.bundle.patch` 指向 cordis.patch.yml；`dsh.client` 声明浏览器半边 |
| `cordis.patch.yml` | 插入一行 node 插件（`id: silentera-shell`）与一行 client 插件 |
| `index.js` | cordis 插件：`ctx.webServer.register({ path: '/api/silentera/status', method: 'GET', resource })` |
| `client.js` | `window.__ModuleLoader__.load({ id, factory(require) { … ctx.slots.inject('settings.section', …) } })` |

## 四、移植顺序

1. node 半边先上：`/api/silentera/status`（宿主状态）、`/api/silentera/profiles`、`/api/silentera/backups`；
2. client 半边：一个设置页区块（读上面路由）；
3. 把壳里现有的 IPC 能力（终端、安装、LAN、更新）逐步搬成插件路由；
4. 壳最终只保留：窗口、托盘、宿主监护、更新安装、单实例。

## 五、这条改动的意义

- 界面语言只有一个来源（官方），壳不再有第二套设计；
- 壳能力可被官方 UI 引用、可被用户从设置页看到、可随内核版本走 slot 契约；
- 与现值桌面端的**注入方式一致**（它用 `desktop-next-webserver` 插入自己的服务端行）。