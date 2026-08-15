# 技术架构

## 1. 总览

QuarkfanTools 是 Electron 桌面应用。主进程负责配置、远端授权门禁、IM Provider 监听、连接器、Skill 管理、会话编排、Claude Agent 调用和本地存储；渲染进程只通过 IPC 使用受控能力。

```mermaid
flowchart LR
    UI["Electron GUI"] -->|IPC| Main["Electron Main"]
    Main --> Runtime["Runtime Orchestrator"]
    Main --> Builder["Capability Builder"]
    Runtime --> IM["IM Providers"]
    Runtime --> Connectors["Platform Connectors"]
    Runtime --> Skills["Skill Resolver"]
    Runtime --> Sessions["Session Store"]
    Runtime --> Office["Office Preprocessor"]
    Runtime --> Claude["Claude Agent SDK"]
    Claude --> Connectors
    Claude --> Workspaces["Isolated Conversation Workspaces"]
    IM <--> Feishu["Feishu"]
    IM <--> WeCom["WeCom"]
    Connectors <--> FeishuKnowledge["Feishu Docs / Drive"]
    Skills --> Workspaces
```

## 2. 消息处理流程

应用取得单实例锁后，会先通过 `auth-gate.ts` 请求远端授权文本。解析到 `Auth=open` 时继续迁移旧数据、初始化 Runtime 和创建窗口，并清除此前网络不可达累计状态；解析到 `Auth=close`、格式异常或 HTTP 异常时，主进程提示授权未开放，停止 Runtime 并退出。网络不可达不立即关闭，而是写入 `state/auth-gate.json`：从第一次不可达开始，连续 90 天以上且累计 200 次以上检测都不可达时，才视为未授权并退出。启动后主进程会按 10-30 分钟随机间隔复检同一授权地址，运行中授权关闭或不可达累计达到阈值时同样停止 Runtime 并退出。

每个启用且配置完整的机器人可被独立启动和停止，并维护自己的 IM Provider 事件流。应用以单实例运行，并为每个机器人记录订阅进程 PID；启动前会验证并清理已记录的旧订阅，应用退出时会等待监听真正停止。事件断开后等待 5 秒重连，且每个机器人最多只有一个待执行的重连定时器。同一连续对话内任务串行，不同对话通过全局 `TaskLimiter` 按 `runtime.maxConcurrentTasks` 并发，超出上限后排队。飞书主消息入口启动监听前会调用 `/open-apis/bot/v3/info` 获取当前飞书机器人的 `open_id` 和应用名，所有 lark-cli 调用使用每个 Bot 的独立 named profile。飞书群聊消息会在入队前做目标 Bot 判定：群聊必须带有 `mentions` 元数据并命中目标 Bot 才会入队；有 `mentions` 元数据时，只用 mention 目标值匹配当前 Bot 的配置 App ID、Bot 名、bot info 应用名和可用 open_id；`mentions.id.open_id` 只作为命中的正向信号，不作为排他条件，因为飞书群聊 mention 事件里的 open_id 可能不是 `/open-apis/bot/v3/info` 返回的 Bot open_id。事件头 `sourceAppId` 表示当前监听连接所属应用，有 mention 时不参与目标路由；群聊缺少 mention 元数据时也不再作为兜底命中依据，只能用于私聊或非群聊旧事件的兼容兜底。未命中的消息只记录诊断日志，不添加处理中表情、不占用队列，也不写入该 Bot 的去重集合。这样即使只有一个飞书 Bot 在运行，群聊未 @ 机器人也不会触发回答；私聊或非群聊旧版事件继续按原路径处理。每个 Bot 可单独开启 `contextualReplyBetaEnabled`；开启后，无 mention 的飞书群聊消息会进入该 Bot 的 beta 职责判断队列，消息不会先添加处理中表情或长任务提示，Agent 必须输出普通回复或 `QFT_NO_REPLY`，后者由 Runtime 静默处理并只写入日志和会话事件。企业微信 Provider 当前因官方能力限制暂时封闭，运行时会拒绝启动企业微信监听、轮询和投递。

飞书消息进入路由后，Runtime 会按 Bot 写入 `state/bots/<bot-id>/message-cursors.json`，记录每个 chat 最后看到的消息 ID、chat 类型和 ISO 时间。运行台的“补处理历史 Beta”按钮只对正在运行的飞书 Bot 开放，调用 `lark-cli im +chat-messages-list` 从游标时间之后按升序拉取历史消息，跳过当前 Bot 自己发送的消息，再复用 `routeLarkBotMessage` 进入原有 mention 路由、Beta 职责判断、去重和队列。单次补处理数量受 Bot 配置 `maxBackfillMessages` 限制，默认 50、最大 500；没有游标的 chat 不会被凭空扫描。该能力依赖飞书历史消息接口和现场权限，当前按 Beta 能力治理。

```mermaid
sequenceDiagram
    participant U as User IM
    participant I as IM Provider
    participant R as Runtime
    participant C as Claude Agent
    participant W as Session Workspace

    U->>I: message event
    I->>R: normalized ChatMessage
    R->>R: filter target bot when needed, dedupe and measure delivery delay
    R->>I: add pending marker if supported
    R->>W: prepare authorized skills and attachments
    R->>C: prompt, tools, multimodal input, resume session
    C->>W: read/write authorized workspace
    C-->>R: final result and session id
    R->>R: persist session and message id
    R->>I: reply final result
    R->>I: copy final result by deliveryRoutes
    R->>I: remove pending marker if supported
```

### 2.1 IM Provider、连接器和投递路由

2.0.0 起消息平台被拆成三层：

- `imProvider`：当前 Bot 的消息入口和默认回复平台。当前正式开放 `lark`；`wecom` 保留类型、配置迁移和底层适配代码但 UI 与运行时入口暂时封闭；`dingtalk` 只保留类型和 UI 占位，渲染层标记建设中，主进程拒绝启动监听。
- `connectors`：外部资料和跨平台能力连接器。当前重点是 `connectors.lark`，用于后续非飞书入口恢复时仍可读取飞书文档、Wiki、云盘和云 PPT。
- `deliveryRoutes`：最终回复复制投递规则。主回复始终回到原消息平台；当前企业微信投递路由暂时封闭，避免用户误以为可以稳定发送到企业微信。

Runtime 只依赖 `electron/im-providers.ts` 的统一接口：事件流、回复、chat 投递、卡片、表情和消息资源下载。新增钉钉时应新增 provider 适配器，而不是在消息主流程中继续增加平台分支。飞书知识能力不等同于飞书消息入口；需要飞书资料时通过 `platform-connectors.ts` 解析可用的飞书主配置或独立连接器配置。

每次 Agent 会话启动或恢复前，Runtime 会在当前会话 workspace 写入：

- `CLAUDE.md`：当前 Bot、主消息平台、可用 CLI channel 和投递规则说明。
- `.quarkfan/cli-channels.json`：本 Bot 可用的隔离 CLI channel manifest，不包含明文 secret。
- `qft-cli`：Agent 使用的统一 CLI wrapper。Agent 应调用 `./qft-cli <provider> ...`，由 wrapper 路由到对应平台 CLI 和隔离环境。

