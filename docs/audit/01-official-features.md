# 官方 bundle 带进桌面端的用户功能盘点

> 口径：`dsh.profile.bundles`（`~/.dsh/profiles/desktop/package.json:9-21`）+ 应用清单 `app.asar/package.json:251-282` 的三类 bundle。
> bundle 的行即功能清单，来源是每个包的 `cordis.patch.yml`；seam 来源是 `node_modules/@deepseek-ai/<pkg>/src`。
> 证据强度：✅ = 本人读到代码/清单；⏳ = 未证（`to verify`）。

## 0. 先把规模说清（这些数决定后面的所有短板）

| 事实 | 值 | 证据 |
|---|---|---|
| 内核包数量 | 378 个 `@deepseek-ai/*` | ✅ `ls -d dsh-* | wc -l` |
| 纯 UI 包 | 74 个 `dsh-client-ui-*` | ✅ 同上 |
| 工具包 | 30 个 `dsh-tool-*` | ✅ |
| dsh-base 组合行 | 104 行 insert，0 行打补丁（纯新增，不覆盖别人的行） | ✅ `grep -c "    - id:" dsh-base/cordis.patch.yml` |
| dsh-web-app 组合行 | 121 行 insert + 26 行对既有行打补丁（`^- id:` 顶层行） | ✅ `grep -c "    - id:"` / `grep -c "^- id:"` |
| Web 面上 agent preset | 5 个（standard/chat/ptc/minimal/cordis） | ✅ `dsh-web-app/presets/` |
| UI 组装点（槽） | `ctx.slots.register` 433 处、`ctx.slots.inject` 408 处 | ✅ 全库 grep 聚合 |

关键结构（不是细节，是这层的真相）：`dsh-web-app/cordis.patch.yml:592-597` 明说「agent plane moves behind agent presets」，随后连续 22 个 `- id: …` + `disabled: true`（`:609-707`，全文件 23 处）把 base 的工具行逐个关掉，改由 preset 给每个会话挂载。**所以在 Web/桌面面，功能可见性 = 当前会话选中的 preset，而不是 bundle**。

## 1. 各 bundle 是干什么的

| bundle | 行数 | 类型 | 关键包 |
|---|---|---|---|
| `@deepseek-ai/dsh-base` | 104 | 纯能力（无 UI） | llm / agent / tools / skill / plan-mode / goal / subagent / web / mcp |
| `@deepseek-ai/dsh-web-app` | 121 | 能力 + 大量 UI 槽 | host-webserver / api-controller×7 / 74 个 client-ui |
| `@deepseek-ai/dsh-cua-bundle` | 7 | 能力 + UI 槽 | computer-use / cua-windows / dsh-cua / app-cast |
| `dsh-experimental-voice-input-bundle` | 5 | 能力 + UI 槽 | speech-to-text / sensevoice / deepseek-asr |
| `dsh-experimental-forge-bundle` | 7 | 能力 + UI 槽 | worktree / tool-worktree / forge / forge-session |
| `@deepseek-ai/dsh-experimental-subagent-oar` | 3 | 纯能力 | subagent-oar(codex/claude) + tool-subagent-oar |
| `dsh-community-market` | 1 | 能力 + UI 槽 | 自带 `./client` 入口（插件页四个视图） |
| `@agents-anywhere/dsh-agent-bridge` | 1 | 能力 + UI 槽 | ACP/AAP + meshcall router |
| `@agents-anywhere/dsh-bridge-next` | 1 | 能力 + UI 槽 | 远程控制（手机/Web 看会话） |
| `@agents-anywhere/dsh-tokens-anywhere` | 1 | 能力 + UI 槽 | 把站点模型灌成 `llm-pi-ai` 路由 |
| `@agents-anywhere/dsh-organize` | 1 | **纯 UI** | 插件页「整理」页（自述 zero Host runtime） |

## 2. dsh-base：纯能力层（用户看不到 UI，但所有功能都从这层长出来）

