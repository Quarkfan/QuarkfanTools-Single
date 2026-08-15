# 运行、排障与发布

## 0. 远端授权门禁

- 应用启动后、窗口创建前会请求远端授权文本，只有内容明确包含 `Auth=open` 才继续启动。
- 如果远端返回 `Auth=close`、响应不包含有效 `Auth=` 字段或 HTTP 状态异常，应用会提示“授权未开放”并退出。
- 如果是超时、DNS、断网等网络不可达，不会立即关闭。应用会在 `state/auth-gate.json` 记录首次不可达时间、最近不可达时间和不可达次数；从第一次不可达开始，连续 90 天以上且累计 200 次以上检测都不可达时，才视为未授权并退出。
- 应用运行中会按 10-30 分钟随机间隔复检同一地址；复检得到 `Auth=open` 时会重置网络不可达累计，复检得到 `Auth=close` 或不可达累计达到阈值时会停止 Runtime 并退出。
- 排查启动后立即退出时，先检查远端文件内容是否仍为 `Auth=open`；如果是长期离线环境，再检查 `state/auth-gate.json` 中的不可达累计。

## 1. 用户配置

首次使用需要：

1. 在配置页的 “MODEL PROVIDER” 中配置一个或多个模型 Provider。每个 Provider 需要填写 Base URL、模型名、API Key 和接口兼容模式；Claude Agent 主链路通常选择 Anthropic-compatible，browser-use 浏览器任务优先使用 OpenAI-compatible Provider，也可以回退到 Anthropic-compatible Provider。
2. 在 “系统设置” 中选择 MODEL PROVIDER 使用策略：轮流或随机；如需高可用，可开启“失败切换”，当前命中的 Provider 调用失败后会尝试下一个完整 Provider。
3. 可选选择界面主题：跟随系统、浅色或深色。
4. 新增机器人，选择消息平台。当前正式开放飞书，填写 App ID/App Secret；企业微信因官方能力限制暂时封闭，历史配置会保留但不能启动监听、轮询或投递。
5. 为机器人选择可访问的 Skills。
6. 需要搜索或读取飞书文档、Wiki、云盘或云 PPT 的机器人在应用配置页完成用户态 OAuth。
7. 启动监听。

主题是应用级配置，不随 Bot 变化。跟随系统模式下，界面会跟随 macOS 当前浅色/深色外观自动切换。

多模态模型能力由每个 MODEL PROVIDER 自己的开关控制。PowerPoint 视觉解析和截图识别只会使用已启用、配置完整且开启多模态的 Provider。

每个 Bot 可配置“长任务提示秒数”和“长任务提示文案”。秒数为 `0` 时关闭；大于 `0` 时，单次消息处理超过该时间仍未结束，应用会自动先回复一次配置文案。该提示不替代最终答案，任务完成后仍会正常回复最终结果。

每个飞书 Bot 可配置“历史补处理 Beta 上限”，默认 50，范围 1-500。运行台中正在运行的飞书 Bot 会显示“补处理历史 Beta”按钮，用于断网或长连接中断恢复后手动拉取该 Bot 已记录 chat 游标之后的历史消息。补处理只处理已有游标的 chat，不会扫描 Bot 从未看见过的会话；拉取到的消息仍会经过 mention 路由、Beta 职责判断、去重和原有任务队列。该能力依赖飞书历史消息接口和现场权限，当前仍按 Beta 使用。

运行台的“本地直聊”按钮是 Bot 专属本机对话入口。点击后会弹出本机对话窗口，用户不经过飞书通道即可直接向该 Bot 发送消息，Runtime 会复用该 Bot 的模型 Provider、Skill 授权、命令、能力授权、并发队列和会话存储；会话键固定为 `local:direct`。该入口不要求飞书 Bot 正在监听，适合本机排障、验证 Bot 配置或在飞书外继续和某个机器人对话。输入区固定在弹窗底部，可选择图片、Office、PDF、CSV、文本和其他本地文件；发送前应用会把附件复制到 Bot 消息的受管附件目录，再进入现有资源预处理和缓存链路。需要清空本地直聊上下文时，在输入框发送 `/new`、`新对话` 或 `重置会话`。

运行台的“飞书对话”按钮是 Bot 专属本机诊断入口。默认没有 Bot 可用；需要先在 Bot 编辑弹窗的“能力”分组勾选“飞书对话列表诊断”。启用后，在运行台对应 Bot 行点击“飞书对话”，应用会以该 Bot 的 bot 身份调用 `lark-cli im +chat-list` 获取 Bot 可见群聊和私聊，只展示对话名称、类型、`chat_id` 和最近消息时间。选中对话后，应用只按 `chat_id` 查询已有本地 `sessions.json`，不会新增远端消息正文拉取通道。群聊会匹配同一 `chat_id` 下的多个 `chat_id:sender_id` 会话，可按发送者分组，也可合并为按时间排序的时间线。

## 2. Skill 来源

- **内置 Skills**：随安装包提供，无需导入。
- **本地 Skill 市场**：在 GUI 选择文件夹后复制到 `workspace/skills/`，默认不授权给任何机器人。
- **Skill 市场**：配置 HTTPS Git URL、分支和可选 Token，应用启动时同步到 `workspace/market-skills/`。

Skill 市场使用应用内置纯 JavaScript Git 客户端，只支持 HTTPS。拉取暂时失败时保留现有市场副本；仓库或分支改变时重新克隆。

“技能市场”页面展示全部 Skill 的来源和描述，并允许删除本地导入的 Skill。删除会停止当前监听并撤销所有机器人对该 Skill 名称的授权。Git 市场和应用内置 Skill 不能在列表中单独删除。

导入本地 Skill 时，如果目标目录或 `SKILL.md` frontmatter `name` 与已有本地 Skill 冲突，应用会弹出冲突处理选择：“以新的为准”覆盖现有受管目录，“以旧的为准”保留现有版本，“自己编辑”会打开新旧 `SKILL.md`，用户手动调整后可重新导入。

Skill 市场顶部提供“Skill 规则校验”区域。规则以自然语言保存，用户可勾选生效规则；导入本地 Skill 后会自动用启用规则调用 Runtime 模型评审 session，列表中的“规则校验”也可手动触发。评审会返回通过、失败或需人工确认状态；本地导入 Skill 如果命中可自动修复的问题，列表会出现“一键修改”。当前默认规则包含专业知识问答来源标注，以及浏览器自动化 Skill 结构规范。前者可向 `SKILL.md` 追加内部/外部知识来源标注指令；后者要求浏览器类 Skill 使用 `browser-workflow.json` 描述触发边界、默认模式、稳定 session key、认证续跑、敏感动作确认、终止条件和客户侧路径脱敏。内置或 Git 市场 Skill 不能直接一键修改，需要先复制为本地 Skill。

导入或同步后，需要进入机器人配置明确授权 Skills。新增 Skill 不会自动进入任何机器人的权限范围；Skill 较多时可搜索名称或描述，并对当前筛选结果批量授权或取消。技能市场页可按来源或“未授权给任何 Bot”筛选，并展示授权概览。

内置 `video-tools` Skill 用于本地视频处理。它支持 MP4/MOV/WebM 转换、指定时间或周期截帧、视频转 GIF、`ffprobe` 元信息分析，以及抽取关键帧后交给多模态模型做内容摘要。Agent 运行时会收到 `QFT_FFMPEG_BIN`、`QFT_FFPROBE_BIN` 和 `QFT_FFMPEG_RUNTIME_DIR` 环境变量，并且 sandbox 只读放行该 runtime；普通用户不需要安装 ffmpeg。若安装包缺少内嵌二进制，Skill 应报告“当前包缺少 embedded video runtime”，而不是要求客户安装命令行工具。

## 2.1 套件、自定义应用与能力治理

“能力”页展示统一能力目录、已导入的套件和自定义应用。套件目录必须包含 `suite.json`，导入后复制到：

```text
~/Library/Application Support/quarkfantools/workspace/suites/<suite-id>/
```

套件用于按角色或行业组合 Skills、自定义应用、MCP 和工作流说明。当前版本支持导入、预览、Bot 挂载授权、版本/发布者/可信来源/标签展示、同 ID 升级和卸载；挂载套件不会自动替代底层 Skill、自定义应用或 MCP 的显式授权。套件卸载前会检查 Bot 授权、命令和定时任务引用。

能力页的“扩展治理”面板会集中展示自定义应用、套件和 Workflow 的治理诊断：

- 自定义应用：展示入口类型、网络权限、文件系统权限、Owner 审批声明和可调用能力声明带来的风险。
- 桌面自动化自定义应用：如果 manifest 声明 `desktopAutomation`，能力页会把屏幕录制、辅助功能、剪贴板和键盘输入标记为高风险；当前 PoC 阶段 `autoSend=true` 会作为阻断错误。
- 套件：展示缺失的 Skill、自定义应用或 MCP 依赖、来源可信提示和 Workflow manifest 问题。
- Workflow：展示步骤 capability 引用缺失。

导入资源不等于授权给 Bot。授权前应先处理扩展治理中的 `ERROR` 和 `WARN` 项；高风险自定义应用只应授权给明确可信的 Bot，并结合 Owner 审批策略使用。

Bot 编辑弹窗可为 MCP、自定义应用和套件授权行配置运行策略：`Agent + 命令 + 定时`、`仅 Agent`、`Agent + 命令`、`Agent + 定时`、`使用前 Owner 审批` 或 `已授权但禁用运行`。策略会写入 `capabilityRefs[].policy`，保存 Bot 配置时不会被默认值覆盖。

酒店签到等声明 `permissions.commandApproval="direct"` 的受控命令应用会显示“命令直接执行”，同时保留“已授权但禁用运行”选项。客户已经复制的旧签到应用不需要重新复制：新版会在“能力 > 自定义应用”对应行显示“可升级”和“立即升级”；客户点击并看到“应用升级成功”后才会切换为直接命令。升级会更新内置模板代码和平台声明，表格 Token、Sheet ID、列映射和写入开关保持原值，不会静默迁移。

签到模板 `0.3.2` 修复模型正向说明被误判为失败原因。客户已有 `0.3.1` 副本安装新包后，在“能力 > 自定义应用”点击该应用的“立即升级”，看到“应用升级成功”后再测试即可；无需重新复制应用、重配命令、OAuth、表格 Token、Sheet ID、列映射或写入开关。

签到模板 `0.3.3` 进一步按现场交互收口：先发送全部图片，图片消息本身不要 @Bot，最后单独 `@Bot 签到`；应用只在指令出现时向前读取同一发送者最多 20 条消息，忽略成功消费的图片，并把其余所有未处理消息批次一起签到。只有严格写表事务成功才消费图片，失败可补图重试。纯数字房号末位被模型描述为 `9/P` 时按 `9` 归一化，不再仅因此人工阻断。排障时可用“高速工作流已委派命令”确认真正的签到入口；单独 `[post 消息]` 的 Agent 回复不是签到命令结果。

报名表证件匹配由客户端 Runtime 执行，不在签到应用脚本内。Runtime 会先规范化证件列中的普通空白、分隔横线、零宽字符、全角数字和全角 X，再要求完整 15/18 位号码唯一匹配；科学计数法或已丢失精度的表格数值无法恢复，应把证件列设为文本后重新录入。失败信息中的脱敏尾号、读取范围、证件列、读取行数和可解析证件数量可用于区分 OCR、范围、配置和单元格格式问题。完整号码只可在客户本机私有 `normalization-cache.json` 中核对，不得进入普通日志或排障包。此匹配逻辑随客户端发布，更新时不需要重建签到应用副本或重新授权。

