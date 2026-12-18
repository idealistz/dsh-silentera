# 壳的能力，按官方的方式做（插件，不是自制面板）

## 一、为什么不做自制控制面板

官方桌面端的控制面**不是壳画的**：窗口加载官方 Web UI，设置页、插件管理、会话都在内核里；
壳只在启动时用 patch **插入自己的插件行**（现值桌面端插入 `desktop-next-webserver`）。

## 二、目标形态

```
DSH SilentEra.exe        ← Electron 壳：窗口、托盘、宿主监护、更新
        │ spawn
        ▼
dsh 内核（profile）
        ├─ @deepseek-ai/*               官方能力
        └─ dsh-silentera-shell          壳能力插件
              ├─ 宿主半边：/api/silentera/* 路由 + silentera_status 工具
              └─ 客户端半边：settings.section 区块（浏览器名册收录）
```

## 三、已实现并验证（可复现）

| 项 | 验证方式 | 结果 |
|---|---|---|
| 宿主半边 4 条只读路由 | 起内核后 curl | `status` / `profiles` / `backups` / `layers` 均 200 |
| 内核工具 `silentera_status` | 观察启动日志 | 无 `tool registration skipped`，注册成功 |
| 客户端半边被名册收录 | 取首页 `__DSH_BOOT__` | 出现 `plugins/??…silentera-shell/client.js&rev=…` |
| 客户端代码随包下发 | 按名册地址取 combo 包 | HTTP 200，包内 `settings.section` 5 处、`silentera` 6 处 |

## 四、插件清单（最小实现）

| 文件 | 作用 |
|---|---|
| `package.json` | `dsh.bundle.patch` / `dsh.client` / `exports../client` / `dsh.engines.dsh` |
| `cordis.patch.yml` | `- insert: [{ id: silentera-shell, name: dsh-silentera-shell }]` |
| `index.js` | 宿主半边：路由 + 工具，全部只读 |
| `client.js` | 客户端半边：`__ModuleLoader__.load` + `slots.inject('settings.section')` |

## 五、踩到的内核契约（后续复用）

1. 工具的完整形状是 `name/host/description/parameters/`**`output.schema`+`output.render`**`/execute`，缺 `output` 会在渲染阶段抛错并连带整个 `apply` 失败；
2. `apply` 内任何一处抛错会拖垮同插件的其它能力 → 分块 try/catch；
3. 浏览器名册按**启动图（__DSH_BOOT__）**编队，真实取件地址是 `plugins/??<ids…>&rev=<hash>`，不是 `/plugins/<id>/client.js`；
4. Profile 是否存在**以 `package.json` 为准**，空目录会被内核判定为不存在。
## 六、端到端验证（官方 UI，已在真实运行中确认）

| 项 | 证据 |
|---|---|
| 应用由任务拉起并加载官方 UI | `logs/shell.log`: `host ui loaded`；`host.log`: `dsh web: http://127.0.0.1:…` |
| 官方设置页出现「SilentEra」区块 | 截图 `docs/screenshots/official-ui-silentera-settings.png` |
| 区块内容来自壳插件路由 | 页面显示 `DSH SilentEra · 数据根 … · 运行 129s`（`/api/silentera/status` 返回体） |
| 官方插件页正常 | 截图 `docs/screenshots/official-ui-plugins.png` |

### 启动依赖的两个环境事实（已修复）

1. 内核 `node-addon-require-builtin` 只接受特定 Electron 指纹（43/44/44.7/44.11.5/45.0.0-alpha.6），本机 Electron 45.7.0 会被拒 → 宿主改由系统 Node 运行；
2. 本机任务上下文启动 Electron GUI 必须带 `--no-sandbox`，并给宿主独立 `TMP/TEMP`（`.data/tmp`）以避开 `spill-local` 的 `mkdtemp EPERM`。
## 七、写入与终端接口（本轮完成）

| 路由 | 方法 | 鉴权 | 功能 |
|---|---|---|---|
| `/api/silentera/status` | GET | anonymous | 宿主 PID、数据根、当前 profile、运行时长 |
| `/api/silentera/profiles` | GET | anonymous | profile 列表与当前 profile |
| `/api/silentera/backups` | GET | anonymous | 快照列表 |
| `/api/silentera/layers` | GET | anonymous | 用户层补丁 |
| `/api/silentera/update` | GET | anonymous | 检查更新源 |
| `/api/silentera/backup` | POST | required | 创建快照 |
| `/api/silentera/backup/restore` | POST | required | 恢复快照（自动先生成安全快照） |
| `/api/silentera/profiles/create` | POST | required | 新建 profile |
| `/api/silentera/profiles/clone` | POST | required | 克隆 profile（只复制作者文件） |
| `/api/silentera/profiles/delete` | POST | required | 删除 profile（禁止删当前） |
| `/api/silentera/install` | POST | required | 事务化安装（快照 → pnpm add → 声明 bundle → 失败回滚） |
| `/api/silentera/exec` | POST | required | 一次性命令，输出落盘 |
| `/api/silentera/pty` | WS upgrade | required | node-pty 交互终端（类似 xterm） |

官方设置页「SilentEra」面板已接入上述能力（Profile 列表/新建、快照/恢复、安装插件、更新检查、命令执行）。
实测：POST backup 200 并出现在列表；profiles create/clone/delete 全 200；install 失败时 `rolledBack:true` 且 profile 逐字节一致；exec 返回 `exit=0`；PTY WebSocket 输出 `PTY_VIA_PLUGIN`。
