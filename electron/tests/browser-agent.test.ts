import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { browserAgentApprovalCheckpoint, browserAgentApprovalContinuationTask, browserAgentApprovalOwnerSummary, browserAgentHeadlessFallbackTask, browserAgentNeedsManualAuthKeepAlive, browserAgentOwnerSummary, browserAgentRequiresOwnerApproval, browserAgentResultIsEarlyManualAuthReturn, browserAgentResultLooksLikeManualAuthWait, browserAgentSessionKey, browserAgentUserExplicitlyAllowsVisibleBrowser, browserAgentUsesVisibleBrowser, normalizeBrowserAgentTaskRequest, runBrowserAgentTask } from "../browser-agent.js";
import { buildBrowserAgentContinuationTask, isBrowserAgentContinuationConfirmation } from "../browser-agent-continuations.js";
import { parseBrowserAgentTask } from "../browser-agent-protocol.js";
import type { AppConfig, BotConfig } from "../types.js";

const bot: BotConfig = {
  id: "bot-1",
  name: "Bot 1",
  enabled: true,
  provider: "lark",
  cliPath: "",
  profile: "",
  appId: "cli_a",
  appSecret: "secret",
  receiveIdentity: "bot",
  replyIdentity: "bot",
  eventTypes: ["im.message.receive_v1"],
  skillNames: [],
  capabilityRefs: [],
  commandBindings: [],
  scheduledTasks: [],
  pendingReaction: "OnIt",
  ownerOpenId: "ou_owner"
};

function config(): AppConfig {
  return {
    bots: [bot],
    mcpServers: [],
    ui: { theme: "system" },
    skillMarket: { enabled: false, repositoryUrl: "", branch: "main", token: "" },
    model: {
      providerId: "openai",
      providerName: "OpenAI Compatible",
      baseUrl: "https://api.example/v1",
      model: "gpt-browser",
      apiKeyEnv: "OPENAI_API_KEY",
      apiKey: "key",
      compatibilityMode: "openai",
      multimodalEnabled: true,
      providers: [{
        id: "openai",
        name: "OpenAI Compatible",
        baseUrl: "https://api.example/v1",
        model: "gpt-browser",
        apiKeyEnv: "OPENAI_API_KEY",
        apiKey: "key",
        compatibilityMode: "openai",
        multimodalEnabled: true,
        enabled: true
      }],
      strategy: { mode: "round-robin", failoverOnFailure: false }
    },
    runtime: { sandbox: "workspace-write", approvalPolicy: "never", maxConcurrentTasks: 2, maxAgentTurns: 60 }
  };
}

test("parses browser agent task protocol", () => {
  const task = parseBrowserAgentTask('BROWSER_AGENT_TASK: {"goal":"根据操作手册配置后台","browserMode":"user-chrome","authenticationType":"qr-or-manual","authenticationFlow":"external-wait","artifacts":["screenshots","steps"]}');
  assert.equal(task?.goal, "根据操作手册配置后台");
  assert.equal(task?.browserMode, "user-chrome");
  assert.equal(task?.authenticationType, "qr-or-manual");
  assert.equal(task?.authenticationFlow, "external-wait");
  assert.equal(task?.requiresExternalAuth, true);
  assert.equal(task?.riskPolicy, "confirm-sensitive-actions");
});