所有从内置模板新复制的应用都会在 `.qft-app-state.json` 记录来源模板 ID 和版本。应用升级后，系统启动或刷新能力目录时比较内置版本；发现新版只显示提示，不自动应用。点击“立即升级”后主进程会先备份本地应用到临时目录，再更新模板文件和平台 manifest 字段，同时保留应用 ID、名称、权限选择、上下文策略及模板外业务配置；校验失败会恢复原目录。升级成功后列表移除“可升级”，生命周期变为“已升级”，并展示新的模板版本。

当 Bot capability policy 设置 `requireOwnerApproval=true`，或自定义应用 `app.json` 声明 `permissions.requiresOwnerApproval=true` 时，命令调用会先私聊 Owner 创建审批请求，不会直接执行目标能力。定时任务命中该策略时会失败并在运行历史中记录“需要 Owner 审批”，同时向任务投递 chat 发送失败告警，避免无人值守任务绕过审批边界。

能力页的“Bot Governance Console”会按 Bot 展示授权引用、policy、命令数量、定时任务数量和最近能力审计统计；“Capability Usage Audit”会展示最近命令、定时任务和 Owner 审批阻断记录。审计文件位于 `state/bots/<bot-id>/capability-audit.jsonl`，只读用于治理排障，不作为授权来源。

能力页的 “IM / CONNECTORS” 面板会按 Bot 检查消息平台、企业微信封闭状态、飞书知识连接器、投递路由和钉钉占位状态。它用于在真实端到端验证前发现常见配置缺口，例如飞书资料连接器未配置、投递路由未填写 `chat_id`，或旧企业微信 Bot 仍停留在封闭 Provider 上。

Skill、本地自定义应用和套件卡片都提供“打开目录”操作，用于在 Finder 中定位已发现资源目录。渲染层只传资源类型和 ID，目录解析由主进程重新发现资源后完成，不支持打开任意用户输入路径。

自定义应用目录必须包含 `app.json`，导入后复制到：

```text
~/Library/Application Support/quarkfantools/workspace/apps/<app-id>/
```

开发环境中对应仓库根目录下的 `apps/<app-id>/`。

`app.json` 至少需要声明 `id`、`name` 和 `entry`。`id` 只能包含小写字母、数字、短横线、下划线和点。导入自定义应用不会自动授权给任何 Bot；需要在 Bot 编辑弹窗中勾选“允许访问的自定义应用”。当前 `node` 和受控 `executable` 入口可执行；`webview`、`mcp-adapter` 和 `workflow` 会在能力页和 Bot 授权区显示建设中，不会出现在命令或定时任务目标中。能力页会展示自定义应用生命周期状态、manifest 诊断和权限提示；同 ID 新版本可通过“升级”替换本机受管目录并保留首次安装时间。卸载前必须确认没有 Bot 授权引用，也没有套件依赖该应用。

微信桌面辅助 Agent 仅作为自定义应用 PoC 存在，内置模板位于 `builtin-apps/wechat-draft-assistant/`。该模板会尝试激活微信，读取微信窗口边界，截取当前微信窗口，并通过本地初筛和已配置多模态模型识别可见未读；识别到多个可见未读候选时，当前会按视觉模型返回顺序读取最多 5 个会话，每个会话只抽取打开后当前窗口可见消息。提供草稿时才会把草稿写入系统剪贴板。它不会搜索联系人、粘贴输入框或点击发送。测试前需要用户在 macOS 系统设置中授予 QuarkfanTools 辅助功能权限和屏幕录制权限，并在配置页填写支持视觉输入的 Claude / Anthropic 兼容模型。首版仍应停在可见未读读取和草稿模式，由用户手动确认会话、粘贴和发送。

能力页的自定义应用卡片点击后会打开应用详情弹窗，弹窗内按当前应用提供“回复后处理”。每个应用默认原样返回输出；选择“交给大模型总结后返回”时，主进程会按系统设置中的 MODEL PROVIDER 策略选择当前可用模型，对该应用最终回复做一次无工具文本总结。该总结不会把 API Key 传给自定义应用脚本。适合只让微信多会话读取这类高噪声应用整理为更短回复，同时让其他应用保留完整原始输出。旧版全局 `runtime.customAppReplyProcessing` 只作为兼容兜底，新配置应写入 `runtime.customAppReplyProcessingByApp[appId]`。

自定义应用需要把处理结果联动投递到飞书群等目标时，应先在 Bot 编辑弹窗配置并启用“结果投递路由”，然后让自定义应用 stdout 返回受控 `deliveries` 请求。例如：

```json
{
  "ok": true,
  "reply": "已读取 2 个未读会话，摘要如下...",
  "deliveries": [
    {
      "routeId": "ops-group",
      "useReply": true,
      "label": "运维群"
    }
  ]
}
```

`routeId` 必须等于当前 Bot 已启用投递路由的 ID。未显式提供 `text` 且 `useReply` 不为 `false` 时，应用会把回复后处理完成后的最终文本投递到该路由；提供 `text` 时则投递指定文本。自定义应用输入上下文只会看到可用路由摘要，不会拿到 `chat_id`、App Secret、OAuth 状态或任意发送接口。

安装包内置模板位于 `builtin-apps/` 和 `builtin-suites/`，打包后放在 `resources/builtin-apps` 与 `resources/builtin-suites`。能力页会把这些资源标记为“内置模板”，展示在自定义应用和套件列表中，但不会提供卸载或升级入口。用户需要改造模板时，应复制目录后再作为本地自定义应用或本地套件导入；内置模板本身用于学习 manifest、Workflow 和命令/定时调用结构。

点击能力页的自定义应用或套件卡片会打开说明与 Manifest 编辑器。本地导入的自定义应用可直接编辑并保存 `app.json`；本地导入的套件可直接编辑并保存 `suite.json`。保存时主进程会先写入并重新解析 manifest：如果 JSON 语法错误、入口缺失、权限字段非法、Workflow 步骤重复或存在阻断诊断，会恢复保存前文件并把错误反馈给 UI。编辑现有资源时不能修改 `id`；需要新 ID 时应复制模板或重新导入。内置模板不能直接编辑，必须在弹窗里填写新的本地 ID 并点击复制，生成本地副本后再保存。

当前已接入命令路由：Bot 编辑弹窗中的“命令映射”可新增 `/xxx` 并绑定到已授权 Skill、已授权 stdio MCP、已授权套件、已授权套件下派生的 Workflow，或绑定到已授权且声明 `commandCallable=true` 的可执行自定义应用。命令支持配置别名，命令名和别名仅建议使用小写字母、数字、短横线和下划线；`/new`、`/continue`、`/owner`、`/help` 为保留命令。用户发送 `/help` 时，应用会自动列出当前 Bot 已启用命令、别名和说明。命令映射区会提示保留命令或命令名/别名冲突。

命令绑定支持可选 `Prompt 模板`。模板中的 `{{args}}` 会在收到命令时替换为实际参数，例如把 `/ppt 周报` 变成固定格式 prompt 再交给目标 Skill、目标 MCP、套件上下文下的 Agent，或某个派生 Workflow。若绑定的是自定义应用，则模板结果会作为 `input` 传给应用入口。

Workflow 来自套件 `suite.json` 中的 `workflows`。未声明 `steps` 时，Workflow 按 `prompt` 作为强约束执行；声明 `steps` 时，当前支持 `prompt` 步骤和 `capability` 步骤。`capability` 步骤可调用已授权 Skill、MCP、套件或自定义应用，但不能递归调用 Workflow。

Workflow step 可选字段：

- `input`：步骤输入模板，支持 `{{input}}`、`{{previous}}`、`{{workflowPrompt}}`、`{{stepPrompt}}`、`{{steps.<stepId>}}` 和 `{{variables.<key>}}`。
- `condition`：步骤执行条件，支持 `if` 模板与 `equals`、`includes`、`matches`、`not` 判断；不满足时写入 skipped 事件。
- `repeat.maxTimes` / `repeat.until`：步骤循环上限和提前结束条件。
- `continueOnError`：步骤重试耗尽后允许 Workflow 继续执行。
- `timeoutSeconds`：单步超时秒数，超过后该尝试失败。
- `retry.maxAttempts`：单步最大尝试次数，适合包裹偶发失败的自定义应用或外部能力。

Workflow 执行过程会进入运行台日志。日志会记录每个步骤开始、完成、失败、跳过和重试尝试次数；定时任务触发的 Workflow 还会把步骤状态、尝试次数和短输出摘要写入 `state/bots/<bot-id>/scheduled-runs.jsonl` 的运行记录。

Bot 编辑弹窗中的“定时任务”当前支持：

- `interval`：按分钟间隔触发
- `daily`：按时区和时间点每日触发
- `weekly`：按时区、时间点和周几触发
- `cron`：按 5 段表达式触发，格式为 `分钟 小时 日 月 周`，支持 `*`、列表、范围和步进；例如 `15 9 * * 1-5` 表示工作日 09:15，`*/30 8-20 * * *` 表示每天 08:00 到 20:59 每 30 分钟

任务目标支持：

- `agent`：按当前 Bot 已授权 Skill 集合执行
- `command`：复用该 Bot 已启用命令
- `capability`：直接调用已授权 Skill、stdio MCP、套件、已授权套件下派生的 Workflow，或声明 `scheduledCallable=true` 且入口可执行的自定义应用

定时任务需要填写投递 `chat_id`。优先填写真实会话 ID，例如飞书群 `oc_xxx`；为兼容旧配置，运行时也会把已启用的结果投递路由 ID/名称解析为该路由的真实 `chat_id` 和 provider，但不要把未填写目标的空路由 ID 当作投递目标。任务只在应用运行期间触发，并与普通消息共享并发上限；如果应用启动后发现持久化的 `nextRunAt` 已到期，会保留该到期时间并在本次运行中尽快触发一次，而不是直接跳到下一次未来计划。若目标能力的治理 policy 禁止定时调用，任务会在运行记录中明确失败原因，并向投递 `chat_id` 发送失败告警。Bot 编辑弹窗支持对已保存且启用的任务点击“立即运行”，手动运行会进入同一运行历史，并保留原本已计算的下一次计划时间。

任务编辑弹窗中的“治理”区可配置失败重试。最大重试次数为 `0` 时不立即重试；大于 `0` 时，计划触发失败会按“重试延迟分钟”设置下一次 `retryAt`，并优先于原计划触发。连续失败超过上限后任务会写入暂停原因并停止自动排期，列表和任务编辑弹窗会显示该原因。手动立即执行不消耗重试次数；手动或计划执行成功会清空连续失败状态。

任务定义与运行态分开持久化：用户编辑的 schedule、target、delivery、retry 等定义字段保存在配置文件；`lastRunAt`、`nextRunAt`、`lastStatus`、`failureCount`、`retryAt` 和 `pausedReason` 保存在 `state/bots/<bot-id>/scheduled-tasks.json`。升级时可读取旧版完整任务数组状态文件，但只合并运行态字段，避免旧状态覆盖当前任务定义。

Bot 编辑弹窗中的任务区以列表展示任务摘要和操作；列表中可直接“状态/日志”“立即执行”“编辑”“删除”，详细计划、目标和投递参数在任务编辑弹窗中配置。任务编辑弹窗底部也提供“立即执行已保存任务”，方便用户编辑后就近触发；新增草稿或未保存修改需要先保存。“状态/日志”弹窗会展示当前启用状态、计划、目标、投递、上次执行、下次执行、失败计数、重试时间、暂停原因、Prompt 和最近几条运行详情，并提供同一个立即执行入口。任务运行期间，相关“立即执行”按钮会显示“执行中”并禁用，完成、失败或跳过后自动恢复。

