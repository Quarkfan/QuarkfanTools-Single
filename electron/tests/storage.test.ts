import assert from "node:assert/strict";
import { access, mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { workspaceSessionId } from "../conversation.js";
import { clearExpiredCustomAppArtifactStorage, clearMessageCursorStorage, clearSelectedCustomAppArtifactStorage, clearSelectedSessionStorage, storageSessionDetailsByChat, storageStats } from "../storage.js";
import type { AppConfig } from "../types.js";

test("storage tracks and clears expired custom app artifacts", async () => {
  const botId = `storage-artifact-${Date.now()}`;
  const conversationKey = "chat:user";
  const appId = "template.wechat-draft-assistant";
  const root = path.resolve("bots", botId, "sessions", workspaceSessionId(conversationKey), "apps", appId);
  const stateRoot = path.resolve("state", "bots", botId);
  await mkdir(root, { recursive: true });
  await mkdir(stateRoot, { recursive: true });
  await writeFile(path.join(stateRoot, "sessions.json"), `${JSON.stringify({
    [conversationKey]: {
      sessionId: "claude-session",
      updatedAt: new Date().toISOString(),
      messageIds: []
    }
  }, null, 2)}\n`);
  const imagePath = path.join(root, "wechat-list.png");
  await writeFile(imagePath, "screenshot");
  const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  await utimes(imagePath, old, old);
  await utimes(root, old, old);
  const config = testConfig(1);
  let stats = await storageStats(config);
  const artifact = stats.customAppArtifacts.find((item) => item.botId === botId && item.appId === appId);
  assert.ok(artifact);
  assert.equal(artifact.fileCount, 1);
  await clearExpiredCustomAppArtifactStorage(testConfig(1));
  stats = await storageStats(config);
  assert.equal(stats.customAppArtifacts.some((item) => item.botId === botId && item.appId === appId), false);
  await rm(path.resolve("bots", botId), { recursive: true, force: true });
  await rm(path.resolve("state", "bots", botId), { recursive: true, force: true });
});

test("storage tracks and clears message backfill cursors", async () => {
  const botId = `storage-cursor-${Date.now()}`;
  const stateRoot = path.resolve("state", "bots", botId);
  await mkdir(stateRoot, { recursive: true });
  await writeFile(path.join(stateRoot, "message-cursors.json"), JSON.stringify({
    oc_1: {
      chatId: "oc_1",
      chatType: "group",
      lastSeenAt: new Date().toISOString(),
      lastMessageId: "om_1"
    }
  }));
  let stats = await storageStats(testConfig(7));
  assert.ok(stats.messageCursorBytes > 0);
  await clearMessageCursorStorage();
  stats = await storageStats(testConfig(7));
  assert.equal(stats.messageCursorBytes, 0);
  await rm(path.resolve("state", "bots", botId), { recursive: true, force: true });
});

test("storage clears selected custom app artifacts without removing unselected workspaces", async () => {
  const botId = `storage-selected-artifact-${Date.now()}`;
  const conversationKey = "chat:user";
  const stateRoot = path.resolve("state", "bots", botId);
  await mkdir(stateRoot, { recursive: true });
  await writeFile(path.join(stateRoot, "sessions.json"), `${JSON.stringify({
    [conversationKey]: {
      sessionId: "claude-session",
      updatedAt: new Date().toISOString(),
      messageIds: []
    }
  }, null, 2)}\n`);
  for (const appId of ["template.wechat-draft-assistant", "template.other-app"]) {
    const root = path.resolve("bots", botId, "sessions", workspaceSessionId(conversationKey), "apps", appId);
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "artifact.json"), appId);
  }

  let stats = await storageStats(testConfig(7));
  const selected = stats.customAppArtifacts.find((item) => item.botId === botId && item.appId === "template.wechat-draft-assistant");
  assert.ok(selected);
  const removed = await clearSelectedCustomAppArtifactStorage([selected.id]);
  assert.equal(removed, 1);
  stats = await storageStats(testConfig(7));
  assert.equal(stats.customAppArtifacts.some((item) => item.botId === botId && item.appId === "template.wechat-draft-assistant"), false);
  assert.equal(stats.customAppArtifacts.some((item) => item.botId === botId && item.appId === "template.other-app"), true);

  await rm(path.resolve("bots", botId), { recursive: true, force: true });
  await rm(path.resolve("state", "bots", botId), { recursive: true, force: true });
});

