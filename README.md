# DSH SilentEra

> 静默纪元科技（SilentEra）出品 · 独立桌面壳，复用官方 `@deepseek-ai/dsh` 插件化内核。

一款**独立桌面壳**：复用官方 `@deepseek-ai/dsh` 插件化内核，外壳（窗口、IPC、宿主监护、profile、更新、分发）全部自研。

## 定位

- 内核不动：413 个 `@deepseek-ai/dsh-*` 包原样依赖，锁死版本（实测已在公网 npm：`0.3.0-rc.1` / `rc.2`）。
- 壳自研：Electron 主进程负责窗口、IPC 校验、宿主生命周期、优雅退出。
- 差异化轴：插件签名与能力清单、安装期隔离、能力粒度装配、插件健康可观测（见 `docs/BUILD-PLAN.md`）。

## 现在的状态（v0.0.2）

| 能力 | 状态 |
|---|---|
| 单实例锁 | 已实现 |
| 独立数据根 | 已实现（`SILENTERA_HOME`，默认 `~/.dsh-silentera`，不碰用户的 `~/.dsh`） |
| 宿主监护 | 已实现（spawn 官方 `dsh` CLI；SIGTERM → 5s → SIGKILL） |
| 宿主 stdio | **落文件** `logs/host.log`（不走管道；无背压、留痕可查） |
| 就绪探测 | **250ms 轮询**该文件提取 `http://127.0.0.1:<port>/?token=…` |
| 端口 | 传 `--port 0` 取临时端口，避免与用户自起的 web 宿主抢 3080 |
| 窗口与 preload | `contextIsolation` + `sandbox` + 无 `nodeIntegration` + 无 `webviewTag` |
| IPC 信任 | 只接受主窗口 `webContents` |
| 优雅退出 | 有界 5 秒 |
| profile 列表与切换 | 已实现（`settings.json` 持久化选择；切换即停旧宿主再起新宿主） |
| 能力清单与开关 | 已实现：清单取自官方 `--dump-config` 合成树（230 条目 / 26 关闭 / 285 ms），开关写 `deck.capabilities.yml` |
| preset 归属映射 | 已实现：解析官方 `dsh-web-app/presets/*.patch.yml`，27 行 agent 条目映射到 5 个 preset |
| preset 级开关 | 已实现：整段替换 `preset-<name>.config`（官方 Web 编辑器同机制），`!!js` 平台条件行只读 |
| 声明式壳补丁层 | 已实现（`deck.patch.yml` 首次创建、永不覆盖；启动时 `--patch` 注入） |
| profile 编排 / 更新器 / 市场 / 签名 | 未实现（P1 之后） |

## 开发

```bash
npm install
npm run build       # tsc 编译 main/preload + 拷贝占位页到 dist/
npm run typecheck   # tsc --noEmit
npm run smoke -- <dsh bin 路径> <dataRoot>   # 进程级冒烟：不需要窗口
npm start           # electron .（会在桌面开窗口）
```

**打包**：`npm run dist`（electron-builder，配置见 `electron-builder.yml`）。**未签名**，因此不接入自动更新 —— 没有证书的自动更新等于给用户装后门。

**界面验证（不需要窗口）**：`npm run preview` 会生成 `dist/renderer/preview.html` —— 用假数据桥（mock `window.deck`）渲染同一份界面，用普通浏览器打开即可看到真实布局。开发机跑不了 Electron 图形时靠它验收视觉。

**实测（本机 2026-12-14）**：宿主 `starting → ready` **5.5 秒**（含首次创建 profile）；`stop`（SIGTERM → 退出）**27 ms**；就绪 URL 形如 `http://127.0.0.1:61252/?token=…`。

## 环境变量

| 变量 | 作用 | 默认 |
|---|---|---|
| `SILENTERA_HOME` | 数据根（`profiles/` 与 `logs/`） | `~/.dsh-silentera` |
| `SILENTERA_PROFILE` | 要启动的 profile（**不可用 `desktop`**，官方 CLI 会拒绝） | `deck` |
| `SILENTERA_TEMPLATE` | profile 不存在时用哪个官方模板初始化 | `web` |
| `SILENTERA_BIN` | 覆盖宿主 bin 路径（开发时指向别处内核） | 包内解析 |

## 结构

```
src/main/index.ts            应用入口：单实例 / 窗口 / IPC / 退出
src/main/host-supervisor.ts   宿主：spawn / 文件 stdio / 轮询就绪 / 有界关闭
src/main/profiles.ts          声明式 shell patch 层（deck.patch.yml）与 profile 列表
src/main/data-root.ts         数据根
src/main/logger.ts            <dataRoot>/logs/shell.log
src/preload/index.ts          contextBridge 白名单
src/shared/ipc.ts             通道与类型
src/renderer/index.html       就绪前的占位页
src/dev/smoke-host.ts         进程级冒烟（无窗口）
```

## 与官方的边界

壳只通过**进程边界**与内核交互：spawn `dsh` CLI、读它写到文件里的输出、加载它给出的 URL。
不直接读内核内存、不 import 内核内部模块 —— 这条边界是将来换壳或升级内核版本的前提。

## 已知约束

- 本 agent 运行环境**无法打开图形窗口**（`electron.exe` 图形模式退出码 3，node 模式正常），因此窗口冒烟必须在本机手动 `npm start` 验证；进程级行为已由 `npm run smoke` 覆盖。
- 已把系统 Node 从 24.13.0 升到 **24.22.3**（winget `OpenJS.NodeJS.24`），正好满足 `@deepseek-ai/dsh` 的 `engines.node: ^24.22.3`；Electron 45 内置 node 为 24.23.0，同样满足。打包优先用 Electron 内置 node，可省一次外部运行时依赖。