“配置”页中的 MCP 服务当前支持：

- `stdio` 命令
- HTTP / SSE URL 占位配置
- 参数列表
- 可选环境变量
- 可选超时
- `alwaysLoad` 开关

配置完成后，还需要在 Bot 编辑弹窗中勾选“允许访问的 MCP”，并通过同一行的策略下拉决定是否开放给 Agent、命令和定时任务。只有被授权、已启用且传输类型为 `stdio` 的 MCP 才会进入该 Bot 的 Claude Agent SDK 上下文；当前只有 `stdio` MCP 可以作为命令映射或定时任务 capability 的直接目标。HTTP / SSE 现在只用于提前保存服务地址和治理诊断，不会注入运行时。

应用还内置一个默认 Playwright MCP，不在配置页展示，也不需要单独授权。它让 Agent 默认拥有网页访问和验证能力，包括打开页面、点击、填写表单、读取页面结构、查看网络请求和截图。运行时固定使用系统 Chrome channel 的 headless 隔离会话，文件写入当前 workspace 的 `.playwright/`，不会复用用户日常浏览器 profile 或登录态，也不会拉起可见 Chrome 窗口。正式安装包不再内嵌 Playwright Chromium / Chrome for Testing；Chrome 是客户机器的默认前置要求。

2.2.8 起新增 Browser Agent Runtime 和内置 `browser-tools` Skill。它用于“根据操作手册代操作”“自主完成网页任务”“网页 QA”“生成操作手册”等场景。Bot 必须在能力页显式授权“浏览器 Agent 自动化”后，Agent 才能通过 `BROWSER_AGENT_TASK` 协议请求 browser-use 任务；默认策略要求 Owner 审批。发版前必须运行 `scripts/install-arm64-browser-use-runtime.sh` 生成 `runtime/browser-use/arm64/bin/python`、browser-use 0.13.4、mcp 1.26.0 和相关依赖；`npm run pack:prepare` 会强校验该 runtime，缺失或依赖不完整时直接失败。应用不会退回到用户本机随意安装的 Python 或 shell 命令；Chrome 浏览器是此能力唯一允许的外部用户前提。

2.2.13 起浏览器 Skill 扩展治理进入系统设置和完整配置。`runtime.browserWorkflowGovernance` 控制默认 `runtimeOnly`、默认禁用工具、默认审批模式、通用后台触发词、网页操作意图词、人工认证触发词和敏感动作触发词；支持人员可以在应用“配置 > 系统设置 > 浏览器 Skill 扩展治理”中维护，也可以通过完整配置导出/导入迁移。具体客户系统仍必须在自己的 Skill 目录中提供 `browser-workflow.json`，声明 `triggers`、`excludeTriggers`、入口、登录后页面、认证、敏感动作和终止条件。认证必须写成结构化契约：二维码、扫码、OAuth、SSO、企业微信登录等外部认证使用 `authentication.flow:"external-wait"`；账号密码登录使用 `credential-login`；验证码使用 `captcha-assisted`；短信/OTP/MFA 使用 `otp-assisted`；需要用户输入一次性信息但不是扫码时使用 `manual-input`。不要为新增客户后台继续修改 `electron/claude.ts`、`electron/runtime.ts` 或 runner；除非是跨 Skill 通用能力，否则应落在 Skill 目录或全局治理配置中。

能力工厂 Beta 用于生产和迭代上述能力，而不是绕过治理。支持侧可进入“能力工厂”，先在左侧 Build Target 选择新建 Skill、新建 Browser Workflow Kit、修改 Skill、修改 Browser Workflow Kit 或配置变更，再用对话窗口生成普通 Skill、Browser Skill 或配置变更草稿；也可直接填写 New Browser Workflow Kit 表单。Builder 对话接入 Claude Agent SDK 内核并注入默认职责提示词，用于理解需求、解释草稿、追问缺失信息和提示风险；真正生成、发布、应用和探索仍走受控流程。修改已有能力时，外部导入、本地生成、Git 市场和内置来源均可作为目标；“修改 Skill”只调整 `SKILL.md`、`knowledge/`、`references/` 与受控 `scripts/`，不会改 `browser-workflow.json`；“修改 Browser Workflow Kit”才调整认证 flow、触发边界、敏感动作、浏览器模式和认证探索。如果目标来自内置或 Git 市场，发布后会形成本地覆盖版本，不会改写原始目录；外部导入 Skill 会在受管本地副本上发布修订。Browser Workflow Kit Builder 至少需要系统入口 URL 和认证 flow，建议同时填写系统类型、稳定 sessionKey、触发词、排除触发词、目标任务和敏感动作。点击发布前，草稿只位于 `workspace/builder/drafts/<draft-id>/`；发布后才写入 `workspace/skills/<skill-id>/`，并且仍需要在 Bot 编辑器里显式授权。

认证探索 Loop 有“只规划”和“真实执行”两种用法。只规划会生成 `isolated`，以及用户显式允许后的 `managed-browser` 尝试计划，不打开浏览器，也不会把无头标记为失败。真实执行会调用 Browser Agent Runtime，默认先跑 `isolated`；只有能力工厂里勾选允许托管可见 Chrome 时，才交叉尝试 `managed-browser`。探索结果会更新草稿中的 `references/auth-exploration.md` 和 `browser-workflow.json.browserModeAssessment`。如果 `isolated` 打通，应保持默认无头；如果只有 `managed-browser` 打通，Skill 可标记为需要用户明确要求可见托管 Chrome；如果两者都未打通，应继续补充凭据、验证码、OTP、扫码或人工确认信息，不要把客户系统规则写进 Runtime。

系统问答助手 Beta 用于支持侧和用户快速查配置、排障和打开配置页面，不用于创建 Skill。点击右下角 `?` 图标可打开独立问答窗口；状态写入 `workspace/assistant/`，不会复用能力工厂的 `workspace/builder/`。助手对话接入 Claude Agent SDK 内核并注入默认职责提示词，窗口支持新建会话、切换历史会话、查看当前会话详情和发送后自动滚动。用户可询问当前 Bot、模型 Provider、OAuth scope、MCP、命令、定时任务、Runtime 并发等配置；也可要求打开模型、Bot/OAuth、MCP、技能市场、自定义应用、定时任务、运行台日志、能力治理或存储管理页面。需要改配置时，助手会生成独立配置草稿，确认应用后才写入真实配置并重启 Runtime。

Browser Agent 支持 `isolated`、`managed-browser` 和 `user-chrome` 三种模式。`isolated` 是默认推荐路径：使用用户本机 Google Chrome 的 headless 模式和 QuarkfanTools 自己的受控 browser-use profile，不复用用户日常 Chrome 登录态，也不拉起可见 Chrome 窗口；同一 Bot、同一 Skill、同一 chat_id 和 sender_id 会得到稳定 Browser Agent session，登录态、cookie 和本地存储保存在当前 workspace 的 `.browser-agent-sessions/` 下，避免每轮重新扫码登录。Runtime 会在 Agent 只输出 `BROWSER_AGENT_TASK` 时自动补入当前飞书 `chat_id`、发送者和消息 ID，并根据已授权 Skill 的 `browser-workflow.json` 把模型输出的随机 `sessionKey` 归一到业务工作台 key，例如 `yld365-oms` 或 `yld365-mobiao`；域名、登录页、SSO 跳转页和当前 URL 只作为入口或恢复线索，不作为会话身份。Skill 明确提供 `sessionKey` 时也只作为当前发送者归属内的子键，不允许跨发送者复用登录态。涉及扫码登录、二维码、OAuth、SSO 或企业微信登录时，Runtime 会自动保活受控浏览器会话，并把该任务纳入 Owner 审批窗口；返回二维码截图后，用户可以扫码，下一轮请求会优先重连该会话，重连失败时也会用同一 profile 重开。保活会话的 `keepAliveExpiresAt` 与 Owner 授权窗口一致，到期前 Runtime 会私聊 Owner 请求续期；通过后继续保活一个周期，拒绝则关闭对应浏览器进程并写回 session 元数据；Owner 暂不处理时授权窗口会过期，但浏览器工作台和登录 profile 仍保留，后续任务需要重新审批后再复用。

内置 `yld365-mobiao-assistant` 用于魔表（魔介魔数据 / `f-admin.yld365.cn`）后台，和 OMS 一样走 Browser Agent Runtime，但登录方式是用户名、密码和图片验证码，不是扫码登录。支持侧测试已确认 `https://f-admin.yld365.cn/login` 在 headless `isolated` 路径下可打开，并能看到“魔介魔数据 / 在线表单管理系统”登录页和验证码图片；一轮高分辨率验证码近景识别成功后进入 `https://f-admin.yld365.cn/forms`，页面标题为“我的表单 - 魔介魔数据”。正式 Skill 不应唤起可见浏览器，也不应仅因为 URL 或页面标题包含 `/login` / `登录` 就触发“扫码截图已发送”或“扫码/登录完成后继续”卡片。用户必须在当次需求中提供用户名和密码，Runtime/Skill 不保存凭据。验证码只能基于当前页面截图识别，不要单独访问验证码图片地址、新开标签页查看验证码或主动刷新页面取码，因为这些行为可能导致验证码刷新；验证码识别应优先保存高分辨率验证码近景截图，验证码错误后页面自动刷新时，最多基于新页面重试 3 次。若多模态识别明显不可靠、连续识别不正确或无法确认验证码，应把当前验证码近景截图发给原始用户请求人工输入，收到后复用同一会话和当前页面继续提交；用户未回复、人工输入仍失败或总尝试达到 3 次时停止并保留验证码近景截图和完整页截图。

2.2.14 起敏感动作审批分为“任务启动/可见浏览器授权”和“最终提交前确认”两层。前者允许 Browser Agent 开始访问和准备页面；后者在提交、保存、确认、会员等级变更、权限变更、导出敏感数据等最终动作前触发。若 Browser Agent 返回 `approval` 字段、`approval` 截图，或摘要里出现“等待 Owner 确认 / 暂停审批 / 确认后点击提交”等信号，Runtime 会先发送操作过程视频，再给 Owner 私聊交互卡片。Owner 通过后会复用当前 `session.key` 和当前标签页状态生成 `approvalContinuation` 续跑任务，并把控制权交回 browser-use Agent 继续完成用户原始目标。Runtime 不做手机号、订单号、字段、下拉项等业务表单级校验或点击；模型优先使用当前已准备页面，如果页面状态变化、表单丢失或按钮不可用，可以在同一已登录会话内恢复路径、重新搜索、重新填写并完成目标。权限控制的职责是敏感动作前暂停和 Owner 确认，不应把实现流程做成僵硬的字段校验器；同一已批准动作不会重复要求 Owner 确认，新的超范围敏感动作才再次暂停。拒绝时不会继续提交。扫码续跑卡片会携带 conversation key，点击后原子消费待续跑状态；同一 Bot + conversation key 同时只允许一个 browser-use runner 任务占用 profile，但这个任务锁与浏览器保活是分离的：扫码截图写出 `earlyManualAuthReturn` 后 runner 应主动退出自身并释放任务锁，Chrome/CDP 会话继续保留。若历史 runner 尚未释放，续跑最多短等数秒，随后直接复用保活会话继续，避免两个 runner 同时打开同一 profile 造成 `BrowserStartEvent` timeout，也避免扫码后继续被旧任务锁拖到 10 分钟超时。扫码续跑状态保存的是 Skill 业务 `sessionKey`（如 `yld365-oms`），不是已经派生完成的 `result.session.key`；否则下一轮会把完整 session key 再包裹一次，得到另一个 profile，表现为“用户扫码后继续仍然是二维码页”。扫码等待阶段的客户侧输出应保持极简：发送二维码/登录截图和继续卡片即可，不发送操作过程视频、浏览器会话 key、保活说明或长摘要；真正进入系统并执行查询/操作后才发送过程视频。Browser Agent 的最终 session key 永远包含 Bot、Skill、`chat_id`、`sender_id`、浏览器模式和业务工作台 key；即使 Skill 输出了显式 `sessionKey`，Runtime 也只把它作为当前发送者隔离命名空间内的子键，不允许跨发送者复用登录态。排障时如果用户说“已经到了确认页面但没有卡片”，优先检查结果 `summary` 是否包含等待 Owner 的暂停描述、运行日志中是否出现“已向 Owner 发送 Browser Agent 敏感动作确认请求”，以及 `owner-escalations.json` 是否产生待处理记录；如果用户说“确认后两个任务/没有视频”，检查是否出现“Browser Agent 扫码确认等待原任务释放会话”和同一 conversation key 下是否只有一个 active runner；如果 Owner 通过后没有继续，检查是否重新进入了普通 browser-use Agent、是否命中同一个 session key、是否有 `BrowserStartEvent` 或模型调用超时。

