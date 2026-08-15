# Changelog

本文件记录 QuarkfanTools 应用变更。示例 Skill 的独立历史见
`skills/moje-qa-assistant-basic/CHANGELOG.md` 和
`skills/moje-qa-assistant-adv/CHANGELOG.md`。

## Unreleased

- 修复活动酒店签到“模型识别号码正确，但报名人员表未找到对应证件”的表格侧格式问题：Runtime 在保持完整 15/18 位唯一精确匹配的前提下，兼容证件列中的普通空白、分隔横线、零宽字符、全角数字和全角 X；科学计数法或已丢失精度的号码仍会阻断。无匹配/重复匹配错误新增脱敏证件尾号、配置读取范围、证件列、实际读取行数和可解析证件数量，完整身份证号仍不进入群聊或普通日志。本修复位于客户端 Runtime，客户需要安装重打包的 `2.3.2`，无需升级应用副本、重新配置或重新授权。
- 活动酒店签到模板升至 `0.3.3`：签到指令向前扫描同一发送者最多 20 条消息，过滤已经成功消费的图片，把窗口内全部未处理消息批次一次归并和签到；只有两张表事务成功才记录消费哈希，失败可补图重试。活动房号固化为纯数字规则，模型在末位 `9/P` 之间摇摆时归一化为 `9`，不再仅因此阻断。排障同时确认高速工作流对 `/check` 的委派准确，现场所谓“指令识别不准”实际是单独 @Bot 的图片消息进入普通 Agent；手册已明确先发图片且不 @Bot，最后单独发送签到指令。
- 修复活动酒店签到把模型 `reasons` 中“身份证清晰、号码逐位明确、房号字迹清晰”等正向识别说明误当成失败原因的问题。模板升至 `0.3.2`：只有 `needsManualReview=true` 时才采纳模型给出的人工核验原因；身份证格式、房号缺失、置信度不足和证件重复继续由确定性代码阻断。已用客户现场输出形态补充回归。
- 新增内置应用模板升级检测：复制模板时记录来源模板 ID 和版本；内置模板升版后，本地副本自动显示“可升级”和“立即升级”，但只有客户点击才应用。升级前临时备份本地目录，更新模板代码和平台声明，保留应用 ID、名称、权限选择、上下文策略和业务配置，失败自动恢复，成功后显示明确反馈并记录新的模板版本。
- 修复活动酒店签到命令被 Bot 遗留的 `requireOwnerApproval` 策略拦截、每次要求确认是否签到的问题：内置模板升至 0.3.1；旧客户副本会显示显式兼容升级入口，点击后补充直接命令声明和模板来源记录，不静默改变运行策略；现有两表配置、Sheet ID、列映射和写入开关保持不变。Bot 未授权、命令禁用、OCR 不完整、匹配冲突、权限不足和写入关闭仍会阻断。
- 模型内核改为“列表是列表、详情是详情”：主页面只展示 Provider 名称、兼容模式、模型和可用状态，点击行或新增按钮进入独立大弹窗；弹窗正文独立滚动，保存、取消和删除操作固定可见，解决多个 Provider 或小窗口下配置项无法滚动的问题。
- 新增高速工作流：可按 Bot、命令、关键词、优先级和消息范围确定性路由，支持停用、冲突阻断、模板直达回复和受控命令委派。
- 能力页新增高速工作流管理页与默认停用的活动酒店签到入口模板；敏感证件处理不自动外发模型。工作流页面收束为可滚动列表，新增和编辑统一进入独立大弹窗，弹窗正文独立滚动且保存栏固定可见。
- 完成“活动酒店签到”内置自定义应用：可从签到指令向前回溯同一发送者最多 20 条消息，按图片批次由近到远分类 OCR，证件号与房号齐全即停止；图片 SHA-256 和同批归并结果跨重试缓存，避免重复调用模型。
- 签到应用按真实业务同步报名人员表与入住分房信息：报名身份证唯一匹配并读取衣服尺码，分房身份证优先、空证件位才允许姓名兜底，实际房号冲突会阻断；支持同批多位入住人和共享房号。
- 报名状态、床位状态和实际房号通过同一次 `sheets +batch-update --as user` 严格事务写入，先 dry-run、后执行并逐格回读；已有相同值按幂等成功处理。
- 自定义应用详情新增酒店签到专用配置表单，可直接配置表格 URL/Token、报名/分房 Sheet、读取范围和所有业务列映射，并保留默认关闭写入的上线门槛。
- 修复签到图片与触发指令分开发送时，飞书历史消息发送者被解析为空、继而被“同一发送者”策略过滤的问题：历史消息兼容官方 `sender.id` / `sender.id_type` 结构；首次未找到图片时增加短暂重试，以覆盖刚发送消息的历史接口可见性延迟。
- 修复历史消息已找到但图片资源仍为空的问题：官方 lark-cli 会把历史图片正文渲染成 `![Image](img_xxx)`，而不是保留 OpenAPI 原始 `image_key` JSON；历史转换器现会从受控 Markdown 图片标记恢复资源键，再沿用既有下载、发送者过滤和内容哈希去重链路。
- 排障包脱敏补充日志 URL 参数处理：内存日志和持久日志中的 `access_key`、`ticket`、token、secret、authorization、password 等内联值统一替换为 `[REDACTED]`，避免飞书 WebSocket 临时凭据随排障包外发。

- 运行台动画模式重绘为可执行的俯视运营沙盘：新增高保真办公室底图，明确展示 Bot Entry、任务传送/堆放区、六工位 Active Work、八舱 Rest Bay 和 Exception Bay；场景按固定物理门洞与通道布局，不再在空白背景上模拟分区。
- 动画寻路从无向最短路径和临时折角改为状态机驱动的固定路线表。机器人只会沿水平/垂直服务走廊完成“启动入场 -> Rest”、“Rest -> Task Pickup -> Active Work”、“Active Work -> Exception -> Rest”与“Active Work -> Rest”四类路径；共用服务车道增加入口预约，避免并行 Bot 重叠、穿墙或超车。
- 任务货箱改为从入口传送线进入任务堆放区；工作任务只会在机器人到达 Task Pickup 后被拾取并随机器人携带，异常货箱只在 Exception Bay 投递时出现，不再产生与机器人无关的漂浮货物。
- Phaser 舞台改用固定逻辑分辨率配合 `FIT` 缩放，地图在窄窗口和常规桌面窗口中保持完整可见，不再因相机视口错误只显示左上角局部。

## v2.3.2 - 2026-07-24

- 本版本定位为 UI 大调整：统一应用内按钮、列表、表单、弹窗、空状态、状态徽标和键盘焦点样式，减少“能点但没有反馈”的交互断点，并把主要页面收束为客户端式固定工作区。
- 主导航完全按用户任务重组为“运行 / 接入 / 能力 / 数据”四组：运行包含运行监控、自动化任务和执行历史；接入包含机器人接入、模型内核、运行策略和外部工具；能力包含能力建设、Skill 资产、市场源、授权总览、自定义应用和能力套件；数据包含会话数据、文件缓存、应用产物和清理中心。点击菜单会直接联动到对应子页面，不再先进入一个抽象大页再找 Tab。
- 修复左侧主菜单点击后停留在运行首页的问题：主导航改为渲染后优先绑定的专用导航路径，点击会先切换目标页面和子页面，再异步加载对应数据；加载失败时也会渲染页面并写入错误日志。
- 左侧主菜单区域显式标记为 Electron `no-drag` 并提高层级，避免被窗口拖拽区域或透明覆盖层吞掉点击；动画模式使用独立工作区高度和局部滚动兜底，防止地图被父级布局压成长条或被工作区裁掉一半。
- 配置页新增控制中心式入口卡片，把机器人接入、模型内核、运行策略、能力市场、外部工具和应用产物分开说明；高密度配置仍在对应大工作区内编辑，避免一进入配置页就被抽象 Tab 和长表单压住。
- 机器人配置页去掉与控制中心重复的顶部 Tab；配置页采用“入口卡片 / 可滚动详情区 / 固定保存条”结构，模型 Provider、运行策略和 MCP 等长配置不会因为整页固定工作区而沉到底部不可见。
- 配置详情动作归位到对应面板标题区：模型 Provider 的新增、Skill 市场的立即同步、MCP 的新增入口都跟随当前详情页，不再漂在表单底部。
- 能力工厂进一步放大交互层级：主界面保留 Build Target、Conversation、结构化工作区和 Draft Queue，草稿审核、文件差异、认证探索和发布/应用操作改为大审核弹窗承载，不再挤在右侧小区域。
- 新增全局操作反馈条和顶部处理中提示；运行台启动/停止 Bot、切换列表/动画视图、打开日志/飞书对话/本地直聊、发送本地直聊、选择本地附件等关键动作会即时显示状态。
- 运行台列表模式复用动画模式的 Bot 状态推导，Bot 行新增状态徽标，明确展示待配置、休眠、空闲、忙碌、排队和异常，并把状态详情单独展示。
- 运行台新增“动画模式 Beta”：Bot Registry 支持在原列表模式和 Phaser 俯视运行地图之间切换，默认列表模式不变；WorkAdventure 仅作为虚拟办公室交互参考，不并入其代码。
- 动画模式已从 CSS / Three.js 示意图重构为 Phaser 俯视地图：每个 Bot 会按 Bot ID 生成稳定小单位，场景包含运行区、排队区、休眠区、异常区、网格地面、工位、路径线、状态光圈和状态气泡；未启动进入休眠区，配置不完整显示待配置，在线空闲低频巡游，忙碌时在工位附近工作抖动，排队和异常会有不同脉冲或震动状态。
- 俯视运行地图默认不显示右侧工作流 HUD，避免进入动画页时遮挡地图；鼠标悬停机器人时只显示轻量状态气泡，点击机器人或底部 Bot 条后才显示 Provider、Skill 数、能力数、当前状态、最近日志，以及“日志 / 本地直聊 / 飞书对话 / 启停”快捷入口；HUD 支持关闭，关闭后点击机器人可重新打开。
- 动画模式只消费现有 Runtime Snapshot、定时任务状态和 Bot 日志，不改变 Bot 启停、飞书事件监听、本地直聊、任务并发或 Browser Agent 治理；切换和 Runtime 刷新时会销毁并重建 Phaser Game，避免 canvas 被压缩成长条或残留动画循环。
- 本地直聊改为 Bot 专属弹窗，输入区固定在底部，避免进入页面后还要滚动才能发送；底部 composer 支持附件 chips、删除附件、Enter 发送和 Shift+Enter 换行。
- 本地直聊新增图片与附件选择：用户选择的本地文件会先复制到当前 Bot 的受管消息目录，再作为 `ChatMessageResource` 复用现有图片、多模态、Office/PDF/CSV/文本预处理和文件缓存链路，尽量保持与飞书消息资源一致的能力面。
- 系统问答助手、能力工厂、本地直聊、Bot 编辑弹窗、Skill/能力/存储列表统一 hover、active、disabled、empty 和 focus 表达；运行台、能力工厂、配置、技能市场、存储管理和定时任务中心尽量避免整页滚动，把长内容限定在列表、日志、详情和弹窗内容区，强化页面层级和操作路径。