test("storage clears selected sessions and closes browser agent session metadata first", async () => {
  const botId = `storage-selected-session-${Date.now()}`;
  const conversationKey = "oc_1:ou_1";
  const stateRoot = path.resolve("state", "bots", botId);
  const workspace = path.resolve("bots", botId, "sessions", workspaceSessionId(conversationKey));
  await mkdir(path.join(workspace, ".browser-agent-sessions", "browser-session"), { recursive: true });
  await mkdir(stateRoot, { recursive: true });
  await writeFile(path.join(stateRoot, "sessions.json"), `${JSON.stringify({
    [conversationKey]: {
      sessionId: "claude-session",
      updatedAt: new Date().toISOString(),
      messageIds: []
    }
  }, null, 2)}\n`);
  await writeFile(path.join(workspace, ".browser-agent-sessions", "browser-session", "session.json"), `${JSON.stringify({
    key: "browser-session",
    profileDir: path.join(workspace, ".browser-agent-sessions", "browser-session", "profile"),
    pid: null,
    keptAlive: true
  }, null, 2)}\n`);

  const selected = (await storageStats(testConfig(7))).sessions.find((item) => item.botId === botId);
  assert.ok(selected);
  assert.equal(await clearSelectedSessionStorage([selected.id]), 1);
  await assert.rejects(access(workspace));
  const sessions = await readFile(path.join(stateRoot, "sessions.json"), "utf8").catch(() => "{}");
  assert.equal(sessions.trim(), "{}");

  await rm(path.resolve("bots", botId), { recursive: true, force: true });
  await rm(path.resolve("state", "bots", botId), { recursive: true, force: true });
});

test("storage matches local sessions by lark chat id", async () => {
  const botId = `storage-chat-${Date.now()}`;
  const stateRoot = path.resolve("state", "bots", botId);
  const workspaceRoot = path.resolve("bots", botId);
  await mkdir(stateRoot, { recursive: true });
  await mkdir(path.join(workspaceRoot, "sessions", workspaceSessionId("oc_1:ou_1")), { recursive: true });
  await mkdir(path.join(workspaceRoot, "sessions", workspaceSessionId("oc_1:ou_2")), { recursive: true });
  await writeFile(path.join(stateRoot, "sessions.json"), `${JSON.stringify({
    "oc_1:ou_1": {
      sessionId: "claude-session-1",
      updatedAt: new Date().toISOString(),
      messageIds: ["om_1"],
      transcript: [{ time: new Date().toISOString(), messageId: "om_1", user: "hello", assistant: "world" }]
    },
    "oc_1:ou_2": {
      sessionId: "claude-session-2",
      updatedAt: new Date().toISOString(),
      messageIds: ["om_2"],
      transcript: [{ time: new Date().toISOString(), messageId: "om_2", user: "hi", assistant: "there" }]
    },
    "oc_2:ou_1": {
      sessionId: "claude-session-3",
      updatedAt: new Date().toISOString(),
      messageIds: ["om_3"]
    }
  }, null, 2)}\n`);

  const details = await storageSessionDetailsByChat(botId, "oc_1");
  assert.equal(details.length, 2);
  assert.deepEqual(new Set(details.map((detail) => detail.conversationKey)), new Set(["oc_1:ou_1", "oc_1:ou_2"]));

  await rm(workspaceRoot, { recursive: true, force: true });
  await rm(path.resolve("state", "bots", botId), { recursive: true, force: true });
});

function testConfig(retentionDays: number): AppConfig {
  return {
    bots: [],
    mcpServers: [],
    ui: { theme: "system" },
    skillMarket: { enabled: false, repositoryUrl: "", branch: "main", token: "" },
    model: {
      providerId: "anthropic",
      providerName: "Claude Compatible",
      baseUrl: "",
      model: "",
      apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
      apiKey: "",
      multimodalEnabled: true
    },
    runtime: {
      sandbox: "workspace-write",
      approvalPolicy: "never",
      maxConcurrentTasks: 2,
      maxAgentTurns: 60,
      customAppArtifacts: { autoCleanup: false, retentionDays },
      customAppReplyProcessing: { mode: "raw", prompt: "", maxInputChars: 12000 }
    }
  };
}