`managed-browser` 使用用户本机 Google Chrome 的可见窗口，但仍然使用 QuarkfanTools 独立 profile，不读取用户日常 Chrome 数据。它只能在用户明确要求拉起可见浏览器、内置浏览器或托管浏览器时使用；用户没有明确要求时，哪怕 Skill 或模型输出 `managed-browser`，Runtime 也会强制降级为 `isolated`，不会向 Owner 请求打开窗口。国家药监局化妆品备案查询 Skill 默认也必须使用 `isolated`；只有用户明确要求可见浏览器时才允许改用 `managed-browser`。只有客户明确要求复用自己的浏览器登录态或“打开我的 Chrome”时，才使用 `user-chrome`。

isolated 和 managed-browser 多轮状态排查重点看结果里的 `session.key`、`session.profileDir`、`session.actualUserDataDir` 和 `session.cdpUrl`。正常持久会话中，`actualUserDataDir` 应该指向 `.browser-agent-sessions/<session-key>/profile`；如果出现 `/var/folders/.../browser-use-user-data-dir-*` 或其他临时目录，说明 browser-use 把托管 profile 当成 Chrome profile 复制走了，登录态不会稳定写回下一轮。当前 runner 已对 `.browser-agent-sessions/` profile 做保护，保留 `user-chrome` 模式的临时复制行为，但托管持久 profile 不再被复制。

如果用户反馈“任务已经结束或没有继续执行，但运行台仍显示 1 个运行中任务”，优先检查运行日志中最后一次 `lark-cli im +messages-reply`、Owner 审批反馈、结果转发或移除处理中表情是否超时。运行台的 `activeTasks` 来自 Runtime 的并发槽，只有 `handleMessage` 完整返回后才释放；因此最终回复或清理动作若挂住，会表现为业务任务已结束但任务槽未释放。飞书回复已统一走 30 秒超时封装，超时后会写入错误日志并释放任务槽；旧版本现场可通过重启应用临时清掉内存中的卡住槽位。

`user-chrome` 只适合客户现场明确需要用户日常浏览器状态的场景，例如用户明确要求“拉起 Chrome”“打开我的 Chrome”“用本机浏览器/已有浏览器状态”。该模式执行前必须提醒用户不要操作电脑、鼠标、键盘或浏览器窗口。runner 会找到系统 Google Chrome，读取用户 Chrome profile 列表，优先选择 `Default` profile，并由 browser-use 把 profile 复制到临时目录后拉起可见 Chrome；这样不会直接修改用户原始 Chrome profile，也能尽量继承用户浏览器里的登录态。结果会记录 `browserMode`、Chrome profile、实际 user data dir 和 Chrome 可执行路径，便于本地排障确认没有误走 headless/isolated，但这些本机路径不得出现在客户侧回复中。提交、付款、购买、删除、发布、发送消息、权限或密钥变更等敏感动作必须暂停并请求 Owner 确认。用户未明确指定其他语言时，Browser Agent 默认要求中文界面和中文结果；目标站点支持多语言时优先选择或保持简体中文。客户侧任务结果应优先发送操作过程 MP4 和步骤摘要；飞书用户无法看到本机浏览器时，通过视频了解执行状态。

系统设置里的“浏览器 Agent 授权周期（分钟）”用于控制 Owner 通过后的同类任务免审批窗口和保活续期提醒周期，默认 30 分钟，范围 1-1440 分钟。扫码登录等保活场景到期前会按该周期向 Owner 请求续期；通过后继续保活同样时长，拒绝则关闭对应浏览器会话。Owner 暂不处理或授权窗口自然过期时，不再自动销毁浏览器工作台和 profile；后续任务会重新走 Owner 审批后复用。

“能力”页会展示每个 MCP 的诊断状态：

- `OK`：服务已启用、命令可解析，并且至少授权给一个 Bot。
- `WARN`：配置可解析但存在治理提示，例如尚未授权给任何 Bot，或服务已停用。
- `ERROR`：命令无法解析、cwd 不存在或不可读、缺少启动命令，或 HTTP / SSE 未填写 URL。

页面初始加载只做轻量静态检查。点击“刷新 MCP 诊断”时，应用会对静态检查通过的 `stdio` MCP 做短生命周期协议探测：启动进程、发送 `initialize`、发送 `tools/list`、展示最多 20 个工具名，然后关闭进程。失败时卡片会展示协议错误、退出码、signal 和 stderr 尾部。每次探测摘要会追加到 `state/mcp-diagnostics.jsonl`，页面静态诊断会展示最近一次探测结果，方便重启应用后继续排障。该探测不会长期常驻 MCP 服务；HTTP / SSE 只展示“已可保存配置，但运行时注入和协议探测尚未接入”的诊断提示，仍属于后续增强。

当 Bot 已挂载套件时，普通聊天和套件命令还会把该套件的说明、工作流，以及套件内已经被该 Bot 授权的 Skill、自定义应用、MCP 摘要注入 Agent 上下文，帮助模型在当前权限边界内决定使用哪组能力。

## 3. Owner 人工协作

机器人可配置 Owner 的飞书 `open_id`。Owner 必须有该应用的使用权限，Bot 才能向其发送私聊卡片。Agent 无法解决或需要人工授权时，会创建请求编号并私聊 Owner。

Owner 按卡片提示回复机器人：

```text
/owner <请求编号> 通过
/owner <请求编号> 拒绝
/owner <请求编号> 回复 <回复内容>
```

只有配置的 Owner 本人可处理请求。待处理请求保存在机器人独立状态目录，应用重启后仍然有效。

Owner 审批结果只作为人工处理结论回到原提问人，不会自动重新执行被拦截的命令或定时任务；需要执行时由用户在获得结论后重新发起。

## 4. 本机数据与清理

打包应用数据位于：

```text
~/Library/Application Support/quarkfantools/
```

### 4.1 升级兼容与备份

升级策略是先兼容、再迁移、最后才重建。旧版本配置和状态字段应尽量由 `config-merge`、会话降级展示、定时任务 state merge helper、文件缓存索引修复等路径兼容读取。新增字段必须有保守默认值，不得因为旧配置缺字段而扩大授权、自动启用新能力或删除用户数据。

确实无法兼容的旧数据结构，迁移前必须在本机留下备份。当前从旧应用数据目录 `~/Library/Application Support/qah/` 迁移到 `quarkfantools/` 时，应用会先把旧目录复制到：

```text
~/Library/Application Support/quarkfantools/backups/legacy-qah-<timestamp>/
```

随后再迁移 `config/`、`workspace/` 和 `state/`。迁移完成后会写入 `.legacy-qah-migrated` marker，避免每次启动重复备份。若升级后出现不可恢复的数据问题，应先保留该备份目录，再按其中的 `BACKUP-README.txt` 和目录内容进行人工恢复。

存储管理区分会话数据和文件缓存。会话详情会以弹窗展示结构化时间线、Claude session、workspace 文件清单和旧会话 message id，可按接收消息、Agent 过程、提示、最终回复和错误筛选事件，也可导出当前会话详情 JSON。清理单个、过期或全部会话时，会先扫描对应 workspace 下的 `.browser-agent-sessions/*/session.json`，对仍标记保活的浏览器进程发送关闭信号并写入 `closedReason`，再删除 workspace、Claude 会话文件和跟踪的消息附件。清理会话会保留：

- 应用与机器人配置
- 飞书 OAuth 和 CLI 状态
- 用户导入 Skills
- Skill 市场配置
- 历史补处理 Beta 游标
- 应用级内容哈希文件缓存

文件缓存位于 `state/file-cache/<sha256>/`，用于复用飞书下载的大文件和 Agent 生成文件。缓存按内容哈希去重，metadata 记录关联 Bot。用户可在存储管理中单独清理全部文件缓存；清理后不删除会话记录，但后续需要相关文件时可能重新下载或生成。新写入的缓存索引会记录 `cachedAt`，存储统计会自动清理超过 90 天且有明确缓存时间的索引；共享内容 hash 仍被其他索引引用时，内容目录会继续保留。缓存命中前主进程会确认索引指向的实际文件仍存在，缺失时不会把坏路径交给 Agent。

历史补处理 Beta 游标位于 `state/bots/<bot-id>/message-cursors.json`，只记录 chat、最后消息 ID 和时间，不保存消息正文。存储管理的“清理动作”页会展示游标占用并提供单独清理入口。清理游标不会删除会话或文件缓存，但会让“补处理历史 Beta”失去当前起点，需要等待该 Bot 再收到新消息后重新建立游标。

自定义应用运行产物位于当前会话 workspace 的 `apps/<app-id>/` 下，例如微信模板生成的 `wechat-list.png`、`wechat-conversation*.png`。存储管理会单独展示这些产物的占用、关联 Bot、会话 key、应用 ID、文件数和更新时间，并提供“清理过期产物”和“清理全部应用产物”。配置页可设置保留天数和是否在刷新存储统计时自动清理过期产物。该清理只删除运行产物，不删除 `workspace/apps/` 中本地导入的自定义应用、不删除内置模板、不改变 Bot 授权、飞书 OAuth 或用户 Skills。

飞书消息附件下载已支持下载前缓存命中：同一 Bot 再次处理相同消息资源 key 时，会优先从文件缓存复制到当前消息目录。Agent 需要下载飞书云盘文件或导出云文档时，应输出 `LARK_CACHED_FILE` 结构化请求交给主进程受控 helper。helper 会先按 Bot 和飞书文件标识查缓存，未命中时再用用户态 `lark-cli drive +download` 或 `drive +export` 获取文件，并把文件复制到当前会话目录后继续 Agent 分析。若 Agent 尝试通过 Bash 裸调 `lark-cli drive +download`、`drive +export` 或通过 `./qft-cli lark drive +download/+export` 绕过 helper，Runtime 会中止该次执行并提示改用受控缓存协议。