## v2.3.1 - 2026-07-23

- 运行台 Bot 行新增“本地直聊”入口：用户不经过飞书通道也可以在本机直接向某个机器人发送消息，复用该 Bot 已配置的模型、Skill、命令、能力授权、会话上下文和 Browser Agent Runtime；会话键固定为 `local:direct`，写入该 Bot 独立 `sessions.json`。
- 原 Bot 行“对话”入口改名为“飞书对话”，继续作为飞书对话列表诊断和本地 transcript 关联视图；本地直聊与飞书对话列表分开，避免把本机 Bot 对话和飞书 chat_id 诊断混淆。
- 新增全局“系统问答助手 Beta”浮动入口：右下角 `?` 图标可在任意页面打开独立问答窗口，用于询问当前 Bot、模型 Provider、OAuth scope、MCP、命令、定时任务和 Runtime 配置，也可贴错误信息获取排障步骤。
- 系统问答助手 Beta 接入 Claude Agent SDK 内核，默认注入职责边界系统提示词，回答时理解配置问答、排障、受控导航和配置草稿边界；内核不可用时降级到本地规则回答。
- 系统问答助手 Beta 补齐会话新建、历史会话切换、当前会话详情、当前会话清理、Enter 发送、Shift+Enter 换行和发送后自动滚动到底，并修复浅色主题下助手消息文字对比度不足的问题。
- 系统问答助手与能力工厂完全分开：问答状态和配置草稿写入 `workspace/assistant/`，不复用 `workspace/builder/` 的 Skill / Browser Workflow Kit / 认证探索流水线。能力工厂仍只负责产出 Skill、浏览器能力和认证探索。
- 系统问答助手支持受控打开对应配置页面：可根据用户要求跳转模型配置、Bot/OAuth 配置、MCP、技能市场、自定义应用、定时任务、运行台日志、能力治理和存储管理；指定 Bot 时会直接打开对应 Bot 编辑弹窗。
- 系统问答助手可生成独立配置草稿，当前支持新增 Bot 用户态 OAuth scope、创建 slash 命令和创建默认停用的定时任务；应用前必须用户确认，OAuth scope 变更后仍需重新授权。
- 新增随包文档 `docs/system-assistant.md`，打包到应用资源中，说明系统问答助手入口、问答范围、配置草稿、安全边界和与能力工厂的职责分离。

- 新增“能力工厂 Beta”页面：应用内提供对话窗口，用于把自然语言需求转成 Skill 草稿、Browser Workflow Kit 草稿或配置变更草稿。草稿保存在受管 Builder 工作区，发布或应用前需要用户在 UI 中确认，不会自动授权给任何 Bot。
- 能力工厂 Beta 对话接入 Claude Agent SDK 内核，默认注入 Builder 职责系统提示词，用于解释已生成草稿、追问缺失信息、提示认证探索下一步和主要风险；真正生成、发布、应用和探索仍由受控 TypeScript 流程执行。
- 能力工厂 Beta 支持修改已有 Skill 和 Browser Workflow Kit，并把两者拆成独立目标：修改 Skill 只调整 `SKILL.md`、`knowledge/`、`references/` 与受控 `scripts/`；修改 Browser Workflow Kit 只调整 `browser-workflow.json` 的认证 flow、触发边界、敏感动作、浏览器模式和认证探索记录。外部导入、本地生成、Git 市场和内置来源均可作为修改目标，Git 市场或内置来源发布后会形成本地覆盖版本，不直接改写原始来源。
- 能力工厂 UI 重新分层为 Build Target、Conversation、当前目标工作区、Draft Queue 和 Review & Actions；Build Target 进一步按“新建 / 修改 / 配置”分组，左侧目标会联动中间对话占位、右侧工作区、草稿队列、审核详情和“修改目标”候选。选择“修改 Browser Workflow Kit”时，目标列表只显示已检测到 `browser-workflow.json` 的 Skill，明确先选择 Skill 指令层还是 Browser Workflow Kit 契约层，再对话或填表生成草稿。
- 新增 Browser Workflow Kit Builder：输入系统入口 URL、认证 flow、目标任务、触发词和敏感动作后，可生成标准 `SKILL.md`、`browser-workflow.json`、`knowledge/tasks.md` 和 `references/auth-exploration.md`。默认浏览器模式仍为 `isolated`，可见 Chrome 只作为显式允许后的候选模式记录。
- 新增认证探索 Loop：可围绕 Browser Workflow Kit 草稿先规划或真实执行 `isolated` / `managed-browser` 认证探索，记录每次尝试、当前 URL/title、截图证据、失败分类和模式评估，并把结论写回草稿的 `browser-workflow.json` 与 `references/auth-exploration.md`。仅规划时不会误判无头不可用。
- 新增对话式配置草稿：可从用户描述中生成 Bot 用户态 OAuth 额外 scope、Skill 授权、命令映射和定时任务草稿；应用时由主进程写入配置并重新初始化 Runtime。OAuth “已授权”仍只代表 token 可用，缺 scope 需要加入额外权限后重新授权。

## v2.2.15 - 2026-07-22

- Bot 编辑弹窗新增飞书用户态 OAuth 授权状态标签：打开弹窗会自动调用 `lark-cli auth status --json` 检测当前 Bot 专属 HOME 下的用户态 token，按 `tokenStatus` 展示“待授权 / 已授权 · 授权人 / 已过期，请重新授权”，授权完成后自动刷新状态并把按钮文案切换为“重新授权”。
- 运行控制台去掉顶部 Tab 栏，不再提供混合全部 Bot 的“执行日志”或全局“对话列表”入口；Bot 行新增“日志”和“对话”按钮，分别进入该 Bot 专属日志页和飞书对话列表页，标题显示机器人名称并天然按 Bot 隔离。
- UI 自动刷新时会保留当前页面和内部滚动列表的位置，避免运行台日志刷新、Bot 状态刷新或 loading 状态切换时把用户从页面中间跳回顶部。
- Browser Agent 现在尊重 Browser Workflow Kit 的 `output.sendSummaryVideo`。魔表 `yld365-mobiao-assistant` 默认改为 `sendSummaryVideo:false`，只返回结论、必要截图和步骤摘要；失败、不可用或 browser-use 没有返回最终文本结果时也不再先发送操作过程视频，避免用户收到一个视频后仍不知道任务是否完成。

## v2.2.14 - 2026-07-19

- Browser Workflow Kit 正式固化为浏览器自动化 Skill 的 2.x 扩展契约：`browser-workflow.json` 负责声明触发边界、认证 flow、业务 sessionKey、敏感动作、终止条件、输出脱敏和可选 `scripts/` 辅助脚本；Runtime 继续只承载通用协议、权限、会话、审批、保活、视频和路径脱敏，不写具体业务系统流程。
- Skill 规则校验增强 Browser Workflow Kit 检查：`authentication.flow` 必须使用支持的枚举；如声明 `scripts`，脚本入口必须位于 Skill 自己的 `scripts/` 相对路径下，runtime 只能是 `node` 或 `python`，权限只能来自受限列表，`timeoutMs` 必须有限，避免导入 Skill 后出现不可审计的本机命令扩展。