| 功能 | 用户可见行为 | 实现方式 | 短板 | 证据 |
|---|---|---|---|---|
| 对话/模型 | 选模型、聊天、重试 | `ctx.llm` 服务（`dsh-base/cordis.patch.yml:34` llm、`:139` llm-pi-ai、`:99` llm-retry） | 供应商靠行配置，base 里没有任何供应商发现/探测 | ✅ |
| 会话持久化 | 关掉再打开还在、可搜索 | `dsh-session-store`(:40)、`session-persistence-jsonl`(:142,`root: dshHomePath('sessions')`)、`session-query-sqlite`(:166) | 三套存储（jsonl 正文 + sqlite 索引 + storage-json 域）并行，无单一真相 | ✅ |
| 会话标题 | 侧边栏自动命名 | `session-title`(:60) + `session-title-first-prompt-llm`(:67) | 首条 prompt 由 LLM 再生一次，冷启动多一次模型调用 | ✅ |
| 系统提示词 | 模型行为 | `ctx.systemPrompt.section/context`（23 处 section 调用；`tool-web/src/index.ts:416,516`） | 段落靠 `getSectionOrder` 数字排序，插件只能猜先后 | ✅ |
| 工具注册表 | 我能用的工具 | `ctx.tools.register`(77 处)/`include`/`restrict`；`tools`(:542)、`tool-registry-native`(:545)、`tool-registry-ptc`(:548) | 双注册表（原生 + PTC 分页），工具可在两个语义下存在 | ✅ |
| 文件读写 | read/write/edit/apply_patch | `ctx.tools.register(defineTool(...))`：`dsh-tool-fs/src/index.ts:20,78,292` | 每工具各自 defineTool，无统一能力声明 | ✅ |
| Shell | bash/pwsh 命令 | `tool-bash`(:300)/`tool-pwsh`(:304) + `bash-sandbox`(:268)/`pwsh-sandbox`(:274) | 平台分叉写在补丁里（`disabled: process.platform===…`），Windows 只剩 pwsh | ✅ |
| 沙箱/审批 | 危险操作问我 | `sandbox-policy`(:262)、`approval`(:278)、`permission`(:283)、`permission-presets`(:297) | 四个包各持一段策略；`approval` 的 policy 由 `DSH_PERMISSION_MODE` 环境变量决定（`:281`） | ✅ |
| Skills | 加载 office/个性化页等技能 | `ctx.skills.registerProvider`(`dsh-skill/src/index.ts:411`)、`dsh-skill-filesystem/src/index.ts:163`、`tool-skill`(:334)、`upstream-skills`(:339) | provider 注册表分层（global/preset），谁提供哪层只靠注释（`dsh-web-app/cordis.patch.yml:637-644`） | ✅ |
| 斜杠命令 | /goal /compact 等 | `ctx.commands.register`（4 处）+ `dsh-commands`(:342)、`command-feedback`(:345) | 命令与工具成对出现（`command-goal`(:354) vs `tool-goal`(:475)），两处维护 | ✅ |
| 计划模式 | 先出计划再执行 | `dsh-plan-mode/src/index.ts:179` 注入 `tools/systemPrompt/sessionProjections/agents`；`:202,215` 两个 prompt 段；`:312` 注册退出工具 | 服务 + prompt 段 + 投影 + 工具 + 命令五处落地，`inject` 一改就崩 | ✅ |
| Goals | 自动续跑的长目标 | `goal`(:348)、`goal-round-driver`(:351)、`tool-goal`(:475) | 服务留宿主面、命令与工具塞 preset（`:652-659`），跨面边界靠约定 | ✅ |
| Todo | 任务清单 | `tool-todo`(:468)、`repeat-tool-reminder`(:479) | reminder 是硬编码的重复工具提醒 | ✅ |
| 子代理 | 派活给别的 agent | `subagent`(:384)、`agent-team`(:387)、`tool-subagent`(:412)、`tool-agent-team`(:392)、spawn/fork in-process(:395,:400)、`tool-subagent-control`(:407) | 6 个包一个能力；provider 名单在注册表里全局唯一，无法同名并存 | ✅ |
| Workflow / run_code | 写程序调工具 | `ptc-runtime`(:428)、`workflow-ptc`(:431)、`tool-workflow`(:436)、`tool-call-timeout-policy`(:439) | PTC 分页命名空间让「工具存在但不在线上」，发现性差（本会话即 `browser/squad/ui` 全被分页） | ✅ |
| 联网 | 搜/抓 | `web`(:514)、`web-search-deepseek`(:519)、`web-deepseek-api`(:524)、`web-fetch-http`(:527)、`tool-web`(:530)（工具 `web_search`/`web_fetch`） | 搜索只有 DeepSeek 一个实现，换供应商要写新包 | ✅ |
| MCP | 读 MCP 资源 | `mcp-resources`(:536)，工具 `list_mcp_resources`/`read_mcp_resource`（`dsh-mcp-resources/src/index.ts:34,44,54`） | base 只给资源读取；服务器管理在 web-app（见下） | ✅ |
| 后台任务 | 长命令丢后台 | `jobs`(:96)、`tool-jobs`(:308) | 注册表留宿主、`job_*` 控制移 preset（`:618-629` 注释） | ✅ |
| 压缩/上下文 | 长对话不断 | `token-meter`(:373)、`compaction-basic`(:376)、`tool-result-pruner`(:456)、`image-offload`(:465)、`session-checkpoint-policy`(:451) | 5 个包各自策略，谁先跑取决于行序 | ✅ |
| 附件/存储 | 拖文件、附件 | `attachment-local`(:155)、`storage`/`storage-json`/`storage-domain`(:193,:196,:201) | 存储三件套 + 会话三件套，域与路径各写一份 | ✅ |
| 遥测 | 会话事件上报 | `otel`(:216)、`session-telemetry-otel`(:232)，`mode: DSH_TELEMETRY_MODE||'FEEDBACK_ONLY'`、endpoint 硬编码 `https://dsh-otel-collector.deepseeksvc.com/v1/logs`（`:235,239`） | **默认开、指向别人域名、配置只能靠环境变量** | ✅ |
| 账号/凭据 | 登录、保存 key | `authorization`(:117)、`deepseek-account`(:120)、`deepseek-auth`(:126)、`credentials-local`(:129)、`cli-account`(:253) | 5 个包，凭据写本地文档；无统一「谁能读凭据」的能力声明 | ✅ |
| 插件/配置自管 | 插件页、改配置 | `plugin-manager`(:20,`disabled: !!js "!ctx.get('profileContext')"`)、`config-editor`(:105)、`settings`(:109) | base 里这三行靠 `!!js` 谓词才活，profile 外一律死 | ✅ |
| 远程/网关 | 外部程序连进来 | `api-gateway`(:52)、`remote-access`(:57)、`typert`/`typert-loader`(:46,:49)；实现 `webCtx.webServer.registerUpgrade`（`dsh-api-gateway/src/index.ts:286`） | 服务即 API：Typert 把 Cordis 服务直接暴露成 Remote 调用，API 面自动膨胀 | ✅ |