官方 `wecom-cli` 是调用型工具，命令形态为 `wecom-cli <category> <method> '<json_args>'`，例如 `msg get_msg_chat_list`、`msg send_message`、`msg get_message`、`msg get_msg_media`。它不是飞书 `event +subscribe` 这种长连接事件 CLI。QuarkfanTools 已保留企业微信官方 CLI 调用、轮询桥、聊天列表解析和媒体下载等适配代码，但考虑到官方事件与轮询能力限制，当前版本在 UI 和运行时封闭企业微信 Provider：不会初始化企业微信 CLI 缓存，不会调用 `msg get_msg_chat_list`，不会启动 `msg get_message` 轮询，也不会执行企业微信投递路由。已有企业微信配置只作为历史配置保留，后续重新开放时再基于明确可维护的回调或事件桥方案恢复。

打包时会通过 `scripts/prepare-arm64-wecom-cli.sh` 从官方 `@wecom/cli-darwin-arm64` 平台包准备 arm64 `runtime/wecom-cli/bin/wecom-cli`，并作为 Electron `extraResources` 进入 arm64 安装包。运行时代码在打包态使用 `resources/runtime/wecom-cli/bin/wecom-cli`，开发态可使用 `node_modules/.bin/wecom-cli` 或 Bot 配置的自定义 `cliPath`。当前发布目标只覆盖 Apple Silicon。

视频处理运行时通过 `scripts/prepare-arm64-ffmpeg.sh` 准备 `runtime/ffmpeg/arm64/bin/ffmpeg` 和 `runtime/ffmpeg/arm64/bin/ffprobe`，并作为 Electron `extraResources` 进入 arm64 安装包。Claude Agent 环境会注入 `QFT_FFMPEG_BIN`、`QFT_FFPROBE_BIN` 和 `QFT_FFMPEG_RUNTIME_DIR`，内置 `video-tools` Skill 只依赖这些内嵌二进制，普通用户不需要预装 ffmpeg。

飞书 CLI 采用可升级的本机优先解析。运行时先使用 Bot 显式配置的 `cliPath`，其次扫描当前进程 `PATH`、`/opt/homebrew/bin/lark-cli` 和 `/usr/local/bin/lark-cli` 中可执行的本机 `lark-cli`，最后才回退到安装包内嵌的 `resources/runtime/lark-cli/bin/lark-cli`。所有路径都会继续注入当前 Bot 专属 `HOME`、`LARKSUITE_CLI_CONFIG_DIR` 和 profile，因此本机 CLI 只替换二进制版本，不改变机器人隔离、凭据隔离或用户态 OAuth 存储位置。

飞书事件 WebSocket 连接地址由 `lark-cli` 依赖的 `github.com/larksuite/oapi-sdk-go/v3/ws` 向飞书服务端获取，SDK 再按服务端返回的 endpoint URL 建连。官方 `lark-cli event +subscribe --force` 帮助提示多个订阅会被服务端随机拆分事件，现场也确认一个 Bot 的连接可能收到另一个 Bot 被 @ 的消息；但 `v1.6.16` 的单共享入口在部分 Intel 客户环境下只覆盖入口 Bot 所属飞书应用。因此飞书 Provider 为每个运行中的 Bot 使用独立 HOME/profile 维护自己的 `LarkEventStream`，收到 NDJSON 事件后仍统一按 mention 目标路由到唯一目标 Bot；回复、表情、附件下载和 Agent 内 lark-cli 调用使用目标 Bot 的独立 named profile。企业微信事件桥和后续钉钉 Provider 保持各自 Provider 边界。

飞书消息路由到唯一 Bot 后，Runtime 会在 Agent 前执行 `fastWorkflows` 的确定性匹配。规则按 Bot 绑定、命令/关键词、范围和优先级过滤；显式 `/命令` 优先，最高优先级并列时直接返回冲突提示。`reply` 只渲染白名单模板变量并回复，不创建 Agent 调用；`command` 复用现有 `executeCommand`，仍经过能力授权与命令治理。该层不处理 OCR、身份识别或数据写入，敏感业务应进入受控自定义应用或专用 Kit。

日志 URL 中的 `aid`、`service_id` 等 query 参数属于飞书事件网关连接层，不等同于开放平台 `cli_...` App ID，也不参与 QuarkfanTools 的 Bot 路由。QuarkfanTools 的飞书身份治理使用配置时的 App ID/profile 隔离、启动时通过 bot info 取得的 Bot `open_id` 和应用名，以及事件 mention 中的展示名、应用 ID 和 open_id 等目标值；其中 mention open_id 只能做正向匹配，不能用来否定同名或同应用名命中的 Bot。

## 3. 隔离模型

机器人隔离不是只靠提示词，而是由多个边界共同实现：

- 每个机器人独立 IM CLI 配置、连接器配置、日志和身份。
- 每个机器人独立 Claude home 和会话状态。
- 每个连续对话独立 workspace。
- 只把机器人获授权的 Skills 映射到当前 workspace 和 Claude home。
- 2.0.0 起新增统一能力治理模型。`skillNames` 继续兼容旧 Skill 授权，新增能力通过 `capabilityRefs` 在 Bot 维度挂载；Runtime 使用 Capability Registry/Resolver 将 Skills、套件和自定义应用解析为当前 Bot 可见能力。
- Sandbox 默认拒绝访问其他机器人和全局 Skills，再放行当前 workspace、当前机器人状态、授权 Skills 与只读 ffmpeg runtime；当前机器人 lark-cli 的 `locks/`、`cache/`、日志目录和 Bot 专属 HOME 下的安全存储必须可写。
- 所有 lark-cli 子进程都会设置当前 Bot 专属 `HOME=state/bots/<bot-id>/lark-home`。因此用户态 OAuth 加密材料和 `keychain-downgrade` 主密钥落在 `state/bots/<bot-id>/lark-home/Library/Application Support/lark-cli/`，不再使用真实 macOS 用户全局 `~/Library/Application Support/lark-cli/`。

私聊连续会话键为 `chat_id`；群聊连续会话键为 `chat_id + sender_id`。workspace 目录名使用会话键 SHA-256 的前 24 个字符，避免将飞书标识直接作为路径。

## 4. 会话模型

- 会话记录包含 Claude `sessionId`、最近更新时间、最近最多 100 个消息 ID，以及最近最多 50 轮 transcript。新 transcript 会保存接收消息、Agent 可观察工作过程、长任务自动提示、最终回复和错误等事件；旧 transcript 只有用户输入与机器人回复正文时仍可兼容展示。
- 状态保存于 `state/bots/<bot-id>/sessions.json`。
- 无活动 24 小时后视为过期；过期会话不会恢复。
- `/new`、`新对话`、`重置会话` 会主动丢弃当前上下文。
- 只有 session/resume/not-found 类恢复错误会自动回退为新会话，避免掩盖其他模型错误。

### 4.1 MODEL PROVIDER 选择

配置中的 `model.providers[]` 是主进程可用的 Claude Messages API 兼容服务池。旧版 `model.providerName/baseUrl/model/apiKey/multimodalEnabled` 会在配置归一化时迁移为第一个 Provider，并继续回填兼容字段。

`electron/model-providers.ts` 负责选择候选 Provider：

