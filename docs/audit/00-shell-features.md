# 现值桌面端（dsh-desktop-next 2.0.27-next）壳层功能盘点

> 口径：`app.asar/lib/main.js` 的 62 个 `//#region`（48 自研 + 8 上游树 + 6 私有包），约 11,413 行；行号即该 region 起始行。
> 证据强度：✅=本人直接读到代码；🔶=调研报告结论（已抽查）；⏳=未证。

## A. 用户能直接看到的壳功能

| 功能 | 用户可见行为 | 实现方式 | 短板 |
|---|---|---|---|
| 主窗口 | 1280×840，Windows 隐藏标题栏 + 40px 覆盖层 | `main.js:9166` `BrowserWindow`，`titleBarStyle:hidden`+`titleBarOverlay` (9176-9184) | 尺寸写死常量，无「记住上次位置」以外的自适应；只有单主窗口 |
| 托盘 | 常驻托盘图标 | `main.js:2884` `new Tray(...)` ✅ | 托盘菜单与主窗口菜单两套语言/自己在 `native-desktop.ts` 里另写一份 |
| 系统通知 | 启动提示、消息通知 | `main.js:2968/2990/3008` `new Notification` ✅ | 三条通知文案各写一遍（`notificationCopy`/`startupNoticeCopy`），无统一渠道 |
| 应用菜单 | macOS 有原生菜单，Windows 无（依赖标题栏） | `main.js:2914` 与 `:11077` `Menu.setApplicationMenu(... null on win32)` ✅ | 平台分叉，两处构建逻辑 |
| 快捷键 | 全局/窗口快捷键 | `keyboard.ts`(311) | 与菜单 accelerator 无单一来源 |
| 主题/暗色 | 跟随系统/切换 | `native-theme.ts`（1,087 行） | **1,087 行做主题**，而内核已有 `theme.register` token 体系 → 重复实现 |
| 图标/快捷方式 | 安装后写桌面 lnk、更新图标 | `installed-app-icon.ts`(229) | 启动期 shell IO 冷启动 ~11 s 的一部分 |
| 内建终端 | 打开终端面板 | `desktop-terminal.ts`(241) + `mac-scripts.ts`/`windows-scripts.ts`/`windows-shell.ts` | 两套平台脚本各自维护；与内核 `dsh-terminal` 能力重叠 |
| 退出确认 | 关窗时二次确认 | `quit-confirmation.ts`(91) | 与 5 秒有界退出未合并成一套语义 |
| 引导 | 首次启动引导 | `--next-onboarding` 参数（`main.js:599`）+ `desktopNextOnboarding` 标记 | 引导只有一次，无「重看/跳过」入口 |
| 更新 | 检查/下载/安装/便携版 | `update-*.ts` 8 个模块 + 私有 `update-checker`/`update-download`；端点 `https://www.dshdesktop.cn/api/desktop/version`（`main.js:6309` ✅） | **安装包 NotSigned ✅**；`app-update.yml` 零读者；更新器与「无签名」组合 = 更新链路不可信 |

## B. 用户看不见但决定体验的壳功能

