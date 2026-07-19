import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { browserAgentApprovalCheckpoint, browserAgentApprovalContinuationTask, browserAgentApprovalOwnerSummary, browserAgentHeadlessFallbackTask, browserAgentNeedsManualAuthKeepAlive, browserAgentOwnerSummary, browserAgentRequiresOwnerApproval, browserAgentSessionKey, browserAgentUserExplicitlyAllowsVisibleBrowser, browserAgentUsesVisibleBrowser, normalizeBrowserAgentTaskRequest, runBrowserAgentTask } from "../browser-agent.js";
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
  const task = parseBrowserAgentTask('BROWSER_AGENT_TASK: {"goal":"根据操作手册配置后台","browserMode":"user-chrome","artifacts":["screenshots","steps"]}');
  assert.equal(task?.goal, "根据操作手册配置后台");
  assert.equal(task?.browserMode, "user-chrome");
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
  assert.match(browserAgentSessionKey(task, bot), /^bot-1-browser-tools-oc_1-ou_1-https-a.example.cn-/);
  const chromeTask = normalizeBrowserAgentTaskRequest({ ...task, browserMode: "user-chrome" });
  const managedTask = normalizeBrowserAgentTaskRequest({ ...task, browserMode: "managed-browser" });
  assert.notEqual(browserAgentSessionKey(task, bot), browserAgentSessionKey(chromeTask, bot));
  assert.notEqual(browserAgentSessionKey(task, bot), browserAgentSessionKey(managedTask, bot));
});

test("browser agent stabilizes OMS backoffice sessions by origin", () => {
  const first = normalizeBrowserAgentTaskRequest({
    goal: "查看 OMS 菜单，必要时扫码登录",
    startUrl: "https://a.yld365.cn/login",
    sessionKey: "oms",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "browser-tools"
  });
  const second = normalizeBrowserAgentTaskRequest({
    goal: "继续查看 OMS 订单",
    startUrl: "https://a.yld365.cn/orders",
    sessionKey: "yld365-retail-oms-random-model-key",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "browser-tools"
  });
  assert.equal(first.browserMode, "isolated");
  assert.equal(first.keepAlive, true);
  assert.equal(second.browserMode, "isolated");
  assert.equal(browserAgentSessionKey(first, bot), browserAgentSessionKey(second, bot));
  assert.match(browserAgentSessionKey(first, bot), /a.yld365.cn/);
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
  assert.equal(continuation.startUrl, "https://a.yld365.cn/user/user_modification");
  assert.match(continuation.goal, /只点击一次/);
  assert.equal(browserAgentApprovalCheckpoint({ ...result, summary: "等待Owner确认后，将点击确认。"} as any, continuation), null);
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
