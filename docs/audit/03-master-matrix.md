# DSH SilentEra · 功能总表与处置建议

> 三份审计合并：`00-shell-features.md`（壳 62 模块）、`01-official-features.md`（官方 11 bundle）、`02-third-party-features.md`（第三方 24 包）。
> 处置口径：**留**=原样继承；**改**=保留但重构；**砍**=首发不发；**增**=我们要新做。

## 0. 三条结构性结论（决定一切）

1. **功能可见性 = 会话 agent preset，不是 bundle。** `dsh-web-app/cordis.patch.yml:592` 注释 + 之后 23 处 `disabled: true`（已核）。换 preset 即换工具集。
2. **能力被切碎在 bundle 边界**：终端 UI 在 web-app、`terminal_*` 工具在未启用的 terminal-bundle；MCP 一半 base 一半 web-app；schedule 服务在 web-app、`schedule_*` 工具只在 preset。按包砍会砍出半截，必须按能力砍。
3. **UI 契约是字符串**：433 处 `slots.register` + 408 处 `slots.inject`，槽名写错 = 面板静默不出现，无 schema 无版本。这是「可观测」的靶心。

## 1. 内核面（官方 bundle 提供）

| 功能 | 现值实现 | 短板 | 处置 |
|---|---|---|---|
| 会话 / 历史 / 分支 | `dsh-session`、`session-persistence-jsonl` | 每批 append 都 fsync；打开时会话要重放 | 留 |
| 工具注册与呈现 | `ctx.tools.register`（同 effect 内注册 prompt 段） | 可见性被 preset 二次裁剪，外部不可解释 | 留 + 增（解释面） |
| 技能 | `dsh-skill*` | 来源分散，无统一清单 | 留 + 改 |
| Agent preset ×5 | web-app 里 standard/chat/ptc/minimal/cordis | 开关藏在注释约定里，无类型、无 UI | 改（做成产品级能力开关） |
| 计划模式 | `dsh-plan-mode` | 与 preset 叠加关系不直观 | 留 |
| 目标 / 任务 | `dsh-goal`、`goal-round-driver` | 长任务无进度可观测 | 留 + 增 |
| 子代理 | `dsh-subagent`、`agent-team` | 树状态只有 `list_agents` 有 | 留 + 增（可视化） |
| MCP 客户端 | base 一半 + web-app `mcp-manager` | 同一功能拆在两个 bundle | 改 |
| 权限预设 × 审批 | `permission-presets` + `user-approval` | 只约束工具调用，不约束插件 | 改 + 增（能力清单） |
| 沙箱（含 Windows ACL） | `sandbox*` + `koffi` 调 Windows API | 部分强制（本机 enforcement: partial） | 留 + 改 |
| 遥测 / 云实验 | base:235/239 硬编码 deepseeksvc.com | 默认开、别人端点 | 砍（全部） |
| `!!js` 配置求值 | base 16 + web-app 18 处 | 配置文件覆盖不了，无法静态审计 | 改（壳层只认静态 YAML） |

## 2. 壳面（现值桌面端自研 48 模块）

| 功能 | 现值实现 | 短板 | 处置 |
|---|---|---|---|
| 窗口 / 单实例 / 退出确认 | `main.js:9166`、`single-instance.ts`、`quit-confirmation.ts` | 尺寸写死；退出语义两套 | 留（已实现，更简） |
| 托盘 / 通知 / 菜单 | `main.js:2884/2968/2914` | 三套文案、两处菜单构建 | 改（单一来源） |
| 主题 | `native-theme.ts` 1,087 行 | 与内核 `theme.register` 重复 | 改（交回内核） |
| 内建终端 | `desktop-terminal.ts` + 3 平台脚本 | 与内核 terminal 重叠 | 改（先用内核终端） |
| Profile 管理 | `NextProfiles` | 每启动代码改写 patch 文件 | 改（声明式，已落地） |
| 恢复 / 回滚 | `NextRecovery`，只备份 3 个文件 | 不管 node_modules | 改（事务化安装） |
| 更新器 | 8 模块 + 私有 2，端点 dshdesktop.cn | 安装包 NotSigned；app-update.yml 零读者 | 改 + 增（签名） |
| LAN 访问 / 自签证书 | `lan-https-certificate.ts`(365) | 自建信任链；每启动重写 trustedHosts | 砍（首发）/ 后置 |
| 提权 | `windows-elevation.ts`(612) | 安全面最大 | 砍 |
| 无显示重启 | `displayless.ts`(121) | 无场景 | 砍 |
| 原生视图嵌入 | `platform-view.ts`(392) | 无消费方 | 砍 |
| GPU 共享纹理 | 8 模块 | 插件侧 0 消费方（已核） | 砍 |
| 云遥测/实验 | 三件 1,127 行 | 别人漏斗、日志刷错 | 砍 |
| IPC 面 | 47 通道 / 34 处校验 | 约 27 个无消费方 | 改（裁到约 20） |