| 功能 | 实现方式 | 短板 |
|---|---|---|
| 单实例锁 | `single-instance.ts`(183) | 无「第二实例把参数交给已有实例」的路径 |
| 宿主监护 | `runtime-tree.ts`(111)+`dsh-command.ts`(47)+`relaunch.ts`(163)；`spawn(execPath, host.js, stdio ipc)` | 依赖 ipc 管道；在受限环境 spawn 直接失败（本机实测 `errno -4094`） |
| 无显示重启 | `displayless.ts`(121) | 首发无场景，纯兼容包袱 |
| Profile 管理 | `NextProfiles`（`main.js:6`/`:10413`），目录 `~/.dsh/profiles/<name>` | 概念是自造的；**每次启动用代码改写 patch 文件**（`desktop-next.runtime.patch.json`），磁盘不是真相 |
| 恢复/回滚 | `NextRecovery`（`lib/recovery-*.js:977` ✅）：只备份 `package.json / cordis.patch.yml / desktop-next.features.json` | **不管 node_modules** → 装插件装坏了它救不了；只在启动成功时打点 |
| 数据目录 | `data-directory.ts`(156)+`program-directory.ts`(111)+`data-backup.ts`(281) | 备份是「复制目录」而非快照，无校验 |
| LAN 访问 | `lan-addresses.ts`(12)+`lan-https-certificate.ts`(365)：自签证书 + 每启动重写 `trustedHosts` | 自签证书的自建信任链是安全面；trustedHosts 每启动被覆盖 → 用户配置不可靠 |
| 系统代理 | `system-proxy-configuration.ts`(54) | 与内核 http-proxy 两套 |
| 云实验/遥测 | `cloud-experiments.ts`(386)+`cloud-telemetry.ts`(682)+`cloud-link-policy.ts`(59)，端点 `dshdesktop.cn/api/v1` ✅ | 别人的漏斗；本机日志反复 `cloud experiments refresh skipped` |
| 渲染崩溃恢复 | `renderer-recovery.ts`(138)+`renderer-evidence.ts`(76) | 证据只落文件，无上报聚合 |
| 提权 | `windows-elevation.ts`(612) | 首发不需要，安全敏感面最大的一块 |
| 原生视图嵌入 | `platform-view.ts`(392)+`platform-ipc.ts`(10) | 无消费场景 |
| GPU 共享纹理链路 | `apps/desktop/src/shared-texture/*`(8 模块) + 壳内通道 | **全量扫描 43,646 文件：插件侧 0 消费方** ✅ 纯预留 |
| IPC 面 | `ipc.ts` 47 通道，`assertSender` 34 处 | 47 通道里约 27 个无消费方；校验分散 |
| 安全姿态 | `main.js:9201-9204`：`contextIsolation:true, sandbox:true, nodeIntegration:false` ✅ | 姿态本身是对的；问题在**插件**侧（进程内任意 JS） |

## C. 它在这一层到底做了哪些开发（归纳）

1. **引导启动**：单实例 → 数据根 → 协议注册 → 窗口 → 65 个 IPC → spawn 宿主 → 载入宿主 UI。
2. **自造概念层**：Profiles、Recovery、features.json（仅 4 个开关：`market/dshMarket/officialMarket/remoteControl` ✅）、三选一插件市场。
3. **替换后台能力**：更新器（改走自家域名）、遥测/实验、LAN HTTPS、提权、终端。
4. **补平台毛边**：托盘/通知/菜单/图标/快捷键/系统代理/语言。
5. **未动内核**：413 个 `@deepseek-ai/*` 锁死 `0.3.0-rc.1`，一个包没改。

## D. 系统性问题（不是单个模块的锅）

| # | 问题 | 证据 |
|---|---|---|
| 1 | **配置运行时被改写**：patch 文件不是真相 | `desktop-next.runtime.patch.json` 由 `host.js` 每次启动重写（05 报告） |
| 2 | **恢复只管配置不管安装** | `recovery-*.js:977` FILES 清单 ✅ |
| 3 | **src≠lib 漂移**：官方 `dsh-plugin-manager` 的 `src/index.ts` 里没有 `optionalBundles`，而 `lib/index.js:2513` 有 ✅ | 意味着发布的 TS 源码与产物不同步 |
| 4 | **零信任的插件安装**：无签名、无能力清单、无脚本隔离 | 04 报告 + 安装日志实证 node-gyp 现场编译 |
| 5 | **平台单点**：`resources/runtime` 只有 `x64`，`runtime.json` 写死 `win32` ✅ |
| 6 | **壳比内核厚的地方没收益**：`native-theme`(1087)、`windows-elevation`(612)、`platform-view`(392)、云三件(1,127) ≈ 3,200 行可砍 |

## E. 对我们（DSH SilentEra）的直接结论

- 可抄：引导序列、单实例、危险面裁剪后的 IPC、托盘/通知、退出确认、profile 目录约定。
- 必改：配置落文件、恢复覆盖安装、更新必须有签名、IPC 通道按需裁剪、主题交回内核 `theme.register`。
- 必砍：shared-texture、displayless、platform-view、windows-elevation、云三件。
- 必新增：插件签名 + 能力清单 + 安装隔离 + 事务化回滚 + 健康面板（对应施工表 N1-N5）。