- Browser Agent 浏览器 Skill 契约新增结构化认证流程：`browser-workflow.json` 通过 `authentication.type` 和 `authentication.flow` 描述认证类型与执行策略，当前支持 `external-wait`、`credential-login`、`captcha-assisted`、`otp-assisted`、`manual-input`、`none` 和 `custom`。Runtime 会优先按 flow 决定是否保活、是否早退发截图、是否发送“扫码/登录完成后继续”卡片；旧的 `requiresExternalAuth` 仅作为兼容字段读取。
- 修复魔表账号密码验证码登录被误判成扫码/人工认证等待的问题：`/login`、页面标题“登录”或验证码登录不再触发 Browser Agent 的二维码早退、扫码截图发送和“扫码/登录完成后继续”卡片。人工认证保活现在只针对 `external-wait` 流程；魔表 Skill 契约和任务模板改为 `authentication.flow:"captcha-assisted"`、`keepAliveForAuth:false` / `keepAlive:false`，只通过 `persistSession:true` 复用登录态。
- 新增内置 `yld365-mobiao-assistant` Skill，用于魔表（魔介魔数据 / `f-admin.yld365.cn` 在线表单管理系统）用户名密码登录、当前页面验证码识别、登录态复用、表单/数据查询截图和受控操作。该 Skill 默认使用 `isolated` 无头隔离浏览器，不会在用户未明确要求时唤起可见 Chrome；用户名和密码必须由用户当次提供，不写入 Skill 或知识库；验证码只从当前页面可见内容识别，不单独访问验证码图片地址或刷新取码，失败最多重试 3 次；识别明显不可靠时会把验证码近景截图发给原始用户，请用户人工输入后复用同一会话继续。
- Browser Agent 验证确认魔表登录页 `https://f-admin.yld365.cn/login` 可在 headless Chrome 下打开并识别验证码区域；一轮高分辨率验证码近景识别成功后进入 `https://f-admin.yld365.cn/forms`。人工测试中错误验证码会触发“验证码错误，已刷新”，因此 Skill 明确要求保存高分辨率验证码近景图，基于刷新后的当前页面有限重试，不得无限循环。
- Browser Agent 扫码/人工认证截图发出后会立即写入续跑状态，并在原飞书会话追加“扫码/登录完成后继续”的交互卡片；用户点击卡片会通过 `card.action.trigger` 直接复用上一轮浏览器会话继续执行，未 @ 的“好了/已登录”也会在存在待续跑状态时直通对应 Bot。
- Browser Agent 扫码续跑卡片现在携带 conversation key，并在 Runtime 内对同一 Bot + conversation key 的 browser-use runner 加运行锁；用户点击“扫码/登录完成后继续”时会先原子消费待续跑状态。修复扫码截图已返回但 browser-use runner 进程未自然退出导致原任务锁占满 10 分钟的问题：runner 写出 `earlyManualAuthReturn` 后会主动退出自身并保留浏览器会话，Runtime 识别该结果会立即释放任务占用；续跑最多短等原任务释放，超时后直接复用保活会话继续，避免“扫码后没反应 / 最后 runner timeout”。
- Browser Agent 修复扫码后续跑误开新 profile 的问题：续跑状态只保存 Skill 的业务 `sessionKey`，不再把已派生的完整浏览器 session key 回写到 `task.sessionKey` 后再次派生，确保“扫码完成了继续”命中上一轮真实 CDP/profile。`manualAuthContinuation` 续跑也不再受 Bot 能力级“启动前 Owner 审批”策略影响，避免扫码后又弹一次启动审批；敏感提交前的 Owner 二次确认仍会照常触发。
- Browser Agent 收敛扫码等待阶段的客户侧输出：二维码/登录截图已发送时，不再额外发送“操作过程视频”、浏览器会话 key、保活说明和长摘要，只提示用户完成扫码后点击“扫码/登录完成后继续”；真正进入系统并执行查询/操作后才发送过程视频和业务结果。
- Browser Agent session key 安全边界进一步加固：显式 `sessionKey` 也会被限定在 Bot、Skill、`chat_id`、`sender_id` 和浏览器模式命名空间内，避免同群不同发送者复用同名 Skill 会话时共享登录态；存储管理清理会话前会先关闭对应保活浏览器进程，再删除 workspace。
- Browser Agent 修复二维码登录等待被误判为敏感动作审批的问题：当结果仍是企业微信/二维码/登录认证等待页时，不再生成 Owner 最终提交确认，也不会把续跑任务带到 `about:blank`；Owner 通过后的后台任务会先开启保活，扫码截图和续跑卡片直接绑定同一受控浏览器会话。runner 重连已有 CDP 时也会沿用 `.browser-agent-sessions/<session-key>/profile` 作为实际 profile 诊断路径，避免把 browser-use 临时目录误写回 session metadata。
- Browser Agent 扫码/人工认证续跑识别兼容飞书群聊 at 前缀：用户在群里回复 `@机器人 好了`、`@机器人 扫码完成` 等确认语时，Runtime 会在进入普通 Agent 前直接命中上一轮 continuation，复用原始用户需求和浏览器会话继续执行，避免误回复“任务已提交 Runtime”但实际没有后续截图或视频。
- Browser Agent 新增通用“敏感动作暂停点”状态机：browser-use 结果中出现 `approval` 字段、审批截图，或“等待 Owner 确认 / 暂停审批 / 确认后点击提交”等自然语言暂停信号时，Runtime 会先把操作过程视频回复原会话，再自动向 Owner 私聊发送交互卡片。
- Owner 通过敏感动作卡片后，Runtime 会构造 `approvalContinuation` 续跑任务，复用当前浏览器 session 和当前标签页状态，并把控制权交回 browser-use Agent 继续完成用户原始目标。Runtime 不再做手机号、字段、下拉项等业务表单级校验或点击；模型优先使用当前已准备页面，如果页面状态变化、表单丢失或按钮不可用，可以在同一已登录会话内恢复路径、重新搜索、重新填写并完成目标。权限控制只负责敏感动作前暂停和 Owner 确认，不把实现流程做成僵硬的字段校验器；同一已批准动作不会重复要求 Owner 确认，新的超范围敏感动作才再次暂停。
- Browser Agent 会话身份改为业务工作台 key：已授权 Skill 的 `browser-workflow.json` 声明稳定 `sessionKey`（如 `yld365-oms`、`yld365-mobiao`），Runtime 接到 `BROWSER_AGENT_TASK` 后会按命中的 workflow 归一化 `skillId` 和 `sessionKey`。域名、登录页、SSO 跳转页和当前 URL 只作为入口与恢复线索，不再作为 OMS/魔表等业务会话身份。
- Browser Agent 保活生命周期改为“Owner 明确终止才关闭”：授权周期到期前仍会向 Owner 请求续期；Owner 通过则继续保活一个周期，Owner 拒绝才关闭会话。Owner 暂不处理或授权窗口自然过期时，只会让免审批窗口失效，浏览器工作台和登录 profile 会保留，后续任务重新审批后复用。
- 浏览器自动化扩展设计进一步收口：敏感动作暂停、Owner 二次确认、视频回传、路径脱敏、扫码续跑、可见浏览器审批和会话保活都作为 Runtime 通用机制；具体客户系统仍通过 Skill 的 `SKILL.md`、`browser-workflow.json`、`knowledge/` 和 `references/` 声明入口、菜单、字段、搜索策略、敏感动作和终止条件，不把 OMS 等业务流程继续堆进 Runtime。
- browser-use runner 提示词补充敏感动作输出规范：普通任务遇到提交/保存/确认/会员等级变更等动作时必须停在最终按钮前并写明“等待Owner确认后，将执行...”；Owner 通过后的续跑任务禁止再次要求审批，只允许核对后一击提交。
- 应用内 Browser Agent 结果类型保留 runner `diagnostics.currentUrl/currentTitle/history*`，便于暂停审批和续跑任务从真实当前页面恢复，而不是只依赖模型摘要。

## v2.2.13 - 2026-07-17

- 新增内置 `yld365-oms-assistant` Skill，用于赢丽多新零售商城 OMS（`a.yld365.cn`）扫码登录、会话复用、左侧菜单定位、查询/截图/受控操作和操作过程视频返回。该 Skill 默认使用 `isolated`，只有用户明确要求可见浏览器时才允许请求 `managed-browser` / `user-chrome`，且仍需 Owner 审批。
- Browser Agent 扫码登录续跑补齐内部 `manualAuthContinuation` 标记：用户扫码后回复“好了/已登录/认证成功”时，Runtime 会继续原任务，不再把已经进入 `/welcome`、首页、工作台或控制台的页面误判成新的二维码等待任务。
- Browser Agent Skill 扩展点配置化：系统设置新增 `runtime.browserWorkflowGovernance`，可配置默认 `runtimeOnly`、默认禁用工具、默认审批模式、通用后台触发词、网页操作意图词、人工认证触发词和敏感动作触发词；已授权 Skill 的 `browser-workflow.json` 可声明自己的 `triggers/excludeTriggers` 并继承全局默认。命中 Runtime-only workflow 时默认 Playwright MCP 会被禁用，任务强制交给 Browser Agent Runtime，避免未来客户后台 Skill 继续写代码特例。
- Skill 规则校验新增默认“浏览器自动化 Skill 结构规范”规则，要求浏览器类 Skill 使用 `browser-workflow.json` 描述触发边界、默认模式、稳定 session key、认证续跑、敏感动作审批、终止条件和客户侧结果脱敏，并按 `runtime.browserWorkflowGovernance` 声明 runtime-only、禁用工具和审批模式。内置 OMS Skill 已迁移到 `SKILL.md` + `browser-workflow.json` + `knowledge/` + `references/` 结构，便于后续客户系统 Skill 扩展。
- 应用内使用手册补充 Browser Agent、赢丽多 OMS 和浏览器 Skill 扩展治理说明，明确 Bot 授权、Owner open_id、默认无头、显式可见 Chrome、扫码截图回传、继续口令、敏感动作确认、操作过程视频返回，以及新增客户后台 Skill 时如何配置全局治理和 Skill workflow 契约。
- 重点修复客户 OMS 浏览器 Agent 链路：Browser Agent 的 `.browser-agent-sessions/` 从单条飞书消息资源目录迁移到稳定的连续会话 workspace，同一飞书会话/同一发送者继续操作 OMS 时会复用同一 profile，避免每轮新消息都换目录导致反复扫码登录。
- Owner 免审批 scope 改为使用 Browser Agent 真实 session key。对于 OMS / ERP / CRM / 客户后台等任务，同一 Bot、同一会话、同一业务工作台 key 会命中同一授权周期，减少连续动作反复请求授权。
- 严格禁止用户未指定时打开可见浏览器：用户原话没有明确要求“拉起浏览器 / 打开可见浏览器 / 用内置或托管浏览器 / 打开我的 Chrome / 用用户或本机浏览器”时，即使 Skill 或模型输出了 `managed-browser` / `user-chrome`，Runtime 也会强制降级为 `isolated`，不会向 Owner 请求打开窗口。
- Browser Agent 三条执行路径统一发送操作过程 MP4：普通执行、Owner 通过后续跑、Owner 拒绝可见浏览器后的无头降级续跑都会先尝试回复视频，再发送文字结果。
- Browser Agent 文本结果不再暴露本机产物目录、截图绝对路径或视频文件路径；视频发送成功时只提示“操作过程视频已发送”，发送失败时只给出文字结果和运行时检查提示。
- 存储管理补齐批量清理体验：会话、文件缓存、自定义应用运行产物均支持“全选当前列表”和“清理所选”。