存储管理会展示文件缓存索引。索引行展示来源类型、关联 Bot、文件名、大小、缓存日期、来源摘要和新鲜度状态；远端云盘或云文档缓存缺少 `freshnessKey` 时会标记为“新鲜度未知”。列表可按 Bot 或来源类型筛选，并支持删除单条缓存索引。单条删除只接收索引 `cacheKey`，不会暴露全局缓存目录路径；如果同一内容 hash 仍被其他索引引用，内容目录会保留到最后一个引用被删除。“校验缓存索引”会移除缺失文件索引、清理孤立内容 hash，并补齐可安全恢复的索引字段。

“定时任务”页会集中展示各 Bot 的任务、启用状态、计划、目标、投递 chat、上次状态、下次计划时间、失败重试和暂停原因，并提供“立即执行”和编辑入口。任务列表上方会展示当前正在执行中的任务名称、所属 Bot、触发方式和启动时间，便于现场确认手动触发或计划触发是否已经进入 Runtime。存储管理仍会展示最近定时任务运行历史。运行历史读取各 Bot 的 `state/bots/<bot-id>/scheduled-runs.jsonl`，以摘要列表展示任务、Bot、状态、开始时间和耗时；详情通过弹窗查看，Workflow 任务会在详情中包含步骤状态和短输出摘要，手动运行会在详情中标记“手动触发”。列表支持按 Bot 和状态筛选。会话清理和文件缓存清理不会删除这些运行历史。

运行台不再提供顶部 Tab 栏，也不再提供混合全部 Bot 的“执行日志”Tab 或全局“对话列表”Tab。控制台默认直接展示 Bot 列表；需要看日志时，在对应 Bot 行右侧点击“日志”按钮，进入该 Bot 的专属日志页；需要本机直接和某个 Bot 对话时，点击“本地直聊”；需要看飞书对话诊断时，点击“飞书对话”，进入该 Bot 的专属飞书对话列表页。各页面标题都会显示机器人名称，避免用户靠内容区小字判断归属。

2.3.2 运行台 Bot Registry 支持“列表 / 动画 Beta”切换。动画模式是只读运行态可视化，已从 CSS / Three.js 示意图重构为 Phaser 俯视运行沙盘，并借鉴 WorkAdventure 的虚拟办公室表达但不并入其代码：`src/assets/office-animation/redesigned/ops-floor-v4.png` 提供与运行逻辑同源的入口、任务传送/堆放区、Active Work、Rest Bay、Exception Bay、墙体和物理门洞；`officeNavNodes` 与固定路线表必须随底图同步维护，避免视觉墙体和逻辑路线脱节。Bot 简化为俯视小单位，未启动、待配置、空闲、忙碌、排队和异常会有不同巡游、工作抖动、脉冲或震动状态。动画路径只使用 Entry -> Rest、Rest -> Task Pickup -> Active Work、Active Work -> Exception -> Rest 与 Active Work -> Rest 四条正交业务路线，并为共用服务车道做进入预约，避免从当前位置直接斜切穿越墙壁、工位、重叠或超车；Active 任务会先经过 Task Pickup，异常任务先到 Exception Bay 投递，再返回 Rest。移动速度为恒速线性移动，移动过程中统一显示“移动中”姿态，只有到达 Rest / Alert / Active 泊位后才切换为休息、异常或忙碌姿态。选中机器人会打开工作流 HUD，展示 Provider、Skill 数、能力数、最近日志以及日志、本地直聊、飞书对话、启停快捷入口；悬停机器人会显示轻量状态气泡和临时路径辅助，底部 Bot 条可快速切换目标。动画模式只消费 Runtime Snapshot、定时任务状态和 Bot 日志，不改变监听、投递、并发队列、本地直聊或 Browser Agent 治理。排查动画模式时应先确认 Phaser canvas 使用 `FIT` 完整显示 `.office-room-3d`；如果看到被压成长条，优先检查 `.page-tab-panel.active` 是否覆盖了 flex 布局，以及 `disposeOfficeAnimation()` / `mountOfficeAnimation()` 是否在 render 生命周期中成对执行。

2.3.2 UI 布局按客户端工作台收束：运行台、能力工厂、配置、技能市场、存储管理和定时任务中心尽量固定在主视窗内，长内容只在列表、日志、详情和弹窗内容区局部滚动。高速工作流页仅承载规则列表；规则新建和编辑进入独立大弹窗，正文使用独立滚动区，保存和删除操作固定在弹窗底部，避免受到主工作区高度限制。新增长列表或可刷新列表时，仍需要维护 `src/main.ts` 的 `scrollRestoreSelectors` 和 `renderScrollScope()`，避免 runtime snapshot/log 刷新后丢失用户当前查看位置。

Bot 专属日志页工具栏提供“导出排障包”。点击后应用会弹出保存位置选择框，并生成 ZIP 文件，便于用户直接发给支持排查现场问题。排障包包含 `README.txt`、脱敏配置/快照、内存日志、落盘日志、存储统计、定时任务历史、MCP/平台诊断和能力审计摘要。导出时会递归脱敏名称中包含 Secret、Token、API Key、Password、Authorization 等的字段；日志本身仍可能包含用户发送的消息正文、文件名、chat id 或错误详情，客户有严格合规要求时应先自行检查再外发。

使用手册最下端提供“完整配置导出 / 导入”，只用于用户明确授权后的深度排查和在支持机器上复现配置。完整配置导出是未脱敏 JSON，包含归一化后的完整 `AppConfig`：MODEL PROVIDER、Bot、飞书/企业微信历史配置、飞书知识连接器、投递路由、Skill 授权、能力授权、命令映射、定时任务定义、MCP 服务、Skill 市场、界面与 Runtime 设置，以及配置中保存的 API Key、App Secret、Token 和 MCP 环境变量值都会包含在内。导出前应用会逐条提示后果，用户全部确认后才显示保存对话框。

完整配置导入会覆盖当前本机配置。应用会先提示风险，再让用户选择 JSON 文件；确认后停止 Runtime，把当前 `config/local.json` 备份到 `config/backups/full-config-import-<timestamp>.json`，写入导入配置并重新初始化 Runtime。导入只迁移配置，不迁移飞书用户态 OAuth 状态、lark-cli HOME、Keychain 降级密钥、会话 workspace、文件缓存、日志、Skill/自定义应用/套件目录内容。因此在支持机器导入后，如需真实读取飞书资料，需要重新完成用户态 OAuth；如命令、定时任务或能力依赖本地导入的 Skill、自定义应用或套件目录，也需要在目标机器补齐对应资源。

删除整个应用数据目录会同时删除上述保留信息，应只在明确需要完全重置时执行。

### 4.2 飞书 CLI 选择与升级

安装包会内嵌一份 arm64 `lark-cli`，因此普通用户不需要额外安装飞书 CLI。需要临时跟进官方 CLI 新版本时，应用会按以下顺序选择运行时二进制：

1. Bot 配置里的显式 `cliPath`。
2. 本机可执行的 `lark-cli`，包括应用进程 `PATH`、`/opt/homebrew/bin/lark-cli` 和 `/usr/local/bin/lark-cli`。
3. 安装包内嵌的 `resources/runtime/lark-cli/bin/lark-cli`。

推荐升级方式是安装或更新官方 `lark-cli` 到 Homebrew 路径，或在 Bot 配置中填写明确的 CLI 路径。应用仍会为该 Bot 注入专属 `HOME`、`LARKSUITE_CLI_CONFIG_DIR`、日志目录和 profile，本机 CLI 只替换可执行文件，不复用 macOS 用户全局 OAuth 状态。

如果本机 CLI 升级后出现兼容问题，删除或移走本机 `lark-cli`，或清空 Bot 的显式 CLI 路径后重启应用，即可回退到内嵌版本。现场排障时要确认本机 CLI 来自可信官方来源，因为它会在当前 Bot 的隔离环境中读取该 Bot 的飞书配置和 OAuth 状态。

## 5. 常见排障

### Codex App 网络代理撤回

如果曾为排查 Codex `stream disconnected before completion` 而通过 `launchctl setenv` 固定
Codex App 走 Clash，本机网络恢复后应撤回这些环境变量并重启 Codex App。完整步骤见
[`codex-network-proxy-rollback.md`](codex-network-proxy-rollback.md)。

### 无法启动监听

- 检查机器人是否启用，以及 App ID、App Secret 是否完整。
- 如果飞书 Bot 启动失败，检查是否已有另一个运行中的飞书 Bot 使用相同 App ID。同一飞书应用同一时间只能对应一个本地 Bot；多角色应放在同一个 Bot 下通过 Skill、命令或套件区分。
- 检查至少一个已启用 MODEL PROVIDER 的 Base URL、模型名和 API Key 是否完整。
- 检查日志中是否存在旧监听进程或飞书 CLI 错误。
- `2.0.3` 起，点击运行台“启动”会立即写入本地启动日志，并记录“收到机器人启动请求”“正在确认飞书 Bot 身份”等阶段。如果仍没有任何新日志，优先检查前端事件或应用是否为最新版本；如果停在飞书 CLI 配置、初始化或密钥降级阶段，短命令 30 秒后会显示明确超时错误。
- 如果旧包启动时报 `飞书未返回 Bot open_id`，通常是新版 `lark-cli` 对 `/open-apis/bot/v3/info` 返回了 `ok: true` 但 `data` 为空。2.2.6 起会先绕过 CLI 的空响应，直接调用飞书原始 OpenAPI 补取 Bot `open_id`；原始接口也不可用时才记录“飞书 Bot 身份缺少 open_id，已降级启动”，后续群聊仍按 App ID、Bot 名称和 mention 元数据做严格 @ 路由。
- 升级飞书 CLI 后必须同步审计应用内所有 `lark-cli` 调用点。`@larksuite/cli` 1.0.64/1.0.65 实测 `whoami --as bot` 只返回 profile、App ID 和 token 状态，不返回 Bot `open_id`，因此不能替代 Bot info 路由身份；`drive +export` 新版参数为 `--token`、`--file-name`、`--output-dir`，旧 `--file-token` 会被拒绝；IM 文本发送优先使用 shortcut typed flags `--text`/`--markdown`，表情删除优先使用 `--message-id`/`--reaction-id`，避免 raw params 和旧 content 形态在新版 CLI 中产生歧义。
- 如果升级后出现 `invalid_client` 或 `The auth method is not supported`，确认正在运行 `2.0.3` 或更高版本。新版本凭据 marker 已加入 per-Bot HOME 版本，会重新初始化 Bot 态配置；需要读取飞书资料的用户态 OAuth 仍需在每个 Bot 配置页重新授权。
- QuarkfanTools 只允许一个应用实例；重复打开时会聚焦已有窗口。
- 正常停止和退出应用都会等待监听进程结束；若应用或 CLI 异常退出，再次启动监听会验证并清理该机器人记录的旧订阅 PID。

### 多飞书 Bot 群聊艾特路由异常