- 普通 Agent 和文本后处理只选择已启用且 Base URL、模型名、API Key 完整的 Provider。
- 视觉模型调用只选择已启用、配置完整且 `multimodalEnabled=true` 的 Provider。
- `model.strategy.mode=round-robin` 时按 scope 轮流选择；`random` 时每次随机选择。
- `model.strategy.failoverOnFailure=true` 时，当前 Provider 调用失败后会按候选顺序尝试下一个 Provider；关闭时只尝试策略命中的一个 Provider。

Provider 选择发生在主进程模型调用边界，不改变 Bot、Skill、MCP、会话 workspace 或平台凭据隔离模型。

## 5. Skill 解析

Skill 来源按优先级发现：

1. 用户导入：`workspace/skills`
2. Skill 市场：`workspace/market-skills`
3. 安装包内置：`builtin-skills`

同名 Skill 采用第一个发现的版本。支持来源根目录自身、直接子目录和一层嵌套目录中的 `SKILL.md`。发现或导入 Skill 不会授予任何机器人访问权，机器人只能使用配置中明确列出的 Skill。开发仓库的 `skills/` 只放参考内容，不进入安装包。

Skill 摘要标记为本地导入、Git 市场或应用内置。本地多个目录声明相同 frontmatter `name` 时，后续目录使用目录名作为显示名，避免被去重隐藏。用户只能从 GUI 删除本地导入且未被任何机器人授权使用的 Skill；已授权 Skill 必须先在 Bot 配置中取消授权。

用户从 GUI 导入本地 Skill 时，主进程会先按目标目录名和 frontmatter `name` 分析与受管本地 Skill 的冲突。冲突时由主进程弹出选择：以新的为准会替换既有受管目录，以旧的为准会保留现有目录并跳过复制，自己编辑会打开新旧 `SKILL.md` 文件，等待用户手动修改后重新导入或保存。

Skill 规则校验由 `electron/skill-review.ts` 承担。配置中的 `runtime.skillReviewRules` 保存自然语言规则及启用状态；本地 Skill 导入完成后，主进程在重新发现 Skill 后调用评审流程，UI 也可通过 IPC 手动触发。评审流程会把 Skill 摘要、文件清单、`SKILL.md` 内容和启用规则交给 Runtime 文本模型 session，要求返回结构化 JSON；模型不可用或规则需要本地兜底时，默认“专业知识问答来源标注”规则还会用确定性检查识别 `knowledge/`、皮肤/医学/健康等专业问答 Skill，并判断 `SKILL.md` 是否已有内部/外部来源标注指令。一键修改只允许本地导入 Skill，并由主进程写入受管目录内的 `SKILL.md`。

2.2.13 起默认规则还包含“浏览器自动化 Skill 结构规范”。确定性兜底会识别包含 `BROWSER_AGENT_TASK`、browser-use、OMS、后台、客户系统、政务查询、扫码登录等特征的 Skill，并检查 `browser-workflow.json`、默认 `isolated`、稳定 `sessionKey`、结构化 `authentication.type` / `authentication.flow`、敏感动作 Owner 确认、最大步骤/重试/终止条件和客户侧路径脱敏说明。`authentication.flow` 支持 `external-wait`、`credential-login`、`captcha-assisted`、`otp-assisted`、`manual-input`、`none` 和 `custom`；只有 `external-wait` 会进入扫码/OAuth/SSO 等外部认证等待续跑。账号密码、短信码、当前页面验证码登录由 `persistSession:true` 复用登录态，不进入扫码续跑。`runtimeOnly`、`forbiddenTools` 和 `confirmationMode` 按 `runtime.browserWorkflowGovernance` 中的默认值校验。该规则用于阻止具体客户系统流程继续进入 Runtime；内置 OMS Skill 已迁移为 `SKILL.md` + `browser-workflow.json` + `knowledge/` + `references/` 结构。

能力工厂 Beta 由 `electron/builder.ts` 和渲染层“能力工厂”页组成。主进程在 `workspace/builder/` 下维护 `chats/` 与 `drafts/`，对话消息和草稿均为 JSON 文件；Browser Workflow Kit 草稿还会在自己的草稿目录内生成 `SKILL.md`、`browser-workflow.json`、`knowledge/tasks.md` 和 `references/auth-exploration.md`。Builder 对话默认调用 Claude Agent SDK 内核并注入 Builder 职责系统提示词，用于解释草稿、追问缺失信息和提示风险；草稿生成、发布、应用和认证探索仍全部由主进程受控代码执行。草稿分为普通 Skill、Browser Skill 和配置变更三类。修改已有能力时，外部导入、本地生成、Git 市场和内置来源均可作为目标，但主进程按目标层级拆开处理：`revise-skill` 只改 `SKILL.md`、`knowledge/`、`references/` 与受控 `scripts/`，不会改 `browser-workflow.json`；`revise-browser` 要求目标存在 `browser-workflow.json`，只改 Browser Workflow Kit 契约和修订记录，用于认证 flow、触发词、排除触发词、敏感动作、浏览器模式和认证探索。Git 市场或内置 Skill 发布后会写入本地 `workspace/skills/<skill-id>/` 形成覆盖版本，不改写原始来源；外部导入和本地生成 Skill 也通过受管本地目录发布修订。发布 Skill 草稿时，主进程把草稿文件写入受管 `workspace/skills/<skill-id>/`，然后重新发现能力；配置草稿应用时，主进程停止 Runtime、生成新的 `AppConfig`、保存配置并重新初始化 Runtime。草稿创建不自动授权给任何 Bot。

Browser Workflow Kit Builder 把用户给出的入口 URL、认证 flow、任务目标、触发边界和敏感动作转换为 Browser Workflow Kit 文件。认证探索 Loop 作用于 Browser Workflow Kit 草稿：默认先规划或执行 `isolated`，用户在能力工厂内显式允许时再交叉尝试 `managed-browser`。真实执行时仍调用 Browser Agent Runtime 的 `runBrowserAgentTask`，因此复用已有 Owner 审批、会话、截图、视频、模式治理和路径脱敏边界；只规划时不启动浏览器，也不把无头可用性写成成功或失败。探索报告会写回 `references/auth-exploration.md`，并把 `browserModeAssessment` 写入草稿的 `browser-workflow.json`。

系统问答助手 Beta 由 `electron/assistant.ts`、`assistant:*` IPC 和渲染层全局浮窗组成，和能力工厂完全分开。主进程在 `workspace/assistant/` 下维护 `chats/` 与 `drafts/`，用于配置问答、排障建议、受控导航动作和独立配置草稿；Skill、Browser Workflow Kit 与认证探索仍只属于 `workspace/builder/`。助手默认调用 Claude Agent SDK 内核并注入系统问答职责提示词；内核只负责分析和回答，写配置、应用草稿和页面跳转仍由白名单 IPC 完成。系统问答助手返回的导航动作是白名单结构，只能切换到应用内已有页面、页内分区或打开指定 Bot 编辑弹窗，不能打开任意路径或执行任意命令。配置草稿应用时同样由主进程停止 Runtime、按白名单变更生成新的 `AppConfig`、保存配置并重新初始化 Runtime。