## 3. dsh-web-app：真正给用户看的这层

| 功能 | 用户可见行为 | 实现方式 | 短板 | 证据 |
|---|---|---|---|---|
| Web 服务器/连接 | 本机 54276 打开 UI | `webserver`(:202,`host: ctx.webStartup.host ?? '127.0.0.1'`)、`connection`(:265,`trustedHosts`)、`authentication-token`(:275) | 端口/host 由启动期 `web-startup`(:191) 决定，改配置要重启 | ✅ |
| 客户端模块/热更新 | 装插件即时出现 UI | `modules`(:250)、`client-hmr`(:241)、`script-realm`(:255)/`script-realm-iframe`(:258) | 插件 UI 在**同进程/iframe 里跑任意 JS**，无语义隔离；模块加载失败只表现为白屏 | ✅ |
| 会话/工作区/设置 API | 侧边栏、设置页有数据 | `api-session-controller`(:129)、`api-workspace-controller`(:181)、`api-settings-controller`(:164)、`api-job-controller`(:140)、`api-workspace-files`(:146) | 7 个 controller 各自开路由，RPC 面与 UI 面不同步（`tool-session-control` `:134` 行 + `:136` `disabled: true`：工具关掉、路由照开） | ✅ |
| 侧边栏面板 | 文件/终端/浏览器/文档预览 | `ui-sidebar`(:337)、`ui-sidebar-files`(:380)、`ui-sidebar-terminal`(:377)、`ui-sidebar-browser`(:373,**仅 desktop**)、`ui-sidebar-documentpreview`(:369)、`ui-sidebar-right`(:341) | 面板是独立包，槽名靠字符串；浏览器面板随 profile 名开关（`:375`） | ✅ |
| 终端 | 右下开终端 | 只有宿主 `api-terminal-controller`(:144)；`terminal_open/send/…` 工具在**未启用的** `dsh-experimental-terminal-bundle/cordis.patch.yml:15` | **UI 在、工具不在**：本 profile 里模型没有 terminal_* 工具 | ✅ |
| 聊天/工具卡 | 气泡、工具调用可见 | `ui-chat`(:421)、`ui-conversation`(:412)、`ui-tool`(:435)、`ui-attachment`(:428)、`ui-file-drag`(:431)、`ui-trajectory`(:590) | 每包自己 `slots.inject('conversation.chat.flow'…)`（`dsh-client-ui-chat` 内 7 处），槽名即契约 | ✅ |
| 设置 | 通用/模型/账号/子代理/搜索/外壳日志 | `ui-settings`(:383) + `ui-settings-general`(:386)、`ui-settings-models`(:398)、`ui-settings-account`(:158)、`ui-settings-subagent`(:577)、`ui-settings-web-search`(:580)、`ui-settings-shell`(:571)、`ui-settings-session-log`(:556) | 10 个 settings 包，`settings.general.group.*` 槽出现 17 次，页内分组名硬编码 | ✅ |
| 计划/目标/任务/日程 UI | 计划面板、目标条、日程 | `ui-plan`(:584)、`ui-goal`(:530)、`ui-jobs`(:516)、`ui-schedule`(:521) | 每个都是「先有宿主服务、再有 UI 包」，缺一即功能消失（如 `dsh-tool-schedule` 只在 preset 里） | ✅ |
| 子代理/团队 UI | 子会话树、任务板 | `ui-subagent`(:503)、`ui-agent-team`(:500)、`ui-workflow-run`(:486) | 与 `team_task_*` 工具成对，UI 不校验后端是否挂上 | ✅ |
| 模型/权限/预设选择 | 输入框下的选择器 | `ui-model-selection`(:540)、`ui-permission-presets`(:543)、`ui-agent-preset`(:548)、`ui-entry-customization`(:553) | 预设选择器即功能开关，用户改预设会静默改变可用工具集 | ✅ |
| Office 文档 | 生成/预览 Word/Excel/PPT | `office-kit`(:345,`outputDirectory: dshHomePath('office-kit','outputs')`)、`skill-office`(:362,`name = 'skill-office'` 见 `dsh-skill-office/src/index.ts:45`)、`workspace-dependencies`(:356,仅 desktop)、`ui-sidebar-documentpreview`(:369) | 依赖 Python runtime（`DSH_PRIMARY_RUNTIME`），非 desktop profile 直接 `disabled`（`:357`） | ✅ |
| MCP 自定义服务器 | Connectors 页加 MCP | `mcp-manager`(:171)、`mcp-account`(:177)、`ui-connector-account`(:409) | 与 base 的 `mcp-resources` 分居两 bundle，能力一半一半 | ✅ |
| 主题/语言/快捷键 | 换肤、切中文 | `ui-theme`(:288)、`client-locale`/`locale`(:291)、`shortcuts`(:294)、`ui-shortcuts`(:297) | 桌面壳另有 1,087 行 `native-theme.ts` 自成一套（见 00 报告） | ✅ |
| 消息反馈/导出/打开方式 | 点赞、导出日志、在别的 app 打开 | `message-feedback`(:66)、`session-log-download`(:72)、`open-in-app`(:78)+`ui-open-in-app`(:89)、`ui-file-actions`(:85)、`ui-context-menu`(:87) | 三条壳层 IPC 通道无消费方时照样注册 | ✅ |
| 工作区变更/交付物 | 改动清单、产物文件 | `workspace-changes`(:452)、`deliverable-file-references`(:441)、`ui-deliverables`(:447)、`ui-workspace`(:472) | 交付物引用靠字符串路径解析，无 schema | ✅ |
| 推荐卡 | 回答下方一张卡 | `action-cards`(:458)+`ui-action-cards`(:460)、`creation-recommendations`(:462)+(:464)、`plugin-recommendations`(:466)+(:468) | 三套「推荐」各一个服务 + 一个 UI 包，职责重叠 | ✅ |
| 产品遥测 | 桌面端用量上报 | `desktop-product-telemetry`(:41,`disabled: !!js "ctx.get('profileContext')?.name !== 'desktop'"`)、`product-analytics`(:53)，endpoint 取 `DSH_PRODUCT_ANALYTICS_OTLP_URL`（`:51`） | 只在 desktop profile 活；端点由环境变量注入，用户不可见 | ✅ |
| 聊天记录导入 | 导入 DeepSeek 旧对话 | `deepseek-chat-import`(:563) | 一次性迁移代码长期挂在组合里 | ✅ |