- `2.1.0` 已同步 `v1.6.17` 结构：QuarkfanTools 为每个运行中的飞书 Bot 启动一个使用该 Bot 专属 HOME/profile 的隔离事件订阅。`v2.0.3` 同步的单共享入口方案在部分 Intel 客户环境下会只覆盖后启动 Bot 所属飞书应用，导致先启动 Bot 收不到自身事件；新结构保证每个飞书应用至少通过自己的订阅接收事件。
- 官方 `lark-cli event +subscribe --force` 帮助提示多个订阅会被服务端随机拆分事件；QuarkfanTools 不使用 `--force`，并通过 per-Bot HOME/profile 分离本地单实例锁。若飞书服务端仍把一个 Bot 的事件投递到另一个 Bot 的连接，Runtime 会继续按 mention 目标跨 Bot 路由，后续回复、表情、附件下载和 Agent 执行仍使用目标 Bot 自己的隔离凭据。企业微信事件桥不受飞书订阅结构影响。
- 配置里的 `cli_...` 是飞书开放平台应用 App ID，用于初始化对应 Bot 的 lark-cli profile。
- 运行时会记录 `/open-apis/bot/v3/info` 返回的 `bot.open_id` 和应用名。群聊消息有 `message.mentions` 时，应用会先用 mention 目标里的名称、App ID、应用名和 open_id 等值匹配当前 Bot；`mentions[].id.open_id` 只作为命中信号，不作为排他条件，因为现场事件中它可能不同于 bot info 的 `bot.open_id`。
- 事件头里的 App ID 表示当前监听连接所属应用，不一定是消息中被 @ 的目标。有 `mentions` 时不要用 `sourceAppId` 判定目标 Bot；群聊没有 `mentions` 时也不能用它兜底，必须记录 `missing-group-mention-metadata` 并忽略。`sourceAppId` 只用于私聊或非群聊旧事件的兼容兜底。
- lark-cli WebSocket 日志里可能出现 `aid=552564` 之类参数。该值来自飞书服务端返回的 WebSocket endpoint URL，是飞书事件网关或 SDK 连接层参数，不是配置的 App ID，也不能用于判断两个机器人是否接入了同一个飞书应用。
- 本地 POC 确认：两个不同 `cli_...` 应用同时监听时，WebSocket URL 中可以出现相同 `aid`；但 `/open-apis/bot/v3/info` 返回的 `open_id` 和应用名不同。因此排查多 Bot 路由时，应看脱敏 App ID、bot info 的 `open_id` 和应用名、事件 `mentions` 里的目标值，以及“已忽略非当前机器人艾特消息”的判定原因。
- 不论当前运行一个还是多个飞书 Bot，如果群聊事件缺少 `mentions` 元数据，默认都会记录 `missing-group-mention-metadata` 并忽略该消息，避免未 @ 机器人时误触发回答。出现这种日志时，需要确认飞书事件是否为原始消息事件、机器人是否被真正 @、以及 lark-cli 输出没有开启会丢失 mention 的紧凑模式。
- 如果某个 Bot 在配置页开启“上下文免艾特回复 Beta”，无 `mentions` 的群聊消息会进入该 Bot 的 beta 职责判断流程；运行台会记录“未艾特群消息进入职责判断 Beta”。这类消息不会先添加处理中表情，也不会触发长任务提示。Agent 输出 `QFT_NO_REPLY` 时 Runtime 静默结束；只有 Agent 判定属于当前 Bot 职责并输出普通回复时，才会实际回群。排查误插嘴时优先检查该 Bot 开关、日志中的 `chatType`、`mentions`、`betaBotIds` 和最终是否出现“Beta 职责判断后静默”。

### 群成员看到“需要机器人主人的允许”

- 这类提示通常由飞书平台在消息投递到 QuarkfanTools 之前生成。运行台如果没有对应的“收到飞书消息”，说明本地监听、路由和 Agent 都没有处理该消息。
- 用户态 OAuth 只授权当前用户用于搜索、读取或导出飞书资料，不会改变飞书 Bot 面向群成员的使用权限。重新 OAuth 后“谁先说话谁可用”的现象，通常表示当前应用仍处于测试、未发布或可用范围只包含少数用户。
- 到飞书开放平台检查该应用是否已发布、机器人能力是否启用、应用可用范围是否包含整个目标组织/部门/群成员。客户现场至少要把所有会在群里 @ 机器人的成员纳入应用可用范围。
- 排查时让 A 和 B 分别 @ 同一个机器人：若 A 的消息有“收到飞书消息”而 B 没有，且 B 看到权限提示，应优先修正飞书开放平台可用范围，而不是重做用户态 OAuth。

### 用户态 OAuth 失败

- 应用应使用推荐权限发起 OAuth。
- `2.0.3` 起，用户态 OAuth 存在每个 Bot 专属 HOME 下，不再读取旧的 macOS 用户全局 lark-cli 授权。升级后需要在每个需要读取飞书资料的 Bot 配置页重新点击用户态授权。
- 应用会额外申请 `search:docs:read`，用于用户态搜索飞书文档和云 PPT；旧授权需要重新点击用户态授权以补充该权限。
- 如需导出或预览云文档、云 PPT，可在 Bot 配置的“用户态 OAuth 额外权限”中填写额外 scope，例如 `drive:export:readonly`、`docs:document:export`。多个 scope 支持空格、逗号或换行分隔，保存后需要重新点击用户态 OAuth。
- 额外 scope 只影响用户态授权请求；对应权限仍必须先在飞书开放平台为该应用开通，否则授权或调用仍会失败。
- 用户态 OAuth 必须从 QuarkfanTools 配置页发起；不要让聊天用户在 Agent 会话内执行 `lark-cli auth login` 或扫码授权。
- Bot 编辑弹窗会在打开时调用 `lark-cli auth status --json` 检测当前 Bot 专属 HOME 下的用户态 token，并在 OAuth 按钮旁显示“待授权 / 已授权 / 已过期”状态；授权完成后无需去运行台查日志，状态会自动刷新。
- 状态为“已授权”只代表当前 Bot 有可用用户态 token，不代表该 token 一定包含某个业务任务需要的额外 scope。多维表格读取、写入或用户态发消息失败时，仍应把错误中缺失的 scope 加入“用户态 OAuth 额外权限”后重新授权。
- 活动酒店签到按现场规则使用用户态 OAuth 读写飞书电子表格。目标 Bot 的开放平台应用和“用户态 OAuth 额外权限”都需要包含 `sheets:spreadsheet`，授权用户还必须拥有目标表编辑权。签到应用从同一发送者最近 20 条消息收集图片，按内容哈希缓存识别，再通过一次严格 `sheets +batch-update --as user` 同步报名状态、床位状态和实际房号；详细上线步骤随包位于 `docs/hotel-checkin.md`。

### 能回复消息但无法读取飞书文档或云 PPT

- 事件监听和消息回复可使用 Bot 态，但飞书文档搜索与读取固定使用用户态；先确认机器人已完成用户态 OAuth。
- 文档搜索报 `missing required scope(s): search:docs:read` 时，重新点击用户态授权。
- 导出或下载报 `missing required scope(s)` 时，把错误里列出的 scope 加入该 Bot 的“用户态 OAuth 额外权限”，确认飞书开放平台已开通后保存配置并重新授权。
- 如果回复提到 `lark-cli/locks/` 无法写入，说明旧版本 sandbox 误拦截了当前 Bot 的飞书 CLI 状态目录；升级到包含精确 Bot 目录隔离的版本。
- 如果回复提到 `master.key.file`、授权令牌或 lark-cli 安全存储被 sandbox 阻止，确认正在运行 `2.0.3` 或更高版本，并在对应 Bot 配置页重新完成用户态 OAuth；新版本只应访问 `state/bots/<bot-id>/lark-home/Library/Application Support/lark-cli/`。
- macOS sandbox 内的 lark-cli 通过受控网络代理访问飞书；应用允许系统 trustd 完成 TLS 校验。若仍出现 `x509: OSStatus -26276`，确认正在运行包含该修复的新版本。
- 飞书云 PPT 属于 slides 文档，需要先用户态搜索，再使用 `drive +export --file-extension pptx` 导出；普通飞书文件才使用 `drive +download`。

### 消息长时间没有反应

- 查看日志中的飞书事件投递延迟。若接收时已经延迟，问题发生在飞书事件投递或连接侧。
- 若接收及时但处理慢，查看“Agent 工作过程”和“消息处理耗时”日志。工作过程记录工具调用、检索和重试阶段；耗时日志中的 Agent 段长通常表示模型服务响应慢、Skill 工具调用较多或达到最大 turns；飞书回复段长表示回复 API 或 CLI 慢。
- 运行台会显示运行中与排队任务数。多人同时提问时，超出“最大并发任务数”的消息会排队，避免无限并发拖慢所有回复。
- 模型侧配额不足会出现 `429`；Agent 工具调用跑满会出现 `Reached maximum number of turns`，两者都不是飞书事件投递延迟。
- 如果复杂 Skill 或飞书资料检索触发 turns 上限，可在配置页调高“单次 Agent 最大步数”。默认值为 60，允许范围为 10-100。
- 检查机器人事件订阅、权限和监听连接是否稳定。
- macOS 锁屏、睡眠或网络切换可能让飞书 WebSocket 长连接断开。Bot 运行期间应用会启用 `prevent-app-suspension` 降低 App Nap 影响，并在系统 resume / unlock-screen 后主动重建运行中 Bot 的事件订阅。排查时查看运行台是否出现“正在恢复机器人事件订阅”“机器人事件订阅已重新连接”等日志；如机器实际进入深度睡眠，睡眠期间的消息仍需用“补处理历史 Beta”从已记录游标后补拉。
- lark-cli 配置或密钥链状态丢失时，应用会自动重新初始化并执行官方 `keychain-downgrade`，让 Claude sandbox 内的 lark-cli 可读取凭据；若仍失败，检查运行台中的具体错误，不应让普通聊天用户在终端执行初始化命令。

### 日志出现 reaction not found handler

飞书可能在 Bot 长连接中额外投递表情创建或删除事件，尤其是应用添加、移除处理中表情时。当前 Runtime 只处理消息接收事件，因此旧版本 lark-cli 会输出 `im.message.reaction.created_v1` 或 `deleted_v1, not found handler`。这不代表消息处理失败；新版本会过滤这两类无害日志，同时保留其他飞书连接错误。

### 模型调用失败

- 确认当前命中的 Provider 服务兼容 Claude Messages API、工具调用和所配置模型名。
- 确认至少一个已启用 Provider 的 Base URL 与 API Key 正确。
- 如果配置了多个 Provider，可在系统设置中开启“失败切换”。开启后，轮流或随机命中的 Provider 失败时会尝试下一个完整 Provider；关闭时会直接把当前 Provider 的失败暴露出来，便于排查单个服务。
- 只有 OpenAI Responses 兼容并不足以运行当前 Claude Agent SDK 内核。

### Skill 未被使用

- 确认目录包含 `SKILL.md`。
- 确认 Skill 已被发现并授权给目标机器人。
- 同名 Skill 优先级为用户、市场、内置，检查是否被更高优先级版本覆盖。
- 如果多个本地目录的 `SKILL.md` 声明了同一个 `name`，技能市场会保留第一个声明名，并用后续目录名区分显示，例如 `moje-qa-assistant-adv`。
- 正在被 Bot 授权使用的本地 Skill 删除按钮会禁用；先到配置页取消对应 Bot 授权后再删除。

### 命令未生效

- 确认消息以 `/命令名` 开头，且未使用保留命令 `/new`、`/continue`、`/owner`、`/help`。
- 到 Bot 编辑弹窗确认该命令仍处于启用状态。
- 检查命令映射区是否提示命令名或别名冲突。
- 如果目标是 Skill，确认该 Skill 仍被该 Bot 授权。
- 如果目标是自定义应用，确认该应用仍被该 Bot 授权，并在 `app.json` 中声明了 `capabilities.commandCallable = true`。
- 如果目标是 MCP，确认该 MCP 是 `stdio`、已启用、已授权给 Bot，且策略允许命令调用；HTTP/SSE MCP 当前只显示建设中诊断，不会出现在命令目标中。
- 如果目标是套件，确认该套件仍被该 Bot 授权；命令本身不会自动补齐底层 Skill、自定义应用或 MCP 授权。
- 命令名中包含空格或其他非法字符时，保存配置会被归一化过滤；字母会统一转成小写。

