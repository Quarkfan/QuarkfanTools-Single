# Browser Agent Skill 扩展结构

本文定义 2.x 单机版中“浏览器自动化类 Skill”的扩展边界。目标是让 OMS、药监局备案查询、客户后台、政务系统、业务系统操作手册等场景可以持续增加，同时不把业务流程代码堆进 Runtime。

## 1. 总原则

Browser Agent Runtime 是通用执行内核，不是业务系统适配层。

Runtime 只负责：

- `BROWSER_AGENT_TASK` 协议解析、归一化和兼容修复。
- Bot 是否授权“浏览器 Agent 自动化”的能力检查。
- Owner 审批、同类任务免审批窗口、敏感动作二次确认和保活续期。
- 浏览器模式治理：默认 `isolated`，只有用户明确要求才允许 `managed-browser` 或 `user-chrome`。
- 会话键、browser-use profile、CDP 重连、扫码登录续跑、keep-alive 生命周期。
- 截图、步骤、操作过程视频、客户侧回复脱敏和本地排障产物。
- runner 可用性、内嵌 Python/browser-use/mcp/ffmpeg runtime 校验。

Skill 负责：

- 业务系统入口、页面路径、菜单位置、字段含义和结果解释。
- 用户问题到业务任务的转写。
- 当前系统的登录方式、扫码等待提示、认证完成后的继续目标。
- 搜索策略、表单填写顺序、结果页查看方式和终止条件。
- 当前业务的敏感动作定义，例如会员等级变更、提交、删除、导出。
- 失败恢复策略，例如浮窗关闭、无结果、验证码、页面刷新、重复错误、最大尝试次数。
- 输出结构，例如结论、关键字段、证据截图、过程视频说明。

只要某段逻辑提到具体客户系统、具体网站、具体菜单、具体业务字段，就默认不进入 Runtime。

## 2. 推荐目录结构

每个浏览器自动化 Skill 应独立成目录：

```text
builtin-skills/<skill-id>/
  SKILL.md
  knowledge/
    menu-structure-reference.md
    business-terms.md
    examples.md
  references/
    workflow.md
    selectors.md
    troubleshooting.md
  browser-workflow.json
```

`SKILL.md` 写 Agent 可直接遵循的自然语言规则，必须短而硬；`knowledge/` 存放业务知识和参考资料；`references/` 存放流程细节、页面路径、可选控件描述、历史排障和终止条件。

如果是用户导入 Skill，也使用同样结构，放在 `workspace/skills/<skill-id>/`。Runtime 不因内置或用户导入而改变执行规则；差异只在发现优先级和能否一键删除。

`browser-workflow.json` 是轻量结构化契约文件，不直接驱动 Runtime 执行，但用于 Skill 规则校验、后续模板生成和人工审查。推荐字段：

```json
{
  "schemaVersion": 1,
  "id": "skill-id",
  "title": "业务浏览器流程",
  "triggers": ["用户会触发本 Skill 的关键词"],
  "excludeTriggers": ["不应触发本 Skill 的关键词"],
  "startUrl": "https://example.com/login",
  "postLoginUrl": "https://example.com/welcome",
  "defaultBrowserMode": "isolated",
  "allowedVisibleModes": ["managed-browser", "user-chrome"],
  "visibleModeRequiresExplicitUserWording": true,
  "runtimeOnly": true,
  "forbiddenTools": ["mcp__playwright__browser_*"],
  "confirmationMode": "runtime-owner-approval",
  "sessionKey": "system:example.com",
  "persistSession": true,
  "keepAliveForAuth": true,
  "locale": "zh-CN",
  "authentication": {
    "type": "qr-or-manual",
    "signals": ["二维码", "扫码", "登录"],
    "continuePhrases": ["好了", "扫码完成", "已登录"],
    "expiredPhrases": ["超时了", "二维码过期了"],
    "behavior": "看到认证页后截图等待；用户确认后复用会话继续原始目标。"
  },
  "knowledge": ["knowledge/menu-structure-reference.md"],
  "references": ["references/workflow.md"],
  "sensitiveActions": ["保存", "提交", "删除"],
  "stopConditions": ["连续 2 次页面无变化时停止"],
  "output": {
    "sendSummaryVideo": true,
    "hideLocalPaths": true
  }
}
```