机器人可配置 Owner open_id。Agent 仅通过结构化 `OWNER_ESCALATION` 结果发起人工升级；Runtime 将请求持久化并私聊 Owner 发送卡片。只有配置的 Owner 本人发出的 `/owner` 处理指令会被接受，处理结果回复到原消息。

能力执行链也会强制 Owner 审批策略：当 Bot capability policy 设置 `requireOwnerApproval=true`，或自定义应用 `app.json` 声明 `permissions.requiresOwnerApproval=true` 时，命令调用会先创建 Owner 审批请求并私聊 Owner，不会启动目标能力。受控的确定性命令应用可声明 `permissions.commandApproval="direct"`，表示管理员完成配置后命令直接执行；该声明只跳过命令入口的逐次审批，不授予 Bot 能力、不恢复被禁用的命令，也不绕过应用预检。已复制的旧酒店签到应用会由 `availableUpgrades` 暴露显式升级项，只有客户点击后才由主进程校验并写入该声明，不能静默迁移。定时任务没有原始用户交互上下文，仍按常规审批策略处理。Owner 的处理结果只回传给原提问人，不会自动扩大 Bot 授权或重放命令。

## 5.1 能力与自定义应用

能力目录目前由 Skills、套件、套件派生 Workflow、自定义应用和 MCP 组成，命令和定时任务复用同一治理边界。能力定义和 Bot 授权引用分离：

- `CapabilityDefinition` 表示全局可发现能力。
- `BotCapabilityRef` 表示某 Bot 对某能力的挂载授权和 policy。Bot 编辑器可配置 MCP、自定义应用和套件的 Agent、命令、定时任务和 Owner 审批策略。
- Capability Resolver 会把旧 `skillNames` 转换为 `kind=skill` 的能力引用，并合并新 `capabilityRefs`。
- `ExecutableCapabilityBinding Resolver` 负责把 `kind=id` 的能力引用解析为具体可执行绑定，并在此处收口 trigger policy、套件上下文和可调用面校验。
- 统一执行分派由 `electron/capability-executor.ts` 承担，负责把 Skill / 套件 / Workflow / 自定义应用 capability 绑定到 Claude Agent 或 app runner。
- `capabilityGovernanceDiagnostics` 会为能力页生成扩展治理诊断，集中检查自定义应用入口和权限风险、套件缺失依赖、Workflow 步骤引用缺失。诊断只用于授权前可观测性，不自动改变 Bot 授权。
- 命令、定时任务和 Owner 审批阻断会写入 `state/bots/<bot-id>/capability-audit.jsonl`。主进程通过只读 IPC 汇总最近审计和按 Bot/能力/触发面的统计，能力页治理控制台展示授权引用、policy、命令/定时绑定和审计结果。审计是运行证据，不参与授权判定。

内置自定义应用复制时会在 `.qft-app-state.json` 保存 `templateOrigin.id` 和 `templateOrigin.version`。`discoverCustomApps()` 将本地记录与当前内置模板版本比较，仅向 `availableUpgrades` 暴露升级项；渲染层显示提示，不能自动调用升级。客户点击后，`applyCustomAppUpgrade()` 在临时目录备份本地应用，合并新版模板代码与 manifest，保留应用身份、权限选择、上下文策略和业务配置，重新校验成功后更新来源版本，失败则恢复备份。历史酒店签到副本通过受控兼容检测完成第一次显式升级并补齐来源记录。

MCP 诊断分两层：页面初始加载只执行静态检查，包括启用状态、传输类型、命令或 URL、cwd、环境变量和 Bot 授权；用户手动刷新诊断时，主进程会对静态检查通过的 `stdio` MCP 做短生命周期协议探测，执行 `initialize` 和 `tools/list`，把工具名摘要、退出码、signal 和 stderr 尾部返回渲染层后关闭进程。HTTP / SSE 当前只保存 URL 和展示“运行时未接入”诊断，不参与协议探测。每次 stdio 探测摘要会追加到 `state/mcp-diagnostics.jsonl`，静态诊断会读取最近一次探测结果用于重启后排障。探测结果只用于配置可观测性，不作为 Bot 授权来源。

套件位于 `workspace/suites/<suite-id>/`，必须包含 `suite.json`。当前版本支持导入、发现、预览、Bot 挂载授权、版本/发布者/可信来源/标签展示、同 ID 升级和卸载，作为角色化、行业化能力包进入统一目录。导入和升级会写入 `.qft-suite-state.json` 记录本机生命周期；卸载前主进程会检查 Bot 授权、命令和定时任务引用。套件挂载本身不直接执行代码，也不自动授予底层 Skill、自定义应用或 MCP 权限；Runtime 会先按底层能力授权求交集，再把套件说明、工作流以及套件内已获授权的 Skill、自定义应用和 MCP 摘要注入当前 Agent 上下文。

套件中的每个 `workflow` 当前会派生为一个 `kind=workflow` 的可执行能力，ID 形如 `<suite-id>/<workflow-id>`。Workflow 授权跟随套件挂载，不额外增加一层 Bot 勾选；执行时会复用套件的 Skill 集合和上下文。没有 `steps` 的 Workflow 会把 workflow prompt 作为当前任务的强约束前缀；声明了 `steps` 的 Workflow 会由 executor 顺序执行 prompt step 或 capability step，并把上一步输出和命名步骤输出传给后续步骤。步骤可声明 `input` 模板、`condition` 条件、`repeat` 循环、`continueOnError` 失败恢复、`timeoutSeconds` 和 `retry.maxAttempts`，用于控制传给该步骤的上下文、跳过或重复步骤、限制单步等待时间和处理短暂失败。

Workflow 执行时会发出步骤事件。Runtime 会把每个步骤的开始、完成、失败、跳过、尝试次数、输出摘要或错误摘要写入运行台日志；当 Workflow 由定时任务触发时，步骤摘要还会附加到 `scheduled-runs.jsonl` 的 `detail` 字段，便于后续排障和治理审计。

自定义应用位于 `workspace/apps/<app-id>/`，必须包含 `app.json`。当前已接入命令和定时任务调用链路：Bot 编辑器中的命令映射可将 `/xxx` 路由到已授权且声明 `commandCallable` 的可执行自定义应用；定时任务 capability 目标可调用已授权且声明 `scheduledCallable` 的可执行自定义应用。当前只有 `node` 和受控 `executable` 入口会进入运行时；`webview`、`mcp-adapter` 和 `workflow` 只作为建设中能力展示，不出现在命令或定时任务目标中，旧配置命中时也会返回明确不可执行错误。导入和升级会写入 `.qft-app-state.json` 记录本机生命周期，能力页展示 manifest 诊断、生命周期和权限提示；卸载前主进程会检查 Bot 授权引用和套件依赖，避免删掉仍在使用的应用。运行时会在当前 Bot 当前会话的 `workspace/bots/<bot-id>/sessions/<conversation-hash>/apps/<app-id>/` 下创建独立执行目录，并通过 JSON stdin/stdout 协议交换输入输出。Agent 主动直接调用自定义应用仍保留为后续 Runtime Binding 扩展点，不在消息主流程中继续增加平铺分支。