### 定时任务未触发

- 确认应用当时处于运行状态；当前版本不提供后台常驻调度服务。
- 如果应用或电脑在计划时间关闭，重启后会追赶执行持久化 `nextRunAt` 已到期的任务一次；如果运行历史仍为空，优先检查该任务是否曾保存出有效 `nextRunAt`。
- 确认该 Bot 已启用，且至少一个已启用 MODEL PROVIDER 的 Base URL、模型名、API Key 完整。
- 手动“立即运行”只支持已保存且启用的任务；修改表单后需先保存 Bot 配置。
- 确认任务的 `chat_id` 有效，且对应身份可向该会话发消息。定时任务投递字段不是自定义应用 `deliveries[].routeId`；当前仅兼容已启用且已填写真实 `chat_id` 的投递路由 ID/名称。
- `command` 目标要求对应命令已启用；`capability` 目标要求底层 Skill、stdio MCP、套件、Workflow 或可执行自定义应用仍然授权有效，并且策略允许定时调用。
- 如果目标类型是 `Agent`，且 prompt 要求执行 `/Users/...` 下的绝对路径脚本，需要确认该路径在 Agent sandbox 可访问，并且目标机器确实有可用运行时。更稳定的做法是把脚本封装为受管自定义应用或 Skill，避免依赖用户主目录中的散落脚本。
- 如果运行历史显示失败，检查投递 chat 中的失败告警；告警发送失败时运行台会记录原因。
- 任务行的“状态/日志”按钮可直接查看该任务最近运行详情；如果下次执行时间显示“已到期，等待调度器追赶”，说明调度器已保留过期计划，应用应在运行态尽快触发。
- 周计划的 `weekdays` 使用 `0-6`，其中 `0=周日`。
- Cron 表达式必须是 5 段数字表达式，支持 `*`、逗号列表、范围和步进；周字段支持 `0` 或 `7` 表示周日。当前不支持秒级、`L/W/#`、英文月份或英文星期。
- 如果任务暂停自动排期，打开 Bot 编辑弹窗查看任务摘要或任务编辑弹窗中的“暂停原因”。确认问题修复后可手动立即执行；执行成功会清空失败计数、重试时间和暂停原因。

### MCP 未生效

- 确认 MCP 服务在“配置”页处于启用状态，且命令、参数有效。
- 确认该 Bot 已勾选“允许访问的 MCP”。
- 查看“能力”页 MCP 卡片的 OK/WARN/ERROR 诊断，优先处理命令无法解析、cwd 不可读或环境变量缺值。
- 点击“刷新 MCP 诊断”执行协议探测；若握手或 `tools/list` 失败，按卡片中的协议错误、退出码和 stderr 尾部处理 MCP 服务启动参数、环境变量或协议兼容问题。
- 如果问题发生后应用已重启，查看 MCP 卡片中的“最近探测”，或检查 `state/mcp-diagnostics.jsonl` 中对应服务的最后一条记录。
- 当前版本使用严格 MCP 配置，不会自动读取项目目录或用户目录中的 `.mcp.json`。
- 如果 MCP 进程依赖环境变量，确认已在 MCP 配置中显式填写。

### 默认 Playwright 工具不可用

- 运行台若显示 `browser_*` 工具启动失败，先确认客户机器已安装 Google Chrome，并能从 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` 或用户 Applications 目录启动。
- 默认 Playwright MCP 不使用用户 Chrome profile，所以需要登录态的网站不会自动继承用户浏览器中的登录状态。
- 截图、下载和其他产物会写入当前会话 workspace 的 `.playwright/`，可通过存储管理随会话清理。
- 如需排查 headless 能力，优先用本地 HTTP 页面验证 MCP `browser_navigate`、`browser_evaluate` 和 `browser_take_screenshot`，不要只看 `tools/list`。

### 延后下载任务

- Agent 找到高度匹配但下载耗时的飞书文件时，会先回复基本答案和 `/continue <任务编号>`。
- 用户确认后任务进入该会话队列，继续等待下载、预览和分析；任务状态保存在对应 Bot 的 `deferred-tasks.json`。
- 延后下载任务仍只支持用户确认后立即继续；它不复用 Bot 定时任务的 cron 计划，也不支持把单个延后下载任务预约到任意时间。
- 已下载消息附件和 Agent 会话 workspace 中的下载/生成文件会进入应用控制的内容哈希缓存；清理会话不会误删配置、授权或 Skills。

### 查看会话记录

- 存储管理中点击会话“查看”可看到 Claude session、消息明细时间线和 workspace 文件清单。
- 新版本会保存最近 50 轮 transcript，并在每轮内区分接收消息、资源准备、Agent 可观察工作过程、长任务自动提示、最终回复和错误事件；旧版本产生的会话可能只有消息 ID 或用户/机器人两段文本，界面会降级展示。
- 消息明细中的“Agent 工作过程”只来自运行时可观察进度和工具阶段日志，不展示模型私有推理内容。

## 6. 开发验证

```bash
npm install
npm test
npm run dev
```

`npm run dev` 使用 Vite 热更新；直接运行 `npm start` 或构建后运行 Electron 时，若 Vite 未启动，应用会自动加载本地构建页面。

`npm test` 会先构建，再运行编译后的 Node 测试。当前测试覆盖配置迁移、飞书事件文本/图片/文件解析、Office XML 提取、连续对话键、workspace 哈希，以及当前版本是否存在对应的应用内用户更新记录。

## 7. 打包发布

生成 Apple Silicon / arm64 的 DMG 和 ZIP：

```bash
npm run pack:mac
```

当前 2.x 对外测试包默认仍按未签名/未公证口径交付。打包机如果本机存在 Apple Development / Developer ID 证书，electron-builder 可能自动进入 codesign，并对内嵌 `runtime/browser-use/arm64/lib/python3.12/site-packages/` 中大量 `.py` / `.pyc` 文件逐个签名，期间终端可能数分钟无输出。若本轮目标不是正式签名公证包，应显式关闭证书自动发现：

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npm run pack:mac
```

打包脚本显式使用 `node_modules/electron/dist` 作为 electron-builder 的 `electronDist`，避免发布打包阶段重新访问 GitHub 下载 Electron 分发包。DMG 由本机 `hdiutil` 基于 electron-builder 产出的 `mac-arm64/QuarkfanTools.app` 生成，并在镜像内放入 `QuarkfanTools.app` 和指向 `/Applications` 的快捷方式，提供拖动安装布局，同时避免 DMG 阶段下载外部辅助工具。DMG 文件系统显式指定为无分区布局的 `HFS+`，避免新系统默认生成 APFS 或 GPT 分区镜像后在旧 macOS、部分传输工具或安全软件处理后提示“未能加载镜像”或“装载文件系统失败”。上述依赖只属于开发/打包环境，生成的安装包仍是自包含交付物。

Browser Agent 是 2.2.8 起新增的打包敏感项。正式安装包必须内置 `runtime/browser-use/arm64/` 下的 standalone Python、browser-use、mcp 和依赖；不再内置 `runtime/playwright/arm64/`、Playwright Chromium、Chrome for Testing 或 headless shell。Chrome 是客户机器和打包机的默认前置要求；除 Chrome 外，不得要求客户预装 Python、pip、uv、brew、Playwright 或 browser-use。打包机首次准备 Browser Agent runtime 时执行：

```bash
scripts/install-arm64-browser-use-runtime.sh
```

该脚本会下载 python-build-standalone 的 macOS arm64 Python 3.12.13，并安装 `browser-use==0.13.4`、`mcp==1.26.0` 和相关依赖到 `runtime/browser-use/arm64/`。下载包缓存默认位于 `/private/tmp/qft-browser-use-runtime-cache/`；如需换源，可设置 `QFT_BROWSER_USE_PYTHON_URL`；如需换缓存目录，可设置 `QFT_BROWSER_USE_CACHE_DIR`。`runtime/` 不提交 Git，因此另一台打包机必须重新执行该脚本或复制已验证 runtime。

`npm run pack:mac` 会先执行 `scripts/clean-release.sh` 清空 `release/`，避免旧 DMG/ZIP 误发；随后 `pack:prepare` 会执行 `scripts/prepare-arm64-playwright.sh` 和 `scripts/prepare-arm64-browser-use.sh` 并强校验：

```bash
runtime/browser-use/arm64/bin/python --version
runtime/browser-use/arm64/bin/python -c "import browser_use, mcp; from browser_use import ChatAnthropic, ChatOpenAI"
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --version
```

缺少 `bin/python`、缺少 `browser_use` / `mcp`、缺少 Google Chrome，或依赖导入失败时，`pack:prepare` 会直接失败，不能继续发版。曾经遇到过三个容易重复踩坑的问题：Homebrew `python -m venv --copies` 生成的 Python 仍链接 `/opt/homebrew/.../Python.framework`，不可作为交付 runtime；browser-use import Agent/MCP 时会触发 macOS display detect，runner 需要在 import 前注入 display shim，并重定向 `BH_HOME`、`BROWSER_USE_CONFIG_DIR`、`XDG_CACHE_HOME` 到任务产物目录，避免写入用户 `~/.config`；browser-use 会在判断到 Chrome profile 时把 `user_data_dir` 复制到 `browser-use-user-data-dir-*` 临时目录，QuarkfanTools 的 isolated / managed-browser 持久 profile 必须绕过该复制，否则扫码登录态只存在于临时目录，下一轮继续任务会重新登录。

Browser Agent runtime 的本机完整 PoC 口径为：使用 `runtime/browser-use/arm64/bin/python` 启动 `runtime/browser-use/arm64/qft-browser-use-runner.py`，通过本机已配置 MODEL PROVIDER 和本机 Chrome 打开 localhost 页面，完成一次点击、读取结果、保存截图的真实任务。2.2.8 已验证该口径可得到 `QFT_BROWSER_AGENT_POC_OK`，并保存 1280x800 PNG 截图；后续升级 browser-use、Python 或 runner 时，应重新执行同等 PoC。涉及扫码或登录态复用的 PoC 还应连续执行两轮：第一轮登录并保活，第二轮使用同一 `session.key` 继续，确认无需重新登录，且 `session.actualUserDataDir` 仍位于 `.browser-agent-sessions/<session-key>/profile`。

若客户侧仍然无法装载 DMG，应优先发同版本的 app ZIP 兜底安装包。生成方式为：

```bash
ditto -c -k --sequesterRsrc --keepParent release/arm64/mac-arm64/QuarkfanTools.app release/arm64/QuarkfanTools-X.Y.Z-arm64-app.zip
```

用户解压 ZIP 后，把 `QuarkfanTools.app` 拖到 `/Applications` 即可，不依赖磁盘镜像挂载。

等价单独构建命令：

```bash
npm run pack:mac:arm64
```

构建产物会先输出到：

```text
release/arm64/
```

`release/` 是本机忽略目录，不提交到 Git。另一台电脑从 Git 拉取代码后不会拿到本机已验证的 DMG / ZIP；如果需要在那台电脑生成安装包，应先安装依赖并执行 `npm run pack:mac`，或者通过外部分发渠道获取已校验的归档产物。

当前 `2.3.2` 最近一次 arm64 产物位于 `release/arm64/`：

```text
release/arm64/QuarkfanTools-2.3.2-arm64.dmg
release/arm64/QuarkfanTools-2.3.2-arm64.zip
release/arm64/QuarkfanTools-2.3.2-arm64.zip.blockmap
```