当前规则校验会确定性检查浏览器自动化 Skill 是否具备 `browser-workflow.json`、默认 `isolated`、稳定 `sessionKey`、人工认证续跑、敏感动作 Owner 确认、终止条件和客户侧路径脱敏说明。`runtimeOnly`、`forbiddenTools` 和 `confirmationMode` 的期望值来自系统设置里的 `runtime.browserWorkflowGovernance`，默认分别为 `true`、`["mcp__playwright__browser_*"]` 和 `"runtime-owner-approval"`。

运行时也会读取已授权 Skill 的 `browser-workflow.json`。当用户消息命中某个 Runtime-only workflow 的 `triggers` 且未命中 `excludeTriggers` 时，本轮 Agent 会自动禁用默认 Playwright MCP，只允许模型输出 `BROWSER_AGENT_TASK` 交给 Browser Agent Runtime。新增同类客户后台 Skill 时，不应再修改 `electron/claude.ts` 或写站点硬编码；扩展点是系统设置里的 `runtime.browserWorkflowGovernance` 加 Skill 自己的 `browser-workflow.json`。

## 2.1 全局治理配置

系统设置会保存 `runtime.browserWorkflowGovernance`，完整配置导出/导入会带走该字段。默认结构如下：

```json
{
  "enabled": true,
  "defaultRuntimeOnly": true,
  "defaultForbiddenTools": ["mcp__playwright__browser_*"],
  "defaultConfirmationMode": "runtime-owner-approval",
  "genericBackofficeTriggers": ["后台", "管理系统", "ERP", "CRM", "OMS"],
  "browserIntentTriggers": ["打开", "访问", "查询", "操作", "点击", "填写", "截图"],
  "manualAuthTriggers": ["扫码", "二维码", "登录", "OAuth", "SSO"],
  "sensitiveActionTriggers": ["保存", "确认", "删除", "导出", "会员调整"]
}
```

字段含义：

- `enabled`：是否启用浏览器 workflow 治理。关闭后默认 Playwright MCP 不会因这些规则自动禁用。
- `defaultRuntimeOnly`：Skill workflow 未声明 `runtimeOnly` 时的默认值。
- `defaultForbiddenTools`：Runtime-only workflow 命中后默认禁止暴露给 Agent 的工具，当前关键值是 `mcp__playwright__browser_*`。
- `defaultConfirmationMode`：Skill workflow 未声明审批模式时的默认值，当前为 `runtime-owner-approval`。
- `genericBackofficeTriggers`：没有专属 Skill workflow 时，用于识别客户后台、OMS/ERP/CRM/WMS 等通用后台场景。
- `browserIntentTriggers`：与通用后台触发词组合，表示用户确实要打开、访问、查询、操作网页。
- `manualAuthTriggers`：扫码、OAuth、SSO 等人工认证场景，会推动任务交给 Browser Agent Runtime。
- `sensitiveActionTriggers`：提交、保存、权限、导出、会员等级等敏感动作词。

配置优先级：Skill 的 `browser-workflow.json` 负责具体业务系统触发边界；全局治理负责默认值和通用兜底。新增客户系统时优先新增或导入 Skill，不应只把客户名加入全局通用触发词。

## 3. Skill 必须声明的内容

浏览器自动化 Skill 至少应在 `SKILL.md` 中声明：

