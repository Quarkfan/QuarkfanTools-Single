# 安全说明

## 1. 保护目标

- MODEL PROVIDER API Key、飞书 App Secret、企业微信 Bot Secret、OAuth 状态、连接器凭据和 Skill 市场 Token。
- 不同机器人之间的身份、消息、会话和 Skill 数据。
- 用户导入的 Skills、知识文件和会话附件。
- 主机文件系统免受非授权 Agent 访问。

## 2. 当前控制

- 配置文件以本机权限 `0600` 保存。
- 主进程启动和运行中会检查远端授权开关；`Auth=open` 继续运行并重置网络不可达累计，`Auth=close`、格式异常或 HTTP 异常会关闭应用，单次网络不可达只累计不立即关闭。
- 凭据、状态、workspace 和发布产物均不应提交到 Git。
- 每个机器人使用独立 IM CLI 配置、连接器配置、Claude home、会话状态和 workspace。
- 每个机器人只映射明确授权的 Skills。
- 每个机器人只挂载明确授权的能力引用；自定义应用导入后默认不授权给任何 Bot。
- 套件挂载只表示该 Bot 可见该能力包，不自动继承底层 Skill、自定义应用或 MCP 的执行权限；套件进入 Agent 上下文前仍必须与 Bot 实际授权求交集。
- Bot 命令映射只能指向当前 Bot 已授权且 policy 允许命令调用的能力；系统保留命令 `/new`、`/continue`、`/owner`、`/help` 不允许被覆盖，命令名和别名冲突必须在配置 UI 中提示管理员处理。
- 定时任务只能在当前 Bot 已授权且 policy 允许定时调用的范围内调用目标能力，不允许通过任务定义绕过命令或能力授权边界。失败运行会向任务投递 chat 发送告警，但告警发送失败不能改变原始运行状态。
- MCP 服务只能来自本地配置，不允许通过聊天即时创建并执行；未授权 MCP 不进入当前 Bot 的 Agent 上下文。HTTP / SSE MCP 目前只允许保存 URL 和展示诊断，不会注入 Agent、命令或定时任务。
- 内置默认 Playwright MCP 会随每次 Agent 会话注入，提供网页访问、点击、表单、网络请求查看和截图工具。它使用隔离 headless 浏览器会话，不复用用户日常浏览器 profile 或登录态；产物写入当前会话 workspace 的 `.playwright/`，受会话清理边界管理。
- Browser Agent Runtime 使用内置 `browser-tools` Skill 和 `BROWSER_AGENT_TASK` 协议接入 browser-use。Skill 不能直接启动浏览器、Chrome、Playwright 或 Python runtime；主进程会先检查 Bot 授权、Owner 审批、Provider 兼容模式和 browser-use runtime 可用性。默认 `isolated` 模式使用 QuarkfanTools 受控 browser-use profile，并按 Bot / Skill / chat_id / sender_id 持久化到 `.browser-agent-sessions/`，用于多轮复用登录态；该目录仍属于运行态数据，不应暴露给 Skill 任意读取或导出。`managed-browser` 也使用该独立 profile，但通过用户本机 Google Chrome 拉起可见窗口，不能读取用户日常 Chrome 数据；它只有在用户明确要求拉起可见浏览器、内置浏览器或托管浏览器时才允许使用，用户未明确要求时 Runtime 必须强制降级 `isolated`。`user-chrome` 仅在用户明确要求复用本机浏览器状态时使用。扫码、OAuth、SSO 或企业微信登录必须通过 `authentication.flow:"external-wait"` 标识，会保活受控浏览器会话，以便用户扫码后下一轮继续使用同一 profile；账号密码、短信码、当前页面验证码登录应分别使用 `credential-login`、`otp-assisted` 或 `captcha-assisted`，不得仅因 `/login` 或页面标题“登录”触发扫码续跑。使用可见 Chrome 前必须提醒用户执行期间不要操作电脑；提交、付款、删除、发布、发送消息、权限或密钥变更等敏感动作必须停在最终按钮前，先回传操作过程视频，再通过 Owner 交互卡片确认，不能因为已有登录态或任务启动审批已通过而跳过最终动作二次确认。Owner 通过后 Runtime 构造 `approvalContinuation` 并交回 browser-use Agent 复用同一 session 继续完成原始目标；Runtime 不写具体客户系统字段校验或点击逻辑。任务产物写入当前会话 `.browser-agent/` 目录，返回给飞书用户时应附带操作过程视频和文字摘要，不暴露本机绝对路径。安装包不再内嵌 Chrome for Testing，Chrome 是客户机器唯一外部前置；Python、browser-use 和 ffmpeg runtime 仍必须随包提供。
- 魔表等用户名密码登录型 Browser Skill 必须把凭据视为当次会话敏感输入：Skill 和文档不得内置真实用户名、密码或测试凭据；用户未在当前需求中提供时必须先索取；Runtime 不应把密码写入知识库、Skill 文件或普通结果。验证码识别只能使用当前页面可见截图或已经加载的 DOM 图片，不得单独访问验证码图片地址、复制验证码 URL、新开标签页或主动刷新页面取码，避免验证码刷新和误登录。多模态识别明显不可靠、连续识别不正确或无法确认验证码时，可以把当前验证码近景截图发给原始用户请求人工输入；该人工验证码只用于当前页面提交，不应持久化到 Skill、知识库、文档或普通日志。验证码连续失败必须有限停止并截图说明，不得无限撞码。
- 删除本地导入 Skill 时同步撤销所有机器人对该名称的授权，避免同名市场或内置 Skill 自动继承权限。
- Skill 导入冲突解决只在主进程分析受管本地 Skill 目录后执行；“自己编辑”仅打开用户选择的源目录 `SKILL.md` 和已发现的既有本地 `SKILL.md`，不接受渲染层传入任意文件路径。
- GUI 打开资源所在目录只允许已发现的 Skill、自定义应用和套件。渲染层只传资源类型和 ID，主进程重新解析目录，不接受任意路径打开请求。
- Owner 人工请求只接受配置的 Owner open_id 发出的处理指令；待处理请求按机器人隔离保存。
- Claude sandbox 默认拒绝其他机器人和全局 Skill 路径，只放行当前执行所需目录。
- 当前 Bot 的 lark-cli 状态目录和 Bot 专属 HOME 需要读写以保存锁文件、缓存、日志、OAuth 加密材料和降级后的主密钥；sandbox 仅拒绝其他 Bot 的状态与 workspace。
- lark-cli 子进程统一设置 `HOME=state/bots/<bot-id>/lark-home`，官方用户态 OAuth 加密材料和 `master.key.file` 因此位于当前 Bot 状态目录下。Agent sandbox 不再放行真实 macOS 用户全局 `~/Library/Application Support/lark-cli/`。
- 飞书 CLI 二进制可由 Bot 显式路径或本机已安装 `lark-cli` 覆盖内嵌版本，但运行环境仍使用当前 Bot 的隔离 HOME 和配置目录。管理员只能使用可信官方 CLI；未知来源的本机 `lark-cli` 会获得当前 Bot 的隔离凭据环境。
- 受控飞书文件 helper 只按当前 Bot 和当前会话物化缓存文件。全局 `state/file-cache` 仍由主进程管理，Agent 不获得直接读取全局缓存目录的权限。
- “上下文免艾特回复 Beta”是 Bot 级显式开关，默认关闭。开启后只扩大该 Bot 对无 mention 飞书群聊消息的判断面，不扩大 Skill、MCP、自定义应用、连接器或文件系统权限；未判定为自身职责时 Runtime 静默，不应发送处理中表情、长任务提示或最终回复。
- 历史消息补处理 Beta 只对正在运行的飞书 Bot 开放，使用该 Bot 自己的隔离 lark-cli 身份和已记录 chat 游标拉取消息，不扫描未知会话。补拉到的消息仍经过 mention 路由、Beta 职责判断、去重和 Bot 授权边界；游标只保存 chat、最后消息 ID 和时间，不保存消息正文，并可在存储管理中单独清理。该能力依赖飞书历史消息接口和现场权限，不应视作正式离线消息兜底。
- 企业微信 Provider 因官方能力限制暂时封闭。历史 Bot ID / Secret、轮询 Chat ID、事件桥命令等配置会保留，但当前版本不会启动监听、轮询、聊天列表获取、CLI 缓存初始化或企业微信投递路由。
- 结果投递路由会把最终回复复制到另一个平台 chat，属于显式跨平台数据流；当前企业微信投递目标被封闭，避免错误配置把结果发送到不可控或不稳定的企业微信会话。
- 自定义应用的受控投递请求只能引用当前 Bot 已启用的 `deliveryRoutes[].id`。自定义应用输入上下文只包含路由摘要，不包含 `chat_id`、App Secret、OAuth 状态或任意发送接口；Runtime 必须在主进程内二次校验 routeId、provider 和文本内容后再发送。
- Agent workspace 中的 `qft-cli` wrapper 只按 `.quarkfan/cli-channels.json` 中的授权 channel 路由，并拒绝登录、初始化和 keychain 降级等凭据命令。企业微信相关初始化和轮询能力当前不允许由聊天消息、Agent 或 UI 动态触发；后续若重新开放，仍必须由管理员在应用配置页显式启用并保持 Bot 隔离。
- Runtime 会检测 Claude Bash tool use 中裸调 `lark-cli drive +download`、`drive +export` 或经 `./qft-cli lark drive +download/+export` 绕行的行为并中止，避免绕过受控 helper、Bot 缓存索引和下载前命中治理。
- macOS Claude sandbox 允许访问系统 trustd，使内置 Go CLI 能校验受控网络代理的 TLS 证书；仍禁止 Agent 执行 unsandboxed 命令。
- `video-tools` Skill 只使用安装包内嵌 arm64 ffmpeg/ffprobe，sandbox 只读放行 `runtime/ffmpeg/<arch>` 并要求输出写入当前会话 workspace。它不授予网络、IM 凭据或跨 Bot 数据访问权限；处理不可信视频仍属于本地媒体解析面，后续升级 ffmpeg runtime 时必须同步做打包验证。
- Skill 市场限制为 HTTPS，避免依赖系统 SSH/Git 配置。
- Office ZIP 预处理限制为最多 5,000 个条目和 200 MB 解压体积。
- 会话清理默认保留配置、飞书授权和用户 Skills。
- 全局文件缓存由主进程管理并记录获准 Bot；Agent sandbox 不直接开放全局缓存目录。
- 存储管理将会话数据和全局文件缓存分开清理，避免用户清理上下文时误删长期复用缓存，或清理缓存时误删会话记录。
- 一键排障包由主进程生成，包含脱敏配置、运行快照、日志和诊断摘要。字段名包含 Secret、Token、API Key、Password、Authorization 等的值会递归脱敏；但日志仍可能包含用户消息正文、文件名、chat id 或错误详情，高敏环境中应先由客户审阅后再外发。
- 完整配置导出/导入是单独的高风险支持工具，入口放在使用手册最下端，不替代默认脱敏排障包。完整配置导出必须由用户逐条确认风险后才允许保存；导出的 JSON 不脱敏，会包含配置中的 MODEL PROVIDER API Key、飞书 App Secret、企业微信 Bot Secret、Skill 市场 Token、MCP 环境变量、投递 chat_id、Owner open_id、命令、定时任务和能力授权等信息。导入前必须提示会覆盖本机配置，并先备份当前 `config/local.json`。该能力只迁移配置，不迁移 OAuth 状态、lark-cli HOME、Keychain 降级密钥、会话、缓存、日志或资源目录。
- 用户可见工作进度只展示工具类别和状态，不输出模型私有推理、原始工具参数或凭据。

