# 项目接续入口

此文件是 QuarkfanTools 的首要导航页。任何新会话应先阅读此页，再根据任务进入对应文档和代码。

## 30 秒恢复上下文

QuarkfanTools 是一个自包含的 macOS 多 IM Skill Agent。用户配置兼容 Claude Messages API 的模型和一个或多个机器人；当前正式开放飞书 Provider，应用通过飞书 IM Provider 监听消息，使用 Claude Agent SDK 在机器人隔离的会话 workspace 中匹配和执行获授权 Skills，再通过原消息平台回复。企业微信 Provider 的代码、配置兼容层和 CLI 参考缓存保留，但因官方能力限制，当前 UI 与运行时入口暂时封闭。

当前版本 `2.3.2`。单机版源码已经迁移为独立仓库 `git@github.com:Quarkfan/QuarkfanTools-Single.git`，父项目 `QuarkfanTools` 通过 submodule 引用本仓库；后续单机版开发、测试、打包和发版均在本仓库内完成。当前状态、风险和下一步见 [`../STATUS.md`](../STATUS.md)。酒店签到表格匹配属于客户端 Runtime：表格证件列可做空白、横线、零宽字符和全角字符的确定性规范化，但仍必须完整唯一匹配；此类修复需要重新安装客户端，不依赖内置应用副本升级。完整证件号不得进入普通日志或群聊，失败只允许脱敏尾号和读取统计。

本仓库是 QuarkfanTools 2.x 单机版业务延续线。它要继续承载当前 macOS 本机产品、客户反馈、真实 IM 端到端验证、安装包发布、签名公证和 2.x 范围内的增量能力。父项目中的 Message Gateway、Context Hub、Model Hub、Capability Registry 等多模块拆分，是 3.0 甚至 5.0 的长期平台化规划，用于未来重构、抽象和多中心演进；不要把这些远期模块当作 2.x 当前开发的强依赖。

1.x 系列分支已封版，后续只作为历史兼容样本，不再作为同步目标。2.x 继续沿当前单机版架构演进，不因为父项目 3.0/5.0 蓝图而提前做大拆分。后续发布和验证默认只考虑 arm64 / Apple Silicon；Intel x64 不再作为当前交付目标。2.3.x 当前重点是能力生产、系统配置问答、消息高速路由和运行态可视化四条线并行：能力工厂 Beta 负责新建或修改 Skill、Browser Workflow Kit 草稿和认证探索记录；全局系统问答助手 Beta 负责配置查询、排障建议、受控打开配置页面和独立配置草稿；高速工作流由 `AppConfig.fastWorkflows` 和 `electron/fast-workflows.ts` 承载，在消息进入 Agent 前按 Bot、命令、关键词和范围确定性匹配，模板回复不进入内核，委派命令仍受现有能力授权治理。两个 Beta 对话入口都接入 Claude Agent SDK 内核，并在调用时注入默认职责系统提示词；真实写入、发布、打开页面和认证探索仍由主进程白名单流程控制。运行台顶部 Tab 已移除，默认展示 Bot 列表；Bot 行“日志”“本地直聊”和“飞书对话”分别进入该 Bot 专属日志页、本机 Bot 对话页和飞书对话列表诊断页。本地直聊复用真实 Bot Runtime，会话键固定为 `local:direct`，不依赖飞书事件监听。2.3.2 起 Bot Registry 可切换“列表 / 动画 Beta”，动画模式只消费 Runtime Snapshot、定时任务状态和 Bot 日志，不改变调度或通道行为。内置自定义应用副本通过 `.qft-app-state.json` 记录来源模板 ID 与版本；模板升版只产生 `availableUpgrades` 提示，必须由客户点击应用，禁止静默升级。UI 自动刷新已经补滚动位置保留，后续新增长列表或滚动容器时需同步维护 `src/main.ts` 的滚动恢复选择器。

## 文档地图

