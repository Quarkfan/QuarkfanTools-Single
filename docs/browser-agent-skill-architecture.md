# Browser Workflow Kit 扩展结构

Browser Workflow Kit 是 2.x 单机版里用于承载“浏览器自动化类 Skill”的轻量扩展契约。它不是新的平台中心，也不是把业务流程写进 Runtime，而是一套固定目录、结构化 `browser-workflow.json`、自然语言 Skill 规则和可审计扩展点的组合。目标是让 OMS、魔表、药监局备案查询、客户后台、政务系统、业务系统操作手册等场景可以持续增加，同时不把具体业务流程代码堆进 Runtime。

## 1. 总原则

Browser Agent Runtime 是 Browser Workflow Kit 的通用执行内核，不是业务系统适配层。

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
  scripts/
    captcha-crop.mjs
    normalize-export.py
  browser-workflow.json
```

`SKILL.md` 写 Agent 可直接遵循的自然语言规则，必须短而硬；`knowledge/` 存放业务知识和参考资料；`references/` 存放流程细节、页面路径、可选控件描述、历史排障和终止条件；`scripts/` 是可选目录，只能放受控辅助脚本，例如裁剪验证码、规范化下载文件、解析导出表格等，不得承载点击、提交、越权读取或绕过审批的主流程。

如果是用户导入 Skill，也使用同样结构，放在 `workspace/skills/<skill-id>/`。Runtime 不因内置或用户导入而改变执行规则；差异只在发现优先级和能否一键删除。

`browser-workflow.json` 是 Browser Workflow Kit 的轻量结构化契约文件。它描述触发边界、认证流程、会话身份、敏感动作、终止条件、输出约束和可选脚本扩展点；当前主要用于 Skill 规则校验、Runtime policy 注入、后续模板生成和人工审查。推荐字段：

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
  "sessionKey": "business-system-id",
  "sessionIdentity": {
    "type": "business-workbench",
    "description": "会话身份使用业务系统标识；域名和 URL 只作为入口、登录后页面和恢复线索。"
  },
  "persistSession": true,
  "keepAliveForAuth": true,
  "locale": "zh-CN",
  "authentication": {
    "type": "qr-or-manual",
    "flow": "external-wait",
    "signals": ["二维码", "扫码", "企业微信登录"],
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
  },
  "scripts": [
    {
      "id": "captcha-crop",
      "description": "裁剪当前页面验证码区域，供验证码辅助流程使用。",
      "runtime": "node",
      "entry": "scripts/captcha-crop.mjs",
      "inputs": {
        "screenshotPath": "file",
        "selector": "string"
      },
      "outputs": {
        "imagePath": "file"
      },
      "permissions": ["read-artifact", "write-artifact", "network-denied"],
      "when": ["captcha-assisted"],
      "timeoutMs": 10000
    }
  ]
}
```

上面的示例适用于二维码、OAuth、SSO 等外部人工认证，必须显式设置 `authentication.flow:"external-wait"`。账号密码登录应使用 `credential-login`，当前页面验证码登录应使用 `captcha-assisted`，短信/OTP/MFA 应使用 `otp-assisted`，需要用户提供一次性信息但不是扫码的流程可用 `manual-input`。这些流程可以通过 `persistSession:true` 复用登录态，但不应触发“扫码截图已发送”或“扫码/登录完成后继续”卡片。旧配置里的 `authentication.requiresExternalAuth` 仅作为兼容字段读取，新增 Skill 不应再依赖布尔表达认证流程。

当前规则校验会确定性检查浏览器自动化 Skill 是否具备 `browser-workflow.json`、默认 `isolated`、稳定 `sessionKey`、结构化 `authentication.type/flow`、敏感动作 Owner 确认、终止条件和客户侧路径脱敏说明。`runtimeOnly`、`forbiddenTools` 和 `confirmationMode` 的期望值来自系统设置里的 `runtime.browserWorkflowGovernance`，默认分别为 `true`、`["mcp__playwright__browser_*"]` 和 `"runtime-owner-approval"`。如果 `browser-workflow.json` 声明了 `scripts`，规则校验还会检查脚本必须位于 Skill 自己的 `scripts/` 相对路径下，`runtime` 只能是 `node` 或 `python`，权限只能来自允许列表，`timeoutMs` 必须有限。

