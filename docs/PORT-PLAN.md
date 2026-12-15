# 官方桌面端功能移植清单

> 对照 `docs/audit/00-shell-features.md`（现值 dsh-desktop-next 的 62 个模块），逐项落到 DSH SilentEra。

| 功能 | 他们的实现 | 我们 | 状态 |
|---|---|---|---|
| 单实例锁 | `single-instance.ts` | `app.requestSingleInstanceLock()` | ✅ |
| 窗口 + preload | `main.js:9166` | 同姿态（contextIsolation / sandbox / 无 nodeIntegration） | ✅ |
| 窗口尺寸记忆 | `main-window-state.ts` | `settings.json: window` | ✅ |
| 托盘 + 托盘菜单 | `main.js:2884` | `src/main/tray.ts` | ✅ |
| 应用菜单 | `desktop-menu.ts` | `src/main/menu.ts`（Windows 无菜单） | ✅ |
| 系统通知 | `main.js:2968` | 宿主失败时通知 | ✅ |
| 退出二次确认 | `quit-confirmation.ts` | `before-quit` + dialog | ✅ |
| Profile 管理 | `NextProfiles` | 新建/克隆/删除 + 切换（`settings.json`） | ✅ |
| 恢复/回滚 | `NextRecovery`（只备份 3 个文件、只在启动成功打点） | 快照列出 + 一键恢复 + **恢复前自动再打快照** | ✅ |
| 数据备份 | `data-backup.ts` | 作者文件级备份（排除 node_modules） | ✅ |
| 更新检查 | `update-*.ts` + 私有 checker，走 dshdesktop.cn | 可配置源（`SILENTERA_UPDATE_URL`），**不自动安装** | ✅ |
| 内建终端 | `desktop-terminal.ts` + 平台脚本 + 自研 shell | **真 PTY**：node-pty 侧车跑在 Node ABI 上（不绑 Electron ABI） | ✅ |
| 命令执行 | 同上 | `shell-runner`（一次性命令，输出落盘） | ✅ |
| 局域网访问 | `lan-*.ts`：每次启动重写 trustedHosts + 重签证书 | 显式开关 + **证书只生成一次**（SAN 含局域网 IP） | ✅ |
| 开机自启 | `native-desktop.ts` | `app.setLoginItemSettings` + 面板开关 | ✅ |
| 打开数据目录 | `data-directory.ts` | `shell.openPath(dataRoot)` | ✅ |
| 插件安装 | 插件管理器写 4 个受管文件，失败只报 `operation-error` | **事务化**：快照 → pnpm add → 声明进 `dsh.profile.bundles` → 合成树校验 → 失败回滚 | ✅ |
| 能力清单 / preset 映射 | **无此概念** | 官方 `--dump-config` 合成树 + 5 个 preset 归属 | ✅（我们独有） |
| 插件来源清单 | **无** | 按来源列插件（官方/第三方/私有 vendor）+ 原生件/安装脚本风险 | ✅（我们独有） |
| 数据目录选择/迁移 | `data-directory.ts`（选目录 + 迁移） | 未做（需重启 + 复制整个数据根） | ⏳ |
| HTTPS 每启动重签 | `lan-https-certificate.ts` | 我们改成一次性证书（**不继承该缺陷**） | ✅ |
| 提权 / displayless / platform-view / shared-texture / 云遥测 | 见审计 | **按决策砍掉** | — |
| 远程桥（/ios/v1 + cloudflared） | 第三方插件，55.6MB 隧道 | 改为**浏览器可达**（LAN + token，iOS/Android 通用），见 `REMOTE-ACCESS.md` | ✅（不同路线） |