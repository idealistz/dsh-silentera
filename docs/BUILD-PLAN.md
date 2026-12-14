# 外壳施工表 v0（逆向自 dsh-desktop-next 2.0.27-next）

> 口径：所有行号与 LOC 来自 `app.asar/lib/main.js` 的 62 个 `//#region` 标记；LOC 为打包后行数，非源码行数。
> 决策前提：Electron 壳 / 复用已发布内核 / 自研壳层 / 多平台。

## 0. 壳的规模（实测）

| 分区 | 数量 | 说明 |
|---|---|---|
| 自研 `src/*` | 48 模块, 约 11,413 行 | 其中 `main.ts` 3,034 行，占壳 27% |
| 外部树 `apps/desktop/src` | 8 模块 | `ipc.ts` 加 `shared-texture/*` |
| 私有 `dsh-plugin-desktop` | 6 模块 | update-checker / update-download / shutdown / context-menu / aux-window / installation-id |
| 内核 | 413 个 `@deepseek-ai/dsh-*` | **零改动，原样依赖** |

## 1. 11 项 MUST 与模块映射

| MUST | 含义 | 承担模块 |
|---|---|---|
| M1 单实例锁 | 防双开抢数据目录 | `single-instance.ts` (183) |
| M2 数据根 | 数据目录选择、迁移、与程序目录隔离 | `data-directory.ts` (156), `program-directory.ts` (111), `data-backup.ts` (281) |
| M3 自定义协议 | `dsh-app://` 加载渲染层 | `main.ts` 内协议注册段 |
| M4 窗口与 preload | BrowserWindow 加 contextBridge | `main.ts`, `main-window-state.ts` (106), `window-fullscreen.ts` (73) |
| M5 IPC 信任 | 发送方校验 | `ipc.ts`（47 通道 / 34 处 assertSender） |
| M6 宿主监护 | spawn、重启、无显示重启、退出 | `runtime-tree.ts` (111), `dsh-command.ts` (47), `relaunch.ts` (163), `displayless.ts` (121) |
| M7 Profile 管理 | 创建、选择、迁移 | `NextProfiles`（main.js:6, :10413） |
| M8 patch 编排 | 每启动改写运行时 patch | `main.ts` 加 `desktop-next.runtime.patch.json` |
| M9 五秒优雅退出 | 有界关闭 | `shutdown.ts`（私有）, `quit-confirmation.ts` (91) |
| M10 更新器 | 检查、下载、安装、回滚 | `update-*.ts` 8 个模块加私有 2 个 |
| M11 原生面 | 菜单、托盘、主题、图标、快捷键、权限、终端 | `desktop-menu`(78), `native-theme`(1087), `installed-app-icon`(229), `keyboard`(311), `native-permissions`(48), `electron-permissions`(125), `desktop-terminal`(241 加 4 子模块) |

## 2. 施工表 A：继承（31 个）

| 模块 | LOC | 处置 | 备注 |
|---|---|---|---|
| `keyboard.ts` | 311 | 继承 | 快捷键路由 |
| `single-instance.ts` | 183 | 继承 | M1 |
| `menu-locale.ts` / `shell-locale.ts` / `native-locale.ts` | 186 / 49 / 49 | 继承 | 菜单与应用语言 |
| `desktop-menu.ts` | 78 | 继承 | 原生菜单 |
| `window-material.ts` | 6 | 继承 | macOS 材质 |
| `window-fullscreen.ts` | 73 | 继承 | 全屏状态 |
| `main-window-state.ts` | 106 | 继承 | 窗口尺寸记忆 |
| `system-proxy-configuration.ts` | 54 | 继承 | 系统代理注入 |
| `shell-environment.ts` | 319 | 继承 | 环境变量与 locale 兜底 |
| `native-desktop.ts` | 212 | 继承 | 原生桌面集成 |
| `installed-app-icon.ts` | 229 | 继承 | 安装图标与快捷方式 |
| `lan-addresses.ts` | 12 | 继承 | 局域网地址枚举 |
| `desktop-terminal/*` 加 `desktop-terminal.ts` | 27 / 114 / 90 / 89 加 241 | 继承（首发只带 Windows 脚本） | 自研终端 |
| `dsh-command.ts` | 47 | 继承 | 拉起宿主命令解析 |
| `runtime-tree.ts` | 111 | 继承 | 运行时树定位 |
| `native-permissions.ts` / `electron-permissions.ts` | 48 / 125 | 继承 | 权限桥 |
| `relaunch.ts` | 163 | 继承 | 重启参数构造 |
| `quit-confirmation.ts` | 91 | 继承 | 退出确认 |
| `data-directory.ts` / `program-directory.ts` | 156 / 111 | 继承 | M2 |
| 私有：`context-menu.ts` / `auxiliary-window-options.ts` / `desktop-installation-id.ts` / `shutdown.ts` | — | 继承 | M9 的五秒界在这里 |

## 3. 施工表 B：改造（17 个）