## 3. 重要风险

### Agent 工具权限

Claude Agent 允许 `Read`、`Write`、`Edit`、`Glob`、`Grep`、`Bash`、`Skill`，并采用 `bypassPermissions`。这意味着交互确认不是主要安全边界，必须持续依赖 sandbox、目录授权和机器人隔离。任何扩大允许路径的修改都需要安全审查。

macOS 上启用 `enableWeakerNetworkIsolation` 会开放对 `com.apple.trustd.agent` 的访问，以支持 lark-cli 等 Go CLI 在 sandbox 网络代理下验证 TLS。该能力比默认网络隔离更弱，存在额外数据外传面；不得同时允许 unsandboxed 命令，且应继续限制可访问目录和外部能力。

`state/bots/<bot-id>/lark-home/Library/Application Support/lark-cli/` 是当前 Bot 的 lark-cli 安全存储目录，包含该 Bot 的用户态 OAuth 加密凭据和 `master.key.file`。该目录随 Bot 状态隔离，不能授权给其他 Bot 或全局 workspace。

### 远端授权可用性

远端授权门禁对明确拒绝保持 fail-closed：`Auth=close`、格式异常或 HTTP 异常会退出应用。网络不可达采用持久累计宽限，状态写入 `state/auth-gate.json`；从第一次不可达开始，连续 90 天以上且累计 200 次以上检测都不可达时，才视为未授权并退出。这样可以容忍短期离线，但长期无法验证授权仍会导致不可用。授权地址、远端文件内容和不可达累计状态都属于发布运行依赖，变更前需要同步运维文档并做启动验证。