## 4. 三个 experimental bundle（默认 OFF，profile 手动打开才在）

| 功能 | 用户可见行为 | 实现方式 | 短板 | 证据 |
|---|---|---|---|---|
| CUA（电脑操作） | 让模型点鼠标、看屏幕、跑 cua 程序 | `dsh-cua-bundle/cordis.patch.yml:2` `computer-use` 只做 provider 注册表（`dsh-computer-use/src/index.ts:37-48` 单槽位、重复注册即 throw）；`:10-15` 平台二选一（win32→`dsh-cua-windows`）；`:16` `dsh-cua` 注册工具：`cua/tool-registration.ts:109-116` raw 模式 `ctx.tools.register`，`:156-169` ptc 模式挂 `cua_run_code` 到 ptc 私有注册表 | **只有 `agentPreset: ptc` 才拿到 `cua_run_code`**（`:9,15,116`）；单 provider 槽位 ⇒ 同机不能并存两套 CUA | ✅ |
| CUA 预览/动画 | 屏幕上的鼠标轨迹叠加层 | `app-cast`（`:20-22`，`inject: [cuaPreviewPreference]`，`dsh-app-cast/src/index.ts:95` `slots.inject('shell.overlay')`）、`frame-forwarding`（`:18`）、`cua-animations`（`:23`） | 三个包叠同一个 overlay 槽，顺序无约束 | ✅ |
| CUA 客户端槽 | 工具卡里的 cua 视图、输入框旁按钮 | `dsh-cua/src/client/actions/register.ts:47` `tool.call.toolview`；`dsh-cua/src/client/mount.ts:57` `conversation.composer`、`:85/:88` `plugins.bundle.config/activation`、`:91` `shell.overlay`、`:113` `conversation.session.panel.activity.icon`（共 6 槽） | 一个包同时占三处 UI，靠 `plugins.bundle.config` 自述配置页 | ✅ |
| 语音输入 | 按住说话，转文字进输入框 | `voice-input-bundle/cordis.patch.yml:2-14`：`speech-to-text` 注册表（`defaultProvider: auto`、`autoOrder: [deepseek-asr, sensevoice-local]`）、sensevoice 本地（`dataRoot`）、deepseek ASR、`:13` api 路由；`:15-16` `ui-voice-input` → `experimental-client-ui-voice-input/src/client/mount.ts:65` `slots.inject('conversation.input.activity')`，另 `:68/:71` 自配 `plugins.bundle.config/activation` | `auto` 保留 id、`autoOrder` 非空才能在没指定时选一个（`dsh-experimental-speech-to-text/src/index.ts:63-67`）；本地模型是否需下载 ⏳ | ✅/⏳ |
| Forge / 工作树 | 开工作树、看变更、发 PR | `forge-bundle/cordis.patch.yml:2-3` `WorktreeService extends Service`（`dsh-experimental-worktree/src/index.ts:102`）+ `:148` `sessionProjections.register(worktreeProjection)`；`:4-5` `enter_worktree`/`exit_worktree`（`dsh-experimental-tool-worktree/src/index.ts:45,72`）；`:6-11` forge 注册表 `forge.register`（`dsh-experimental-forge/src/index.ts:166`）+ github/gitlab；`:12-13` forge-session 命令；`:14` `client-ui-forge` 面板：`dsh-experimental-client-ui-forge/src/client/mount.ts:507-537` 占 `conversation.session.panel.section`、`.environment.row`、`sidebar.right.pane.tab` 三类槽、6 次 `slots.register` | 工作树是「服务 + 投影 + 两工具 + 前端面板」四件套；forge 供应商同名唯一；面板槽多而命名分散 | ✅ |
| OAR（外部 agent） | 让 Codex / Claude Code 干活 | `subagent-oar/cordis.patch.yml:8-25`：两个 provider 行（`runtime: codex` / `claude`，`launchArgs` 里写死 `sandbox_mode="workspace-write"`、`--permission-mode acceptEdits --permission-prompts none`）；`:26-31` `tool-subagent-oar` 把 `codex/claude` 映射到 provider 名 | **权限姿态写死在 patch 注释与参数里**；外部 CLI 未装时 fail 在启动期而非加载期 ⏳ | ✅/⏳ |