## v2.2.12 - 2026-07-17

- 新增 Browser Agent `managed-browser` 模式：在不复用用户日常 Chrome 数据的前提下，使用安装包内 Playwright Chromium / Chrome for Testing 拉起可见托管浏览器窗口，解决部分站点在 headless shell 下空白、HTTP 400 或被防护拦截，但又不希望依赖客户预装 Chrome 的场景。
- `browser-tools` 和 Agent 提示词补充三种浏览器模式选择：普通网页默认 `isolated`；headless 被拦截或政务/后台站点需要真实可见浏览器时用 `managed-browser`；只有用户明确要求“打开我的 Chrome / 用已有浏览器状态”时才用 `user-chrome`。
- 内置 `nmpa-cosmetics-search` Skill 默认改用 `managed-browser`。特殊注册、牙膏、生产企业等从国家药监局化妆品总入口 `https://www.nmpa.gov.cn/datasearch/home-index.html#category=hzp` 开始；高级搜索页 `search-result.html` 可尝试但若跳回药品类目必须回到化妆品总入口。国产普通化妆品备案保留 `https://hzpba.nmpa.gov.cn/gccx/` 入口，但进入前必须先拿到产品名称、备案编号、备案人企业名称三项中的至少一项；搜索后向下滚动查看结果并打开详情，最多尝试 3 组条件、同一动作连续最多 2 次，避免无限重试。
- `nmpa-cosmetics-search` 官方查询前会先在 Skill `knowledge/` 或已挂载知识库中搜索用户提问，尽量找到完整产品名称、备案编号和备案人企业名称；魔介相关产品会优先读取内置记录的飞书资料入口或授权飞书消息/知识库内容，先提取最相关全名再查官方库，禁止直接用“魔介玻色因”等简称或成分词查询。命中结果必须打开详情并综合详情字段、备案主体、生产企业、附件和标签样稿，其中产品标签样稿优先级最高；遇验证码时允许用多模态大模型识别，连续失败则截图停止。
- 收窄 `nmpa-cosmetics-search` 触发边界：仅用于国家药监局/NMPA/化妆品备案/注册/标签样稿查询，不再承接 OMS、ERP、客户后台、订单后台或普通网页操作；这类需求应交给通用 `browser-tools` 浏览器 Agent 能力。
- 打包准备脚本现在同时校验 Playwright headless shell 和完整 Chrome for Testing 主程序；2.2.12 起缺少包内托管浏览器会直接阻断 `pack:prepare`，避免发出无法执行 `managed-browser` 的安装包。
- Browser Agent 会把过程截图自动合成为一个简短 MP4 幻灯片并尝试作为飞书视频回复发送；普通文本回复不再暴露本机产物目录、截图绝对路径等调试信息，调试路径仅保留在本地日志和存储中。
- 修复 Browser Agent isolated 模式“单次任务可完成，但下一轮继续又要求登录”的状态保持问题：Runtime 现在会给 Agent 产出的 `BROWSER_AGENT_TASK` 自动补入当前飞书 `chat_id`、发送者和消息 ID，避免默认 session key 依赖模型记忆；runner 同时阻止 browser-use 把 QuarkfanTools 托管的 `.browser-agent-sessions/<session-key>/profile/` 误判为 Chrome profile 后复制到临时目录，确保登录态、cookie 和本地存储写回同一个持久 profile。后续排查时，isolated 持久会话的 `actualUserDataDir` 应指向 `.browser-agent-sessions/.../profile`，而不是 `browser-use-user-data-dir-*` 临时目录。
- 修复运行台可能在 Browser Agent 或普通消息已结束后仍显示 1 个运行中任务的问题：飞书回复接口 `replyToMessage` 现在统一走带 30 秒超时的 `runLarkCapture` 封装，避免最终回复或 Owner 续跑反馈的 lark-cli 子进程挂住时无限占用任务槽。
- 优化内置 `nmpa-cosmetics-search` Skill：Browser Agent 任务要求先关闭 introJs/浮窗/遮罩，在国家药监局化妆品总入口内选择类别、填写搜索框并点击放大镜，必须实际执行搜索并打开详情或说明失败发生在哪一步，避免只访问首页后就结束。

## v2.2.11 - 2026-07-17

- 修复客户现场 Browser Agent / Owner 审批仍提示无法发给 Owner 的问题：飞书排障详情确认 `ownerOpenId` 已正确读取为 `ou_...`，真正失败字段是消息接口 `uuid`，也就是 `lark-cli --idempotency-key`；旧值 `owner-${bot.id}-${request.id}` 在 UUID 形态 Bot ID 下会超过飞书 50 字符限制。Owner 审批现在继续使用交互卡片，但幂等键改为稳定短 hash，卡片动态内容也改为更保守的 `plain_text` 元素。若卡片仍被租户或接口拒绝，Runtime 会记录警告并用普通私聊文本保留审批链路。Owner 通过 Browser Agent 请求后，同一 Bot、同一会话、同一业务工作台 key 的同类操作默认 30 分钟内免再次审批，避免连续网页动作反复打断。
- 修复 Browser Agent 出现 `browser-use task finished without a final result` 时缺少可排查产物的问题：runner 现在会在存在 `startUrl` 时先直接导航并保存起始截图，再交给 browser-use Agent；即使 Agent 没有返回最终文本，也会返回当前 URL、页面标题、最近错误、截图和 runner stdout/stderr 日志，便于扫码登录和客户现场排障。
- 默认 Playwright MCP 和 Browser Agent `isolated` 模式改为优先使用安装包内 Playwright headless shell，确保“不拉起用户 Chrome 窗口”的网页访问、截图和扫码页展示能力可自包含运行；`user-chrome` 仅用于明确需要用户日常浏览器状态的场景。MCP 诊断同时兼容 Content-Length framing 和 newline JSON-RPC，避免 Playwright MCP 实际可用但诊断误报。
- Browser Agent 保活会话现在与 Owner 授权周期绑定：扫码登录、OAuth、SSO 等需要保活的任务会纳入 Owner 审批窗口，到期前自动向 Owner 请求续期；通过后继续保活一个周期，拒绝则关闭该浏览器会话并写回 session 元数据。
- Browser Agent 默认语言改为中文：用户未指定其他语言时，任务协议、runner 提示和浏览器启动参数都会优先使用 `zh-CN`，目标站点支持多语言时要求保持或切换为简体中文，最终结果也默认中文。
- 修正 Browser Agent `user-chrome` 链路：用户明确要求拉起 Chrome、打开用户浏览器或使用已有浏览器状态时，Agent 提示会强制选择 `browserMode:"user-chrome"`；runner 会使用系统 Google Chrome，并复制用户 Chrome profile 到临时目录后拉起可见 Chrome，结果中记录浏览器模式、Chrome profile、实际 user data dir 和可执行路径，避免误走 isolated/headless 或临时空白 Chrome 环境。
- 系统设置新增“浏览器 Agent 授权周期（分钟）”，默认 30 分钟；该配置同时控制 Owner 通过后的同类任务免审批窗口和 Browser Agent 保活续期周期，范围 1-1440 分钟。
- 修复 macOS 锁屏或睡眠恢复后飞书事件订阅容易断开的问题：Bot 运行期间应用会启用 `prevent-app-suspension`，降低 App Nap 对长连接的影响；系统 resume / unlock-screen 后会主动重建所有运行中 Bot 的事件订阅，而不是只等待子进程自行退出后重连。

## v2.2.9 - 2026-07-17

- 修复 Browser Agent 扫码登录和多轮网页任务每轮重新开始的问题：`isolated` 模式会按 Bot / Skill / chat_id / sender_id 复用 `.browser-agent-sessions/<session-key>/profile/` 下的受控 browser-use profile，二维码、OAuth、SSO、企业微信登录等人工授权场景会返回截图后保活受控浏览器会话，下一轮优先重连并继续使用登录态；若 CDP 不可连但旧浏览器仍占用 profile，会先温和关闭旧进程再用同一 profile 重开。
- 修复 Browser Agent / 能力审批向 Owner 发送飞书交互卡片时可能被飞书返回 `field validation failed` 的问题：Owner 卡片改用飞书兼容的 `div + lark_md` 元素结构，并在发送前校验 Owner 飞书 `open_id` 必须是 `ou_...`，避免姓名、邮箱、user_id 或 chat_id 配置错误时才暴露底层 API 报错。
- 新增内置 `nmpa-cosmetics-search` Skill：通过国家药监局化妆品数据查询入口检索备案/注册信息，重点读取产品标签样稿中的成分、功效宣称、使用方法、注意事项和合规标识，并整理成产品介绍；官方页面无法自动读取时会降级为人工查询步骤。

