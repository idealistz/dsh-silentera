# 决策记录 · DSH SilentEra

| # | 主题 | 决策 | 状态 |
|---|---|---|---|
| 1 | 产品形态 | 自研桌面壳（Electron）+ 复用官方 `@deepseek-ai/dsh` 内核，锁版本 | 已定 |
| 2 | 脚手架 | Electron；不换 Tauri、不重写 11 项 MUST | 已定 |
| 3 | 命名 | 产品 **DSH SilentEra**，包/仓库 `dsh-silentera`，出品 静默纪元科技（SilentEra） | 已定 |
| 4 | 首发砍功能 | 云遥测/实验、提权、displayless、platform-view、shared-texture、LAN HTTPS、宠物、win-bash、mermaid、ru、SSH 全家、浏览器视图、远程桥、聚合壳 dsh-web-all、任务板三个薄 provider —— **全部不发** | 已确认 |
| 5 | 能力开关粒度 | **跟官方一致**：以 agent preset 行为单位装配（`dsh-web-app/cordis.patch.yml:592` 之后 23 处 `disabled: true` 为真实开关） | 已确认 |
| 6 | 插件市场 | **保留官方内置市场**：`@deepseek-ai/dsh-experimental-plugin-market-bundle`（行 `plugin-market` + `ui-plugin-market`） | 已确认 |
| 7 | 配置来源 | 壳层**只用静态 YAML**（`deck.patch.yml`），禁止 `!!js`；文件首次创建后壳永不重写 | 已落地 |
| 8 | 插件信任 | 签名 + 能力清单 + 安装期隔离 + 事务化回滚 = 我们的差异化（N1-N3） | 待开发 |
| 9 | 平台 | 多平台规划（Windows 首发）；壳内置 node = Electron 45 的 24.23.0，系统 node 已升 24.22.3 | 已定 |

## 已落地并被证据验证的事实

- `deck.patch.yml` 的两条壳层决策**真的生效**（用 `--dump-config` 验证）：`session-telemetry-otel … disabled: true`、`connection … trustedHosts: []`。
- 官方内核**有**厂商遥测端点：`dsh-base/cordis.patch.yml:235/239`（`FEEDBACK_ONLY` + `dsh-otel-collector.deepseeksvc.com`）。
- 功能可见性由会话 preset 决定：`dsh-web-app/cordis.patch.yml:592` 注释 + 23 处 `disabled: true`。
- UI 契约无 schema：433 处 `slots.register` / 408 处 `slots.inject`，失败被 `try/catch` 吞。
- 第三方全家 ≈111MB（24 包 55.3MB + cloudflared 55.6MB）；8 个包各带一份遥测打到 `dsh-market.com`。