## 5. 可选 / 第三方 bundle（manifest `optionalBundles:266-275`，默认 OFF）

| 功能 | 用户可见行为 | 实现方式 | 短板 | 证据 |
|---|---|---|---|---|
| 社区市场 | 插件页里 Discover/Installable/Installed/Sources 四视图，装/停/更/卸 | `dsh-community-market/cordis.patch.yml:1-3` 单行；包自带 `./client` 入口（`package.json` `exports["./client"]`）与 `lib/host/routes`；README 声明 **renderer 不发送包名/包管理器命令**，由 Host 解析 | **列表≠安全审查**（README 明说）；与 `dshmarket` 互斥（`exclusiveBundles:276-281`）；四视图与官方插件页功能重叠 | ✅ |
| Agent Bridge | 别的程序/脚本连进 DSH 会话 | 单行包；README：内嵌 `meshcall-router` on 127.0.0.1，`0600` 双 API-key 文件，挂 `aap.v1.Agents/Sessions`、`aa.dsh.bridge.v1.Acp`，发布 `~/.agents-anywhere/dsh-agent-bridge/endpoints/<id>.json`；另有 ACP/AAP over stdio | 同时开 HTTP 路由 + stdio 两种协议面；`0600` 文件即唯一信任边界；`client` 入口让它在插件页也能自配 | ✅ |
| 远程控制（bridge-next） | 手机/平板看会话、续聊、审批 | 单行包 + `dsh.client`（inject `ui-slots/client-connection/ui-sidebar`）；README：需本机 Connector 常开、可自建服务端 | 依赖外部 Connector 进程（未启动即功能全废，只能在「启动前诊断」里看错误码） | ✅ |
| Tokens Anywhere | 账号登录即得到多厂家模型，页面看余额/用量 | 单行包 + `dsh.client`（inject 7 个 UI 包，含 `ui-settings`/`ui-plugin-manager`）；README：把站点模型灌成 `llm-pi-ai` 路由，refresh token 存 `.credentials.yaml`(0600) | 它直接改 `llm-pi-ai` 路由表 → 与用户手配的 provider 抢同一命名空间 ⏳ | ✅/⏳ |
| Organize 整理 | 插件页多一个「整理」页：分类、拖拽、批量开关 | 单行 `cordis.patch.yml`，但 `package.json` 只有 `dsh.client`（无 host 行）；README 自述 pure-frontend、zero Host runtime | 纯前端却要写一个 host 空行才能被当 bundle 装；分类存 `localStorage`（换机即丢） | ✅ |