最近一次校验哈希为：DMG `72aa148d0d9b9bac10622ae6be4ba1548bf8f8931cc5fb0aa87cacaab8c7f415`，ZIP `8e279c29a1a53d353e525949b6b574db74aeabad0a048898e5996934bc822eae`，blockmap `115c599575e427860d239a4b6e1e79163c74ac99d8b287ac8c887d2523875669`。该包已确认 app 版本 `2.3.2`、主程序 arm64，DMG `hdiutil verify` 和挂载检查通过，Browser Agent Python runtime 可导入 `browser_use` / `mcp`；其中包含内置应用模板升级检测、“可升级 / 立即升级 / 应用升级成功”交互和活动酒店签到 `0.3.3` 模板。签到应用会在指令前最多 20 条消息中忽略已成功消费的图片、归并全部未处理批次，只有两张表事务成功才消费图片，并按纯数字规则处理房号末位 `9/P` 歧义；签到配置保存前会规范化和校验 A1 读取范围。报名表证件匹配 Runtime 兼容空白、分隔横线、零宽字符、全角数字和全角 X，仍要求完整 15/18 位唯一匹配；无匹配只返回脱敏尾号、读取范围、证件列、读取行数和可解析数量。该同版本构建替换上一轮 `2.3.2` 产物；同时包含模型 Provider 摘要列表与可滚动独立详情弹窗、完整签到配置手册、飞书历史图片兼容和高速工作流独立编辑弹窗，以及既有 2.3.2 UI 大调整、本地直聊和 Phaser 俯视运行沙盘动画模式 Beta。当前 electron-builder 配置不会稳定生成 `latest-mac.yml`，不要把缺少该文件误判为打包失败；以 DMG、ZIP、ZIP blockmap 和包内 app 校验为准。该包未使用 Developer ID 签名，也未公证。

正式发布归档按版本目录保存，结构与 1.x 系列保持一致。例如 `v2.2.0` 的最终可分发文件位于：

```text
release/v2.2.0/
```

`release/v2.2.0/` 根目录保留 DMG、ZIP、`zip.blockmap` 和 `latest-mac.yml` 等发布文件；打包生成的中间 `.app` 放入 `release/v2.2.0/build-arm64/`，不作为面向客户的安装包。

2.x 本地发布归档默认只保留当前要交付的一个 release 版本。`npm run pack:mac` 会在构建前清空 `release/`，避免旧包误发给客户；如需保留历史恢复包或 1.x 封板包，应移动到单独说明用途的位置，不纳入当前 release 目录。

发布检查：

1. 确认产品已决定发版；未准备打包的变化必须留在 `CHANGELOG.md` 的 `Unreleased`。
2. 按版本规则更新 `package.json`、`package-lock.json`、根 `CHANGELOG.md`、`electron/release-notes.ts`、`README.md`、`docs/AI.md` 和 `STATUS.md`。
   - 远端授权门禁、授权地址、内部治理开关等客户不需要感知的发布控制，只写根 `CHANGELOG.md`、运维/安全文档和 `STATUS.md`；不要写入应用内面向用户的 `electron/release-notes.ts`。
3. 确认用户可见变更、运行结构、配置、数据路径、发布方式已同步到相关文档。
4. 运行 `npm test`。
5. 如 Browser Agent runtime 不存在或升级过 Python/browser-use，先运行 `scripts/install-arm64-browser-use-runtime.sh`，再确认 `runtime/browser-use/arm64/bin/python` 不依赖 Homebrew。
6. 运行 `npm run pack:mac`。
   - `pack:prepare` 会执行 `scripts/prepare-arm64-ffmpeg.sh`。打包机需提前提供 arm64/universal `ffmpeg` 和 `ffprobe`，可通过 `QFT_FFMPEG_SOURCE_DIR=/path/to/bin`、`QFT_FFMPEG_ARCHIVE=/path/to/archive.zip` 或 `QFT_FFMPEG_ARCHIVE_URL=...` 指定；生成位置为 `runtime/ffmpeg/arm64/bin/`，该目录不提交 Git。
   - `pack:prepare` 也会执行 `scripts/prepare-arm64-browser-use.sh`。缺 `runtime/browser-use/arm64/bin/python` 或 browser-use/mcp 依赖不完整时会失败；不要绕过该失败继续打包。
7. 核对 app 版本号、主程序架构、内置 `lark-cli`、`wecom-cli`、Claude runtime、`ffmpeg/ffprobe` 和 `runtime/browser-use/arm64/bin/python`。
8. 执行 `hdiutil verify` 校验 DMG。
9. 用 `hdiutil imageinfo` 确认 DMG 为 `partition-scheme: none`，分区为 `Apple_HFS` / `HFS+`，再挂载 DMG，确认包含 `QuarkfanTools.app` 和指向 `/Applications` 的快捷方式。
10. 挂载 DMG 后检查包内 `QuarkfanTools.app/Contents/Resources/runtime/browser-use/arm64/bin/python` 存在并可执行；如本轮改动涉及 Browser Agent，补跑包内 runtime 或本地 runtime 的浏览器 PoC。
11. 如本轮改动涉及浏览器 Skill 扩展治理，确认 `config/default.json` 包含 `runtime.browserWorkflowGovernance`，应用内“系统设置”能显示并保存该配置，内置 Skill 的 `browser-workflow.json` 能随包进入 `Resources/builtin-skills/`。
12. 归档到 `release/vX.Y.Z/`，并按“最近两个 2.x 版本”规则清理旧归档。
13. 在 `STATUS.md` 记录命令、结果、归档路径、保留目录和未签名/未公证状态。

当前没有配置代码签名和 Apple 公证，安装时可能出现系统安全提示。

如果其他机器提示“未能装载镜像 / 装载文件系统失败”，先在目标机器执行：

```bash
hdiutil verify path/to/QuarkfanTools-2.2.5-arm64.dmg
shasum -a 256 path/to/QuarkfanTools-2.2.5-arm64.dmg
```

`hdiutil verify` 失败通常表示下载、复制或本地构建产物损坏；校验通过但仍无法挂载时，优先确认是否使用了当前仓库的 `scripts/create-arm64-dmg.sh` 重新打包，或改用同版本 ZIP 产物临时安装。

### 当前分支状态

截至 2026-06-22，2.0 已进入远端 `main` 主线，`main` 与 `codex/2.0.0-stabilize` 指向同一接续提交。1.x 系列分支已封版，后续只作为历史兼容样本，不再作为同步目标；后续开发优先完成 2.0 完成度矩阵中的未完成需求。

定时任务版本合并治理已完成首轮收口：任务定义字段与 `failureCount`、`retryAt`、`pausedReason`、`lastRunAt`、`nextRunAt`、`lastStatus` 等运行态字段已拆成明确 merge helper，并补齐历史 cron 任务、2.0 retry 任务、旧状态文件和回滚后再升级形态的兼容测试。后续继续关注真实现场升级样本。

### 版本号规则

版本号使用 `主版本.次版本.修订版本`：

- **主版本**：出现大的应用能力变更、核心使用方式变化或不兼容调整时升级，例如 `1.x.x` 到 `2.0.0`。
- **次版本**：新增用户能够明显感知的完整功能时升级，例如 `1.4.x` 到 `1.5.0`。
- **修订版本**：修复问题、优化体验或增加轻量小能力时升级，例如 `1.4.0` 到 `1.4.1`。

每次版本更新必须同步开发用根 `CHANGELOG.md` 和应用内面向用户的 `electron/release-notes.ts`。未完成打包验证时，`STATUS.md` 必须明确标记当前版本尚未生成安装包。

形成具体版本号并写入版本记录后，必须在同一轮执行 `npm run pack:mac`，生成并核对 arm64 的 DMG 和 ZIP。尚未准备打包的变化必须继续保留在 `Unreleased`，不得提前建立正式版本记录。Intel x64 不再作为当前发布目标，旧 x64 产物只作为历史版本兼容样本保留。

如果用户说“发一版”，默认含义是完整发布流程：版本号同步、变更记录、应用内更新记录、测试、打包、DMG 校验、挂载检查、归档和旧版本清理。不能只改版本号，也不能只运行打包命令后就结束。
## 2.1 多 IM 平台、连接器与投递路由

Bot 的“消息平台”只决定从哪里接收消息和默认回复到哪里。当前正式开放飞书；企业微信入口因官方能力限制暂时封闭：

- 飞书 Bot：主平台配置即可同时承担消息入口、回复和飞书资料能力。
- 企业微信 Bot：历史配置、Bot ID / Secret、事件桥、轮询 Chat ID 和聊天列表选择结果会保留，但当前版本不会启动企业微信监听、轮询、缓存初始化或聊天列表获取。
- 结果投递路由：最终回复先回到原消息平台；当前企业微信投递路由暂时封闭，不能作为可选目标。

企业微信首版曾参考官方 `WecomTeam/wecom-cli` 命令形态：`wecom-cli <category> <method> '<json_args>'`，并实现过 `msg send_message`、`msg get_msg_media`、`msg get_message` 和 `msg get_msg_chat_list` 的适配。由于官方 CLI 本身是调用型工具，不提供飞书式事件长连接，且轮询指定会话的产品体验和稳定性不足，当前版本暂时封闭企业微信 Provider。

Bot 编辑弹窗会把企业微信消息平台、CLI 缓存初始化、聊天列表获取、事件桥和轮询配置标记为“暂时封闭”并禁用操作。运行台启动旧企业微信 Bot 时会直接提示“企业微信 Provider 因官方能力限制暂时封闭”，不会隐式启动旧轮询桥。

已保存的 `providerOptions.eventCommand`、轮询会话类型、轮询 Chat ID 列表、回看窗口和高级 JSON 参数不会被清理，便于后续重新开放时参考或迁移。当前版本不会调用这些配置。

安装包仍会携带 arm64 版官方 `@wecom/cli` runtime，位置为 `resources/runtime/wecom-cli/bin/wecom-cli`，作为后续恢复企业微信 Provider 和排查 CLI 行为的基础。开发和打包准备由 `npm run pack:prepare` 完成：它会把固定的 `assets/app-icon.icns` 复制为 `build/icon.icns`，并准备 arm64 版 `lark-cli`、`wecom-cli` 和 Claude runtime。

Agent 会话 workspace 会自动生成 `CLAUDE.md`、`.quarkfan/cli-channels.json` 和 `qft-cli` wrapper。当前开放路径应通过 `./qft-cli lark ...` 调用飞书能力；企业微信 channel 会随 Provider 封闭而不作为当前用户可用路径。

### 企业微信 CLI 参考源码

官方 `wecom-cli` 是开源项目，后续排查企业微信消息、媒体和命令行为时优先参考本地源码缓存：

```text
github/wecom-cli/
```

该目录通过以下命令获取，作为本地参考资料，不纳入 QuarkfanTools Git 提交：

```bash
git clone https://github.com/WecomTeam/wecom-cli.git github/wecom-cli
```

当前本地参考版本：

```text
origin: https://github.com/WecomTeam/wecom-cli.git
commit: 72e14f7695f34d28f1ff23ea504ddd2210a87c13
```

需要刷新参考源码时，在项目根目录执行：

```bash
git -C github/wecom-cli pull --ff-only
```

刷新后如果据此调整 QuarkfanTools 的企业微信 Provider、默认轮询桥、媒体下载或配置说明，需要同步更新 `docs/architecture.md`、`docs/requirements.md`、`docs/operations.md`、`STATUS.md` 和 `CHANGELOG.md`。