## 3. UI 面（官方 web-app + 插槽）

| 功能 | 现值实现 | 短板 | 处置 |
|---|---|---|---|
| 六座位布局 | `ui-layout/AppFrame.tsx:39`（已核） | 不能新增顶级区域 | 留 |
| 插槽五种基数 | `ui-slots/index.ts:101`（已核） | 槽名无 schema，失败被吞 | 留 + 增（健康面板） |
| 主题注册 | `theme.register` 到 `--dsw-alias-*` | 与壳层 1,087 行重复 | 留（唯一途径） |
| 设置分区 | `settings.section` 等 | 第三方各自挂，顺序靠 priority 约定 | 改（声明 + 校验） |
| 插件管理页 | plugin-manager + 市场 | 装插件零信任、失败只报 operation-error | 改 + 增（签名/清单/隔离） |

## 4. 第三方（24 包，本机实测成本）

| 功能 | 实现锚点 | 成本 / 短板 | 处置 |
|---|---|---|---|
| 聚合壳 dsh-web-all | 24 条 insert（自动生成，勿手改）；依赖全钉 0.4.26 | 一个包漂版本即全家破 | 砍聚合壳 / 保留单包 |
| 设置软总线 web-ui-settings | `client.js:1216` 挂 settings.section | 全家靠它才有开关 | 改（做成壳的正式设置面） |
| 市场 / 工坊 | `client.js:2645` 用 webUiSettings | 与官方 market 重叠 | 留一个（去重） |
| 任务板 + github/ssh/team | `slots.inject(sidebar.panellist/main)` | 三个薄 provider 互相依赖座位 | 砍三个 provider，留核心看板 |
| Agent 小队 dsh-agents | `client.js:3200` 面板 + 宿主拉真会话 | 与官方 agent-team 重叠 | 留（或后续自研） |
| SSH 全家 | `sidebar.panellist` | 默认 disabled:true，装上不显示 | 砍（首发） |
| 浏览器视图 | `sidebarRightTabs.register` | 依赖用户自装 Chromium；11 个工具 | 砍（首发） |
| 技能中心 | `sidebar.panellist` | 默认 disabled:true | 改（并进设置） |
| 会话归档 | settings.section，注册包在 try{} 内 | 失败静默 | 留（并进内核） |
| 用量统计 | `sidebar.settings` + DOM 抓取 | 脆 | 改（读结构化数据） |
| 皮肤中心 | `applySkin` 运行时不重载 | 与内核 theme.register 重复 | 改 |
| 图表 mermaid | `conversation.chat.markdown.fence` | 5.3MB 运行时；渲染外来标记 | 砍 / 后置 |
| i18n(ru) | `locale.register` 集中包 | 只有 ru | 砍（首发） |
| win-bash | 私有 MinGit | 16.4MB，且收走宿主 pwsh 工具 | 砍（用宿主 pwsh） |
| 远程桥 + task-board-remote | WebSocket v1 + cloudflared | 55.6MB 隧道 + 配对 + 代答审批 | 砍（后置），架构留口 |
| 宠物 dsh-pet | `createPortal(document.body)` | 15.1MB / 336 文件，绕过布局 | 砍 |

> 另：24 个包各自带一份「安装遥测」到同一端点（隐私面）→ 一律不发。

## 5. 建议的首发集（lean default）

- 留：会话/历史、工具、技能、5 preset、计划模式、目标/任务、子代理、MCP、权限+审批、沙箱、六座位、插槽、主题注册、设置、插件管理页。
- 改：preset 变产品级能力开关；主题交回内核；MCP 合并；终端交回内核；IPC 裁到约 20；更新器加签名。
- 砍：云三件、提权、displayless、platform-view、shared-texture、LAN HTTPS、宠物、win-bash、图表、ru、SSH 全家、浏览器视图、远程桥、聚合壳、任务板三个薄 provider。
- 增：插件签名 + 能力清单 + 安装隔离 + 事务化回滚 + 健康面板 + 能力开关 UI + 多平台打包。

## 6. 需要确认的三件事

1. 首发是否真的砍掉这 13 项（尤其：远程桥、SSH 全家、浏览器视图、任务板）。
2. 能力开关的粒度：按 preset 行（细、真实，但要解析官方 patch）还是按包（粗、易做，但会砍出半截）？
3. 市场要不要内置：内置（省事，但继承零信任）还是先只做「已装插件健康管理」、市场后置？