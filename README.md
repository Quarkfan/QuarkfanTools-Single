# QuarkfanTools

QuarkfanTools 是运行在 macOS 上的本地多 IM Skill Agent。安装包内置 Electron、Claude Agent SDK、飞书 CLI、企业微信 CLI、ffmpeg/ffprobe 视频运行时，以及 Word、PowerPoint、Excel、视频处理基础 Skills；支持多个相互隔离、可独立启停的机器人。当前正式开放的消息平台是飞书，企业微信因官方能力限制暂时封闭入口。

当前版本为 `2.3.2`。应用左下角显示当前版本，点击版本号可查看面向用户的更新记录。产品经理接手请先看 [`docs/PRODUCT_HANDOFF.md`](docs/PRODUCT_HANDOFF.md) 和 [`docs/PRD.md`](docs/PRD.md)；项目接续、需求、架构、运维和安全说明统一从 [`docs/AI.md`](docs/AI.md) 开始阅读。当前开发状态见 [`STATUS.md`](STATUS.md)，开发变更历史见 [`CHANGELOG.md`](CHANGELOG.md)。

本仓库现在是单机版独立项目，可单独 clone、开发、测试、打包和发版；父项目 `QuarkfanTools` 只通过 submodule 引用本仓库。它承载 2.x 业务延续线，面向当前客户问题、当前功能完善、当前安装包发布和端到端验证。父项目中的多中心拆分是 3.0/5.0 长期平台化规划，不是本仓库当前开发的强依赖。新 session 请先阅读 [`AGENTS.md`](AGENTS.md)、[`docs/AI.md`](docs/AI.md) 和 [`STATUS.md`](STATUS.md)，再进入相关代码。

## 核心能力

