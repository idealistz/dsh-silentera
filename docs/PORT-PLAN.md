# 官方桌面端功能移植清单（对齐 00-shell-features.md）

> 目标：把现值 `dsh-desktop-next` 壳的全部用户可见功能搬到 DSH SilentEra，按批次交付，不重复造轮子。

| 批次 | 功能（它们有、我们做） | 来源模块 | 状态 |
|---|---|---|---|
| 1 | 托盘 + 托盘菜单 | `native-desktop.ts` / `main.js:2884` | 本批 |
| 1 | 系统通知（宿主失败/就绪） | `main.js:2968/2990/3008` | 本批 |
| 1 | 应用菜单（macOS 原生；Windows 隐藏标题栏） | `desktop-menu.ts` / `main.js:2914` | 本批 |
| 1 | 窗口尺寸/位置记忆 | `main-window-state.ts` | 本批 |
| 1 | 退出二次确认 | `quit-confirmation.ts` | 本批 |
| 1 | 主题跟随系统（暗/亮） | `native-theme.ts`（我们交回内核 theme.register） | 本批（仅窗口底色） |
| 2 | Profile 新建/删除/克隆 | `NextProfiles` | 待做 |
| 2 | 数据目录选择 / 迁移 / 备份 | `data-directory.ts` `data-backup.ts` `program-directory.ts` | 待做 |
| 3 | 更新检查（无签名先只提示） | `update-*.ts` + `update-checker` | 待做 |
| 3 | 恢复/回滚（配置 + 安装事务） | `NextRecovery` | 部分（安装事务已做） |
| 4 | 命令面板（非交互 PTY） | `desktop-terminal.ts` | 已完成（PTY 待做） |
| 4 | 局域网访问（HTTPS + trustedHosts） | `lan-*.ts` | 待做 |
| 3 | 开机自启 / 单实例参数转发 | `single-instance.ts` | 待做 |