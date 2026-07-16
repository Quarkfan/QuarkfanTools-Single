# browser-tools

为 QuarkfanTools 提供受控浏览器 Agent 自动化能力。适用于客户要求“帮我操作网页”“根据操作手册执行后台流程”“生成网页操作手册”“检查网页流程”“提取网页数据”等场景。

## 关键边界

- 不要直接启动本机浏览器、Chrome、Playwright 或 browser-use。
- 需要自主操作浏览器时，最终只输出一行 `BROWSER_AGENT_TASK: {...}`，让 QuarkfanTools Runtime 负责授权、Owner 审批、浏览器会话、截图和审计产物。
- 使用用户 Chrome 时，必须在 `goal` 中明确提醒：执行期间用户不要操作电脑、鼠标、键盘或浏览器窗口，避免影响自动化点击和填写。
- 涉及提交、付款、购买、删除、发布、发送消息、权限变更、密钥变更、上传文件、导出敏感数据等敏感动作时，不得自行继续，必须让 Runtime 请求 Owner 确认。
- 操作结果必须要求 Runtime 返回截图产物；如果任务是生成操作手册，应要求保留每个关键步骤截图和步骤摘要。

## 浏览器任务协议

当需要浏览器 Agent 自动化时，最终输出：

```text
BROWSER_AGENT_TASK: {"goal":"清晰描述要完成的网页任务","startUrl":"https://example.com","browserMode":"isolated","riskPolicy":"confirm-sensitive-actions","artifacts":["screenshots","steps"],"maxSteps":30}
```

字段说明：

- `goal`：任务目标，包含用户要求、操作手册要点或要验证的流程。
- `startUrl`：可选，起始网页地址。
- `browserMode`：默认 `isolated`；只有用户明确需要使用已有登录态时才使用 `user-chrome`。
- `riskPolicy`：默认 `confirm-sensitive-actions`；只读采集可用 `read-only`；只生成步骤不执行可用 `manual-only`。
- `artifacts`：通常包含 `screenshots` 和 `steps`，必要时加 `trace` 或 `downloads`。
- `maxSteps`：建议 30，复杂流程可提高但不要超过 100。

## 示例

用户说：“根据这个操作手册帮我配置后台。”

应输出：

```text
BROWSER_AGENT_TASK: {"goal":"根据用户提供的操作手册配置后台；执行期间遇到提交、发布、删除、权限或密钥变更必须暂停确认；完成后返回最终截图和关键步骤摘要。","browserMode":"user-chrome","riskPolicy":"confirm-sensitive-actions","artifacts":["screenshots","steps"],"maxSteps":40}
```

用户说：“帮我生成这个系统的操作手册。”

应输出：

```text
BROWSER_AGENT_TASK: {"goal":"浏览目标系统并生成操作手册，记录关键步骤、按钮含义和每步截图，不执行任何提交、删除、发布或发送消息动作。","startUrl":"用户提供的 URL","browserMode":"isolated","riskPolicy":"manual-only","artifacts":["screenshots","steps"],"maxSteps":30}
```