## 6. 直接回答三个分类问题

**纯能力（无任何 UI 槽）**：`dsh-base` 的 104 行（工具/沙箱/审批/压缩/网关/遥测/存储）、`dsh-experimental-subagent-oar`（3 行全是 provider + 工具）、voice 的前 4 行、forge 的前 6 行。

**加 UI 槽**：整个 `dsh-web-app`（74 个 `client-ui-*`，靠 `ctx.slots.register/inject` 拼装）、`cua-bundle`（3 处槽 + `shell.overlay`）、voice（1 处 `conversation.input.activity`）、forge（`client-ui-forge` 面板）、market / agent-bridge / bridge-next / tokens-anywhere / organize（全部声明 `dsh.client`）。

**可选 / 实验性 / 默认关**：manifest `optionalBundles`（`app.asar/package.json:266-275`，8 个：community-market、dshmarket、bridge-next、tokens-anywhere、organize、agent-bridge、subagent-oar、im-bundle）+ `profileOnlyBundles`（`:263-265` `client-ui-sidechat`）+ `exclusiveBundles`（`:276-281` market 与 dshmarket 二选一）。三个 experimental bundle（cua / voice / forge）不在 optionalBundles 里，但**不在 base/web-app 的组合里**，只有 profile 显式列出才生效——本机 profile 正是把它们全打开了（`~/.dsh/profiles/desktop/package.json:9-21`）。