| 文档 | 用途 |
| --- | --- |
| [`../README.md`](../README.md) | 用户和开发者快速入口 |
| [`../AGENTS.md`](../AGENTS.md) | 后续 AI/开发者协作约定、边界、文档责任和验证要求 |
| [`../STATUS.md`](../STATUS.md) | 当前版本、已完成、风险、下一步、最近验证 |
| [`PRD.md`](PRD.md) | 面向产品经理的产品定位、历史、功能全景、范围边界和路线 |
| [`PRODUCT_HANDOFF.md`](PRODUCT_HANDOFF.md) | 产品接手交接信息、当前边界、历史结论、下一步决策问题和新会话指令 |
| [`requirements.md`](requirements.md) | 产品目标、范围、需求和验收标准 |
| [`2.0-design.md`](2.0-design.md) | 2.0.0 定时任务、MCP、自定义应用、套件、命令和主题设计 |
| [`hotel-checkin.md`](hotel-checkin.md) | 活动酒店签到应用的指令前图片匹配、成功消费账本、全批次归并、报名/分房 Sheet 原子同步和配置步骤 |
| [`2.0-e2e-checklist.md`](2.0-e2e-checklist.md) | 2.0 真实环境端到端验证清单 |
| [`wechat-desktop-agent-poc.md`](wechat-desktop-agent-poc.md) | 微信桌面辅助 Agent PoC 边界、权限模型和后续验证 |
| [`browser-agent-skill-architecture.md`](browser-agent-skill-architecture.md) | Browser Workflow Kit：浏览器自动化类 Skill 的 Runtime/Skill 边界、标准协议、认证 flow、受控脚本扩展点、人工认证续跑和扩展清单 |
| [`architecture.md`](architecture.md) | 技术结构、数据流、隔离、会话和目录模型 |
| [`operations.md`](operations.md) | 配置、运行、数据管理、排障、构建和发布 |
| [`codex-network-proxy-rollback.md`](codex-network-proxy-rollback.md) | 本机 Codex App 固定 Clash 代理后的撤回和验证手册 |
| [`security.md`](security.md) | 安全边界、敏感信息、威胁和已知风险 |
| [`decisions.md`](decisions.md) | 关键设计决策与理由 |
| [`../CHANGELOG.md`](../CHANGELOG.md) | 应用版本变更历史 |

## 代码地图

