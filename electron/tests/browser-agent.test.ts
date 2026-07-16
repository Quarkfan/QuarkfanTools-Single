import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { browserAgentNeedsManualAuthKeepAlive, browserAgentOwnerSummary, browserAgentRequiresOwnerApproval, browserAgentSessionKey, normalizeBrowserAgentTaskRequest, runBrowserAgentTask } from "../browser-agent.js";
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

test("browser agent requires owner approval for user chrome and sensitive goals", () => {
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "只读查看页面", browserMode: "isolated" })), false);
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "打开用户浏览器查看后台", browserMode: "user-chrome" })), true);
  assert.equal(browserAgentRequiresOwnerApproval(normalizeBrowserAgentTaskRequest({ goal: "填写表单并提交", browserMode: "isolated" })), true);
});

test("browser agent keeps manual auth sessions alive and reuses stable keys", () => {
  const task = normalizeBrowserAgentTaskRequest({
    goal: "打开后台扫码登录",
    startUrl: "https://a.example.cn/login",
    requester: { chatId: "oc_1", senderId: "ou_1" },
    skillId: "browser-tools"
  });
  assert.equal(task.persistSession, true);
  assert.equal(browserAgentNeedsManualAuthKeepAlive(task), true);
  assert.equal(browserAgentSessionKey(task, bot), browserAgentSessionKey(task, bot));
  assert.match(browserAgentSessionKey(task, bot), /^bot-1-browser-tools-oc_1-ou_1-/);
});

test("owner summary includes user chrome warning and screenshot expectation", () => {
  const summary = browserAgentOwnerSummary(bot, normalizeBrowserAgentTaskRequest({ goal: "根据手册操作", browserMode: "user-chrome" }));
  assert.match(summary, /不要操作电脑/);
  assert.match(summary, /截图/);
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