- 后续发布默认提供 Apple Silicon / arm64 macOS 安装包；Intel x64 只作为历史版本兼容样本。
- 支持配置多个飞书机器人，每个机器人使用独立凭据、HOME、状态与 Claude 工作区，并可在运行台独立启动和停止监听；飞书事件进入 Runtime 后按被艾特 Bot 统一路由。企业微信配置会保留历史值，但当前版本不能启动监听、轮询或投递。
- 运行台默认直接展示 Bot 列表，从每个 Bot 行的“日志”“本地直聊”或“飞书对话”按钮进入该 Bot 专属日志页、本机 Bot 对话弹窗或飞书对话列表页，标题显示机器人名称；日志可按信息、成功、警告或错误等级筛选。
- 2.3.2 统一了 UI 交互语言：按钮、可点击列表、表单、弹窗、空状态、状态徽标和焦点态会给出一致反馈；长耗时操作会显示处理中提示，关键动作会进入全局操作反馈条。主要页面收束为客户端式固定工作区，尽量把滚动限制在列表、日志、详情和弹窗内容区。
- 模型内核采用 Provider 列表加独立详情弹窗：列表用于扫描名称、兼容模式、模型与可用状态，新增和编辑进入可滚动大弹窗，底部保存、取消和删除操作始终可见。
- 2.3.2 主导航按用户任务重新归类为“运行 / 接入 / 能力 / 数据”四组：运行负责运行监控、自动化任务和执行历史；接入负责机器人接入、模型内核、运行策略和外部工具；能力负责能力建设、Skill 资产、市场源、授权总览、自定义应用和能力套件；数据负责会话数据、文件缓存、应用产物和清理中心。点击菜单会直接打开对应子页面，不再先进入一个抽象大页再找 Tab。配置页新增控制中心入口卡片，并去掉重复顶部 Tab；高密度编辑进入对应可滚动详情区，保存条固定在底部，模型 Provider 新增、Skill 市场同步和 MCP 新增等动作放在当前详情标题区。能力工厂草稿审核、文件差异、认证探索和发布动作进入大弹窗。
- 运行台 Bot Registry 可切换“列表 / 动画 Beta”：动画模式已重构为 Phaser 俯视运行地图，借鉴 WorkAdventure 的虚拟办公室表达但不并入其代码；场景渲染运行区、排队区、休眠区、异常区、网格地面、工位、路径线、状态光圈和状态气泡。机器人简化为俯视小单位，按未启动、待配置、空闲、忙碌、排队和异常状态呈现巡游、工作抖动、脉冲或震动效果，右侧 HUD 和底部 Bot 条可查看工作流、日志、本地直聊、飞书对话和启停快捷入口。
- 每个机器人只能访问明确授权的 Skills；导入或同步的新 Skill 默认不授权，授权区支持搜索和对筛选结果批量操作。
- 使用内置 `lark-cli event +subscribe` NDJSON 长连接接收飞书事件，异常断线自动重连。
- 收到消息后先在原消息上添加处理中表情，执行 Skill 并回复最终结果后移除表情。
- 私聊按机器人与会话保持 24 小时连续上下文；群聊额外按发送者隔离。发送 `/new`、`新对话` 或 `重置会话` 可清空上下文。
- 图片消息会自动下载并作为多模态输入交给模型；Skill 生成的图片或文件可通过内置 `lark-cli` 回复。
- Agent 默认可调用当前机器人隔离身份下的 `lark-cli`，用于读取飞书文档、Wiki、云盘及发送媒体消息。
- 内置 Word、Excel、强制多模态视觉解析的 PowerPoint，以及 `video-tools` 视频处理 Skill，无需手动导入。
- 内置 `browser-tools` Skill 和 Browser Agent Runtime 抽象，可在 Bot 显式授权后通过 browser-use 自主操作浏览器；默认使用用户本机 Google Chrome 的 headless 隔离 profile，用户明确要求时可用本机 Chrome 拉起可见托管窗口或复用用户 Chrome profile。浏览器会话按业务工作台 key 保持，已授权 Skill 的 `browser-workflow.json` 会把 OMS、魔表等任务归一到 `yld365-oms`、`yld365-mobiao` 这类稳定 key；域名和跳转 URL 只作为入口或恢复线索。可见浏览器会请求 Owner 确认；提交、保存、确认、会员等级变更等敏感动作会在最终按钮前暂停，先回传操作过程视频，再向 Owner 发送交互卡片，Owner 通过后复用同一浏览器会话和当前标签页状态继续一次确认/提交。本机路径仅保留在日志和排障材料中。
- 浏览器自动化扩展点已固化为 Browser Workflow Kit：系统设置中的 `runtime.browserWorkflowGovernance` 可配置默认 `runtimeOnly`、禁用工具、审批模式、通用后台/操作/人工认证/敏感动作触发词；具体客户系统 Skill 通过自己的 `browser-workflow.json` 声明 `triggers`、`excludeTriggers`、入口、认证 flow、敏感动作、终止条件和可选受控 `scripts/` 辅助脚本。命中 Runtime-only workflow 时默认 Playwright MCP 会被禁用，任务交给 Browser Agent Runtime。
- 新增“能力工厂 Beta”页面，用对话窗口和表单生成或修改 Skill、Browser Workflow Kit 草稿或 Bot 配置变更草稿。页面按 Build Target、Conversation、当前目标工作区和 Draft Queue 分层；左侧目标会联动中间对话、右侧工作区和“修改目标”候选，只有“新建 Browser Workflow Kit”显示结构化表单，修改 Skill、修改 Browser Workflow Kit 和配置变更会显示各自的范围、步骤和草稿队列。草稿审核、文件差异、认证探索和发布/应用动作统一进入大审核弹窗，避免把关键决策挤在小区域里。选择“修改 Browser Workflow Kit”时，目标列表只显示已检测到 `browser-workflow.json` 的 Skill。Builder 对话接入 Claude Agent SDK 内核并注入默认职责提示词，用于理解需求、解释草稿、追问缺失信息和提示认证探索风险；真正生成、发布、应用和探索仍走受控流程。Build Target 将修改拆为“修改 Skill”和“修改 Browser Workflow Kit”：前者只调整 `SKILL.md`、`knowledge/`、`references/` 与受控 `scripts/`，后者只调整 `browser-workflow.json` 的认证 flow、触发边界、敏感动作和浏览器模式。外部导入、本地生成、Git 市场和内置来源均可作为目标，Git 市场或内置来源发布后形成本地覆盖版本。Browser Workflow Kit Builder 会生成标准 Skill 文件，并可运行认证探索 Loop，先验证 `isolated` 无头是否能打通登录；确需可见托管 Chrome 时会写入模式评估，而不是把客户系统特例写进 Runtime。
- 新增全局“系统问答助手 Beta”浮动入口，和能力工厂完全分开。助手接入 Claude Agent SDK 内核并注入默认职责提示词，用户可在任意页面询问当前 Bot、模型 Provider、OAuth scope、MCP、命令、定时任务和排障步骤，也可要求打开对应配置页面；需要修改配置时会先生成独立配置草稿。浮窗支持新建会话、切换历史会话、查看当前会话详情、清理当前会话，发送后自动滚动到底。
- 高速工作流可为指定 Bot 配置可启停的 `/命令`、关键词、优先级和消息范围；显式命令优先，冲突会阻断而非猜测。模板动作直接回复而不进入 Agent，也可受控委派到已有命令。页面只显示可滚动规则列表，新增或修改规则会进入独立编辑弹窗，底部保存操作始终可见。内置“活动酒店签到”应用只在指令出现时回溯同一发送者图片，忽略已成功消费的内容并一次处理窗口内所有未签到批次，按证件精确匹配报名与分房信息，再用原子批次同步两张 Sheet；表格侧在完整唯一匹配前会规范化常见空白、横线、零宽字符和全角证件字符，失败只展示脱敏尾号与读取统计。模板和入口都默认停用，管理员完成权限、列映射和联调后才可开启。
- 内置自定义应用复制后会记录来源模板和版本。模板升版时，本地副本只显示“可升级”和“立即升级”，不会静默改写；客户点击后主进程先备份、再更新模板代码和平台声明，保留应用身份与业务配置，并明确反馈成功或失败。酒店签到旧副本可通过首次兼容升级进入这一统一版本链。
- 内置 `yld365-oms-assistant` 和 `yld365-mobiao-assistant` Skill 已按 Browser Workflow Kit 拆分为 `SKILL.md`、`browser-workflow.json`、`knowledge/` 和 `references/`。OMS 用于赢丽多新零售商城扫码登录、登录态复用、菜单定位、查询截图和受控操作；魔表用于 `f-admin.yld365.cn` 用户名密码登录、当前页面验证码识别、表单/数据查询和受控操作。后续客户后台、政务查询或业务系统 Skill 应照此扩展，在 workflow 中声明业务 `sessionKey`，不需要在 Runtime 里增加站点特例。
- 每个连续会话使用独立 workspace；存储管理页可查看占用并清理过期或全部会话数据，保留机器人配置、飞书授权和用户 Skills。
- 本地技能市场展示 Skill 来源和描述，可删除用户导入的 Skill；Git 市场可配置 HTTPS 仓库并由应用内置 Git 客户端同步，无需本机安装 Git。
- Skill 市场支持自然语言规则校验，用户可选择生效规则，导入后自动评审，也可手动触发；本地导入 Skill 命中可修复问题时提供一键修改。
- Office 文件由应用内置 ZIP/XML 解析器预处理；视频处理优先使用安装包内嵌 arm64 ffmpeg/ffprobe；不要求用户安装 Office、Python、Node、LibreOffice 或其他命令行环境。
- PPT 视觉预览调用目标系统自带的 macOS Quick Look 服务，不依赖任何用户安装的软件。
- 日志记录飞书事件投递延迟和资源、Agent、飞书回复分段耗时，便于判断消息延迟来源。
- 支持 Bot 态或用户态接收与回复，并可针对单个机器人完成用户态 OAuth。
- 使用官方 `@anthropic-ai/claude-agent-sdk` 作为 Agent 运行内核。
- 自动发现用户导入、HTTPS Git 市场和安装包内置 Skills；同名时按用户、市场、内置顺序选择。
- Skill 可读取和更新自身目录下的 `knowledge/` 内容。
- GUI 提供按机器人启停、独立日志、Skill 授权、连接配置和会话存储管理；技能市场可按来源和未授权状态筛选。
- 运行台可从 Bot 行打开该 Bot 专属“本地直聊”弹窗，不经过飞书通道直接调用该 Bot 已配置的模型、Skill、命令和能力授权；本地会话键固定为 `local:direct`，可发送 `/new`、`新对话` 或 `重置会话` 清空上下文。弹窗支持选择图片和本地附件，发送前复制到受管消息目录，再复用现有图片、Office、PDF、CSV 和文本资源处理链路。
- 运行台可从 Bot 行进入该 Bot 专属“飞书对话”页，在显式授权后用 Bot 身份获取飞书对话列表，并按 `chat_id` 关联查看本地会话时间线；群聊可按发送者分组或合并时间线排查。
- Bot 可配置 Owner；无法解决或需要人工授权时会向 Owner 私聊发送卡片，并将处理结果回复原提问人。
- 跨会话 Agent 按可配置并发上限运行，超出后排队，避免多人同时提问时无限争抢资源。
- 消息事件去重，状态和日志保存在本机。