test("parses browser agent task embedded in explanatory text and strips markdown links", () => {
  const task = parseBrowserAgentTask([
    '未在 Skill 知识库找到完整产品名称，按用户输入"魔介玻色因"查询。',
    'BROWSER_AGENT_TASK: {"goal":"普通备案使用 [https://hzpba.nmpa.gov.cn/gccx/](https://hzpba.nmpa.gov.cn/gccx/) 查询。","startUrl":"[https://hzpba.nmpa.gov.cn/gccx/](https://hzpba.nmpa.gov.cn/gccx/)","browserMode":"managed-browser","artifacts":["screenshots","steps"]}'
  ].join("\n"));
  assert.equal(task?.browserMode, "managed-browser");
  assert.equal(task?.startUrl, "https://hzpba.nmpa.gov.cn/gccx/");
  assert.match(task?.goal ?? "", /https:\/\/hzpba\.nmpa\.gov\.cn\/gccx\//);
  assert.doesNotMatch(task?.goal ?? "", /\]\(/);
});

test("repairs browser agent task with markdown urls and unescaped inner quotes", () => {
  const task = parseBrowserAgentTask(
    'BROWSER_AGENT_TASK: {"goal":"访问赢丽多新零售商城 OMS 登录页 [https://a.yld365.cn/login/login](https://a.yld365.cn/login/login)。保持会话活跃等待用户回复"好了/已登录/认证成功"。","startUrl":"[https://a.yld365.cn/login/login](https://a.yld365.cn/login/login)","browserMode":"isolated","sessionKey":"oms:[a.yld365.cn](http://a.yld365.cn)","persistSession":true,"keepAlive":true,"riskPolicy":"confirm-sensitive-actions","locale":"zh-CN","artifacts":["screenshots","steps"],"maxSteps":60}'
  );
  assert.equal(task?.startUrl, "https://a.yld365.cn/login/login");
  assert.equal(task?.sessionKey, "oms:a.yld365.cn");
  assert.equal(task?.browserMode, "isolated");
  assert.equal(task?.keepAlive, true);
  assert.equal(task?.riskPolicy, "confirm-sensitive-actions");
  assert.match(task?.goal ?? "", /等待用户回复"好了\/已登录\/认证成功"/);
  assert.doesNotMatch(task?.goal ?? "", /\]\(/);
});

test("browser agent requires owner approval for user chrome and sensitive goals", () => {
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "只读查看页面", browserMode: "isolated" })), false);
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "只读查看页面", browserMode: "managed-browser" })), true);
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "打开用户浏览器查看后台", browserMode: "user-chrome" })), true);
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "填写表单并提交", browserMode: "isolated" })), true);
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "打开后台扫码登录", browserMode: "isolated" })), true);
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "OMS 会员调整，将手机号 16621041826 变更级别为大区", browserMode: "isolated" })), true);
});

test("browser agent can downgrade visible browser tasks to headless fallback", () => {
  const visible = normalizeBrowserAgentTaskRequest({
    goal: "打开 OMS 查看菜单",
    startUrl: "https://a.yld365.cn/home",
    browserMode: "managed-browser",
    sessionKey: "oms:a.yld365.cn",
    persistSession: true,
    keepAlive: true
  });
  assert.equal(browserAgentUsesVisibleBrowser(visible), true);
  const fallback = browserAgentHeadlessFallbackTask(visible);
  assert.equal(fallback.browserMode, "isolated");
  assert.equal(browserAgentUsesVisibleBrowser(fallback), false);
  assert.equal(fallback.sessionKey, "oms:a.yld365.cn");
  assert.equal(fallback.persistSession, true);
});

test("browser agent defaults to Chinese locale", () => {
  assert.equal(normalizeBrowserAgentTaskRequest({ goal: "打开网页" }).locale, "zh-CN");
  assert.equal(normalizeBrowserAgentTaskRequest({ goal: "Open page", locale: "en-US" }).locale, "en-US");
});

test("browser agent keeps manual auth sessions alive and reuses stable keys", () => {
  const task = normalizeBrowserAgentTaskRequest({
    goal: "打开后台扫码登录",
    startUrl: "https://a.example.cn/login",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "browser-tools"
  });
  assert.equal(task.persistSession, true);
  assert.equal(task.locale, "zh-CN");
  assert.equal(task.browserMode, "isolated");
  assert.equal(browserAgentNeedsManualAuthKeepAlive(task), true);
  assert.equal(browserAgentSessionKey(task, bot), browserAgentSessionKey(task, bot));
  assert.match(browserAgentSessionKey(task, bot), /^bot-1-browser-tools-oc_1-ou_1-ad-hoc-https-a.example.cn-/);
  const chromeTask = normalizeBrowserAgentTaskRequest({ ...task, browserMode: "user-chrome" });
  const managedTask = normalizeBrowserAgentTaskRequest({ ...task, browserMode: "managed-browser" });
  assert.notEqual(browserAgentSessionKey(task, bot), browserAgentSessionKey(chromeTask, bot));
  assert.notEqual(browserAgentSessionKey(task, bot), browserAgentSessionKey(managedTask, bot));
});