微信桌面辅助 Agent PoC 不新增微信或个人微信 IM Provider，也不恢复企业微信 Provider。它通过自定义应用 manifest 的 `permissions.desktopAutomation` 声明屏幕录制、辅助功能、剪贴板、键盘输入和自动发送意图；能力治理会把这些权限作为高风险项展示。当前 `electron/desktop-agent.ts` 生成和校验动作计划，包括激活微信、读取可见未读、搜索联系人、截图校验、粘贴草稿和等待用户确认；内置模板会通过 AppleScript 激活微信，使用 System Events 读取微信窗口边界并截取当前微信窗口，先做本地初筛，再通过 `visionRequest` 交给主进程使用已配置的多模态模型识别截图中的可见未读。自定义应用 runner 支持带状态的多轮 `visionContinuation`：模板会把视觉模型返回的可见未读候选保存为本轮队列，按顺序点击最多 5 个可见会话，每打开一个会话就再次截图并让多模态模型抽取当前窗口可见消息；同一会话多条消息只覆盖当前窗口可见范围，不读取不可见历史。点击坐标会同时考虑视觉模型返回的原始坐标和根据截图像素/窗口点比例换算后的坐标；若原始坐标已落在窗口范围内会优先使用原始坐标，点击后重新截取微信窗口并比较目标行区域和整个窗口差异，无变化时尝试备用坐标或报告未点中。测试时要求微信在前台、左侧列表完整可见且不被遮挡；最大化窗口有助于稳定布局，但 macOS 全屏不是必要条件，也不能解决 Retina 像素和逻辑点比例问题。点击会话可能让微信把该会话标记为已读。模型 API Key 只留在主进程配置中，不传给自定义应用脚本。模板可选使用 `pbcopy` 写入草稿剪贴板，但不会读取微信数据库、协议或进程内存，也不会自动搜索联系人、自动粘贴或发送。`autoSend=true` 当前作为阻断诊断处理，避免 PoC 绕过人工确认。自定义应用最终回复优先按 `runtime.customAppReplyProcessingByApp[appId]` 配置原样返回或由主进程调用当前模型做一次无工具总结；旧版 `runtime.customAppReplyProcessing` 只作为兼容兜底。

自定义应用 stdout JSON 可返回 `deliveries` 数组，请求把处理结果投递到当前 Bot 已启用的投递路由。runner 只把 `context.deliveryRoutes` 的 `id/name/provider/mode` 摘要传给自定义应用，不暴露 `chatId`、Secret 或平台发送能力；输出协议只接受 `routeId`、可选 `text`、`useReply` 和 `label`。`electron/custom-app-protocol.ts` 会去重、裁剪并限制最多 10 个投递请求；如果未给 `text` 且 `useReply` 不是 `false`，会在回复后处理完成后使用最终回复文本。命令、定时任务和 Workflow capability 步骤都经 `capability-executor` 把投递请求回调给 Runtime；Runtime 再按当前 Bot 配置校验 `deliveryRoutes[].id`、确认路由启用和 provider 可用，最后通过 `imProvider(...).sendTextToChat` 发送并写入日志。无效 route、空文本或发送失败只记录日志，不扩大为自定义应用可见的任意发送能力。

自定义应用运行产物按会话隔离保存在 `workspace/bots/<bot-id>/sessions/<session-id>/apps/<app-id>/`。存储管理将这些截图、临时 JSON 和调试文件作为“自定义应用运行产物”统计，可按 `runtime.customAppArtifacts.retentionDays` 判断过期并手动或自动清理；清理只删除运行产物目录，不删除 `workspace/apps/` 本地自定义应用、内置模板、Bot 配置、授权或 OAuth 状态。

MCP 服务定义保存在全局配置 `config.mcpServers`，当前可保存 `stdio`、HTTP 和 SSE。运行时只会把当前 Bot 已授权、启用且传输类型为 `stdio` 的 MCP 传给 Claude Agent SDK，并启用 `strictMcpConfig`，忽略项目目录、用户目录和其他磁盘来源的 MCP 配置。HTTP / SSE 只作为提前配置和治理诊断占位，不能作为命令、定时任务或 Agent 工具注入。

除了用户配置并经 Bot 授权的 MCP，Runtime 会始终注入一个内置 `playwright` stdio MCP。该服务由 `electron/default-mcp.ts` 生成，开发态指向仓库 `node_modules/@playwright/mcp/cli.js`，打包态指向 `resources/app.asar/node_modules/@playwright/mcp/cli.js`，通过当前 Electron 可执行文件加 `ELECTRON_RUN_AS_NODE=1` 启动。默认参数为 `--headless --isolated --browser chrome --output-dir <workspace>/.playwright --output-mode file`，因此浏览器上下文不复用用户日常 Chrome 登录态，截图和 trace 等产物落在当前会话 workspace。Claude allowed tools 只加入 Playwright 暴露的 `browser_*` 工具名，不把任意 MCP 配置权限扩大给未授权 Bot。

Browser Agent Runtime 是 2.2.8 起新增的受控浏览器自动化抽象。Agent 或 Skill 不直接启动 browser-use、Chrome 或 Playwright；需要自主操作浏览器时只能输出 `BROWSER_AGENT_TASK` 协议，由 `electron/browser-agent.ts` 统一检查 Bot 是否授权内置 runtime capability `browser-agent-automation`、是否需要 Owner 审批、是否存在可用 MODEL PROVIDER（OpenAI-compatible 优先，Anthropic-compatible 回退）、以及 `runtime/browser-use/<arch>/bin/python` 与 `qft-browser-use-runner.py` 是否可用。任务运行材料写入当前会话 workspace 的 `.browser-agent/<run-id>/`，标准客户侧结果包含步骤摘要、操作过程 MP4、Browser Agent session key 和可选的敏感动作审批信息；本机产物目录、截图绝对路径和视频路径只用于本地日志与排障包，不应出现在客户回复中。`isolated` 模式不是每轮一次性无状态浏览器；Runtime 会把当前 IM 会话的 `chat_id`、发送者和消息 ID 补入 Agent 产出的任务请求，再按 Bot、Skill、chat_id、sender_id、浏览器模式和业务 `sessionKey` 派生稳定 session key，并把 browser-use profile 持久化到 `.browser-agent-sessions/<session-key>/profile/`，后续同一客户/同一系统的多轮请求会复用登录态、cookie 和本地存储。已授权 Skill 的 `browser-workflow.json` 如果声明 `sessionKey`，Runtime 会把 Agent 输出的随机 key 归一到该业务工作台 key；域名、登录页、SSO 跳转页和当前 URL 只作为入口或恢复线索，不作为会话身份。显式 `sessionKey` 不会覆盖发送者隔离边界，只会追加在当前 Bot/Skill/chat/sender 命名空间内。runner 会把 `.browser-agent-sessions/` 下的 profile 视为 QuarkfanTools 托管持久 profile，阻止 browser-use 把持久 profile 复制到 `browser-use-user-data-dir-*` 临时目录；因此即使保活进程失效，下一轮也能用同一磁盘 profile 重开。涉及扫码登录、二维码、OAuth、SSO 或企业微信登录时会自动启用 keep-alive，runner 返回二维码画面后保留受控浏览器进程和 CDP 地址，下一轮优先重连该会话；如果活会话已失效，则用同一 profile 重开。扫码完成后的续跑任务会带有 Runtime 内部 `manualAuthContinuation` 标记，runner 不再把它误判成新的扫码等待任务；如果打开后已在 `/welcome`、首页、工作台、控制台等登录后页面，也会继续执行业务目标而不是再次早退。`managed-browser` 模式使用用户本机 Google Chrome 的可见窗口和 QuarkfanTools 独立 profile，不读取用户日常 Chrome 数据；它只允许在用户明确要求拉起可见浏览器、内置浏览器或托管浏览器时使用。用户原话没有明确要求可见浏览器时，即使 Skill 或模型输出 `managed-browser` / `user-chrome`，Runtime 也必须强制降级 `isolated`，不会请求 Owner 打开窗口。`user-chrome` 模式用于用户明确要求拉起 Chrome、使用用户浏览器或已有浏览器状态的场景。runner 会查找系统 Google Chrome，读取用户 Chrome profile 列表，优先选择 `Default` profile，并由 browser-use 将用户 profile 复制到临时目录后拉起可见 Chrome；这样不会直接写用户原始 profile，也能尽量继承用户浏览器登录态。该模式执行前必须向 Owner 和用户说明期间不要操作电脑、鼠标、键盘或浏览器窗口，避免影响自动化点击和填写；它是需要用户日常浏览器状态时的高级模式，不是 Browser Agent 成功运行的默认标准。