### Skill 供应链

用户导入 Skill 和 Skill 市场内容可能包含指令与脚本。应用当前不验证提交签名、来源信誉或内容安全。只应配置可信仓库，并在授予机器人访问前审查 Skill。

Skill 规则校验是辅助审查能力，不是安全边界。启用规则不会自动授权任何 Bot，也不会放宽 Agent sandbox、MCP、飞书或文件系统权限。评审会把 Skill 摘要、文件清单和 `SKILL.md` 内容发送给当前配置的 Runtime 文本模型 Provider；如果 Skill 文档本身包含敏感信息，应先清理后再评审。一键修改只允许主进程写入已发现的本地 Skill `SKILL.md`，不能用于修改内置、Git 市场或任意路径文件。

飞书对话列表诊断是运行台 UI 能力，不进入 Agent、命令或定时任务执行面。默认不授权给任何 Bot；授权后会用该 Bot 的 bot 身份调用 `lark-cli im +chat-list`，可能暴露该 Bot 所在群聊、私聊名称、`chat_id` 和最近消息时间。对话详情只关联本机已有会话记录，不额外拉取远端消息正文，但本机会话 transcript 可能包含用户问题、Agent 过程和回复内容，应按本机日志同等敏感程度处理。

### 自定义应用供应链

自定义应用包含代码入口，风险高于纯 Skill 说明。当前版本已允许通过 Bot 命令映射执行自定义应用，因此必须继续保证：

