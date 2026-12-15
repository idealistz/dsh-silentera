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