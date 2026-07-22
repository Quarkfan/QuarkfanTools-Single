# browser-tools

为 QuarkfanTools 提供受控浏览器 Agent 自动化能力。适用于客户要求“帮我操作网页”“根据操作手册执行后台流程”“生成网页操作手册”“检查网页流程”“提取网页数据”等场景。

## 关键边界

- 不要直接启动本机浏览器、Chrome、Playwright 或 browser-use。
- 需要自主操作浏览器时，最终只输出一行 `BROWSER_AGENT_TASK: {...}`，让 QuarkfanTools Runtime 负责授权、Owner 审批、浏览器会话、截图和审计产物。
- 普通网页访问、截图、扫码页展示、OMS/后台系统、政务/备案查询和无需可见浏览器的任务默认必须使用 `"isolated"`。
- 只有用户明确要求“拉起浏览器”“打开可见浏览器”“用内置浏览器/托管浏览器”“打开我的 Chrome”“用用户浏览器/本机浏览器/已有浏览器状态”时，才允许设置 `"managed-browser"` 或 `"user-chrome"`。用户没有明确说可以打开可见浏览器时，绝对不要设置可见浏览器模式。
- 任何会拉起可见浏览器窗口的模式（`managed-browser` 或 `user-chrome`）都必须由 Runtime 向 Owner 请求允许；但如果用户原话没有明确要求可见浏览器，Runtime 会直接强制降级 `"isolated"`，不会请求 Owner 打开窗口。
- OMS、ERP、CRM、WMS、客户后台、订单后台、零售后台、管理系统等需要复用登录态的系统，必须设置稳定业务 `sessionKey`，建议使用客户/系统业务标识，例如 `yld365-oms`，不要使用当前域名、登录页、SSO 跳转页或当前 URL 作为会话身份；同时设置 `"persistSession":true`。只有扫码登录、SSO、OAuth、企业微信登录等外部人工认证才设置 `"authenticationFlow":"external-wait"` 和 `"keepAlive":true`；账号密码登录使用 `"credential-login"`，当前页面验证码使用 `"captcha-assisted"`，短信/OTP/MFA 使用 `"otp-assisted"`，需要用户输入一次性信息但不是扫码时使用 `"manual-input"`。不要因为 URL 是 `/login` 就进入扫码等待。用户没有明确要求可见浏览器时，继续使用 `"isolated"`，不要在同一系统多轮任务里切换到可见模式。
- 新增客户后台、政务系统或业务系统专属 Skill 时，优先按 Browser Workflow Kit 编写 `SKILL.md`、`browser-workflow.json`、`knowledge/`、`references/` 和可选受控 `scripts/`，不要只依赖临时 prompt 或把站点特例写进 Runtime。
- 使用用户 Chrome 时，必须在 `goal` 中明确提醒：执行期间用户不要操作电脑、鼠标、键盘或浏览器窗口，避免影响自动化点击和填写。
- 涉及提交、付款、购买、删除、发布、发送消息、权限变更、密钥变更、上传文件、导出敏感数据等敏感动作时，不得自行继续。必须停在最终确认/提交/保存按钮前，截图展示关键字段，并在结果中明确写出“等待Owner确认后，将执行：...”；Runtime 会先发送操作过程视频，再向 Owner 发交互卡片，Owner 通过后复用同一浏览器会话继续一次确认/提交。
- 操作结果必须要求 Runtime 返回操作过程视频和关键步骤摘要；如果任务是生成操作手册，应要求保留每个关键步骤画面用于合成视频，不要在回复中暴露本机文件地址。
- 除非用户明确指定其他语言，浏览器任务默认使用中文界面和中文输出；如果目标站点支持多语言，应在 `goal` 中要求优先选择或保持简体中文，并设置 `"locale":"zh-CN"`。

## 浏览器任务协议

当需要浏览器 Agent 自动化时，最终输出：

```text
BROWSER_AGENT_TASK: {"goal":"清晰描述要完成的网页任务；默认使用中文界面和中文结果。","startUrl":"https://example.com","browserMode":"isolated","riskPolicy":"confirm-sensitive-actions","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":30}
```