运行时也会读取已授权 Skill 的 `browser-workflow.json`。当用户消息命中某个 Runtime-only workflow 的 `triggers` 且未命中 `excludeTriggers` 时，本轮 Agent 会自动禁用默认 Playwright MCP，只允许模型输出 `BROWSER_AGENT_TASK` 交给 Browser Agent Runtime。新增同类客户后台 Skill 时，不应再修改 `electron/claude.ts` 或写站点硬编码；扩展点是系统设置里的 `runtime.browserWorkflowGovernance` 加 Skill 自己的 `browser-workflow.json`。

## 2.1 受控脚本扩展点

Browser Workflow Kit 允许 Skill 声明可选 `scripts`，但脚本是辅助能力，不是业务主流程。Runtime 后续可以按 workflow 调度这些脚本处理标准化小任务，例如：

- 从当前截图裁剪验证码区域，再交给多模态模型识别。
- 把浏览器下载的 CSV、XLSX、JSON 规范化为 Agent 可读摘要。
- 对截图序列、日志片段或页面导出做本地预处理。

脚本声明必须满足以下边界：

- `entry` 必须是 Skill 目录内 `scripts/` 开头的相对路径，不能包含 `..`，不能是绝对路径。
- `runtime` 当前只允许 `node` 或 `python`。
- `permissions` 必须显式声明，当前允许 `read-artifact`、`write-artifact`、`read-workflow`、`read-knowledge`、`network-denied`。
- `timeoutMs` 必须有限，建议 1000 到 30000 毫秒。
- 脚本不能点击页面、提交表单、打开飞书、绕过 Owner 审批、读取用户日常浏览器 profile 或访问未授权本机路径。

2.2.14 先固化 Browser Workflow Kit 的契约和规则校验。通用脚本调度器后续进入 Runtime 时，也必须以这个声明为准，而不是允许 Skill 随意执行本机命令。

## 2.2 全局治理配置

系统设置会保存 `runtime.browserWorkflowGovernance`，完整配置导出/导入会带走该字段。默认结构如下：

