# 赢丽多 OMS 浏览器流程

本文件承载赢丽多 OMS 的具体业务浏览器流程。Runtime 只负责执行 `BROWSER_AGENT_TASK`，不要把本文件中的客户系统流程写入 Runtime。

## 登录与人工认证

1. 打开固定登录页：

```text
https://a.yld365.cn/login/login
```

2. 页面打开后检查是否存在二维码、企业微信扫码登录区域、登录按钮或登录提示。

3. 如果看到二维码或扫码登录区域：
   - 截图记录二维码页面。
   - 停留在二维码页面，并在结果中说明“等待用户扫码认证”。
   - 保持浏览器会话活跃，等待用户回复“好了”“已登录”“认证成功”“扫码完成”等。

4. 如果用户回复“超时了”“二维码过期了”“重新来”“没看到二维码”等：
   - 重新打开或刷新 `https://a.yld365.cn/login/login`。
   - 再次检查二维码并截图，停留在新的二维码页面等待用户扫码。
   - 最多连续尝试 3 次，每次都说明当前页面状态。

5. 用户确认认证后：
   - 继续复用同一个 `sessionKey` 和同一会话。
   - 先检查当前 URL 和页面标题。
   - 登录成功后通常会进入首页 `https://a.yld365.cn/welcome`。
   - 如果仍在登录页或二维码页，截图说明尚未登录成功，并等待用户重新扫码或确认。
   - 如果进入系统，继续执行原始用户目标。

## 页面结构参考

- 左侧是主菜单和多级子菜单。
- 右侧是当前业务页面。
- 顶部可能有账号、系统标题、面包屑、搜索栏、页签或刷新按钮。
- 页面可能包含表格、筛选表单、分页、详情抽屉、弹窗确认框。
- 进入系统后先截图记录首页和左侧菜单。

定位用户指定任务时：

- 先在本 Skill 的 `knowledge/` 目录中查找菜单结构、字段说明或历史流程文档。
- `knowledge/` 只作为参考，真实菜单位置和页面字段必须以当前页面实际看到的内容为准。
- 优先使用页面可见菜单、搜索框、面包屑和表格标题确认位置。
- 如果知识库菜单与实际页面不一致，以实际页面为准，并在结果里说明差异。

## 执行原则

- 只读查询、页面检查、截图取证可以直接执行。
- 修改会员等级、保存配置、提交、删除、启用/禁用、导出敏感数据、上传文件、发送消息等属于敏感动作，必须在执行前暂停，让 Runtime 请求 Owner 确认。
- 执行任何敏感动作前必须截图展示即将操作的页面和关键字段，并在最终结果中明确写出“等待Owner确认后，将执行：点击【确认/提交/保存】...”。
- Owner 通过后 Runtime 会复用当前浏览器会话和暂停页面继续一次确认/提交。继续前必须核对手机号、会员昵称、当前级别、目标级别和按钮状态仍与上一轮截图一致；不一致时停止并截图说明，不要重复搜索、重复提交或猜测执行。
- 不确定按钮含义时不要点击“确定/提交/保存/删除”，先截图说明。
- 单个任务尽量保持在一个标签页内完成；页面强制打开新标签时，处理完当前详情后关闭多余标签或返回原结果页。

## BROWSER_AGENT_TASK 模板

首次打开或重新获取二维码：

```text
BROWSER_AGENT_TASK: {"goal":"访问赢丽多新零售商城 OMS 登录页 https://a.yld365.cn/login/login。确认页面是否出现企业微信扫码登录二维码或登录区域；如果出现二维码，截图记录，停留在二维码页面，并在结果中说明等待用户扫码认证，然后保持会话活跃等待用户回复“好了/已登录/认证成功”。如果二维码过期或页面异常，最多刷新或重新打开 3 次，每次截图说明当前状态。不要打开或操作飞书，不要尝试发送飞书消息，不要把截图保存为 PDF。默认使用中文界面和中文结果，不执行任何提交、修改、删除或导出动作。后续用户扫码完成后，必须复用同一会话继续原始用户需求。","startUrl":"https://a.yld365.cn/login/login","browserMode":"isolated","sessionKey":"yld365-oms","authenticationType":"qr-or-manual","authenticationFlow":"external-wait","persistSession":true,"keepAlive":true,"riskPolicy":"read-only","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":30}
```

用户确认扫码完成后继续：

```text
BROWSER_AGENT_TASK: {"goal":"用户已回复完成扫码或认证。继续复用赢丽多 OMS 会话，优先检查当前页面是否已进入登录成功后的首页 https://a.yld365.cn/welcome；如果仍停留在登录页或二维码页，等待 3 秒后再检查一次，若仍未登录成功则截图说明并停止；如果已进入首页或其它系统页面，观察左侧菜单、右侧页面、顶部标题和可见业务模块，结合 Skill knowledge/ 中的菜单参考文档定位用户指定任务入口。按用户原始需求进行只读查询、截图或检查；涉及保存、提交、删除、修改会员等级、导出敏感数据等敏感动作时，必须先截图展示账号信息、当前值、目标值和即将点击的按钮，并暂停等待 Owner 确认。完成后返回结论、实际菜单路径和操作过程视频，不要输出本机产物目录、截图路径、视频路径或本机文件地址。","startUrl":"https://a.yld365.cn/welcome","browserMode":"isolated","sessionKey":"yld365-oms","authenticationType":"qr-or-manual","authenticationFlow":"external-wait","persistSession":true,"keepAlive":true,"riskPolicy":"confirm-sensitive-actions","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":60}
```

如果用户明确要求打开可见浏览器，例如“用内置浏览器打开 OMS”：

```text
BROWSER_AGENT_TASK: {"goal":"用户明确要求使用可见浏览器打开赢丽多 OMS。访问 https://a.yld365.cn/login/login，检查二维码；如果看到二维码，截图并停留在二维码页面等待用户扫码；不要打开或操作飞书，不要尝试发送飞书消息，不要把截图保存为 PDF。保持会话等待认证，后续按用户要求操作。执行期间不要执行提交、修改、删除或导出敏感数据，敏感动作必须先暂停确认。","startUrl":"https://a.yld365.cn/login/login","browserMode":"managed-browser","sessionKey":"yld365-oms","authenticationType":"qr-or-manual","authenticationFlow":"external-wait","persistSession":true,"keepAlive":true,"riskPolicy":"confirm-sensitive-actions","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":60}
```

## 终止条件

- 连续 3 次无法加载登录页、无法看到二维码或页面无变化时停止并截图说明。
- 用户未完成扫码时，不要假装已登录，也不要继续寻找系统菜单。
- 已登录后连续 2 次找不到目标菜单或页面时，停止并返回已查看的菜单、截图和下一步需要用户补充的信息。
- 浏览器任务结束时必须给出明确状态：已完成、等待扫码、需要补充信息、需要 Owner 审批、页面异常或未找到目标。