字段说明：

- `goal`：任务目标，包含用户要求、操作手册要点或要验证的流程。
- `startUrl`：可选，起始网页地址。
- `browserMode`：默认且优先 `isolated`；只有用户明确要求拉起可见浏览器、内置/托管浏览器、Chrome、用户浏览器或已有浏览器状态时，才允许使用 `managed-browser` 或 `user-chrome`。可见浏览器模式必须经 Owner 允许；用户未明确要求时 Runtime 会强制降级 `isolated`。
- `sessionKey`：后台系统、OMS、扫码登录和多轮操作必须填写稳定值。同一客户、同一系统、同一域名后续请求必须复用同一个 `sessionKey`，否则会换 profile 并重新登录。
- `authenticationType` / `authenticationFlow`：可选但推荐。`authenticationFlow` 用枚举表达认证流程：`external-wait`、`credential-login`、`captcha-assisted`、`otp-assisted`、`manual-input`、`none` 或 `custom`。只有 `external-wait` 会进入扫码/OAuth/SSO 等外部认证等待链路。
- `riskPolicy`：默认 `confirm-sensitive-actions`；只读采集可用 `read-only`；只生成步骤不执行可用 `manual-only`。
- `locale`：默认 `zh-CN`；用户没有指定其他语言时必须保持中文。
- `artifacts`：通常包含 `screenshots` 和 `steps`，必要时加 `trace` 或 `downloads`。
- `maxSteps`：建议 30，复杂流程可提高但不要超过 100。

Runtime 内部可能补充 `manualAuthContinuation:true` 或 `approvalContinuation:true`。普通 Skill 不需要手写这两个字段；前者表示扫码/OAuth/SSO 等外部认证后继续原始任务，后者表示 Owner 已通过敏感动作暂停点，继续任务不得再次要求同一审批，应复用当前会话继续完成用户原始目标。

## 示例

用户说：“根据这个操作手册帮我配置后台。”（没有明确要求打开可见浏览器）

应输出：

```text
BROWSER_AGENT_TASK: {"goal":"根据用户提供的操作手册配置后台；执行期间遇到提交、发布、删除、权限或密钥变更必须暂停确认；完成后返回最终截图和关键步骤摘要。","browserMode":"isolated","riskPolicy":"confirm-sensitive-actions","artifacts":["screenshots","steps"],"maxSteps":40}
```

用户说：“帮我继续查看 OMS 里的菜单/订单/库存，刚才已经扫码登录过。”

应输出：

```text
BROWSER_AGENT_TASK: {"goal":"继续使用已登录的 OMS 会话查看用户要求的页面；如果仍停留在二维码登录页，先截图说明并等待人工扫码，不要重新创建会话。默认使用中文界面和中文结果。","startUrl":"用户提供的 OMS URL","browserMode":"isolated","sessionKey":"oms:目标域名","authenticationType":"qr-or-manual","authenticationFlow":"external-wait","persistSession":true,"keepAlive":true,"riskPolicy":"read-only","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":40}
```

用户说：“帮我生成这个系统的操作手册。”

应输出：

```text
BROWSER_AGENT_TASK: {"goal":"浏览目标系统并生成操作手册，记录关键步骤、按钮含义和每步截图，不执行任何提交、删除、发布或发送消息动作。","startUrl":"用户提供的 URL","browserMode":"isolated","riskPolicy":"manual-only","artifacts":["screenshots","steps"],"maxSteps":30}
```

用户说：“这个网站 headless 打不开，帮我用内置浏览器查一下。”

应输出：

```text
BROWSER_AGENT_TASK: {"goal":"使用本机 Chrome 托管浏览器打开目标网站，完成只读查询并返回关键步骤截图；不要复用用户日常 Chrome 登录态，不执行提交、删除、发布或发送消息动作。","startUrl":"用户提供的 URL","browserMode":"managed-browser","riskPolicy":"read-only","artifacts":["screenshots","steps"],"maxSteps":50}
```