## v2.2.8 - 2026-07-15

- 新增 Browser Agent Runtime 抽象：内置 `browser-tools` Skill 可通过受控 `BROWSER_AGENT_TASK` 协议请求 browser-use 浏览器自动化，Runtime 统一处理 Bot 授权、Owner 审批、用户 Chrome 风险提醒、截图/步骤产物和 browser-use runtime 可用性诊断。
- 能力页新增内置“浏览器 Agent 自动化”运行时能力，默认不授权给任何 Bot；授权后才允许 Agent 发起浏览器任务，默认要求 Owner 审批，使用用户 Chrome 或涉及提交、付款、删除、发布、发送消息、权限/密钥变更等敏感动作时会先暂停确认。
- MODEL PROVIDER 新增“接口兼容模式”，支持标记 Anthropic-compatible 或 OpenAI-compatible；browser-use 任务优先选择 OpenAI-compatible Provider，并可回退到 Anthropic-compatible Provider，Claude Agent 主链路继续使用 Anthropic-compatible Provider。
- 新增 `scripts/install-arm64-browser-use-runtime.sh` 构建脚本，使用 standalone Python 3.12 arm64 安装 browser-use 0.13.4、mcp 1.26.0 和依赖；`pack:prepare` 会强校验 runtime，避免缺 Python/依赖时打出不可用安装包。

## v2.2.7 - 2026-07-15

- 明确本仓库是 QuarkfanTools 2.x 单机版业务延续线；父项目多中心拆分属于 3.0/5.0 平台化蓝图，不作为普通 2.x 开发的强依赖。
- 使用手册最下端新增高风险“完整配置导出 / 导入”入口：用户逐条确认后可导出未脱敏完整配置，覆盖模型 Provider、Bot、投递路由、Skill/能力授权、命令、定时任务、MCP、Skill 市场和所有配置内 Key/Secret/Token；导入会先备份当前本地配置，再覆盖并重新初始化 Runtime，便于支持侧复现客户配置问题。
- 定时任务中心新增“正在执行中”展示区，实时显示运行中的任务名称、所属 Bot、触发方式和启动时间；“立即执行”点击后会切换为“执行中”并禁用，任务结束后自动恢复。
- 为关键异步 UI 操作补齐 loading / disabled 态，包括能力导入、Skill 市场同步、存储清理、MCP 诊断刷新、配置保存、Bot 保存、定时任务保存/执行、Manifest 保存、模板复制、能力升级/卸载等入口，减少点击后无反馈的误判。
- 修复多飞书 Bot 同时运行时，被艾特机器人可能对同一问题回复多次的问题：Runtime 在入队前增加同 chat、发送人、文本和时间桶的交叉投递指纹去重，拦截不同 event_id/message_id 但实际属于同一群消息的多订阅投递。
- 提高更新记录弹窗文字与背景对比度，浅色主题下更新条目正文、版本号和日期会使用明确的深色文本，不再沿用暗色弹窗的浅灰色。
- 新增内置 `video-tools` Skill：支持 MP4/MOV/WebM 转换、指定时间或周期截帧、视频转 GIF、ffprobe 元信息分析，以及关键帧提取后的多模态视频内容摘要；Agent 会优先使用安装包内嵌 arm64 `ffmpeg/ffprobe`，不要求用户预装命令行工具。
- Skill 市场新增自然语言规则校验：用户可勾选生效规则，导入本地 Skill 后自动调用 Runtime 模型评审 session 检查，也可手动触发；本地导入 Skill 命中可修复问题时提供“一键修改”。默认内置“专业知识问答来源标注”规则，要求皮肤知识等专业问答 Skill 在 `SKILL.md` 中明确区分 `knowledge/` 内部知识来源和外部标准/通用来源。
- 运行台新增飞书“对话列表”诊断 Tab：Bot 显式授权 `飞书对话列表诊断` 后，可用 bot 身份调用 `lark-cli im +chat-list` 展示群聊/私聊、最近消息时间，并按 `chat_id` 关联本地会话时间线；群聊支持按发送者分组或合并时间线查看。

## v2.2.6 - 2026-07-04

- 新增 Bot 级“上下文免艾特回复 Beta”开关：默认仍要求飞书群聊 @ 机器人；开启后，未 @ 群消息会先由该 Bot 根据上下文和职责判断是否需要回复，不属于自身职责时静默。
- 新增远端授权门禁：应用启动时立即检查授权文本，运行中按随机间隔复检；`Auth=open` 继续运行并重置网络不可达累计，`Auth=close` 或格式/HTTP 异常会退出，网络不可达连续 90 天以上且累计 200 次以上才视为未授权。
- 飞书群聊类型归一化更保守，`group_chat` 等 group-like 事件不会绕过严格 @ 路由。
- 新增飞书历史消息补处理 Beta：Runtime 记录每个 Bot 已看到的 chat 游标，运行台可对正在运行的飞书 Bot 一键从游标后拉取历史消息并按 Bot 配置上限排队处理；存储管理可查看并清理补处理 Beta 游标。
- Skill 导入遇到同名或同目录冲突时新增三种处理方式：以新的为准覆盖受管目录、以旧的为准保留现有版本，或打开新旧 `SKILL.md` 让用户手动编辑后再决定。
- 更新 Agent 运行内核与飞书 CLI：`@anthropic-ai/claude-agent-sdk` 从 `0.3.177` 升级到 `0.3.199`，`@larksuite/cli` 从 `1.0.53` 升级到 `1.0.64`；下次打包会携带对应新版 arm64 runtime。
- 新增内置默认 Playwright MCP：Agent 默认可用 `browser_*` 工具打开网页、点击、填写表单、读取页面结构、查看网络请求和截图验证；默认使用隔离的 headless Chrome，会话产物写入当前 workspace 的 `.playwright/`。
- 配置页拆分 MODEL PROVIDER 和系统设置：MODEL PROVIDER 支持维护多个 Claude Messages API 兼容服务，系统设置可选择轮流或随机使用完整 Provider，并可勾选失败后自动切换到下一个候选；旧单 Provider 配置会自动迁移为第一个 Provider。
- 执行日志页新增“导出排障包”：用户可一键保存 ZIP 文件并发给支持排查，包内包含 README、脱敏配置/快照、内存与落盘日志、存储统计、定时任务历史、MCP/平台诊断和能力审计摘要。
- 修复定时任务错过计划时间后不会追赶执行的问题：应用启动或配置刷新时会保留已到期的 `nextRunAt` 并尽快触发一次；定时任务投递字段兼容填写已启用投递路由 ID/名称，同时 UI 改为多行 Prompt、补齐弹窗内边距和 `chat_id` 说明，并在每个任务行新增“状态/日志”入口展示上次执行、下次执行、失败计数、重试/暂停原因和最近运行详情；“立即执行已保存任务”也进入任务编辑弹窗和状态/日志弹窗，减少操作层级。
- 修复复杂弹窗和定时任务配置的文字贴边、标题与表单错位问题：弹窗标题支持长文本换行，表单标签和 section 标题统一对齐，任务列表操作按钮在窄宽度下会自动换行，避免浅色主题下看起来像文字被截断。
- 修复新版飞书 CLI 对 Bot info 返回 `ok: true` 但 `data` 为空时启动失败的问题：应用会绕过 CLI 的空响应，直接调用飞书原始 OpenAPI 补取 Bot `open_id`；原始接口也不可用时才降级按 App ID 和 Bot 名称继续严格 @ 路由并写入警告。
- 完成新版飞书 CLI 调用面兼容审计并同步调用参数：`drive +export` 改用 `--token`、`--file-name` 和 `--output-dir`，主动发送文本改用 `--text/--markdown`，表情删除改用 typed `--message-id/--reaction-id`，减少 1.0.64+ shortcut 参数变化导致的现场失败。
- 受控飞书文件缓存治理更严格：Agent 通过 `./qft-cli lark drive +download/+export` 绕过 helper 的尝试也会被拦截，并在提示词中明确旧 Skill/knowledge 指令不能覆盖平台治理。

## v2.2.5 - 2026-06-28

- 统一长内容弹窗滚动策略：发布说明、使用手册、帮助说明、预览、会话详情、运行详情、定时任务编辑、Bot 编辑和自定义应用详情等弹窗会固定头部并让内容区滚动，避免配置较多时底部内容被截断。
- 修复 Bot 编辑弹窗中“新增定时任务”点击后看似无反应的问题：新增任务现在先作为前端草稿打开编辑弹窗，填写任务名、Prompt 和投递 `chat_id` 后才保存到配置，取消或关闭会丢弃草稿。
- 运行台、配置、Skill 市场、能力治理、存储管理和定时任务中心改为页内标签组织；新增或编辑配置继续通过弹窗或局部编辑器完成，减少长页面上下翻找。
- 修复 Skill 市场页内标签筛选不生效的问题：标签切换现在会直接按来源或未授权状态重绘列表，并保留搜索框的即时过滤。
- 修复同一次飞书 @ 消息可能重复回答的问题：消息处理去重同时记录事件 ID 和消息 ID，兼容飞书重投或多订阅场景中同一 `message_id` 携带不同 `event_id` 的情况。
- 修复飞书群聊未 @ 机器人却触发回答的问题：群聊消息现在必须带有可匹配的 `mentions` 元数据才会入队，事件头 `sourceAppId` 不再作为无 @ 群聊的兜底命中依据；私聊不受影响。
- DMG 打包脚本固定使用 HFS+ 文件系统生成 UDZO 镜像，减少跨机器安装时因为 APFS 镜像兼容性或本地重打包差异导致的“未能装载镜像 / 装载文件系统失败”。

