import assert from "node:assert/strict";
import test from "node:test";
import { matchFastWorkflow, normalizeFastWorkflows, renderFastWorkflowTemplate } from "../fast-workflows.js";
import type { BotConfig } from "../types.js";

const bot: BotConfig = {
  id: "front-desk", name: "前台", enabled: true, provider: "lark", cliPath: "", profile: "", appId: "", appSecret: "",
  receiveIdentity: "bot", replyIdentity: "bot", eventTypes: [], skillNames: [], pendingReaction: "OnIt", ownerOpenId: ""
};

test("高速工作流优先命中显式命令，并按优先级解决关键词", () => {
  const workflows = normalizeFastWorkflows([{
    id: "hotel-checkin", name: "酒店签到", enabled: true, botIds: ["front-desk"], priority: 200,
    triggers: { commands: ["checkin"], keywords: ["签到"] }, action: { type: "reply", replyTemplate: "ok" }
  }, {
    id: "generic", name: "通用", enabled: true, botIds: ["front-desk"], priority: 100,
    triggers: { keywords: ["签到"] }, action: { type: "reply", replyTemplate: "generic" }
  }], new Set([bot.id]));
  const command = matchFastWorkflow(workflows, bot, { text: "/checkin 1208", chatId: "oc_1", chatType: "group" });
  assert.equal(command.status, "matched");
  assert.equal(command.status === "matched" && command.workflow.id, "hotel-checkin");
  assert.equal(command.status === "matched" && command.commandArgs, "1208");
  const keyword = matchFastWorkflow(workflows, bot, { text: "我要签到", chatId: "oc_1", chatType: "group" });
  assert.equal(keyword.status, "matched");
  assert.equal(keyword.status === "matched" && keyword.workflow.id, "hotel-checkin");
});

test("同优先级高速工作流阻断，未绑定 Bot 的规则不会路由", () => {
  const workflows = normalizeFastWorkflows([{
    id: "one", name: "一", botIds: ["front-desk"], priority: 100, triggers: { keywords: ["签到"] }, action: { type: "reply", replyTemplate: "one" }
  }, {
    id: "two", name: "二", botIds: ["front-desk"], priority: 100, triggers: { keywords: ["签到"] }, action: { type: "reply", replyTemplate: "two" }
  }, {
    id: "other-bot", name: "其他", botIds: ["other"], priority: 500, triggers: { keywords: ["签到"] }, action: { type: "reply", replyTemplate: "other" }
  }], new Set(["front-desk", "other"]));
  const result = matchFastWorkflow(workflows, bot, { text: "签到", chatId: "oc_1", chatType: "group" });
  assert.equal(result.status, "ambiguous");
  assert.equal(result.status === "ambiguous" && result.workflows.length, 2);
});

test("高速工作流模板仅替换白名单变量", () => {
  assert.equal(renderFastWorkflowTemplate("{{botName}} / {{commandArgs}} / {{unknown}}", {
    botName: "前台", workflowName: "签到", messageText: "", commandArgs: "1208", resourceCount: 2
  }), "前台 / 1208 / {{unknown}}");
});

test("未包含指令的单独图片消息不会误命中签到关键词", () => {
  const workflows = normalizeFastWorkflows([{
    id: "hotel-checkin", name: "酒店签到", enabled: true, botIds: ["front-desk"], priority: 200,
    triggers: { commands: ["check"], keywords: ["签到"] }, action: { type: "reply", replyTemplate: "ok" }
  }], new Set([bot.id]));
  const result = matchFastWorkflow(workflows, bot, {
    text: "[post 消息]",
    chatId: "oc_1",
    chatType: "group",
    resources: [{ type: "image" }]
  });
  assert.equal(result.status, "none");
});