## 使用

1. 打开 QuarkfanTools，进入“配置”。
2. 填写兼容 Claude Messages API 和工具调用的模型 Base URL、模型名与 API Key。
3. 按需点击“导入到本地 Skill 市场”，选择包含 `SKILL.md` 的文件夹；也可配置 HTTPS Git Skill 市场。需要创建新后台浏览器能力时，可进入“能力工厂”生成 Browser Workflow Kit 草稿并先做认证探索；需要查询配置、排障或跳转配置页面时，可点击右下角系统问答助手。
4. 新增一个或多个机器人，填写各自 App ID、App Secret、接收/回复身份，并明确勾选允许访问的 Skills。
5. 保存配置，进入运行台分别启动需要监听的机器人。

导入或同步 Skill 不会自动改变任何机器人的授权。用户态需要针对对应机器人在应用配置页额外完成飞书 OAuth 登录。Bot 态只需要正确配置应用凭据、事件订阅和必要权限。

## Skill 结构

```text
skills/
└── example-skill/
    ├── SKILL.md
    ├── knowledge/
    ├── references/
    └── scripts/
```

仓库中的魔介问答参考 Skill 拆分为 `skills/moje-qa-assistant-basic/` 和 `skills/moje-qa-assistant-adv/`，仅供开发参考，不会打入安装包。