| 模块 | LOC | 改造要点 | 复杂度 |
|---|---|---|---|
| `ipc.ts`（外部树） | — | **47 通道砍到约 20**，只留会话、工作区、窗口、更新、权限 | M |
| `main.ts` | 3034 | **必须拆**：启动序列 / 窗口 / IPC 注册 / patch 编排 四段分离 | L |
| `NextProfiles` | — | 保留概念，升级为声明式 profile 清单（bundle 列表加能力开关），不再临时改写 patch 文件 | M |
| `NextRecovery` | — | 从配置快照升级为**安装事务**：装前快照、装后自检、失败自动回滚（现状 node_modules 不在备份范围） | M |
| `data-backup.ts` | 281 | 保留，但要覆盖 profile 目录 | S |
| `renderer-recovery.ts` / `renderer-evidence.ts` | 138 / 76 | 保留，接入自己的上报 | S |
| `native-theme.ts` | 1087 | **大幅裁剪**：内核已有 `theme.register` token 体系，这 1087 行大概率重复 | M |
| `lan-https-certificate.ts` | 365 | 保留但可选；首发建议 LAN HTTP 加 token，证书信任后置 | M |
| `updates.ts` 及 7 个 `update-*` 加私有 2 个 | 251 / 56 / 275 / 14 / 19 / 33 / 34 / 208 | 换成熟方案或自研，但**必须修硬伤：安装包 NotSigned** | L |

## 4. 施工表 C：砍（14 个）

| 模块 | LOC | 砍掉理由（有证据） |
|---|---|---|
| `shared-texture/*`（外部树 7 个）加壳内通道 | — | 全量扫 43,646 文件：**插件侧 0 消费方**，纯预留 |
| `windows-elevation.ts` | 612 | 提权路径首发不需要，且是安全敏感面 |
| `displayless.ts` | 121 | 无显示环境重启，首发不需要 |
| `platform-view.ts` / `platform-ipc.ts` | 392 / 10 | 把原生视图嵌进 renderer，首发无消费场景 |
| `cloud-experiments.ts` / `cloud-telemetry.ts` / `cloud-link-policy.ts` | 386 / 682 / 59 | 指向 dshdesktop.cn，是别人的漏斗；替换为自有或全删 |
| 兼容考古（散落代码） | — | legacy-normal 转录视图与 0.1.x 投影兼容；新产品定死单一格式 |

**砍掉的净收益**：约 3,000 行壳代码，加一条持续失败的外呼（日志里的 cloud experiments refresh skipped），加一整类安全面。

## 5. 施工表 D：新增（现状没有，是我们的差异化载体）

| # | 项目 | 现状缺口（证据） | 落点 | 复杂度 |
|---|---|---|---|---|
| N1 | 插件签名加能力清单 | 装机路径零签名；插件是 import() 进宿主的任意 JS | profile 安装器、市场元数据、宿主装载器 | L |
| N2 | 安装期脚本隔离 | 装大插件时真的跑了 node-gyp 加 VS2022 加 Python | 隔离构建容器或强制预编译产物 | L |
| N3 | 事务化安装 | recovery 只备份 package.json、cordis.patch.yml、features.json | 壳加 pnpm 包装层 | M |
| N4 | 能力粒度装配 | dsh-web-all 是 51 包 / 129.6MB / 3m47s 一锅端；optionalBundles 只在 lib 里有、src 里没有 | profile 编排器（entry 级开关加依赖图） | L |
| N5 | 插件健康可观测 | 注册失败被 try/catch 吞；安装失败只报 operation-error | 壳的健康面板加结构化错误码 | M |
| N6 | 启动优化 | 启动 7515 ms；240 entry 串行；两个 1.4 s 重插件 | 裁剪、并行初始化、V8 code cache | M |
| N7 | 多平台矩阵 | 现状只有 runtime/x64，platform 写死 win32 | 构建流水线加原生依赖预编译矩阵 | L |

## 6. 阶段计划

| 阶段 | 目标 | 出口条件 | 粗估 |
|---|---|---|---|
| P0 | 事实落地 | npm 可装性、官方 7 棵文档读成能力地图、仓库归属确认 | 2-3 天 |
| P1 | 壳 MVP 跑通 | M1/M2/M4/M5/M6/M8/M9 打通；能拉起官方内核并显示 web UI；无云、无纹理、无提权 | 1.5-2 周 |
| P2 | 市场与安全 | N1/N2/N3 落地；市场能装能卸能回滚；签名缺失即拒装 | 2-3 周 |
| P3 | 多平台 | N7；Windows 首发加 macOS 打包 | 2 周 |
| P4 | 差异化 | N4/N5/N6 选做；远程留口 | 2-4 周 |

## 7. 风险与前置验证

| 风险 | 影响 | 处置 |
|---|---|---|
| 内核不可公网安装 | 只能内嵌打包，升级成本加一档 | P0 必须落地；不可联网则走镜像或离线包验证 |
| 安装包无签名（现状 NotSigned） | 更新与分发不可信 | 自建 Windows 代码签名证书加 macOS 公证，写进 P2 |
| 插件原生依赖跨平台 | 每平台需预编译矩阵 | P3 前先用 3 个热门插件验证矩阵 |
| 官方 apps/desktop 归属不明 | 影响能继承多少壳 | 联网后核对 anywhere-labs 仓库结构 |

## 8. 结论

**壳只有 11.4k 行、62 个模块，可枚举可估工：继承 31、改造 17、砍 14、新增 7。** 真正的工程量不在壳，在 N1-N7 七项差异化能力。