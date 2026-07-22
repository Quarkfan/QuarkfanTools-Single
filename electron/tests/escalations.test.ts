import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import test from "node:test";
import { ownerDecision, parseEscalation } from "../escalation-protocol.js";
import { browserAgentApprovalScope, escalationCard, escalationText, formatBrowserAgentResult, getValidOwnerApprovalGrant, grantOwnerApproval, ownerEscalationIdempotencyKey, validateOwnerRecipient, type PendingEscalation } from "../escalations.js";
import { botStateRoot } from "../paths.js";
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
  const card = escalationCard(bot, request) as { elements: Array<{ tag: string; text?: { tag: string; content: string }; actions?: Array<{ value?: { qft_owner_command?: string } }> }> };
  assert.equal(card.elements[0]?.tag, "div");
  assert.equal(card.elements[0]?.text?.tag, "plain_text");
  assert.equal(card.elements[1]?.tag, "div");
  assert.equal(card.elements[1]?.text?.tag, "plain_text");
  assert.equal(card.elements[2]?.tag, "hr");
  assert.equal(card.elements[3]?.tag, "div");
  assert.equal(card.elements[3]?.text?.tag, "plain_text");
  assert.equal(card.elements[4]?.tag, "action");
  assert.equal(card.elements[4]?.actions?.[0]?.value?.qft_owner_command, "/owner abc123 通过");
  assert.equal(card.elements[4]?.actions?.[1]?.value?.qft_owner_command, "/owner abc123 拒绝");
  assert.ok(!card.elements.some((element) => element.tag === "markdown"));
  assert.ok(!JSON.stringify(card).includes("`"));
});

test("validates lark owner recipient before sending card", () => {
  assert.equal(validateOwnerRecipient(bot), null);
  assert.match(validateOwnerRecipient({ ...bot, ownerOpenId: "" }) ?? "", /未配置/);
  assert.match(validateOwnerRecipient({ ...bot, ownerOpenId: "user_123" }) ?? "", /ou_/);
  assert.match(validateOwnerRecipient({ ...bot, ownerOpenId: "dean@example.com" }) ?? "", /ou_/);
});

test("builds owner escalation text fallback with decision command", () => {
  const request: PendingEscalation = {
    id: "abc123",
    type: "approval",
    summary: "浏览器 Agent 请求访问客户系统",
    messageId: "om",
    senderId: "ou_user",
    createdAt: new Date().toISOString()
  };
  const text = escalationText(bot, request);
  assert.match(text, /客服 Bot 请求人工授权/);
  assert.match(text, /请求编号：abc123/);
  assert.match(text, /\/owner abc123 通过/);
  assert.match(text, /\/owner abc123 拒绝/);
});

test("keeps owner escalation idempotency key within Feishu uuid limit", () => {
  const request: PendingEscalation = {
    id: "abc12345",
    type: "approval",
    summary: "浏览器 Agent 请求访问客户系统",
    messageId: "om",
    senderId: "ou_user",
    createdAt: new Date().toISOString()
  };
  const uuidBot = { ...bot, id: "0238f63d-15eb-4595-bbaf-5115ac13e968" };
  const cardKey = ownerEscalationIdempotencyKey(uuidBot, request);
  const textKey = ownerEscalationIdempotencyKey(uuidBot, request, "-text");
  assert.ok(cardKey.length <= 50);
  assert.ok(textKey.length <= 50);
  assert.match(cardKey, /^own-[a-f0-9]{12}-abc12345$/);
});

test("browser agent result hides local artifact paths from user replies", () => {
  const text = formatBrowserAgentResult({
    status: "success",
    summary: "已完成查询。",
    steps: [],
    screenshots: [{ type: "final", path: "/Users/dean/state/final.png", caption: "最终截图" }],
    summaryVideo: {
      path: "/Users/dean/state/browser-agent-summary.mp4",
      coverPath: "/Users/dean/state/browser-agent-summary-cover.jpg",
      caption: "过程视频"
    },
    artifactsDir: "/Users/dean/state/.browser-agent/run",
    session: {
      key: "nmpa-session",
      profileDir: "/Users/dean/state/profile",
      browserMode: "managed-browser"
    }
  }, { summaryVideoSent: true, loginScreenshotSent: true });
  assert.match(text, /扫码\/登录截图已发送/);
  assert.match(text, /扫码\/登录完成后继续/);
  assert.doesNotMatch(text, /操作过程视频已发送/);
  assert.doesNotMatch(text, /产物目录|截图产物|\/Users\/dean|browser-agent-summary\.mp4|final\.png/);
});