- 适用范围：哪些用户请求应该使用本 Skill，哪些相似请求不应该使用。
- 起始入口：默认 `startUrl`，以及登录后首页或工作台 URL。
- 会话键建议：同一客户/同一系统应复用稳定 `sessionKey`，例如 `oms:a.yld365.cn`。
- 浏览器模式：默认必须是 `isolated`；只有用户明确要求可见浏览器时才允许输出可见模式。
- 人工认证流程：看到二维码或 SSO 时截图、停止、等待用户回复“好了/扫码完成/已登录”。
- 续跑目标：认证完成后要继续完成原始用户需求，不能只停留在首页。
- 敏感动作：哪些动作必须在提交前暂停并请求 Owner 确认。
- 终止条件：最大步骤数、最大重试次数、连续无变化次数、验证码失败次数和不可编造结果。
- 输出要求：只返回结论、过程摘要、必要截图/视频说明；不要暴露本机文件路径和产物目录。

## 4. 标准任务协议

Skill 不应直接调用 browser-use、Chrome、Playwright 或本机命令。需要浏览器自主操作时，只输出一行：

```text
BROWSER_AGENT_TASK: {"goal":"任务目标","startUrl":"https://example.com","browserMode":"isolated","sessionKey":"稳定会话键","persistSession":true,"keepAlive":true,"riskPolicy":"confirm-sensitive-actions","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":60}
```

常用字段语义：

- `goal`：完整自然语言目标。必须包含认证后继续目标、敏感动作暂停要求和终止条件。
- `startUrl`：本轮起始页面。扫码续跑可使用登录后首页。
- `browserMode`：默认 `isolated`。`managed-browser` / `user-chrome` 只能由用户明确要求触发。
- `sessionKey`：同一客户、同一系统、同一会话范围内稳定复用。
- `persistSession`：登录态、cookie、本地存储需要跨轮复用时设为 `true`。
- `keepAlive`：扫码、OAuth、SSO、人工认证场景设为 `true`。
- `riskPolicy`：读操作可用 `read-only`；涉及提交、修改、删除、导出等必须用 `confirm-sensitive-actions`。
- `locale`：默认 `zh-CN`。
- `maxSteps`：必须有限制，避免页面异常时无限循环。

Runtime 可能给内部续跑任务补充 `manualAuthContinuation:true`。这是 Runtime 内部字段，用于区分“第一次等待扫码”和“扫码后继续执行”，普通 Skill 不需要手写。

Runtime 也可能在 Owner 通过敏感动作暂停点后补充 `approvalContinuation:true`。这是 Runtime 内部字段，用于区分“提交前等待 Owner”和“Owner 已通过后继续提交”。普通 Skill 不需要手写，也不应在普通任务中自行模拟该字段。

## 5. 人工认证标准流程

扫码、OAuth、SSO、企业微信登录等流程必须拆成两阶段。

第一阶段：打开登录页，确认二维码或认证页面可见，截图，返回等待用户扫码。此阶段不执行后续业务动作。

第二阶段：用户回复“好了/扫码完成/已登录/认证成功”后，Runtime 优先查找同会话的 Browser Agent continuation，构造续跑任务，复用上一轮 session 和原始用户需求。续跑任务必须先判断当前页面是否已进入登录后状态；如果已经在首页或系统页面，直接继续业务目标；如果仍在登录页，等待短时间再检查一次，失败后截图说明并停止。

Skill 不能把“等待扫码”当成最终任务目标。凡是原始用户需求包含登录后的业务动作，`goal` 必须明确写入“认证完成后继续完成原始需求”。

## 6. 敏感动作边界

以下动作默认是敏感动作：

- 提交、保存、确认、付款、购买、下单。
- 删除、禁用、归档、发布、上线。
- 发送消息、邀请成员、移除成员。
- 修改权限、密钥、角色、等级、额度、状态。
- 导出客户、用户、隐私、订单、财务或业务敏感数据。

Skill 可以补充当前业务系统的敏感动作名称，例如“会员调整”“变更级别为大区”。Browser Agent 到达提交前页面时，必须截图展示关键字段和即将点击的操作，暂停等待 Owner 确认。

Owner 拒绝敏感动作时，只表示不能提交该动作，不表示整个浏览器任务失败；Agent 应返回已完成的查询、定位和截图结论。

Runtime 对敏感动作采用通用两阶段状态机：