## v2.2.4 - 2026-06-28

- 微信未读读取模板改为连续流程：先截取微信列表并让多模态模型识别红点/红色数字徽标，再点击第一个可见未读会话，重新读取打开后的当前会话可见消息。
- 自定义应用运行器支持多模态识别后的受控二段回调，模型 API Key 仍只在主进程配置中使用，不传入自定义应用脚本。
- 微信未读读取模板支持按视觉模型返回的可见未读候选队列连续读取最多 5 个会话；每个打开后的会话会交给多模态模型抽取可见消息，多条消息以当前窗口可见范围为准。
- 存储管理新增自定义应用运行产物统计和清理入口，可清理微信截图等 `apps/<app-id>/` 会话产物；配置页可设置自定义应用产物保留天数和是否自动清理过期产物。
- 自定义应用返回内容新增可配置后处理：默认原样返回，也可让主进程用当前模型配置做一次无工具总结后再回复用户。
- 自定义应用输出协议新增受控投递请求：应用可通过 `deliveries[].routeId` 把处理结果投递到当前 Bot 已启用的投递路由，例如同步到飞书群；脚本拿不到 `chat_id`、凭据或任意发送接口。
- 修复 Bot 编辑弹窗中“新增投递路由”点击后看似无反应的问题：空 `chat_id` 的新路由现在会保留为可编辑草稿，运行时遇到未填写 `chat_id` 的路由只会跳过并写入日志。
- Bot 编辑弹窗的结果投递路由现在直接展示并允许编辑“路由 ID”，用于自定义应用 `deliveries[].routeId`；新增路由默认使用可读的 `delivery-route-N`。
- Bot 编辑弹窗改为左侧分组导航：基础、平台、投递、Skills、能力、命令和定时任务分开配置，切换分组不会丢失未保存输入。
- Bot 编辑弹窗的分组内容区改为独立滚动，长列表分组不会撑出弹窗可视区域。
- 自定义应用回复后处理移到“能力 > 自定义应用”的应用详情弹窗中；每个应用可分别配置是否总结、输入上限和提示词，避免一个应用的总结策略影响其他应用。
- 微信未读读取模板调整点击策略：优先使用 CGEvent 发送全局点击，并在视觉坐标落入窗口范围时优先尝试原始坐标，避免 Retina 截图像素被二次缩放后把第二个会话点成第一个；点击后会重新截图验证目标行和窗口差异，无变化时尝试备用坐标或报告未点中。
- 保持安全边界：点击未读会话可能让微信将该会话标记为已读；模板仍不读取微信数据库、不调用协议、不 Hook 进程、不自动搜索、不自动粘贴、不自动发送。

## v2.2.3 - 2026-06-28

- 为微信未读读取模板新增内置兜底命令 `/wechat-read`。只要 Bot 已授权 `微信未读草稿助手模板`，即使没有手工配置命令映射，也会路由到该自定义应用；未授权时会提示授权能力，而不是误导用户安装 Skill。
- 修复飞书群聊中 `@机器人 /wechat-read` 带有提及前缀时没有进入命令路由、误交给 Agent 并回复“没有安装 Skill”的问题。

## v2.2.2 - 2026-06-28

- 调整微信桌面辅助 PoC 的主链路：内置模板先截取微信当前窗口，通过本地初筛和已配置多模态模型识别可见未读，再可选把回复草稿写入系统剪贴板。
- 保持安全边界：不读取微信数据库、不调用协议、不 Hook 进程、不自动搜索联系人、不自动粘贴、不自动发送。
- 补充未读读取动作计划、受控多模态识别入口和模板 dry-run 测试，便于安装包测试时区分“未授权辅助功能”“本地初筛为空”和“模型未配置”。

## v2.2.1 - 2026-06-28

- 新增微信桌面辅助 Agent PoC：通过自定义应用模板声明 macOS 桌面自动化权限，可尝试激活微信并把回复草稿写入系统剪贴板；当前明确不读取微信数据库、不调用协议、不 Hook 进程，也不自动粘贴或发送。
- 自定义应用 manifest 支持 `permissions.desktopAutomation` 元数据，能力治理会把屏幕录制、辅助功能、剪贴板和键盘输入标记为高风险；`autoSend=true` 在当前 PoC 中会阻断导入或升级。
- 飞书 CLI 解析顺序改为“Bot 显式配置路径 > 本机已安装 `lark-cli` > 安装包内嵌 runtime”。用户需要升级飞书 CLI 时，可在本机安装或更新官方 `lark-cli`，应用会优先使用本机版本；没有本机版本时继续使用内嵌版本，保证新机器拿来可用。
- 新增面向产品经理接手的 `docs/PRD.md`，集中整理产品定位、版本演进历史、功能全景、权限边界、验收标准、限制和后续路线，并在 README 与 AI 接续入口中加入链接。
- 新增 `docs/PRODUCT_HANDOFF.md`，沉淀产品交接入口、当前边界、1.8.3 客户 Skill 数据目录、企业微信封闭结论、下一阶段产品决策问题和新会话启动指令。
- 补充协作和发版隐性规范：版本号落地前必须保留在 `Unreleased`，形成正式版本号后必须同轮测试和打包，2.x 本地归档只保留最近两个版本，`release/arm64/` 也只保留最近两个版本相关分发文件。

## v2.2.0 - 2026-06-27

- 企业微信 Provider 因官方能力限制暂时封闭：配置页会禁用企业微信消息平台、CLI 缓存初始化、聊天列表获取、轮询配置和企业微信投递路由，并给出“功能暂时封闭”的友好说明。
- 运行时新增企业微信启动保护：已有旧配置为企业微信的 Bot 不会自动启动，也不能通过运行台启动；能力页 IM / CONNECTORS 诊断会提示先改用飞书。

## v2.1.7 - 2026-06-27

- 企业微信内置轮询桥支持配置多个轮询 Chat ID：可一行一个或逗号分隔，也可用 `2:wrxxxx`、`1:userid` 为单个会话指定群聊或单聊类型。
- Bot 编辑弹窗把“轮询 Chat ID”改为多行列表，应用会按列表逐个调用官方 `msg get_message`，并继续用消息 ID 去重。

## v2.1.6 - 2026-06-27

- 企业微信内置轮询桥补齐官方 `msg get_message` 必填参数治理：默认桥不再发送 `{}`，会要求配置轮询会话类型和 Chat ID，并自动填充最近时间窗口的 `begin_time` / `end_time`。
- 企业微信 Bot 编辑弹窗新增轮询会话类型、轮询 Chat ID、轮询间隔、回看窗口和高级 JSON 参数，并为初始化/刷新 CLI 缓存按钮增加弹窗内就地状态反馈，避免点击后只能去运行台看结果。

## v2.1.5 - 2026-06-27

- 企业微信 Bot 编辑弹窗新增“初始化/刷新企业微信 CLI 缓存”入口，应用会使用当前 Bot 配置中的企业微信 Bot ID / Secret 写入官方 CLI 隔离缓存并拉取 MCP 配置，不再走扫码创建新机器人流程。
- 企业微信默认轮询桥启动前会检测官方 `wecom-cli` 的 Bot 绑定和 MCP 配置缓存，未初始化时给出可操作的应用内缓存刷新提示，不再要求用户自行到终端运行命令。

## v2.1.4 - 2026-06-27

- 企业微信 CLI 初始化入口首版接入应用内操作，但该版本使用官方扫码初始化路径，扫码后可能创建新的企业微信机器人；请使用 v2.2.0 或更新版本，企业微信入口会被暂时封闭。

## v2.1.3 - 2026-06-27

- 能力页改为多层级导航：默认展示治理总览和使用路径，MCP、套件、自定义应用、诊断与审计拆成独立子页面，减少所有能力堆叠在同一长页面里的理解成本。
- 企业微信 Bot 新增内置默认轮询桥：未填写自定义事件桥命令时会自动通过 `wecom-cli msg get_message` 定期拉取消息；已有回调或轮询服务的用户仍可填写输出 NDJSON 的自定义事件桥命令覆盖默认行为。
- 文档记录官方 `WecomTeam/wecom-cli` 本地参考源码缓存路径 `github/wecom-cli/`、当前 commit 和刷新方式，便于后续对照开源实现调整企业微信 Provider。

## v2.1.2 - 2026-06-25

- 能力页自定义应用和套件预览升级为“说明 + Manifest 编辑器”：本地导入资源可直接编辑并保存 `app.json` / `suite.json`，保存前会校验，失败自动回滚；内置模板可复制为本地副本后继续编辑。
- 应用内使用手册扩展自定义应用和套件教程，补充模板起步、常用 manifest 字段、Workflow steps 写法、保存校验和授权边界。

## v2.1.1 - 2026-06-23

- 统一浅色主题的视觉层级：面板、表单、弹窗、列表、日志和详情视图不再出现浅色外框包深色内容的割裂状态，深色主题继续保持全深色。
- 修复配置页“新增 MCP”点击后看似无反应的问题：新增的 MCP 草稿会保留在配置中并进入诊断；未填写启动命令的 stdio MCP 不会进入 Agent、命令或定时任务执行目标。
- 恢复 macOS 应用图标为历史应用图标资源，并把规范图标固定到 `assets/app-icon.icns`；打包准备脚本优先复制该资源，避免后续从界面 Logo 重新生成导致图标漂移。
- 自定义应用和套件新增内置模板资源：能力页会展示“内置模板”和“本地导入”来源，内置模板不可卸载；模板覆盖日报生成、自定义可执行应用、质量复盘和门店日报套件，便于用户照着改。
- Bot 编辑弹窗按消息平台动态展示飞书、企业微信和钉钉建设中配置区；企业微信事件桥只在企业微信 Provider 下保存，Bot 列表也会正确标记钉钉建设中。
- 修复 Bot 编辑弹窗内新增命令、投递路由、定时任务等操作后滚动位置重置的问题；切换到另一个 Bot 编辑时会主动回到顶部。