test("browser agent does not treat username password captcha login as QR auth wait", () => {
  const task = normalizeBrowserAgentTaskRequest({
    goal: "使用账号 Zhang、密码 Zhang123 登录魔表，识别当前页面验证码后查询报名人数",
    startUrl: "https://f-admin.yld365.cn/login",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "yld365-mobiao-assistant",
    sessionKey: "yld365-mobiao",
    authenticationType: "username-password-captcha",
    authenticationFlow: "captcha-assisted",
    riskPolicy: "read-only"
  });
  assert.equal(task.authenticationFlow, "captcha-assisted");
  assert.equal(task.requiresExternalAuth, false);
  assert.equal(task.keepAlive, false);
  assert.equal(browserAgentNeedsManualAuthKeepAlive(task), false);
  assert.equal(browserAgentRequiresOwnerApproval(task), false);
  assert.equal(browserAgentResultLooksLikeManualAuthWait({
    status: "success",
    summary: "当前页面是登录 - 魔介魔数据，包含账号、密码和验证码输入框。",
    steps: [],
    screenshots: [{ type: "final", path: "/tmp/login.png", caption: "登录页截图" }],
    artifactsDir: "/tmp/qft",
    session: { key: "session", profileDir: "/tmp/profile", keptAlive: true },
    diagnostics: { currentUrl: "https://f-admin.yld365.cn/login", currentTitle: "登录 - 魔介魔数据" }
  } as any, task), false);
});

test("browser agent external auth flag separates QR systems from credential captcha systems", () => {
  const qrTask = normalizeBrowserAgentTaskRequest({
    goal: "打开 OMS 登录页等待企业微信扫码",
    startUrl: "https://a.yld365.cn/login/login",
    authenticationType: "qr-or-manual",
    authenticationFlow: "external-wait",
    riskPolicy: "read-only"
  });
  assert.equal(qrTask.authenticationFlow, "external-wait");
  assert.equal(qrTask.keepAlive, true);
  assert.equal(browserAgentNeedsManualAuthKeepAlive(qrTask), true);
  assert.equal(browserAgentRequiresOwnerApproval(qrTask), true);
  assert.equal(browserAgentResultLooksLikeManualAuthWait({
    status: "success",
    summary: "页面显示企业微信扫码登录二维码，等待用户扫码。",
    steps: [],
    screenshots: [{ type: "final", path: "/tmp/qr.png", caption: "二维码登录页" }],
    artifactsDir: "/tmp/qft",
    session: { key: "session", profileDir: "/tmp/profile", keptAlive: true },
    diagnostics: { currentUrl: "https://a.yld365.cn/login/login", currentTitle: "MJ后台管理系统" }
  } as any, qrTask), true);

  const credentialTask = normalizeBrowserAgentTaskRequest({
    goal: "登录魔表，填写账号密码和当前页面验证码",
    startUrl: "https://f-admin.yld365.cn/login",
    authenticationType: "username-password-captcha",
    authenticationFlow: "captcha-assisted",
    keepAlive: true,
    riskPolicy: "read-only"
  });
  assert.equal(credentialTask.authenticationFlow, "captcha-assisted");
  assert.equal(credentialTask.requiresExternalAuth, false);
  assert.equal(credentialTask.keepAlive, true);
  assert.equal(browserAgentNeedsManualAuthKeepAlive(credentialTask), false);
  assert.equal(browserAgentRequiresOwnerApproval(credentialTask), false);
  assert.equal(browserAgentResultLooksLikeManualAuthWait({
    status: "success",
    summary: "登录页包含账号、密码、验证码输入框，不需要扫码。",
    steps: [],
    screenshots: [{ type: "final", path: "/tmp/login.png", caption: "账号密码验证码登录页" }],
    artifactsDir: "/tmp/qft",
    session: { key: "session", profileDir: "/tmp/profile", keptAlive: true },
    diagnostics: { currentUrl: "https://f-admin.yld365.cn/login", currentTitle: "登录 - 魔介魔数据" }
  } as any, credentialTask), false);
});

test("browser agent stabilizes backoffice sessions by business workflow key instead of origin", () => {
  const first = normalizeBrowserAgentTaskRequest({
    goal: "查看 OMS 菜单，必要时扫码登录",
    startUrl: "https://a.yld365.cn/login",
    sessionKey: "yld365-oms",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "yld365-oms-assistant"
  });
  const second = normalizeBrowserAgentTaskRequest({
    goal: "继续查看 OMS 订单",
    startUrl: "https://login-redirect.example.com/sso/callback",
    sessionKey: "yld365-oms",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "yld365-oms-assistant"
  });
  const otherBusiness = normalizeBrowserAgentTaskRequest({
    goal: "继续查看魔表",
    startUrl: "https://f-admin.yld365.cn/forms",
    sessionKey: "yld365-mobiao",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "yld365-mobiao-assistant"
  });
  assert.equal(first.browserMode, "isolated");
  assert.equal(first.keepAlive, true);
  assert.equal(second.browserMode, "isolated");
  assert.equal(browserAgentSessionKey(first, bot), browserAgentSessionKey(second, bot));
  assert.notEqual(browserAgentSessionKey(first, bot), browserAgentSessionKey(otherBusiness, bot));
  assert.match(browserAgentSessionKey(first, bot), /yld365-oms/);
  assert.doesNotMatch(browserAgentSessionKey(first, bot), /a.yld365.cn/);
});