```json
{
  "enabled": true,
  "defaultRuntimeOnly": true,
  "defaultForbiddenTools": ["mcp__playwright__browser_*"],
  "defaultConfirmationMode": "runtime-owner-approval",
  "genericBackofficeTriggers": ["后台", "管理系统", "ERP", "CRM", "OMS"],
  "browserIntentTriggers": ["打开", "访问", "查询", "操作", "点击", "填写", "截图"],
  "manualAuthTriggers": ["扫码", "二维码", "企业微信登录", "微信登录", "OAuth", "SSO"],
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
- `manualAuthTriggers`：扫码、二维码、OAuth、SSO 等需要用户在浏览器外部完成认证的场景，会推动任务交给 Browser Agent Runtime 并允许登录页保活等待。普通账号密码、验证码登录不应仅因为 URL 或页面标题包含 `login` / `登录` 就进入扫码续跑；这类 Skill 应使用 `persistSession:true` 复用登录态，`keepAliveForAuth` 通常保持 `false`。
- `sensitiveActionTriggers`：提交、保存、权限、导出、会员等级等敏感动作词。

配置优先级：Skill 的 `browser-workflow.json` 负责具体业务系统触发边界；全局治理负责默认值和通用兜底。新增客户系统时优先新增或导入 Skill，不应只把客户名加入全局通用触发词。

## 3. Skill 必须声明的内容

浏览器自动化 Skill 至少应在 `SKILL.md` 中声明：

- 适用范围：哪些用户请求应该使用本 Skill，哪些相似请求不应该使用。
- 起始入口：默认 `startUrl`，以及登录后首页或工作台 URL。
- 会话键建议：同一客户/同一系统应复用稳定业务 `sessionKey`，例如 `yld365-oms`。不要把域名、登录页、SSO 跳转页或当前页面 URL 当作会话身份；这些只能作为入口和恢复线索。
- 浏览器模式：默认必须是 `isolated`；只有用户明确要求可见浏览器时才允许输出可见模式。
- 人工认证流程：看到二维码或 SSO 时截图、停止、等待用户回复“好了/扫码完成/已登录”。
- 续跑目标：认证完成后要继续完成原始用户需求，不能只停留在首页。
- 敏感动作：哪些动作必须在提交前暂停并请求 Owner 确认。
- 终止条件：最大步骤数、最大重试次数、连续无变化次数、验证码失败次数和不可编造结果。
- 输出要求：只返回结论、过程摘要、必要截图/视频说明；不要暴露本机文件路径和产物目录。

## 4. 标准任务协议

Skill 不应直接调用 browser-use、Chrome、Playwright 或本机命令。需要浏览器自主操作时，只输出一行：

```text
BROWSER_AGENT_TASK: {"goal":"任务目标","startUrl":"https://example.com","browserMode":"isolated","sessionKey":"稳定会话键","authenticationType":"qr-or-manual","authenticationFlow":"external-wait","persistSession":true,"keepAlive":true,"riskPolicy":"confirm-sensitive-actions","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":60}
```

常用字段语义：

- `goal`：完整自然语言目标。必须包含认证后继续目标、敏感动作暂停要求和终止条件。
- `startUrl`：本轮起始页面。扫码续跑可使用登录后首页。
- `browserMode`：默认 `isolated`。`managed-browser` / `user-chrome` 只能由用户明确要求触发。
- `sessionKey`：同一客户、同一系统、同一会话范围内稳定复用的业务工作台 key。Runtime 会把它限定在 Bot、Skill、`chat_id`、`sender_id` 和浏览器模式命名空间内，避免跨用户共享登录态。
- `persistSession`：登录态、cookie、本地存储需要跨轮复用时设为 `true`。
- `authenticationType` / `authenticationFlow`：结构化认证类型与流程。`authenticationFlow` 当前支持 `none`、`external-wait`、`credential-login`、`captcha-assisted`、`otp-assisted`、`manual-input`、`custom`。只有 `external-wait` 会进入二维码/OAuth/SSO 等外部认证等待和续跑链路。
- `keepAlive`：外部认证等待、敏感动作暂停后需要保留当前页面时设为 `true`；账号密码/验证码登录不要仅因为 URL 是 `/login` 就设置为扫码等待。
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
4. Owner 通过后，Runtime 构造 `approvalContinuation` 续跑任务，复用同一 browser session 和当前标签页状态；暂停页面 URL 只记录为核对线索，不会重新导航或刷新。
5. `approvalContinuation` 仍交给 browser-use Agent 继续执行原始目标；Agent 优先使用当前页面，如果页面状态变化、表单丢失或按钮不可用，可以在同一登录态下恢复路径、重新搜索、重新填写并完成目标。
6. 同一已批准动作不要重复要求 Owner 确认；如果出现新的、超出上一轮批准范围的敏感动作，才再次暂停说明。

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

## 10. Browser Workflow Kit 演进方向

2.x 可以在不拆分平台中心的前提下继续演进三类轻量抽象：

- Workflow 模板：把入口、认证、搜索、详情、敏感提交、输出格式变成可复用的 Skill 写作模板。
- Skill 规则校验：持续检查浏览器 Skill 是否声明认证 flow、敏感动作、终止条件、默认 isolated、路径脱敏和受控脚本边界。
- 受控脚本调度：在 Runtime 中加入可审计的脚本执行器，只允许调用 `browser-workflow.json` 已声明、已校验、权限明确的 `scripts/` 辅助脚本。

这些扩展仍属于 2.x 单机版内部治理，不要求提前依赖父项目 3.0/5.0 的 Message Gateway、Context Hub、Model Hub 或 Capability Registry。