## v2.1.0 - 2026-06-23

- 后续发布链路收敛为 Apple Silicon / arm64：`npm run pack:mac` 默认只生成 arm64 安装包，运行时准备脚本也只准备 arm64 的 lark-cli、wecom-cli 和 Claude runtime；Intel x64 只保留为历史版本兼容样本。
- 旧 `qah` 应用数据迁移前新增本地备份：首次迁移会先复制旧目录到 `quarkfantools/backups/legacy-qah-<timestamp>/`，再迁移配置、workspace 和状态，并用 marker 避免重复迁移。
- 同步 `v1.6.17` 多飞书 Bot 监听修复：飞书 Provider 不再使用单共享事件入口，改为每个 Bot 使用独立 HOME/profile 维护自己的事件订阅，并继续在 Runtime 中按 mention 目标做跨 Bot 路由。此变更修复部分 Intel 客户环境下单共享入口只覆盖后启动 Bot 所属飞书应用的问题。
- 能力页新增扩展治理诊断，集中展示自定义应用入口和权限风险、套件缺失依赖、Workflow 步骤引用缺失，并给出授权前处理建议。
- 套件新增版本、发布者、可信来源和标签展示，并支持同 ID 升级、卸载、manifest 诊断和被 Bot、命令或定时任务引用时的卸载保护。
- 自定义应用新增本机生命周期收口：导入会记录安装状态，支持同 ID 升级、卸载、manifest 阻断诊断和被 Bot/套件引用时的卸载保护。
- 能力执行链新增 Owner 审批阻断：命令命中 `requireOwnerApproval` 时先私聊 Owner，定时任务命中时失败并记录原因。
- 能力页新增 Bot 治理控制台和能力使用审计报表，按 Bot 展示授权引用、policy、命令/定时绑定和最近能力调用结果；命令、定时任务和审批阻断会写入 `capability-audit.jsonl`。
- Bot 编辑弹窗新增能力运行策略配置，可为 MCP、自定义应用和套件分别控制 Agent、命令、定时任务和 Owner 审批边界。
- Workflow 声明式步骤新增输入模板、单步超时和重试次数，步骤日志与定时任务摘要会展示重试尝试次数。
- Workflow 声明式步骤新增步骤输出变量、条件跳过、循环和失败恢复，跳过步骤会进入步骤事件和运行记录摘要。
- 命令映射新增别名、MCP 目标和 `/help` 自动帮助列表，用户可查看当前 Bot 已启用命令、别名和说明；命令配置区会提示保留命令和命令名/别名冲突。
- 定时任务新增 5 段 cron 表达式计划类型，支持 `*`、列表、范围和步进；Bot 编辑弹窗中的定时任务配置改为计划、目标、投递分区展示，并按选择隐藏无关字段。
- Bot 编辑弹窗中的定时任务改为列表 + 编辑弹窗模式；列表直接提供“立即执行”“编辑”“删除”，详细计划、目标和投递参数进入弹窗配置。
- 定时任务新增失败重试治理：计划触发失败可按配置延迟重试，连续失败超过上限后暂停自动排期并展示暂停原因。
- 定时任务新增 MCP capability 目标、失败 chat 告警和独立“定时任务”中心，可集中查看任务状态、下次计划、立即执行和运行历史。
- 定时任务定义与运行态字段分离：配置只保存任务定义，Bot 状态目录只保存运行态；升级时兼容旧版完整任务状态文件，避免旧状态或回滚升级覆盖当前任务定义。
- MCP 协议诊断新增持久化探测日志：刷新诊断时会把握手结果、工具名摘要、退出码、signal 和 stderr 尾部写入 `state/mcp-diagnostics.jsonl`，能力页会展示最近一次探测结果。
- MCP 配置新增 HTTP / SSE 占位传输，可提前保存 URL 并在能力页提示“运行时未接入”；Agent、命令和定时任务仍只会注入或列出已授权的 `stdio` MCP。
- 能力页新增 IM / CONNECTORS 诊断，按 Bot 检查企业微信事件桥、飞书知识连接器、投递路由和钉钉占位状态。
- 应用内使用手册新增场景化教程，覆盖飞书问答、企业微信接入、命令、定时任务、套件/Workflow、MCP 和升级恢复；配置页补充 MCP 传输、命令、URL、环境变量等 `?` 说明。
- 预留能力新增友好建设中反馈：钉钉、HTTP/SSE MCP、webview/mcp-adapter/workflow 自定义应用入口不会被误列为可执行目标，旧配置命中时会给出明确不可执行原因。
- 存储管理的文件缓存索引支持单条删除、90 天自动失效、新鲜度状态和索引校验修复；共享同一内容 hash 的缓存会保留到最后一个索引引用被删除。
- 存储管理会话详情支持事件筛选和 JSON 导出；定时任务运行历史改为摘要列表加详情弹窗，避免长详情撑开页面。

## v2.0.3 - 2026-06-20

- 同步 `v1.6.16` 多飞书 Bot 修复：飞书事件监听改为同一应用进程内共享入口，收到事件后按 mention 目标路由到唯一目标 Bot，避免多个 `lark-cli event +subscribe` 长连接被飞书服务端分流。
- 飞书用户态 OAuth、lark-cli 降级密钥和加密凭据改为按 Bot 专属 `HOME` 隔离，Claude sandbox 不再放行真实用户全局 `~/Library/Application Support/lark-cli/`。
- 修复升级到 Bot 专属 HOME 后旧 lark-cli 凭据 marker 被继续信任，导致启动时报 `invalid_client / The auth method is not supported` 的问题。
- 运行台点击启动会立即写入本地日志；主进程记录启动请求和飞书身份确认阶段，lark-cli 配置校验、初始化和 keychain-downgrade 短命令增加 30 秒超时。
- 2.0 的企业微信 Provider 仍保持独立事件桥；本次共享入口只作用于飞书 Provider，不改变企业微信和后续钉钉的 Provider 边界。

## v2.0.2 - 2026-06-19

- 用户态 OAuth 完成日志改为摘要，避免运行台复制日志包含大段 scope 列表。
- OAuth 完成后新增飞书 Bot 可用范围提示：用户态 OAuth 只授权当前用户读取资料，不会把机器人开放给群内其他成员。
- 应用内手册和运维文档新增“群成员看到需要机器人主人允许”的排障说明，明确应检查飞书开放平台应用发布状态和可用范围。

## v2.0.1 - 2026-06-19

- 修正多飞书 Bot 群聊路由策略：现场事件确认 `mentions.id.open_id` 可能不同于 bot info 的 `open_id`，现在有 mention 时按 mention 名称、App ID、应用名和 open_id 等目标值匹配。
- 有 `mentions` 的群聊消息不再用事件头 `sourceAppId` 判定目标 Bot；`sourceAppId` 只在缺少 mention 元数据的旧事件中兜底，避免正确机器人被误忽略。
- 将同一修复同步到 1.6 维护线并发布 `v1.6.10`，避免 2.0 后续重复修复同类问题。

## v2.0.0 - 2026-06-19

- 将 `v1.6.9` 多飞书 Bot 群聊艾特修复带入 2.0：飞书 Bot 启动时确认真实 `open_id` 和应用名，群聊消息先按 mention 目标过滤，避免多个飞书 Bot 同时回复。
- 记录 `aid=552564` 调查结论：该值是飞书事件 WebSocket endpoint 的连接层参数，不是开放平台 `cli_...` App ID，不能用于 Bot 身份判断。
- 新增 Bot 级 `/xxx` 命令映射，可将命令路由到已授权 Skill、已授权套件、套件派生 Workflow 或已授权自定义应用，并支持 `{{args}}` Prompt 模板。
- 新增套件能力：支持导入包含 `suite.json` 的目录、在能力页预览、在 Bot 编辑弹窗中挂载授权，并可作为命令目标注入套件上下文执行。
- 新增 Bot 级定时任务：支持 `interval/daily/weekly` 计划、`agent/command/capability` 目标、本机调度与运行记录，并可把结果投递到指定 `chat_id`。
- 定时任务的 `capability` 目标现已支持已授权套件；Skill/Suite/App 的 capability 执行链已统一，并补齐 `allowScheduledUse` 治理校验。
- Runtime Binding 新增统一 capability executor，为后续 workflow、mcp-adapter 等可执行能力扩展预留稳定入口。
- Runtime Binding 进一步拆分为 executable capability binding resolver 与 capability executor，命令和定时任务不再直接分支 Skill/Suite/App 细节。
- 新增 suite 派生 Workflow 能力：已授权套件下的 Workflow 可直接作为命令和定时任务的 capability 目标执行。
- Workflow 支持声明式步骤编排：当前可按顺序执行 prompt step 和 capability step，并把上一步输出传给下一步。
- Workflow 步骤执行现在进入运行台日志；定时任务触发的 Workflow 会把步骤状态和短输出摘要写入运行记录。
- 存储管理新增定时任务最近运行历史，可查看 Bot、任务、状态、耗时和详情；Workflow 定时任务会显示步骤摘要。
- Bot 定时任务支持手动立即运行已保存且启用的任务，结果进入同一运行历史，且不会扰动原本已计算的下一次计划时间。
- 新增 MCP 能力：支持全局 `stdio` 配置、Bot 维度授权，并以严格 MCP 配置模式注入 Claude Agent SDK。
- 能力页新增 MCP 静态诊断，展示命令解析、cwd、环境变量和 Bot 授权问题，并以 OK/WARN/ERROR 标记配置状态。
- MCP 诊断刷新会短暂启动 `stdio` 服务执行协议握手和 `tools/list`，在能力页预览工具名，并在失败时展示协议错误、退出码和 stderr 尾部。
- 新增多 IM Provider 底座，Bot 可选择飞书或企业微信作为消息平台，并通过飞书知识连接器和投递路由支持“企业微信接收、飞书查资料、结果转发飞书”的两端场景；钉钉 Provider 已预留结构。
- 打包链路新增官方 `@wecom/cli` macOS universal runtime，arm64 与 x64 安装包都会携带 `wecom-cli`。
- 打包链路会从本地 `logo.png` 生成 macOS app icon，安装包不再使用 Electron 默认图标。
- Skill、自定义应用和套件卡片支持打开资源所在目录，便于复制、检查或备份资源文件。
- Bot 支持配置长任务自动提示秒数和文案，单次消息处理超时仍未完成时会先回复一次提示，最终结果仍正常回复。
- 存储管理会话详情新增结构化消息明细时间线，区分接收消息、Agent 可观察工作过程、长任务自动提示和最终回复，并继续展示 workspace 文件清单。
- 补充 2.0.0 原始范围完成度矩阵，明确能力治理、自定义应用、套件、Workflow、命令、定时任务、MCP、缓存和发布的已完成与未完成边界。