test("browser agent scopes explicit session keys by requester", () => {
  const first = normalizeBrowserAgentTaskRequest({
    goal: "查看普通网页",
    startUrl: "https://plain.example.com/page",
    sessionKey: "shared-key",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "browser-tools"
  });
  const second = normalizeBrowserAgentTaskRequest({
    goal: "查看普通网页",
    startUrl: "https://plain.example.com/page",
    sessionKey: "shared-key",
    requester: { chatId: "oc_1", senderId: "ou_2" },
    skillId: "browser-tools"
  });
  assert.notEqual(browserAgentSessionKey(first, bot), browserAgentSessionKey(second, bot));
  assert.match(browserAgentSessionKey(first, bot), /^bot-1-browser-tools-oc_1-ou_1-business-shared-key-/);
});

test("browser agent builds deterministic QR continuation tasks", () => {
  const original = normalizeBrowserAgentTaskRequest({
    goal: "打开 OMS 登录页，截图二维码后等待用户扫码。",
    startUrl: "https://a.yld365.cn/login/login",
    browserMode: "isolated",
    sessionKey: "oms:a.yld365.cn",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    keepAlive: true,
    maxSteps: 30
  });
  const continuation = buildBrowserAgentContinuationTask({
    conversationKey: "oc_1:ou_1",
    task: original,
    workspace: "/tmp/qft",
    approvalScope: "scope",
    originalUserText: "用 oms 把手机号 16621041826 的账号变更级别为大区",
    sourceMessageId: "om_1",
    updatedAt: new Date().toISOString()
  }, {
    eventId: "evt_2",
    messageId: "om_2",
    chatId: "oc_1",
    chatType: "group",
    senderId: "ou_1",
    text: "扫码完成了继续",
    messageType: "text",
    createdAt: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    resources: [],
    raw: {}
  });
  assert.equal(isBrowserAgentContinuationConfirmation("扫码完成了继续"), true);
  assert.equal(isBrowserAgentContinuationConfirmation("@_user_1 好了"), true);
  assert.equal(isBrowserAgentContinuationConfirmation("@_user_1 扫码完成"), true);
  assert.equal(isBrowserAgentContinuationConfirmation("@牛马的人生导师 好了"), true);
  assert.equal(isBrowserAgentContinuationConfirmation("@_user_1 确认"), false);
  assert.equal(continuation.startUrl, "https://a.yld365.cn/welcome");
  assert.equal(continuation.sessionKey, "oms:a.yld365.cn");
  assert.equal(continuation.keepAlive, true);
  assert.equal(continuation.manualAuthContinuation, true);
  assert.equal(continuation.requireOwnerApproval, false);
  assert.equal(browserAgentRequiresOwnerApproval(continuation), false);
  assert.equal(continuation.riskPolicy, "confirm-sensitive-actions");
  assert.match(continuation.goal, /复用上一轮浏览器会话/);
  assert.match(continuation.goal, /16621041826/);
  assert.match(continuation.goal, /会员等级变更/);
  assert.equal(continuation.maxSteps, 60);
});

test("browser agent detects sensitive action approval checkpoints and builds a continuation task", () => {
  const task = normalizeBrowserAgentTaskRequest({
    goal: "在 OMS 中把手机号 16621041826 的账号会员级别变更为大区",
    startUrl: "https://a.yld365.cn/welcome",
    sessionKey: "oms:a.yld365.cn",
    keepAlive: true,
    requester: { chatId: "oc_1", senderId: "ou_1" }
  });
  const result = {
    status: "success",
    summary: "已选择目标级别：大区经销商。\n等待Owner确认后，将点击【确认】按钮完成会员级别变更。",
    steps: ["Step 1: 暂停等待Owner确认截图后，点击确认按钮提交变更。"] as any,
    screenshots: [{ type: "final" as const, path: "/tmp/final.png", caption: "最终截图" }],
    artifactsDir: "/tmp/qft",
    session: { key: "session", profileDir: "/tmp/profile", keptAlive: true },
    diagnostics: { currentUrl: "https://a.yld365.cn/user/user_modification" }
  } as any;
  const checkpoint = browserAgentApprovalCheckpoint(result, task);
  assert.ok(checkpoint);
  assert.equal(checkpoint.currentUrl, "https://a.yld365.cn/user/user_modification");
  assert.match(checkpoint.proposedAction, /点击/);
  const summary = browserAgentApprovalOwnerSummary(bot, task, result, checkpoint);
  assert.match(summary, /敏感网页操作/);
  assert.match(summary, /16621041826/);
  const continuation = browserAgentApprovalContinuationTask(task, result, checkpoint);
  assert.equal(continuation.approvalContinuation, true);
  assert.equal(continuation.requireOwnerApproval, false);
  assert.equal(continuation.riskPolicy, "manual-only");
  assert.equal(continuation.startUrl, undefined);
  assert.match(continuation.goal, /上一轮暂停页面：https:\/\/a\.yld365\.cn\/user\/user_modification/);
  assert.match(continuation.goal, /继续完成用户原始目标/);
  assert.match(continuation.goal, /重新搜索、重新填写并完成原始目标/);
  assert.equal(browserAgentApprovalCheckpoint({ ...result, summary: "等待Owner确认后，将点击确认。"} as any, continuation), null);
});

