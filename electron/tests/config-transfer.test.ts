import assert from "node:assert/strict";
import test from "node:test";
import { buildFullConfigExportBundle, FULL_CONFIG_EXPORT_FORMAT, parseFullConfigImport } from "../config-transfer.js";
import type { AppConfig } from "../types.js";

const base: AppConfig = {
  bots: [],
  mcpServers: [],
  ui: { theme: "system" },
  skillMarket: {
    enabled: false,
    repositoryUrl: "",
    branch: "main",
    token: ""
  },
  model: {
    providerId: "anthropic",
    providerName: "Claude Compatible",
    baseUrl: "",
    model: "",
    apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
    apiKey: "",
    multimodalEnabled: true,
    providers: [{
      id: "anthropic",
      name: "Claude Compatible",
      baseUrl: "",
      model: "",
      apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
      apiKey: "",
      multimodalEnabled: true,
      enabled: true
    }],
    strategy: {
      mode: "round-robin",
      failoverOnFailure: false
    }
  },
  runtime: {
    sandbox: "workspace-write",
    approvalPolicy: "never",
    maxConcurrentTasks: 2,
    maxAgentTurns: 60
  }
};

test("builds full config export without redacting secrets or scheduled tasks", () => {
  const config: AppConfig = {
    ...base,
    skillMarket: {
      enabled: true,
      repositoryUrl: "https://example.com/skills.git",
      branch: "main",
      token: "market-token"
    },
    model: {
      ...base.model,
      apiKey: "model-key",
      providers: [{
        id: "p1",
        name: "Provider",
        baseUrl: "https://model.example",
        model: "claude",
        apiKeyEnv: "MODEL_KEY",
        apiKey: "provider-key",
        multimodalEnabled: true,
        enabled: true
      }]
    },
    mcpServers: [{
      id: "mcp-1",
      name: "MCP",
      enabled: true,
      transport: "stdio",
      command: "node",
      args: ["server.js"],
      env: [{ name: "MCP_TOKEN", value: "mcp-token", secret: true }]
    }],
    bots: [{
      id: "bot-1",
      name: "Bot",
      enabled: true,
      provider: "lark",
      cliPath: "",
      profile: "bot-profile",
      appId: "cli_app",
      appSecret: "app-secret",
      receiveIdentity: "bot",
      replyIdentity: "bot",
      eventTypes: ["im.message.receive_v1"],
      skillNames: ["skill-a"],
      capabilityRefs: [{ kind: "mcp", id: "mcp-1", enabled: true, policy: { allowScheduledUse: true } }],
      commandBindings: [{
        name: "daily",
        enabled: true,
        target: { type: "capability", capability: { kind: "skill", id: "skill-a" } },
        promptTemplate: "{{args}}"
      }],
      scheduledTasks: [{
        id: "task-1",
        botId: "bot-1",
        enabled: true,
        name: "日报",
        schedule: { type: "daily", timezone: "Asia/Shanghai", timeOfDay: "09:30" },
        target: { type: "command", commandName: "daily", prompt: "生成日报" },
        delivery: { type: "chat", chatId: "oc_chat" },
        retry: { maxRetries: 2, delayMinutes: 5 }
      }],
      deliveryRoutes: [{
        id: "route-1",
        enabled: true,
        provider: "lark",
        chatId: "oc_route",
        mode: "copy-final-reply"
      }],
      pendingReaction: "OnIt",
      ownerOpenId: "ou_owner"
    }]
  };

  const bundle = buildFullConfigExportBundle(config, "2.2.7-test", "2026-07-14T00:00:00.000Z");

  assert.equal(bundle.format, FULL_CONFIG_EXPORT_FORMAT);
  assert.equal(bundle.config.model.apiKey, "model-key");
  assert.equal(bundle.config.model.providers?.[0]?.apiKey, "provider-key");
  assert.equal(bundle.config.skillMarket.token, "market-token");
  assert.equal(bundle.config.mcpServers[0]?.env[0]?.value, "mcp-token");
  assert.equal(bundle.config.bots[0]?.appSecret, "app-secret");
  assert.equal(bundle.config.bots[0]?.scheduledTasks?.[0]?.delivery.chatId, "oc_chat");
  assert.match(bundle.includes.join("\n"), /定时任务/);
  assert.match(bundle.excludes.join("\n"), /OAuth/);
});

test("imports full config export bundle and normalizes defaults", () => {
  const imported = parseFullConfigImport({
    format: FULL_CONFIG_EXPORT_FORMAT,
    config: {
      bots: [{
        id: "bot-1",
        name: "Bot",
        enabled: true,
        appId: "cli_app",
        appSecret: "secret",
        skillNames: ["skill-a"],
        scheduledTasks: []
      }]
    }
  }, base);

  assert.equal(imported.bots.length, 1);
  assert.equal(imported.bots[0]?.appSecret, "secret");
  assert.equal(imported.bots[0]?.pendingReaction, "OnIt");
  assert.deepEqual(imported.bots[0]?.capabilityRefs, []);
  assert.equal(imported.model.providers?.[0]?.id, "anthropic");
});