- 只有已授权给当前 Bot、且 manifest 声明 `commandCallable=true` 的应用才能被 `/xxx` 调用。
- 当前只有 `node` 和受控 `executable` 自定义应用入口可执行；`webview`、`mcp-adapter` 和 `workflow` 入口只作为建设中能力展示，即使旧配置引用也必须给出明确不可执行错误。
- 自定义应用运行目录限定在当前 Bot 当前会话的 app workspace，下游不应默认获得其他 Bot 状态、其他会话 workspace 或全局缓存访问权。
- 自定义应用输出的 `deliveries` 只能作为投递请求，不是发送权限。不得把协议扩展为脚本可直接传入任意 `chat_id`、临时 webhook、平台 Token 或凭据环境变量。
- Manifest 中的入口路径必须是导入目录内可控文件；不得把命令映射扩展为任意 shell。
- 升级和卸载自定义应用只能作用于应用受管目录；卸载前必须确认没有 Bot 授权引用或套件依赖，避免破坏仍被授权的能力。
- 升级和卸载套件只能作用于套件受管目录；卸载前必须确认没有 Bot 授权、命令或定时任务引用，避免删除仍在执行链上的能力包或 Workflow。
- 旧版本数据迁移必须优先兼容读取；无法完全兼容的变更必须先在本机 `backups/` 目录留下迁移前备份。备份仍只保存在本机应用数据目录，不得上传或扩散敏感配置、Token、App Secret、OAuth 状态或用户文件。
- Manifest 中不支持的 filesystem 权限会作为阻断诊断，不能导入。
- Manifest 可声明 `desktopAutomation` 权限元数据。屏幕录制、辅助功能、剪贴板和键盘输入都属于高风险本机能力，必须通过能力治理提示；真实执行器建议再叠加 Owner 审批控制。当前 PoC 阶段 `autoSend=true` 直接阻断导入或升级。
- Browser Agent 会话必须绑定发送者归属。Runtime 生成 profile key 时包含 Bot、Skill、`chat_id`、`sender_id` 和浏览器模式；Skill 提供的自然语言 `sessionKey` 只能作为该归属内的子键，不得作为跨用户共享登录态的全局 key。清理会话数据时必须先关闭对应 `.browser-agent-sessions/` 下仍保活的浏览器进程，再删除 workspace，避免留下不可见但仍登录的浏览器实例。