1. Browser Agent 先完成定位、搜索、填写和选择，并停在最终确认/提交/保存按钮前。
2. 任务结果必须包含“等待 Owner 确认后，将执行...”或结构化 `approval` 字段；Runtime 也会识别 `approval` 类型截图和“暂停审批 / 确认后点击提交”等自然语言信号。
3. Runtime 先把操作过程视频回复原会话，再向 Owner 私聊发送交互卡片。
4. Owner 通过后，Runtime 构造 `approvalContinuation` 续跑任务，复用同一 browser session 和暂停页面 URL。
5. 续跑任务必须先核对页面仍与上一轮截图/视频一致，关键账号、字段和目标值一致后，只点击一次确认/提交/保存。
6. 如果页面状态不一致、按钮不可用、疑似已提交或无法确认关键字段，续跑任务必须停止并截图说明，不得重复搜索、重复提交或猜测执行。

这套机制不能写死到 OMS。其他客户后台、政务系统或业务系统 Skill 只需要在 `SKILL.md` / `browser-workflow.json` 中声明自己的敏感动作名称、关键字段和终止条件，Runtime 负责统一发卡片和续跑。

## 7. 终止条件模板

每个浏览器自动化 Skill 都应写清终止条件。推荐模板：

```text
最多执行 60 步。搜索、刷新、切换条件或重试最多 3 次；连续 2 次出现同一错误、页面无变化、无结果或验证码识别失败时必须停止并截图说明。不要循环刷新，不要编造结果，不要打开无关标签页。
```

如果一个站点容易出现浮窗、新手引导或遮罩，Skill 应明确“先关闭/跳过/完成/我知道了；必要时按 Escape”。如果结果列表需要滚动，必须写明“搜索后向下滚动查看结果列表，再打开最匹配详情”。

## 8. Runtime 禁止承载的内容

以下内容不得加入 `electron/runtime.ts`、`electron/browser-agent.ts` 或 runner 的业务分支：

- 某个网站的菜单名称、按钮文案、字段 ID、页面路径细节。
- 某个客户系统的操作流程、搜索规则、会员等级、订单状态、备案字段解释。
- 某个 Skill 的 prompt 特例、关键词特例或产品名称特例。
- 某个站点的无结果处理、验证码处理、浮窗处理等专属策略。

允许进入 Runtime 的只有跨 Skill 通用机制，例如人工认证续跑、登录态保活、可见浏览器审批、敏感动作确认、截图视频产物、路径脱敏、任务槽释放和 profile 持久化。

## 9. 新增浏览器 Skill 清单

新增或修改浏览器自动化 Skill 时，至少检查：

1. 是否明确适用范围，避免误激活到无关任务。
2. 是否默认 `browserMode:"isolated"`。
3. 是否使用稳定 `sessionKey`。
4. 是否写清人工认证两阶段。
5. 是否写清认证后的继续目标。
6. 是否列出敏感动作和 Owner 确认要求。
7. 是否写清最大步骤、重试和停止条件。
8. 是否避免要求 Agent 打开或操作飞书。
9. 是否要求结果不暴露本机文件路径和产物目录。
10. 是否把业务知识放在 `knowledge/` 或 `references/`，而不是 Runtime。

## 10. 未来扩展方向

2.x 可以在不拆分平台中心的前提下继续演进三类轻量抽象：

- `browser-workflow` 模板：把入口、认证、搜索、详情、敏感提交、输出格式变成可复用的 Skill 写作模板。
- Skill 规则校验：新增默认规则，检查浏览器 Skill 是否声明人工认证、敏感动作、终止条件、默认 isolated 和路径脱敏。
- 结构化 workflow 元数据：未来可允许 Skill 附带 `workflow.json`，但 2.x 初期仍以自然语言规则驱动，避免过早引入重型平台化编排。

这些扩展仍属于 2.x 单机版内部治理，不要求提前依赖父项目 3.0/5.0 的 Message Gateway、Context Hub、Model Hub 或 Capability Registry。