2.2.14 起 Browser Agent 对敏感动作采用通用暂停点状态机。任务启动或可见浏览器授权只是允许 Runtime 开始自动化，不代表允许最终提交；runner 遇到提交、保存、确认、权限/角色/会员等级变更、导出敏感数据等动作时必须停在最终按钮前，截图并在结果中写明“等待Owner确认后，将执行...”。Runtime 会识别结构化 `approval`、`approval` 类型截图，以及“等待 Owner 确认 / 暂停审批 / 确认后点击提交”等自然语言信号，先把操作过程 MP4 回复原会话，再创建 Owner 交互卡片。Owner 通过后，Runtime 生成内部 `approvalContinuation:true` 续跑任务，复用同一个 session 和当前标签页状态，并把控制权交回 browser-use Agent 继续完成用户原始目标；Agent 优先使用当前页面，如果页面状态变化、表单丢失或按钮不可用，可以在同一已登录会话内恢复路径、重新搜索、重新填写并完成目标。Runtime 不做手机号、订单号、字段、下拉项等业务表单级校验或点击，权限控制不应把实现流程做成僵硬的字段校验器。同一已批准动作不要重复要求 Owner 确认；如果出现新的、超出上一轮批准范围的敏感动作，才再次暂停说明。外部认证续跑使用 conversation key 精准绑定原始会话和用户，卡片确认会先消费待续跑记录，并通过 Bot + conversation key 级别的运行锁串行化 browser-use runner，避免原任务尚未退出时又启动第二个 runner 抢占同一 profile。该状态机是跨 Skill 通用能力，不包含任何 OMS 菜单或业务字段特例。

浏览器自动化类 Skill 的扩展边界见 [`browser-agent-skill-architecture.md`](browser-agent-skill-architecture.md)。Runtime 只承载跨 Skill 通用机制，例如协议、审批、会话、保活、截图视频、路径脱敏和任务槽释放；具体网站、客户系统、菜单、字段、搜索策略、验证码策略和业务终止条件必须放在对应 Skill 的 `SKILL.md`、`knowledge/` 或 `references/` 中。新增 OMS、政务查询、客户后台等 Skill 时，不得在 `runtime.ts`、`browser-agent.ts` 或 runner 中增加业务特例；应通过系统设置的 `runtime.browserWorkflowGovernance` 配置默认治理扩展点，并在 Skill 自己的 `browser-workflow.json` 中声明 triggers、excludeTriggers、入口、认证、敏感动作和终止条件。

MCP 诊断由主进程通过只读 IPC 暴露给渲染层。诊断不会启动长期 MCP 会话，只检查当前配置的启用状态、传输类型、stdio 命令是否能在 `cwd` 或 `PATH` 中解析、HTTP/SSE URL 是否存在、`cwd` 是否可读、环境变量是否缺值，以及该 MCP 已授权给哪些 Bot。能力页据此展示 `OK/WARN/ERROR`，用于在真正进入 Agent 前发现配置问题。

命令机制位于消息主流程的资源准备之后、通用 Agent 调用之前：

- Runtime 先解析 `/name args`，并保留 `/new`、`/continue`、`/owner`、`/help` 为系统保留命令。
- Bot 的 `commandBindings` 只允许映射到当前 Bot 已授权能力。
- Skill 命令会以绑定后的 prompt 只调用目标 Skill。
- MCP 命令会以绑定后的 prompt 聚焦目标 MCP 服务，并仍只注入当前 Bot 已授权的 stdio MCP 配置；HTTP / SSE MCP 在运行时接入前不会出现在命令和定时任务目标中。
- Suite 命令会把绑定后的 prompt 交给 Agent，并只注入目标套件的上下文摘要；可用 Skill 集合优先收敛到该套件声明且当前 Bot 已授权的 Skills。
- Workflow 命令会复用父套件的上下文和 Skill 收敛结果；简单 Workflow 把 workflow prompt 与用户输入合并后交给 Agent，声明式 Workflow 则按步骤顺序执行。
- App 命令会校验 `commandCallable` 与 Bot policy，再直接执行目标自定义应用。
- `promptTemplate` 支持 `{{args}}`，用于把命令参数整理成稳定输入格式。
- 命令配置 UI 支持新增、别名、Prompt 模板和冲突提示；保存后配置会经过归一化，保留命令和非法命令名不会进入运行态。

定时任务运行时由主进程调度器维护：

- `BotConfig.scheduledTasks` 保存任务定义；状态目录的 `scheduled-tasks.json` 只保存 `lastRunAt`、`nextRunAt`、`lastStatus`、`failureCount`、`retryAt` 和 `pausedReason` 等运行态字段，`scheduled-runs.jsonl` 保存运行审计记录。
- 启动或刷新调度器时，主进程按任务 `id` 合并配置定义与状态文件；旧版 `scheduled-tasks.json` 如果保存了完整任务数组，也只读取运行态字段，避免维护线合并或回滚升级时用旧 schedule、target、delivery 覆盖当前定义。
- 计划类型支持 `interval`、`daily`、`weekly` 和 5 段 `cron`。Cron 表达式由应用内解析器计算下一次触发时间，支持 `*`、列表、范围和步进，仍按任务配置的 `timezone` 解释本地墙钟时间。
- 任务触发时使用独立 conversation key `scheduled:<task-id>`，避免污染私聊或群聊连续会话。
- `command` 目标会复用现有命令执行链；`capability` 目标当前支持 Skill、MCP、套件、Workflow 和支持 `scheduledCallable` 的自定义应用；`agent` 目标复用当前 Bot 的通用 Skill 集合。
- 直接 capability 调用与命令调用共享统一执行分派：Skill/MCP/Suite 走 Claude Agent，自定义应用走受控 app runner；定时任务会额外校验 `allowScheduledUse` policy。
- 定时任务与普通消息共享 `TaskLimiter` 并发上限。
- 用户可手动立即运行已保存且启用的任务；手动运行复用同一执行链路和审计记录，但保留原本已计算的下一次计划时间，避免打乱自动调度节奏。
- 失败重试超过上限后，运行态写入 `pausedReason` 并停止自动排期；手动运行成功会清空连续失败状态并恢复后续排期。
- 失败运行会向任务投递 chat 发送失败告警；告警发送失败只写运行台日志，不改变原运行记录。
- 主进程通过只读 IPC 汇总各 Bot 的 `scheduled-runs.jsonl` 最近记录，渲染层在“定时任务”页和存储管理中展示任务名、Bot、状态、耗时和详情。该历史用于治理审计，不参与会话清理或文件缓存清理。

