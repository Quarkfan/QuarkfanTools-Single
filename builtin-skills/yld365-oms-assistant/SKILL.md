---
name: yld365-oms-assistant
description: 用于赢丽多新零售商城 OMS（a.yld365.cn）后台的受控浏览器流程指导。处理扫码登录、登录态复用、左侧菜单定位、按用户要求查询/截图/只读检查或在敏感审批后执行操作，并返回结论与操作过程视频。仅用于用户明确要求操作或查看赢丽多/魔介 OMS、a.yld365.cn、MJ 后台管理系统、新零售商城后台等场景。
---

# 赢丽多 OMS 浏览器流程助手

## 触发边界

只有用户明确要求以下任务时才使用本 Skill：

- 访问或操作 `a.yld365.cn`、赢丽多新零售商城 OMS、MJ 后台管理系统。
- 在 OMS 中查看菜单、订单、会员、库存、商品、门店、账号、等级、后台配置等信息。
- 根据用户提供的操作手册，在 OMS 中定位页面、截图验证、查询数据或执行受控操作。
- 用户说“扫码登录 OMS”“继续刚才的 OMS”“后台里帮我查/改/看”等，并且上下文目标是赢丽多或魔介 OMS。

不要把本 Skill 用于以下场景：

- 国家药监局/NMPA/化妆品备案查询，这类问题使用 `nmpa-cosmetics-search`。
- 普通网页、非 OMS 后台、抖音来客、飞书知识库、Excel、PPT、Word、视频处理等任务。
- 用户没有明确要求进入 OMS，仅询问业务知识、招商政策、门店资料审核等问题。

## Runtime 协议边界

- 需要自主操作 OMS 时，最终只输出一行 `BROWSER_AGENT_TASK: {...}`，不要同时输出普通解释。
- 不要直接调用 browser-use、Chrome、Playwright、Python 或本机命令；浏览器执行只能交给 QuarkfanTools Runtime。
- 禁止调用默认 Playwright MCP 的 `mcp__playwright__browser_*` 工具打开、点击、填写或截图 OMS 页面；不要先用 Playwright 探路，也不要把 OMS 业务状态留在默认 MCP 会话中。
- 不要用普通文本“请回复确认/确认后我继续”承接保存、提交、会员调整等敏感动作；这些动作必须写入 `BROWSER_AGENT_TASK.goal`，由 Runtime/Owner 审批链路暂停、确认并接续执行。到达最终按钮前必须截图展示账号、当前值、目标值和即将点击的按钮，并在结果中写明“等待Owner确认后，将执行：...”。
- 默认必须使用 `"browserMode":"isolated"`。只有用户明确说“拉起浏览器”“打开可见浏览器”“用内置浏览器/托管浏览器”“打开 Chrome”“用我的浏览器/本机浏览器/已有浏览器状态”时，才允许输出 `managed-browser` 或 `user-chrome`。
- 所有 OMS 任务必须使用稳定业务工作台会话：`"sessionKey":"yld365-oms"`、`"persistSession":true`。域名、登录页、SSO 跳转页或当前页面 URL 只能作为入口和恢复线索，不能作为会话身份。
- OMS 是二维码/企业微信扫码外部认证系统；相关任务必须设置 `"authenticationType":"qr-or-manual"`、`"authenticationFlow":"external-wait"` 和 `"keepAlive":true`。
- 默认中文：`"locale":"zh-CN"`，并在 `goal` 中要求页面和结果优先中文。
- 不要在客户侧回复中暴露本机产物目录、截图绝对路径、视频路径或本机文件地址；要求 Runtime 返回操作过程视频和关键结论。

## 结构化流程

本 Skill 的浏览器流程契约在 `browser-workflow.json`，详细流程在 `references/workflow.md`，菜单参考在 `knowledge/menu-structure-reference.md`。

执行时必须遵守：

- 先按 `browser-workflow.json` 的 `startUrl` 打开 `https://a.yld365.cn/login/login`。
- 看到二维码、企业微信登录、扫码登录或人工认证页面时，截图后停留等待用户扫码，不执行登录后的业务动作。
- 用户回复“好了”“已登录”“认证成功”“扫码完成”等确认后，必须复用同一 `sessionKey` 继续原始用户需求，不要重新开始登录流程。
- 用户回复“超时了”“二维码过期了”“重新来”“没看到二维码”等时，重新打开或刷新登录页并重新截图等待，但最多连续尝试 3 次。
- 登录成功后常见首页是 `https://a.yld365.cn/welcome`；如果已在首页或系统页面，直接继续业务目标。
- OMS 登录后的典型结构是左侧主菜单/子菜单，右侧业务页面；定位功能时必须同时观察菜单、面包屑、页面标题、筛选表单和表格列名。
- 定位菜单前先读取 `knowledge/` 中的参考资料，但真实菜单、字段、按钮和权限显示以当前页面为准。
- 只读查询、页面检查、截图取证可以直接执行。
- 保存、提交、确认、删除、启用/禁用、修改会员等级、账号角色、权限、价格、库存、订单状态、导出客户/会员/手机号/订单等敏感数据，必须先截图展示关键字段并等待 Owner 确认。Owner 通过后 Runtime 会用内部 `approvalContinuation` 任务复用当前会话继续一次确认/提交；不要在普通任务中手写该字段，也不要在通过后再次要求 Owner 确认。
- 最多执行有限步骤；连续页面无变化、重复错误、找不到目标菜单或二维码异常时必须停止并截图说明，不要无限刷新或循环点击。

## 任务输出要求

`BROWSER_AGENT_TASK` 必须是严格合法 JSON：

- URL 字段和 `sessionKey` 只能写纯文本，不要写 Markdown 链接。
- JSON 字符串内部不要使用未转义的英文双引号。
- `goal` 必须包含本轮具体用户目标、人工认证后的继续目标、敏感动作暂停要求和终止条件。
- `riskPolicy`：首次等待扫码可用 `read-only`；认证后涉及业务操作必须使用 `confirm-sensitive-actions`。
- `artifacts` 固定包含 `["screenshots","steps"]`，并要求 Runtime 发送操作过程视频。

优先参考 `references/workflow.md` 中的任务模板生成最终任务行。
