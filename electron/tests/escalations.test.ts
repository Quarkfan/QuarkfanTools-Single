import assert from "node:assert/strict";
import test from "node:test";
import { ownerDecision, parseEscalation } from "../escalation-protocol.js";
import { escalationCard, validateOwnerRecipient, type PendingEscalation } from "../escalations.js";
import type { BotConfig, LarkMessage } from "../types.js";

const bot: BotConfig = {
  id: "bot-1",
  name: "客服 Bot",
  enabled: true,
  provider: "lark",
  cliPath: "",
  profile: "",
  appId: "cli_app",
  appSecret: "secret",
  receiveIdentity: "bot",
  replyIdentity: "bot",
  eventTypes: [],
  skillNames: [],
  pendingReaction: "",
  ownerOpenId: "ou_owner"
};

function message(text: string): LarkMessage {
  return {
    eventId: "evt",
    messageId: "om",
    chatId: "oc",
    chatType: "p2p",
    senderId: "ou_owner",
    messageType: "text",
    text,
    resources: [],
    receivedAt: new Date().toISOString(),
    raw: {}
  };
}

test("parses a structured owner escalation", () => {
  const request = parseEscalation('OWNER_ESCALATION: {"type":"approval","summary":"需要批准退款"}');
  assert.equal(request?.type, "approval");
  assert.equal(request?.summary, "需要批准退款");
  assert.ok(request?.id);
});

test("parses owner decisions", () => {
  assert.deepEqual(ownerDecision(message("/owner abc123 通过")), { id: "abc123", response: "Owner 已通过该授权请求。" });
  assert.deepEqual(ownerDecision(message("/owner abc123 回复 请联系运营同事")), { id: "abc123", response: "请联系运营同事" });
});

test("builds Feishu-compatible owner escalation card elements", () => {
  const request: PendingEscalation = {
    id: "abc123",
    type: "approval",
    summary: "需要批准浏览器 Agent 执行",
    messageId: "om",
    senderId: "ou_user",
    createdAt: new Date().toISOString()
  };
  const card = escalationCard(bot, request) as { elements: Array<{ tag: string; text?: { tag: string; content: string } }> };
  assert.equal(card.elements[0]?.tag, "div");
  assert.equal(card.elements[0]?.text?.tag, "lark_md");
  assert.equal(card.elements[1]?.tag, "hr");
  assert.equal(card.elements[2]?.tag, "div");
  assert.equal(card.elements[2]?.text?.tag, "lark_md");
  assert.ok(!card.elements.some((element) => element.tag === "markdown"));
});

test("validates lark owner recipient before sending card", () => {
  assert.equal(validateOwnerRecipient(bot), null);
  assert.match(validateOwnerRecipient({ ...bot, ownerOpenId: "" }) ?? "", /未配置/);
  assert.match(validateOwnerRecipient({ ...bot, ownerOpenId: "user_123" }) ?? "", /ou_/);
  assert.match(validateOwnerRecipient({ ...bot, ownerOpenId: "dean@example.com" }) ?? "", /ou_/);
});