## 7. 这层的系统性问题（比单个包的短板重要）

| # | 问题 | 证据 |
|---|---|---|
| 1 | **能力 = 行的开关，关行靠 id 字符串**：Web 面把 base 22 个工具行逐个 `disabled: true`，改 id 即静默改能力 | `dsh-web-app/cordis.patch.yml:592-707` ✅ |
| 2 | **双平面（host plane / preset realm）靠注释与约定判定**，无类型约束；判错的具体后果写在注释里（`run_in_background answered "background jobs unavailable"`） | 同上 `:603-626` ✅ |
| 3 | **组合里嵌 JS 表达式**：base 16 处、web-app 18 处 `!!js`，平台/环境/`profileContext` 全写成表达式，配置文件无法覆盖，也没法静态审计 | `grep -c "!!js"` ✅ |
| 4 | **UI 契约是槽名字符串**：433 `slots.register` + 408 `slots.inject`，无 schema、无版本；插件写错名字只表现为「面板不出现」 | 全库聚合 grep ✅ |
| 5 | **能力被切碎到 bundle 边界**：MCP 一半在 base 一半在 web-app；终端 UI 在 web-app 而终端工具在未启用的 terminal-bundle；schedule 服务在 web-app 而 `schedule_*` 工具只在 preset | ✅ |
| 6 | **遥测默认开且指向自有域名**，用户侧只能改环境变量 | `dsh-base/cordis.patch.yml:235,239` ✅ |
| 7 | **敏感能力（CUA/shell/凭据/外部 CLI）与普通插件同进程同权限**，安装期无能力清单、无签名 | 04 报告 + market README（「installed plugins run locally with the user's permissions」）✅ |

## 8. 未证清单（`to verify`）

1. sensevoice 本地模型是否需首次下载、下载失败时 voice 入口是否可用 ⏳
2. `dsh-tool-schedule` 已在 `standard.patch.yml` 里挂载，但本会话工具目录未见 `schedule_*` ⏳（疑为子会话工具面裁剪）
3. `dsh-community-market` 的 host 路由具体路径无法枚举（asar 不能列目录）⏳
4. Tokens Anywhere 与用户手配 `llm-pi-ai` 路由的冲突语义 ⏳
5. `dsh-experimental-forge-github/gitlab` 的凭据读取方式与 token 存放位置 ⏳
6. `@agents-anywhere/*` 的 host 侧实现只能读 README/package.json（`lib/*.js` 在 asar 内无法 grep）⏳