导入自定义应用不应自动扩大任何 Bot 能力。

### 桌面自动化风险

微信桌面辅助 Agent PoC 只能作为用户本人的非侵入式桌面辅助工具存在。安全边界是：不读取微信数据库、不调用未公开协议、不注入或 Hook 微信进程、不绕过微信登录、权限或风控。任何真实执行器都必须只操作屏幕上可见的微信客户端，并保存动作计划、截图、识别结果和校验结果用于审计。

读取和自动发送都必须限定在用户可见的微信客户端内。当前 PoC 最多尝试截取微信当前窗口，并通过本地初筛和已配置多模态模型识别可见未读；识别到多个可见候选时只按有限队列读取当前窗口可见会话内容，再可选把草稿写入系统剪贴板；不自动搜索、粘贴或发送。截图只用于用户当前主动触发的命令，自定义应用运行产物可由存储管理清理；不读取微信数据库、协议或进程内存。后续若评估自动发送，必须至少满足联系人白名单、会话标题一致、识别置信度达标、低风险内容、发送前截图存档和用户预批准规则。涉及金额、合同、报价、承诺、投诉、敏感内部信息的内容不得自动发送。

### 定时任务投递与滥用面

定时任务可以主动向飞书 chat 投递结果，因此需要额外控制：

- 任务定义只能由本地配置/UI 创建和修改，聊天消息不能直接创建即时执行的任意调度任务。
- `chat_id` 应视为投递目标配置的一部分；错误配置可能导致消息发错会话。
- 定时任务与普通消息共享并发上限，避免本机被高频任务压满。

### 套件供应链

套件本身不直接执行代码，但会影响后续 Agent、命令和定时任务的可见能力组织方式。导入套件时仍应审查其版本、发布者、可信来源标记、引用的 Skill、自定义应用、MCP 和工作流说明，避免通过套件名称、说明或工作流提示误导管理员错误授权。运行时注入 Agent 的套件摘要只能来自当前 Bot 已实际授权的底层能力，不得把未授权能力通过套件文案间接暴露为可调用资源。