日志条目可包含结构化 `botId`。运行台使用该字段按机器人隔离展示详细日志，并可按等级筛选；不属于机器人的应用级日志仍保留为全局日志。

运行台 Bot Registry 的动画模式 Beta 完全位于渲染层：`src/main.ts` 使用 `consoleViewMode` 在原列表和 `renderAnimatedBotOffice()` 之间切换，状态来自 `RuntimeSnapshot`、`activeScheduledTasks` 和内存日志 `logs`。动画模式不会新增 IPC、不会写配置、不会启动或停止任务；HUD 中的日志、本地直聊、飞书对话和启停按钮复用既有事件处理。

2.3.2 起动画模式从 CSS / Three.js 示意图重构为 Phaser 俯视运行地图。渲染层在 `mountOfficeAnimation()` 中创建 Phaser Game 和 `OfficeScene`，并在每次主 render 前调用 `disposeOfficeAnimation()` 销毁旧 Phaser Game，避免 Runtime Snapshot 刷新后动画循环残留或 canvas 高度被压缩。办公室底图、导航节点和状态路线属于同一个渲染契约：`OfficeScene.buildRoute()` 使用明确路线表，而不是无向图最短路径；它只产生 Entry -> Rest、Rest -> Task Pickup -> Active Work、Active Work -> Exception -> Rest 和 Active Work -> Rest 的正交路径。共用服务车道通过场景内预约延迟进入，防止快照刷新时机器人相互重叠或超车。货箱入库、取件与异常投递由同一路线状态驱动，不能独立穿越地图。Phaser 采用固定逻辑分辨率和 `FIT` 缩放，`.office-room-3d` 作为固定高度舞台，`#office-phaser-stage` 由 Phaser 接管 canvas；HTML 覆盖层只负责状态、图例、Bot 切换条和选中 Bot HUD。`prefers-reduced-motion: reduce` 会让场景保持静态渲染，不影响 Runtime 行为。WorkAdventure 仅作为虚拟办公室和接近式信息表达参考，因其自托管仓库许可证不适合并入本单机包，当前不复制其代码。

酒店签到自定义应用通过 manifest `contextPolicy.recentImages` 声明受控上下文收集：`custom-app-runner` 可回溯最多 20 条群消息，只保留触发者本人、触发前的图片消息，下载后计算 SHA-256 并按哈希复制到当前 Bot 当前会话的 `apps/<app-id>/input/`。脚本先排除 `consumed-images.json` 中已经成功写表的内容哈希，再对窗口内全部未消费图片逐张请求 `visionRequest`，按 `sourceMessageId` 保留消息批次关系并一次归并所有入住人；逐图 OCR、全批次归并、写入回执和消费账本都位于当前会话私有 workspace。只有宿主返回成功的 `larkWriteResult` 才记录消费哈希，失败批次可在补图后重试。最终脚本只能声明 `larkSheetRequest.operation=hotel-checkin-sync`；宿主以用户态 OAuth 并行读取报名人员表与入住分房表，在 `lark-hotel-checkin` 中先把表格证件值的普通空白、分隔横线、零宽字符、全角数字和全角 X 规范化，再执行完整 15/18 位精确唯一匹配、受限姓名兜底、房号冲突检查和幂等判断；科学计数法或已丢失精度的值不能恢复。无匹配或重复匹配只返回脱敏尾号、配置范围、证件列、读取行数和可解析数量。全部目标单元格随后编译为一次 `sheets +batch-update` 严格事务，dry-run 后执行并逐格回读。读取适配器兼容 lark-cli 1.0.64 的 `annotated_csv/col_indices/row_indices` 和新版结构化 rows。该协议不向脚本下放 Bot Secret、OAuth Token 或任意 lark-cli 参数。

运行台“本地直聊”入口由渲染层以独立弹窗承载，并调用 `runtime:send-local-bot-message` IPC。主进程构造 `sourceAppId="local-bot-chat"`、`chatType="local"`、`chatId="local:direct"` 的合成 `ChatMessage`，再复用 `runWithTaskSlot` 和 `handleMessage`。附件选择走 `runtime:select-local-bot-chat-attachments` 白名单文件对话框；发送前主进程把用户选择的图片、Office、PDF、CSV、文本或其他本地文件复制到 `state/bots/<bot-id>/messages/<message-id>/attachments/` 受管目录，并转换为 `ChatMessageResource` 进入既有资源准备、Office/PDF/CSV/文本预处理和文件缓存链路，Agent 不依赖原始本地路径。Runtime 对该消息启用本地 reply capture：普通 Agent 回复、命令回复、`/new` 重置反馈和 Browser Agent 文本结果都回到本机窗口，不调用 IM Provider；纯文本本地消息跳过平台附件下载。会话仍由 `SessionStore` 写入当前 Bot 的 `sessions.json`，因此存储管理、排障包和 transcript 时间线可继续复用同一套结构。Browser Agent 在本地直聊中可执行受控文本任务结果，但扫码截图、续跑卡片和过程视频等飞书附件发送会在本地消息场景下降级为不发送，避免误向飞书通道投递。

运行台“对话列表”诊断使用内置 runtime capability `runtime:lark-chat-list-viewer` 控制，默认不授予任何 Bot。授权后主进程才接受 `lark:chat-list` IPC，并以当前 Bot 的 bot 身份调用 `lark-cli im +chat-list`。该能力只返回远端对话元数据，不改变消息路由、去重、会话 key 或补处理历史机制。选中对话后的详情来自现有会话存储：私聊通过 `conversationKey === chat_id` 匹配，群聊通过 `conversationKey` 前缀 `chat_id:` 匹配，渲染层可按发送者分组或将多个 session transcript event 展平后按时间合并展示。

飞书应用可能向同一 Bot 长连接投递已在开放平台启用、但当前 `lark-cli event +subscribe` 未注册处理器的表情事件。应用自身添加和移除处理中表情时也会触发这类事件。Runtime 只消费 `im.message.receive_v1`，并过滤 reaction created/deleted 的 `not found handler` SDK 噪声；其他连接错误仍写入日志。

消息处理启动后，添加处理中表情与资源准备、Agent 启动并行执行，不再阻塞模型调用。授权 Skill 到机器人 Claude home 和会话 workspace 的链接同步也并行执行。每条成功回复额外记录资源处理、Agent、飞书回复与总耗时，用于区分本机准备、模型服务和飞书 API 延迟。

应用版本从 Electron `app.getVersion()` 读取。面向用户的更新记录维护在 `electron/release-notes.ts`，通过受控 IPC 提供给渲染层版本弹窗；根 `CHANGELOG.md` 保留更完整的开发和发布记录。