- 2.0.0 能力治理底座：新增 Bot `capabilityRefs` 配置、统一 Capability Registry/Resolver，并兼容旧版 `skillNames` 授权。
- 新增自定义应用能力：可导入包含 `app.json` 的本地应用目录，进入能力页预览，并在 Bot 编辑弹窗中显式授权。
- 存储管理拆分会话数据和文件缓存，可单独清理应用级内容哈希缓存。
- 下载前缓存命中开始落地：飞书消息附件下载会先按 Bot 和资源 key 查询文件缓存，命中时直接复用，避免同一 Bot 跨会话重复下载同一附件。
- 新增受控飞书文件缓存协议：Agent 可通过 `LARK_CACHED_FILE` 请求主进程下载云盘文件或导出云文档，优先复用应用级文件缓存，未命中再下载并回灌给同一会话继续分析。
- Runtime 会拦截 Agent 裸调 `lark-cli drive +download` 或 `drive +export` 的 Bash 操作，避免绕过受控文件缓存 helper。
- 存储管理中的定时任务运行历史支持按 Bot 和状态筛选；能力页 MCP 诊断支持手动刷新。
- 存储管理新增文件缓存索引只读视图，可按 Bot 和来源类型筛选消息附件、云盘下载和云文档导出缓存。
- 新增应用级主题切换，支持跟随系统、浅色和深色；左侧品牌区开始使用 `logo.png`。
- 左上角应用内使用手册新增“能力与自定义应用”、套件命令和主题说明。

## v1.6.6 - 2026-06-16

- 左上角 Logo 新增应用内使用手册入口，弹窗说明快速开始、模型配置、Bot、Skill 市场、运行台、飞书权限和存储管理。
- 左下角状态从全局 RUNNING/STOPPED 改为多 Bot 在线数量、监听数量和排队任务数。
- 存储管理会话详情新增最近对话记录展示，并修复会话行“查看”按钮换行问题。
- 运行台日志默认记录 Agent 可观察工作过程；飞书用户是否收到进度消息仍由 Bot 的工作过程开关控制。

## v1.6.5 - 2026-06-16

- Bot 配置新增用户态 OAuth 额外权限列表；发起授权时会与默认 `search:docs:read` 合并，便于按需申请 `drive:export:readonly`、`docs:document:export` 等飞书权限。
- 配置页的机器人区域改为列表展示；点击机器人后在弹窗中编辑和保存详细配置，并为配置项提供 `?` 说明弹窗。

## v1.6.4 - 2026-06-16

- 修复 Agent sandbox 拦截 `~/Library/Application Support/lark-cli/`，导致已完成用户态 OAuth 后仍无法读取全局加密凭据的问题。
- Agent 不再在飞书会话内引导用户执行 `lark-cli auth login` 或扫码授权；用户态 OAuth 统一通过应用配置页完成。

## v1.6.3 - 2026-06-16

- 修复 Agent sandbox 将当前 Bot 的 lark-cli 状态目录误拦截，导致飞书资料查询时无法创建 `locks/` 文件的问题。
- 保持多 Bot 隔离规则：仅拒绝其他 Bot 的状态与 workspace，允许当前 Bot 的飞书 CLI 状态目录读写。

## v1.6.2 - 2026-06-16

- 将单次 Agent 最大步数提升为可配置项，默认从 20 调整为 60，适配复杂 Skill 和飞书资料检索。
- Agent 达到最大步数时会向用户回复明确原因，不再只在运行台记录失败日志。

## v1.6.1 - 2026-06-16

- 修复本地导入多个同名 frontmatter Skill 时，后导入目录在技能市场不可见的问题；本地目录名会作为冲突时的显示名。
- 正在被任一 Bot 授权使用的本地 Skill 不允许删除，需先取消 Bot 授权。

## v1.6.0 - 2026-06-15

- 过滤飞书长连接中 reaction created/deleted 未注册处理器产生的无害 SDK 错误日志。
- 更新 moje-qa-assistant：本地知识不足时继续搜索飞书资料，并对 Office 文件优先预览、必要时下载后进行多模态分析。
- 新增飞书文件延后下载任务：先回复基本答案，用户确认后沿用原会话继续等待下载和分析。
- 新增应用控制的内容哈希文件缓存，并保持 Bot 隔离。
- Bot 可选择向用户展示限频的 Agent 工作进度，不输出模型私有推理。
- Skill 市场支持点击预览，导入同名 Skill 会明确报错；市场筛选和 Bot Skill 授权筛选体验优化。
- 存储管理支持点击查看会话详情和 workspace 文件清单。

## v1.5.1 - 2026-06-15

- 修复 macOS Agent sandbox 内 lark-cli 因无法访问 trustd 而不能读取或导出飞书文档的问题。
- 用户态授权新增飞书文档搜索权限，并明确云 PPT 使用用户态搜索和导出。

## v1.5.0 - 2026-06-15

- 新增本地技能市场管理页，展示 Skill 来源和描述，并支持删除用户导入的 Skill。
- Bot Skill 授权新增搜索，以及对当前筛选结果批量授权或取消。
- 添加处理中表情不再阻塞 Agent 启动，授权 Skill 链接改为并行同步。
- 新增资源处理、Agent、飞书回复和总耗时日志，便于定位回复慢的原因。
- 技能市场新增来源、未授权筛选和 Bot 授权概览。
- 修复跨会话并发上限未生效导致多人同时提问时资源争抢、部分消息长时间等待的问题，并展示排队任务。
- Bot 可配置 Owner；Agent 无法解决或需要人工授权时，会私聊 Owner 发送卡片并将 Owner 回复转回原提问人。
- lark-cli 在应用进程首次使用时校验实际配置，密钥链状态丢失后自动重新初始化，不再要求普通用户手工执行命令。

## v1.4.1 - 2026-06-14

- 应用侧栏新增可点击版本号，并提供面向用户的更新记录弹窗。
- 建立主版本、次版本和修订版本的更新规则，以及用户版更新记录维护要求。

## v1.4.0 - 2026-06-14

- 运行台改为每个注册机器人独立启动和停止监听。
- 点击机器人后查看其独立详细日志，并支持按日志等级筛选。
- 导入 Skill 只复制到本地 Skill 市场，默认不再授权给任何机器人。
- 单个机器人启动前同时校验机器人凭据与模型连接配置。
- 开发服务器未启动时自动回退到本地构建页面，避免 Electron 窗口黑屏。

## v1.3.2 - 2026-06-14

- 扩大 macOS 窗口可拖拽区域，增加顶部拖拽带，并保持按钮与表单正常交互。

## v1.3.1 - 2026-06-14

- 建立可独立接续工作的需求、架构、运维、安全、决策与状态文档。
- 修复残留或重复飞书事件订阅导致监听持续重连失败的问题。
- 应用限制为单实例，并避免旧事件流退出误删新重连流。

## v1.3.0 - 2026-06-14

- 新增基于 HTTPS Git 仓库的 Skill 市场，应用内置 Git 客户端，无需系统 Git。
- 新增按会话选择性清理存储数据。
- Office 文档改由应用内置 ZIP/XML 能力预处理，不依赖 Office、Python、Node 或 LibreOffice。
- 增加 Office 压缩包条目数和解压体积限制。

## v1.2.0 - 2026-06-13

- 内置 Word、PowerPoint 和 Excel Skills。
- PowerPoint 解析结合多模态模型与 macOS Quick Look 预览。
- 每个连续会话使用独立 workspace。
- 新增会话存储统计、过期清理和全部清理。

## v1.1.0 - 2026-06-13

- 新增连续会话和 24 小时上下文保持。
- 新增图片消息多模态处理。
- Agent 默认可调用当前机器人身份下的飞书 CLI。

## v1.0.0 - 2026-06-13

- 建立多飞书机器人配置、监听和隔离能力。
- 支持按机器人授权 Skills。
- 收到消息后添加处理中表情，并在任务结束后移除。