Workflow 的 `capability` 步骤只能调用当前 Bot 已授权且 policy 允许的 Skill、MCP、套件或自定义应用；当前不允许递归调用 Workflow。`condition`、`repeat` 和 `continueOnError` 会改变执行路径，导入套件时应把 `workflows[].steps` 视为可执行编排配置审查，而不是普通说明文本。

### MCP 进程风险

MCP 服务等价于本机工具能力扩展。当前版本只有显式配置的 `stdio` MCP 会在授权后注入 Claude Agent SDK；HTTP / SSE 只作为占位配置和诊断项保存，不具备运行时调用能力。仍需注意：

- MCP 命令和参数不应来自不可信输入。
- 敏感环境变量只应写入本机配置，不进入 Git。
- 未授权 Bot 不应因为全局配置存在而自动获得 MCP 能力；即使已授权，仍应通过 Bot capability policy 控制是否开放给 Agent、命令和定时任务。
- MCP 诊断只做静态配置检查和短生命周期 stdio 协议探测，不应被视为服务安全审计或工具权限审计；诊断 OK 只表示命令或 URL、cwd、env 和授权关系基本可用。

内置 Playwright MCP 是例外：它不是用户配置的 MCP，也不经过 Bot 授权开关。它扩大的是 Agent 默认可访问的公网网页面，而不是本机文件或 Bot 凭据边界；任何继续增加默认 Playwright 工具、改为非隔离 profile、或允许持久登录态复用的变更，都必须按外部数据访问能力重新审查。

### 本机明文凭据

配置以受限文件权限保存在本机，但尚未使用 macOS Keychain。拥有用户账户或磁盘读取能力的攻击者仍可能取得凭据。

完整配置导出会把这些本机明文凭据复制到用户选择的 JSON 文件中，而且不会脱敏。该文件可被他人用于复现配置、消耗模型额度或连接对应 IM/MCP/Skill 市场服务。只应在用户明确授权、可信支持渠道和排查需要满足时使用；排查完成后应删除文件，必要时轮换 API Key、App Secret、Token 和 MCP 环境变量。

### Owner 人工授权

当前 Owner 授权代表人工给出处理结论，不会自动扩大 Agent sandbox、Skill 权限或执行任意待授权命令。Owner 必须具有飞书应用使用权限；错误配置或权限不足会导致卡片发送失败并向原提问人明确报错。

当能力引用或自定义应用声明需要 Owner 审批时，命令调用会先创建审批请求，不启动目标能力；定时任务会失败并记录原因。Owner 的“通过”不会自动重放原命令或扩大授权，避免审批链路变成隐式远程执行入口。

能力使用审计记录命令、定时任务和审批阻断的触发面、Bot、能力 ID、状态、耗时和错误摘要。审计文件按 Bot 隔离保存，只通过只读 IPC 汇总展示；任何审计记录都不能反向授予能力或改变 policy。

### 第三方模型

消息、附件内容和 Agent 上下文会发送到用户配置的 MODEL PROVIDER。使用方必须确认每个 Provider 的数据处理与合规要求。

多个 MODEL PROVIDER 的轮流、随机和失败切换都在主进程内执行；只会选择已启用且配置完整的 Provider。API Key 仍只保存在本机配置中，不会下放给自定义应用脚本、Skill 目录或 Agent workspace。视觉识别只会选择声明启用多模态的 Provider，避免把截图误发给文本专用服务。

### 未签名应用

当前安装包没有代码签名和公证，无法提供发布者身份和安装包完整性的系统级保证。

## 4. 变更审查清单

- 是否扩大了 Agent 可访问的路径或工具？
- 是否可能让机器人看到未授权 Skill 或其他机器人数据？
- 是否可能让机器人调用未授权自定义应用、MCP 或后续能力？
- 是否新增明文凭据、日志敏感信息或 Git 泄露风险？
- 是否改变了会话清理的保留边界？
- 是否引入新的外部下载、执行文件或供应链来源？
- 是否对压缩文件、附件大小和资源消耗设置上限？