test("browser agent does not turn QR login waiting into sensitive action approval", () => {
  const task = normalizeBrowserAgentTaskRequest({
    goal: "在 OMS 中把手机号 16621041826 的账号会员级别变更为大区",
    startUrl: "https://a.yld365.cn",
    keepAlive: true,
    requester: { chatId: "oc_1", senderId: "ou_1" }
  });
  const result = {
    status: "success",
    summary: [
      "当前页面显示的是赢丽多OMS后台管理系统的企业微信扫码登录页面。",
      "页面上有一个二维码，需要使用企业微信扫描此二维码进行登录。",
      "登录成功后将继续执行会员调整。",
      "涉及会员等级变更的敏感操作，在最终确认保存前会暂停并截图，等待Owner确认后再执行。"
    ].join("\n"),
    steps: [],
    screenshots: [{ type: "final" as const, path: "/tmp/qr.png", caption: "二维码登录页面" }],
    artifactsDir: "/tmp/qft",
    session: { key: "session", profileDir: "/tmp/profile", keptAlive: true },
    diagnostics: { currentUrl: "https://a.yld365.cn/login/login", currentTitle: "MJ后台管理系统" }
  } as any;
  assert.equal(browserAgentApprovalCheckpoint(result, task), null);
});

test("browser agent recognizes early manual auth result as releasable runner output", () => {
  assert.equal(browserAgentResultIsEarlyManualAuthReturn({
    status: "success",
    diagnostics: { earlyManualAuthReturn: true }
  }), true);
  assert.equal(browserAgentResultIsEarlyManualAuthReturn({
    status: "success",
    diagnostics: { earlyManualAuthReturn: false }
  }), false);
  assert.equal(browserAgentResultIsEarlyManualAuthReturn({
    status: "failed",
    diagnostics: { earlyManualAuthReturn: true }
  }), false);
});

test("visible browser requires explicit user wording", () => {
  assert.equal(browserAgentUserExplicitlyAllowsVisibleBrowser("帮我看看 OMS 菜单"), false);
  assert.equal(browserAgentUserExplicitlyAllowsVisibleBrowser("用内置浏览器打开这个网站查一下"), true);
  assert.equal(browserAgentUserExplicitlyAllowsVisibleBrowser("拉起 Chrome 帮我操作后台"), true);
  assert.equal(browserAgentUserExplicitlyAllowsVisibleBrowser("不要用 headless，打开可见浏览器"), true);
});

test("owner summary includes browser mode and screenshot expectation", () => {
  const summary = browserAgentOwnerSummary(bot, normalizeBrowserAgentTaskRequest({ goal: "根据手册操作", browserMode: "user-chrome" }));
  assert.match(summary, /不要操作电脑/);
  assert.match(summary, /拒绝时不会拒绝任务本身/);
  assert.match(summary, /截图/);
  assert.match(browserAgentOwnerSummary(bot, normalizeBrowserAgentTaskRequest({ goal: "查看政务网站", browserMode: "managed-browser" })), /托管浏览器/);
});

test("browser agent reports unavailable when no complete model provider exists", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "qft-browser-agent-"));
  const c = config();
  c.model.apiKey = "";
  c.model.providers = [];
  const result = await runBrowserAgentTask(c, { goal: "打开网页并截图" }, { bot, workspace });
  assert.equal(result.status, "unavailable");
  assert.match(result.summary, /MODEL PROVIDER/);
});