lark-cli 凭据 marker 只用于避免重复初始化；应用进程首次使用机器人身份时仍执行 `config show` 校验。若实际配置或密钥链状态丢失，会使用已保存的 App ID 与 App Secret 自动重新初始化。凭据 marker 加入 per-Bot HOME 版本，升级到 `2.0.3` 后旧 marker 不再阻止 Bot 态配置重新初始化。主进程随后在 Bot 专属 HOME 中执行官方 `keychain-downgrade`，将密钥物化为 Claude sandbox 内的 lark-cli 也能读取的本地文件。启动前置阶段会记录“收到启动请求”和“正在确认飞书 Bot 身份”，`config show`、`config init` 和 `keychain-downgrade` 等短命令有 30 秒超时，避免 CLI 卡住时界面无反馈。用户态 OAuth 只能从应用配置页发起，Agent 不在会话内执行 `auth login` 或要求普通用户扫码。

事件监听、消息回复和表情操作分别使用机器人配置的接收与回复身份。Agent 查找和读取飞书文档、Wiki、云盘与云 PPT 时固定使用已 OAuth 授权的用户态；云 PPT 使用 `drive +export` 导出为 PPTX，而不是按普通文件下载。用户态 OAuth 默认申请文档搜索权限，并按 Bot 合并用户配置的额外 scope。macOS Claude sandbox 使用网络代理限制外部访问，同时允许访问系统 trustd，使 Go 编写的 lark-cli 能校验代理 TLS 证书。文件隔离按 Bot 目录精确拒绝其他 Bot，而不是拒绝整个 `state/bots` 后再回放行当前 Bot，避免 lark-cli 锁文件、安全存储和降级密钥写入被拦截。

## 6. Office 与多模态

- `.docx`、`.pptx`、`.xlsx` 使用内置 ZIP/XML 解析器提取为 `content.txt`。
- 单文件最多 5,000 个压缩条目，解压后总体积最多 200 MB。
- PowerPoint 在多模态开启时调用 macOS `/usr/bin/qlmanage` 生成视觉预览。
- 飞书图片消息下载后编码为模型可接收的多模态内容。
- `video-tools` Skill 使用内嵌 ffmpeg/ffprobe 做 MP4/MOV/WebM 转换、截帧、GIF、元信息分析和关键帧提取；内容摘要先抽取关键帧，再由多模态模型读取图片，不声称自动转写音频。

## 7. 数据目录

打包应用根目录为 `~/Library/Application Support/quarkfantools/`：

```text
config.json
backups/
└── legacy-qah-<timestamp>/
state/
├── file-cache/<sha256>/
└── bots/<bot-id>/
    ├── lark-cli/
    ├── lark-home/
    ├── claude-home/
    ├── deferred-tasks.json
    └── sessions.json
workspace/
├── skills/
├── apps/
├── suites/
├── market-skills/
└── bots/<bot-id>/sessions/<conversation-hash>/
```

首次运行会从旧目录 `~/Library/Application Support/qah/` 迁移配置、Skills 和状态。迁移前会把旧目录完整备份到 `~/Library/Application Support/quarkfantools/backups/legacy-qah-<timestamp>/`，再复制 `config/`、`workspace/` 和 `state/`；迁移完成后写入 `.legacy-qah-migrated` marker，避免重复备份和重复迁移。

延后下载任务由 Agent 使用结构化 `DEFERRED_DOWNLOAD` 结果创建，Runtime 按机器人持久化。用户回复 `/continue <id>` 后，任务进入现有会话串行队列并沿用原 Claude 会话继续处理。消息附件和 Agent 在会话 workspace 中下载或生成的文件会进入应用级全局文件缓存 `state/file-cache/<sha256>/`，使用内容 SHA-256 去重，只由应用主进程管理；元数据记录获准使用该缓存内容的 Bot，Agent 不直接获得全局缓存目录访问权。飞书消息附件下载前会按 Bot 和资源 key 查询缓存索引，命中后复制到当前消息目录。

Agent 需要下载飞书云盘文件或导出云文档继续分析时，可最终输出 `LARK_CACHED_FILE` 结构化请求。Runtime 解析后在主进程中执行受控 helper：先按 Bot、file token、doc type、扩展名和可选 freshness key 查询文件缓存，命中且实际文件仍存在时复制到当前消息目录；未命中才用当前 Bot 的用户态 `lark-cli drive +download` 或 `drive +export` 获取文件，写入缓存后再把本地路径回灌给同一 Claude 会话继续分析。该路径覆盖云盘文件下载和云文档导出首版。Claude SDK 流中的 Bash tool use 会检测裸 `lark-cli drive +download` 和 `drive +export`，命中后中止任务并回复治理提示，避免大文件绕过下载前缓存。存储管理会只读展示文件缓存索引，包含来源类型、关联 Bot、文件名、大小、来源摘要和新鲜度状态，并支持按 Bot 和来源筛选；界面不暴露全局缓存目录路径。索引修复会移除缺失文件索引、清理孤立内容 hash，并补齐可安全恢复的索引字段。会话清理和文件缓存清理在 UI 中分开执行。

一键排障包由主进程 `diagnostics-export` 生成。渲染层只能触发保存对话框，不能指定任意收集路径；主进程固定收集运行快照、脱敏配置、内存日志、落盘日志、存储统计、定时任务历史、MCP/平台诊断和能力审计摘要，并写入用户选择的 ZIP 文件。脱敏规则在主进程递归处理字段名中包含 Secret、Token、API Key、Password、Authorization 等的值。

完整配置导出/导入由主进程 `config-transfer` 生成和解析，入口放在使用手册最下端。导出前主进程逐条弹窗提示敏感后果，用户全部确认后才允许选择保存路径；导出的 JSON 带 `quarkfantools.full-config.v1` 格式标记，不做脱敏，包含归一化后的完整 `AppConfig`，因此模型 Provider、Bot、飞书/企业微信历史配置、连接器、投递路由、Skill 授权、能力授权、命令映射、定时任务定义、MCP 服务、Skill 市场、界面与运行时设置，以及配置文件中保存的 Key/Secret/Token/环境变量值都会被带出。导入时主进程只接受用户选择的 JSON 文件，先停止 Runtime、备份当前 `config/local.json` 到 `config/backups/full-config-import-<timestamp>.json`，再写入归一化配置并重新初始化 Runtime。该能力只迁移配置，不迁移飞书用户态 OAuth 状态、lark-cli HOME、Keychain 降级密钥、会话 workspace、文件缓存、日志、Skill/自定义应用/套件目录内容。

用户可见工作过程仅从 SDK 的工具调用和重试事件生成，并限频发送。模型的 thinking block、隐藏推理和原始工具参数不向用户输出。

## 8. 关键依赖

- `@anthropic-ai/claude-agent-sdk`：Agent 运行内核
- `@larksuite/cli`：飞书事件与 API 工具
- `@playwright/mcp`：默认网页访问与页面验证工具
- `ffmpeg/ffprobe`：内嵌 arm64 视频处理运行时
- `isomorphic-git`：无需系统 Git 的 Skill 市场
- `unzipper`、`fast-xml-parser`：Office 文件预处理
- Electron、Vite、TypeScript：桌面应用与构建