## 开发

```bash
npm install
npm test
npm run dev
```

`npm run dev` 使用 Vite 热更新。`npm start` 会先构建再启动 Electron；开发服务器不可用时，Electron 会自动加载本地构建页面。

生成 Apple Silicon / arm64 安装包：

```bash
scripts/install-arm64-browser-use-runtime.sh
npm run pack:mac
```

`scripts/install-arm64-browser-use-runtime.sh` 用于准备 Browser Agent 所需的内嵌 standalone Python 3.12、browser-use 和 mcp runtime；安装包不再内嵌 Playwright Chromium / Chrome for Testing，默认要求客户机器已安装 Google Chrome。`npm run pack:mac` 会先清理 `release/`，再在 `pack:prepare` 阶段强校验 browser-use runtime、ffmpeg runtime 和本机 Chrome，缺失时会失败。

等价的单独构建命令：

```bash
npm run pack:mac:arm64
```

输出位于 `release/arm64/`。

## 新 Session 接续

1. 先读 [`AGENTS.md`](AGENTS.md)，确认协作边界、文档责任和验证要求。
2. 再读 [`docs/AI.md`](docs/AI.md)，它是单机版接续入口和代码地图。
3. 然后读 [`STATUS.md`](STATUS.md)，确认当前版本、已完成、风险、下一步和最近验证。
4. 产品范围看 [`docs/requirements.md`](docs/requirements.md)、[`docs/PRD.md`](docs/PRD.md) 和 [`docs/PRODUCT_HANDOFF.md`](docs/PRODUCT_HANDOFF.md)。
5. 实现前根据任务阅读 [`docs/architecture.md`](docs/architecture.md)、[`docs/operations.md`](docs/operations.md)、[`docs/security.md`](docs/security.md) 和 [`docs/decisions.md`](docs/decisions.md)。
6. 只有明确涉及 3.0/5.0 平台化抽象、迁移准备或跨模块蓝图对齐时，才阅读父项目的 MG / CH / MH / CR 等模块文档；普通 2.x 修复、发版和客户问题不应被这些远期设计强绑定。

## 本机数据

开发模式下状态保存在项目的 `state/`；打包应用的数据保存在 `~/Library/Application Support/quarkfantools/`。点击“导入到本地 Skill 市场”后，所选文件夹会复制到 `workspace/skills/`，但不会默认授权给任何机器人。首次运行会自动迁移旧版 `~/Library/Application Support/qah/` 中的配置、Skills 和状态；迁移前会先备份旧目录到 `~/Library/Application Support/quarkfantools/backups/legacy-qah-<timestamp>/`，便于升级异常时人工恢复。

每个机器人使用独立目录：

```text
state/bots/<bot-id>/       # 飞书 CLI、消息去重、Claude 状态
workspace/bots/<bot-id>/
└── sessions/<hash>/       # 每个连续对话的隔离 workspace 与授权 Skills
```

更完整的配置、数据目录、故障排查与发布说明见 [`docs/operations.md`](docs/operations.md)。
