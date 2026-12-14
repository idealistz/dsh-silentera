# DSH Dektop

一款**独立桌面壳**：复用官方 `@deepseek-ai/dsh` 插件化内核，外壳（窗口、IPC、宿主监护、profile、更新、分发）全部自研。

## 定位

- 内核不动：413 个 `@deepseek-ai/dsh-*` 包原样依赖，锁死版本。
- 壳自研：Electron 主进程负责窗口、IPC 校验、宿主生命周期、优雅退出。
- 差异化轴：插件签名与能力清单、安装期隔离、能力粒度装配、插件健康可观测（详见 `docs/BUILD-PLAN.md`）。

## 现在的状态（v0.0.1 骨架）

| 能力 | 状态 |
|---|---|
| 单实例锁 | 已实现（`app.requestSingleInstanceLock`） |
| 独立数据根 | 已实现（`DSH_DEKTOP_HOME`，默认 `~/.dsh-dektop`） |
| 宿主监护 | 已实现（spawn 官方 `dsh` CLI，SIGTERM→5s→SIGKILL） |
| 就绪探测 | 已实现（从宿主 stdout 捕获 `http://127.0.0.1:<port>`） |
| 窗口与 preload | 已实现（`contextIsolation` + `sandbox` + 无 nodeIntegration） |
| IPC 信任 | 已实现（仅接受主窗口 webContents） |
| 优雅退出 | 已实现（有界 5 秒） |
| profile 编排 / 更新器 / 市场 / 签名 | 未实现（P1 之后） |

## 开发

```bash
npm install
npm run build      # esbuild: 主进程 + preload + 渲染占位页
npm run typecheck  # tsc --noEmit
npm start          # electron .
```

环境变量：

| 变量 | 作用 | 默认 |
|---|---|---|
| `DSH_DEKTOP_HOME` | 数据根（内含 profiles/ 与 logs/） | `~/.dsh-dektop` |
| `DSH_DEKTOP_PROFILE` | 要启动的 profile 名（**不可用 `desktop`**，官方 CLI 会拒绝） | `dektop` |
| `DSH_DEKTOP_TEMPLATE` | profile 不存在时用哪个官方模板初始化 | `web` |

## 结构

```
src/main/index.ts            应用入口：单实例、窗口、IPC、退出
src/main/host-supervisor.ts   宿主进程：spawn / 就绪 / 有界关闭
src/main/data-root.ts         数据根与 profiles 目录
src/main/logger.ts            文件日志（<dataRoot>/logs/shell.log）
src/preload/index.ts          contextBridge 白名单
src/shared/ipc.ts             通道名与载荷类型
src/renderer/index.html       宿主就绪前的占位页
```

## 与官方的边界

壳只通过**进程边界**与内核交互：spawn `dsh` CLI、读它的 stdout、加载它给出的 URL。
不直接读内核内存、不 import 内核内部模块 —— 这条边界是将来换壳（Tauri 等）或换内核版本的前提。