test("browser agent result hides delivery-layer noise from browser summaries", () => {
  const text = formatBrowserAgentResult({
    status: "success",
    summary: [
      "已成功打开登录页面。",
      "无法通过飞书发送给用户",
      "原因：当前环境没有飞书登录凭据，无法自动登录飞书并发送消息。",
      "请提供飞书账号信息，或手动将上述PDF文件发送给用户。"
    ].join("\n"),
    steps: [],
    screenshots: [{ type: "final", path: "/Users/dean/state/final.png", caption: "最终截图" }],
    artifactsDir: "/Users/dean/state/.browser-agent/run"
  }, { loginScreenshotSent: true });
  assert.match(text, /扫码\/登录截图已发送/);
  assert.doesNotMatch(text, /已成功打开登录页面/);
  assert.doesNotMatch(text, /飞书登录凭据|提供飞书账号|手动将.*发送给用户|无法通过飞书发送/);
});

test("browser agent result keeps video failures path-free", () => {
  const text = formatBrowserAgentResult({
    status: "success",
    summary: "已完成查询。",
    steps: [],
    screenshots: [{ type: "final", path: "/Users/dean/state/final.png", caption: "最终截图" }],
    summaryVideo: {
      path: "/Users/dean/state/browser-agent-summary.mp4",
      coverPath: "/Users/dean/state/browser-agent-summary-cover.jpg",
      caption: "过程视频"
    },
    artifactsDir: "/Users/dean/state/.browser-agent/run"
  }, { summaryVideoSent: false });
  assert.match(text, /自动发送失败/);
  assert.doesNotMatch(text, /产物目录|截图产物|\/Users\/dean|browser-agent-summary\.mp4|final\.png/);
});

test("browser agent result can suppress summary video wording", () => {
  const text = formatBrowserAgentResult({
    status: "success",
    summary: "已完成查询。",
    steps: [],
    screenshots: [{ type: "final", path: "/Users/dean/state/final.png", caption: "最终截图" }],
    summaryVideo: {
      path: "/Users/dean/state/browser-agent-summary.mp4",
      coverPath: "/Users/dean/state/browser-agent-summary-cover.jpg",
      caption: "过程视频"
    },
    artifactsDir: "/Users/dean/state/.browser-agent/run"
  }, { summaryVideoSuppressed: true });
  assert.match(text, /已完成查询/);
  assert.match(text, /已记录 1 个过程画面/);
  assert.doesNotMatch(text, /操作过程视频已发送|视频生成失败|自动发送失败|browser-agent-summary\.mp4|\/Users\/dean/);
});

test("grants owner approval for similar browser agent operations in the same conversation", async () => {
  const approvalBot = { ...bot, id: `approval-cache-${process.pid}` };
  await rm(botStateRoot(approvalBot), { recursive: true, force: true });
  try {
    const baseMessage = { chatId: "oc_chat", chatType: "group", senderId: "ou_user" };
    const task = {
      goal: "继续处理客户系统",
      startUrl: "https://a.yld365.cn/home",
      browserMode: "isolated" as const,
      sessionKey: "yld365-oms",
      riskPolicy: "confirm-sensitive-actions" as const
    };
    const scope = browserAgentApprovalScope(approvalBot, baseMessage, task);
    const otherSenderScope = browserAgentApprovalScope(approvalBot, { ...baseMessage, senderId: "ou_other" }, task);
    const otherBusinessScope = browserAgentApprovalScope(approvalBot, baseMessage, { ...task, sessionKey: "yld365-mobiao", startUrl: "https://f-admin.yld365.cn/forms" });
    const sameOmsScope = browserAgentApprovalScope(approvalBot, baseMessage, {
      ...task,
      browserMode: "managed-browser",
      startUrl: "https://login-redirect.example.com/sso/callback"
    });
    assert.notEqual(scope, otherSenderScope);
    assert.notEqual(scope, otherBusinessScope);
    assert.equal(browserAgentApprovalScope(approvalBot, baseMessage, { ...task, browserMode: "managed-browser" }), sameOmsScope);

    const request: PendingEscalation = {
      id: "abc12345",
      type: "approval",
      summary: "浏览器 Agent 请求访问客户系统",
      messageId: "om",
      senderId: "ou_user",
      createdAt: new Date().toISOString(),
      resume: {
        kind: "browser-agent",
        task,
        workspace: "/tmp/qft-workspace",
        approvalScope: scope
      }
    };
    await grantOwnerApproval(approvalBot, request, scope, 30 * 60 * 1000, new Date("2026-07-17T02:00:00Z"));
    assert.ok(await getValidOwnerApprovalGrant(approvalBot, scope, new Date("2026-07-17T02:29:00Z")));
    assert.equal(await getValidOwnerApprovalGrant(approvalBot, otherSenderScope, new Date("2026-07-17T02:29:00Z")), null);
    assert.equal(await getValidOwnerApprovalGrant(approvalBot, otherBusinessScope, new Date("2026-07-17T02:29:00Z")), null);
    assert.equal(await getValidOwnerApprovalGrant(approvalBot, scope, new Date("2026-07-17T02:31:00Z")), null);
  } finally {
    await rm(botStateRoot(approvalBot), { recursive: true, force: true });
  }
});