| 路径 | 职责 |
| --- | --- |
| `electron/main.ts` | Electron 主进程、窗口与 IPC |
| `src/main.ts` | GUI 渲染层 |
| `electron/runtime.ts` | 多机器人监听、任务排队与消息处理总编排 |
| `electron/im-providers.ts` | IM Provider 统一接口；当前开放飞书，企业微信和钉钉入口由运行时拒绝 |
| `electron/lark-cli.ts` | 飞书 CLI 监听、回复、表情、资源下载与 OAuth |
| `electron/wecom-cli.ts` | 企业微信 CLI 监听、回复、资源下载首版适配代码；当前入口封闭，仅作为后续恢复参考 |
| `github/wecom-cli/` | 官方 WecomTeam/wecom-cli 本地参考源码缓存，不提交到本项目 Git |
| `electron/platform-connectors.ts` | 主消息平台与飞书知识连接器解析 |
| `electron/platform-diagnostics.ts` | IM Provider、飞书连接器和投递路由配置诊断 |
| `electron/claude.ts` | Claude Agent SDK、会话恢复、工具与 sandbox |
| `electron/conversation.ts` | 连续对话键和 workspace 哈希 |
| `electron/browser-agent.ts` | Browser Agent 任务归一化、浏览器模式治理、会话键、敏感动作暂停点和续跑任务构造 |
| `electron/browser-agent-continuations.ts` | 扫码/人工认证后的 continuation 持久化和确认语识别 |
| `electron/builder.ts` | 能力工厂后端：对话式草稿、Browser Workflow Kit Builder、认证探索 Loop、Skill 发布和配置草稿应用 |
| `electron/assistant.ts` | 全局系统问答助手后端：配置问答、排障建议、受控导航动作和独立配置草稿 |
| `scripts/qft-browser-use-runner.py` | 内嵌 browser-use 执行脚本，负责启动/复用 Chrome、截图、诊断、敏感动作前暂停和结果输出 |
| `electron/sessions.ts` | 24 小时会话状态持久化 |
| `electron/skills.ts` | 内置、市场、用户 Skills 发现与导入 |
| `electron/skill-review.ts` | Skill 自然语言规则评审、一键修复与默认专业问答来源标注规则 |
| `electron/suites.ts` | 套件发现、导入、升级、卸载、预览、生命周期和 manifest 诊断 |
| `electron/executable-capability-bindings.ts` | 将 capability 引用解析为可执行 binding |
| `electron/capability-executor.ts` | Skill / 套件 / Workflow / 自定义应用的统一执行分派 |
| `electron/desktop-agent.ts` | 微信桌面辅助 PoC 的动作计划与安全校验；当前不执行真实系统 UI 操作 |
| `electron/workflow-control.ts` | Workflow 条件、循环和模板变量控制语义 |
| `electron/skill-market.ts` | 应用内置 Git Skill 市场同步 |
| `electron/release-notes.ts` | 应用内版本号与面向用户的更新记录 |
| `electron/office.ts` | Word、PPT、Excel 预处理 |
| `electron/claude.ts` | Claude Agent SDK、MCP 注入与会话恢复 |
| `electron/storage.ts` | 会话数据统计和清理 |
| `electron/scheduled-task-core.ts` | 定时任务计划时间计算 |
| `electron/scheduled-tasks.ts` | 定时任务状态持久化与运行记录 |
| `electron/config.ts` | 配置加载、保存与旧版迁移 |
| `electron/config-transfer.ts` | 用户授权后的完整配置导出/导入，高风险未脱敏排查迁移入口 |
| `builtin-skills/video-tools/` | 内置视频处理 Skill，依赖打包内嵌 arm64 ffmpeg/ffprobe |
| `builtin-skills/nmpa-cosmetics-search/` | 内置国家药监局化妆品查询 Skill，通过官方化妆品数据入口检索备案/注册信息并整理产品标签样稿要点 |
| `scripts/prepare-arm64-ffmpeg.sh` | 打包前准备 arm64 ffmpeg/ffprobe runtime |
| `builtin-skills/browser-tools/` | 内置浏览器 Agent Skill，通过受控 `BROWSER_AGENT_TASK` 协议请求 Runtime 操作浏览器 |
| `builtin-skills/yld365-oms-assistant/browser-workflow.json` | 赢丽多 OMS Browser Workflow Kit 契约，供 Skill 校验和后续模板化复用 |
| `builtin-skills/yld365-mobiao-assistant/browser-workflow.json` | 魔表（魔介魔数据 / f-admin.yld365.cn）Browser Workflow Kit 契约，覆盖用户名密码登录、当前页面验证码识别和受控操作 |
| `docs/browser-agent-skill-architecture.md` | Browser Workflow Kit 扩展结构与禁止把业务流程写进 Runtime 的边界 |
| `scripts/install-arm64-browser-use-runtime.sh` | 首次打包前生成 arm64 standalone Python + browser-use + mcp runtime，客户侧不得依赖外部 Python |
| `scripts/prepare-arm64-browser-use.sh` | 打包前强校验 Browser Agent runtime，缺 Python 或依赖不完整时阻止发版 |
| `scripts/prepare-arm64-playwright.sh` | 打包前确认本机 Google Chrome 可用，并清理遗留 `runtime/playwright/arm64`，正式包不再内嵌 Chrome |
| `builtin-skills/` | 安装包内置 Office Skills |
| `skills/` | 开发参考 Skills，不打入安装包 |

## 开始一个任务

1. 阅读 `STATUS.md` 和相关专题文档。
2. 用代码和测试确认文档描述仍然成立。
3. 检查 `git status`，保留用户已有修改。
4. 实现并运行与风险匹配的验证，常规基线是 `npm test`。
5. 同步更新受影响文档、`STATUS.md` 和 `CHANGELOG.md`。
6. 只有任务明确涉及 3.0/5.0 平台化抽象、迁移准备或跨模块蓝图对齐时，才回到父项目阅读 MG / CH / MH / CR 模块文档；普通 2.x 客户问题、功能修复、打包发版和验证任务，以本仓库文档与代码为准。

不要仅把聊天记录当作需求来源；新的稳定结论必须落入仓库文档。
