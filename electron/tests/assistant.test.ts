import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { applySystemAssistantDraft, deleteSystemAssistantChat, sendSystemAssistantMessage, systemAssistantState } from "../assistant.js";
import type { AppConfig } from "../types.js";

function config(): AppConfig {
  return {
    bots: [{
      id: "bot-1",
      name: "测试 Bot",
      enabled: true,
      provider: "lark",
      cliPath: "",
      profile: "",
      appId: "cli_test",
      appSecret: "secret",
      receiveIdentity: "bot",
      replyIdentity: "bot",
      eventTypes: ["im.message.receive_v1"],
      skillNames: ["yld365-oms-assistant"],
      capabilityRefs: [],
      commandBindings: [],
      scheduledTasks: [],
      pendingReaction: "OnIt",
      ownerOpenId: ""
    }],
    mcpServers: [],
    ui: { theme: "system" },
    skillMarket: { enabled: false, repositoryUrl: "", branch: "main", token: "" },
    model: {
      providerId: "openai",
      providerName: "OpenAI Compatible",
      baseUrl: "https://api.example/v1",
      model: "gpt-assistant",
      apiKeyEnv: "OPENAI_API_KEY",
      apiKey: "key",
      compatibilityMode: "openai",
      multimodalEnabled: true,
      providers: [{
        id: "openai",
        name: "OpenAI Compatible",
        baseUrl: "https://api.example/v1",
        model: "gpt-assistant",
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

async function withTempProject<T>(fn: () => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "qft-assistant-"));
  const previous = process.cwd();
  process.chdir(root);
  try {
    return await fn();
  } finally {
    process.chdir(previous);
    await rm(root, { recursive: true, force: true });
  }
}

test("answers configuration questions without creating drafts", async () => {
  await withTempProject(async () => {
    const response = await sendSystemAssistantMessage(config(), { text: "当前系统有哪些 Bot、模型 Provider 和 OAuth scope？" });

    assert.equal(response.drafts.length, 0);
    assert.match(response.message.text, /测试 Bot/);
    assert.match(response.message.text, /OpenAI Compatible/);
    const state = await systemAssistantState();
    assert.equal(state.drafts.length, 0);
    assert.equal(state.chats.length, 1);
  });
});

test("suggests controlled navigation actions", async () => {
  await withTempProject(async () => {
    const response = await sendSystemAssistantMessage(config(), { text: "打开测试 Bot 的 OAuth 权限配置页面" });

    assert.equal(response.drafts.length, 0);
    const action = response.message.navigationActions?.find((item) => item.id === "config-bots");
    assert.ok(action);
    assert.deepEqual(action.target, { view: "config", section: "bots", botId: "bot-1" });
  });
});

test("creates and applies independent config drafts", async () => {
  await withTempProject(async () => {
    const response = await sendSystemAssistantMessage(config(), { text: "给测试 Bot 增加 base:record:read，并创建 /oms 命令调用 yld365-oms-assistant" });

    assert.equal(response.drafts.length, 1);
    const draft = response.drafts[0];
    assert.equal(draft.kind, "config");
    assert.equal(draft.changes.length, 2);
    const next = await applySystemAssistantDraft(config(), draft.id);
    const bot = next.bots[0];
    assert.ok(bot.oauthScopes?.includes("base:record:read"));
    assert.equal(bot.commandBindings?.[0]?.name, "oms");
    assert.equal(bot.commandBindings?.[0]?.target.capability.id, "yld365-oms-assistant");
  });
});

test("deletes assistant chats without deleting config drafts", async () => {
  await withTempProject(async () => {
    const response = await sendSystemAssistantMessage(config(), { text: "给测试 Bot 增加 base:record:read" });
    assert.equal((await systemAssistantState()).chats.length, 1);
    assert.equal((await systemAssistantState()).drafts.length, 1);

    const state = await deleteSystemAssistantChat(response.chatId);

    assert.equal(state.chats.length, 0);
    assert.equal(state.drafts.length, 1);
  });
});
