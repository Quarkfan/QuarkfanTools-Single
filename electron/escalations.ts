import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { browserAgentSessionKey } from "./browser-agent.js";
import { stateRoot } from "./paths.js";
import { primaryProvider } from "./platform-connectors.js";
import type { BotConfig, BrowserAgentTaskRequest, LarkMessage } from "./types.js";
import type { EscalationRequest, EscalationType } from "./escalation-protocol.js";

export { ownerDecision, parseEscalation } from "./escalation-protocol.js";

export const DEFAULT_OWNER_APPROVAL_GRACE_MS = 30 * 60 * 1000;

export interface PendingEscalation extends EscalationRequest {
  messageId: string;
  senderId: string;
  createdAt: string;
  resume?: {
    kind: "browser-agent";
    task: BrowserAgentTaskRequest;
    workspace: string;
    approvalScope: string;
    conversationKey?: string;
    originalUserText?: string;
  } | {
    kind: "browser-agent-renewal";
    approvalScope: string;
    sessionKey: string;
    sessionMetadataPath?: string;
    pid?: number | null;
  };
}

export interface OwnerApprovalGrant {
  scope: string;
  grantedAt: string;
  expiresAt: string;
  requestId: string;
  ownerOpenId: string;
}

export function escalationCard(bot: BotConfig, request: PendingEscalation): unknown {
  const approveCommand = `/owner ${request.id} 通过`;
  const rejectCommand = `/owner ${request.id} 拒绝`;
  const actionHint = request.type === "approval" ? `${approveCommand} 或 ${rejectCommand}` : `/owner ${request.id} 回复 你的回复内容`;
  return {
    config: { wide_screen_mode: true },
    header: { template: request.type === "approval" ? "orange" : "blue", title: { tag: "plain_text", content: `${bot.name} 请求人工${request.type === "approval" ? "授权" : "协助"}` } },
    elements: [
      { tag: "div", text: { tag: "plain_text", content: `请求编号：${request.id}` } },
      { tag: "div", text: { tag: "plain_text", content: request.summary } },
      { tag: "hr" },
      { tag: "div", text: { tag: "plain_text", content: `请直接回复机器人：\n${actionHint}` } },
      request.type === "approval" ? {
        tag: "action",
        actions: [
          {
            tag: "button",
            text: { tag: "plain_text", content: "通过" },
            type: "primary",
            value: { qft_owner_command: approveCommand }
          },
          {
            tag: "button",
            text: { tag: "plain_text", content: "拒绝" },
            type: "danger",
            value: { qft_owner_command: rejectCommand }
          }
        ]
      } : undefined
    ].filter(Boolean)
  };
}

export function withBrowserAgentResume(
  request: PendingEscalation,
  task: BrowserAgentTaskRequest,
  workspace: string,
  approvalScope: string
): PendingEscalation {
  return {
    ...request,
    resume: {
      kind: "browser-agent",
      task,
      workspace,
      approvalScope
    }
  };
}

export function isOwnerApprovalResponse(response: string): boolean {
  return /Owner 已通过该授权请求。|^已通过\b/.test(response.trim());
}

export function isOwnerRejectResponse(response: string): boolean {
  return /Owner 已拒绝该授权请求。|^已拒绝\b/.test(response.trim());
}

function sanitizeBrowserAgentSummary(summary: string): string {
  return summary
    .split(/\n+/)
    .filter((line) => !/无法通过飞书发送|没有飞书登录凭据|请提供飞书账号|手动将.*发送给用户|关于飞书发送|通过飞书发送给用户/.test(line))
    .join("\n")
    .trim();
}

export function formatBrowserAgentResult(result: import("./types.js").BrowserAgentTaskResult, options: { summaryVideoSent?: boolean; loginScreenshotSent?: boolean; summaryVideoSuppressed?: boolean } = {}): string {
  if (options.loginScreenshotSent && result.status !== "unavailable") {
    return [
      "扫码/登录截图已发送。",
      "请完成扫码或人工认证后，点击消息卡片里的“扫码/登录完成后继续”。",
      result.session?.keptAlive && result.session.keepAliveExpiresAt ? `本次认证等待有效至：${new Date(result.session.keepAliveExpiresAt).toLocaleString("zh-CN")}` : ""
    ].filter(Boolean).join("\n");
  }
  const screenshotLine = options.summaryVideoSuppressed
    ? result.screenshots.length
      ? `已记录 ${result.screenshots.length} 个过程画面。`
      : ""
    : result.summaryVideo
    ? options.summaryVideoSent
      ? "操作过程视频已发送。"
      : "操作过程视频已生成，但自动发送失败；本次先返回文字结果。"
    : result.screenshots.length
      ? `已记录 ${result.screenshots.length} 个过程画面，但视频生成失败；本次先返回文字结果。${result.summaryVideoError ? "管理员可在运行日志查看视频生成失败原因。" : ""}`
      : "本次没有生成操作过程视频；请管理员检查 browser-use / ffmpeg runtime 是否可用。";
  return [
    sanitizeBrowserAgentSummary(result.summary),
    result.status === "unavailable" ? "当前浏览器 Agent runtime 尚不可用或缺少可用 MODEL PROVIDER。" : "",
    options.loginScreenshotSent ? "扫码/登录截图已作为图片消息发送，请用户完成扫码或人工认证后继续回复。" : "",
    screenshotLine,
    result.session ? `浏览器会话：${result.session.key}` : "",
    result.session?.browserMode === "user-chrome" ? `浏览器模式：用户 Chrome${result.session.chromeProfile?.profileName ? ` / ${result.session.chromeProfile.profileName}` : ""}` : "",
    result.session?.browserMode === "managed-browser" ? "浏览器模式：本机 Chrome 托管浏览器" : "",
    result.session?.keptAlive ? "浏览器会话已保活，可在扫码/人工授权后继续发送下一轮请求复用登录态。" : "",
    result.session?.keptAlive && result.session.keepAliveExpiresAt ? `保活授权有效至：${new Date(result.session.keepAliveExpiresAt).toLocaleString("zh-CN")}` : ""
  ].filter(Boolean).join("\n");
}

export function ownerCommandFromCardAction(payload: any): string {
  const value = payload?.event?.action?.value ?? payload?.event?.action ?? payload?.action?.value ?? payload?.action ?? {};
  return typeof value?.qft_owner_command === "string" ? value.qft_owner_command.trim() : "";
}

export function ownerOpenIdFromCardAction(payload: any): string {
  return [
    payload?.event?.operator?.open_id,
    payload?.event?.operator?.openId,
    payload?.event?.operator?.user_id,
    payload?.event?.operator?.union_id,
    payload?.operator?.open_id,
    payload?.operator?.openId
  ].find((item): item is string => typeof item === "string" && item.length > 0) ?? "";
}

export function cardActionMessageId(payload: any): string {
  return String(
    payload?.event?.context?.open_message_id
    ?? payload?.event?.context?.openMessageId
    ?? payload?.event?.open_message_id
    ?? payload?.event?.message_id
    ?? payload?.header?.event_id
    ?? payload?.event_id
    ?? ""
  );
}

export function cardActionChatId(payload: any): string {
  return String(
    payload?.event?.context?.open_chat_id
    ?? payload?.event?.context?.openChatId
    ?? payload?.event?.open_chat_id
    ?? payload?.event?.chat_id
    ?? ""
  );
}

export function cardActionEventId(payload: any): string {
  return String(payload?.header?.event_id ?? payload?.event_id ?? cardActionMessageId(payload));
}

export function isOwnerCardActionEvent(payload: any): boolean {
  const eventType = payload?.header?.event_type ?? payload?.event_type ?? "";
  return eventType === "card.action.trigger" && Boolean(ownerCommandFromCardAction(payload));
}

export function escalationText(bot: BotConfig, request: PendingEscalation): string {
  const actionHint = request.type === "approval"
    ? `/owner ${request.id} 通过\n/owner ${request.id} 拒绝`
    : `/owner ${request.id} 回复 你的回复内容`;
  return [
    `${bot.name} 请求人工${request.type === "approval" ? "授权" : "协助"}`,
    "",
    `请求编号：${request.id}`,
    request.summary,
    "",
    "请直接回复机器人：",
    actionHint
  ].join("\n");
}

export function ownerEscalationIdempotencyKey(bot: BotConfig, request: PendingEscalation, suffix = ""): string {
  const botHash = createHash("sha256").update(bot.id).digest("hex").slice(0, 12);
  const key = `own-${botHash}-${request.id}${suffix}`;
  return key.slice(0, 50);
}

export function browserAgentApprovalScope(bot: BotConfig, message: Pick<LarkMessage, "chatId" | "chatType" | "senderId">, task: BrowserAgentTaskRequest): string {
  const conversation = [
    message.chatId || "no-chat",
    message.chatType === "group" ? message.senderId || "no-sender" : "p2p"
  ].join(":");
  const target = browserAgentSessionKey(task, bot)
    || task.sessionKey?.trim()
    || originFromUrl(task.startUrl)
    || task.skillId?.trim()
    || "browser-agent";
  return [
    "browser-agent",
    bot.id,
    conversation,
    task.browserMode ?? "isolated",
    target
  ].join("|");
}

export async function getValidOwnerApprovalGrant(bot: BotConfig, scope: string, now = new Date()): Promise<OwnerApprovalGrant | null> {
  const grants = await readOwnerApprovalGrants(bot);
  const grant = grants[scope];
  if (!grant) return null;
  if (Date.parse(grant.expiresAt) <= now.getTime()) {
    delete grants[scope];
    await writeOwnerApprovalGrants(bot, grants);
    return null;
  }
  return grant;
}

export async function grantOwnerApproval(bot: BotConfig, pending: PendingEscalation, scope: string, ttlMs = DEFAULT_OWNER_APPROVAL_GRACE_MS, now = new Date()): Promise<OwnerApprovalGrant> {
  const grants = await readOwnerApprovalGrants(bot);
  const grant: OwnerApprovalGrant = {
    scope,
    grantedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    requestId: pending.id,
    ownerOpenId: bot.ownerOpenId
  };
  grants[scope] = grant;
  await writeOwnerApprovalGrants(bot, grants);
  return grant;
}

export function validateOwnerRecipient(bot: BotConfig): string | null {
  if (!bot.ownerOpenId.trim()) return "该 Bot 未配置 Owner open_id。";
  if (primaryProvider(bot) !== "lark") return null;
  if (!/^ou_[A-Za-z0-9]+$/.test(bot.ownerOpenId.trim())) {
    return "Owner 飞书 open_id 格式不正确，应填写以 ou_ 开头的 open_id，不要填写姓名、邮箱、user_id 或 chat_id。";
  }
  return null;
}

export async function addEscalation(bot: BotConfig, request: EscalationRequest, message: Pick<LarkMessage, "messageId" | "senderId">, resume?: PendingEscalation["resume"]): Promise<PendingEscalation> {
  const pending = await readPending(bot);
  const value: PendingEscalation = { ...request, messageId: message.messageId, senderId: message.senderId, createdAt: new Date().toISOString(), resume };
  pending[value.id] = value;
  await writePending(bot, pending);
  return value;
}

export async function getEscalation(bot: BotConfig, id: string): Promise<PendingEscalation | null> {
  const pending = await readPending(bot);
  return pending[id] ?? null;
}

export async function completeEscalation(bot: BotConfig, id: string): Promise<void> {
  const pending = await readPending(bot);
  delete pending[id];
  await writePending(bot, pending);
}

async function readPending(bot: BotConfig): Promise<Record<string, PendingEscalation>> {
  try {
    return JSON.parse(await readFile(pendingPath(bot), "utf8")) as Record<string, PendingEscalation>;
  } catch {
    return {};
  }
}

async function writePending(bot: BotConfig, pending: Record<string, PendingEscalation>): Promise<void> {
  await mkdir(path.dirname(pendingPath(bot)), { recursive: true });
  await writeFile(pendingPath(bot), `${JSON.stringify(pending, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function pendingPath(bot: BotConfig): string {
  return path.join(stateRoot(), "bots", bot.id, "owner-escalations.json");
}

async function readOwnerApprovalGrants(bot: BotConfig): Promise<Record<string, OwnerApprovalGrant>> {
  try {
    const parsed = JSON.parse(await readFile(ownerApprovalGrantsPath(bot), "utf8")) as Record<string, OwnerApprovalGrant>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeOwnerApprovalGrants(bot: BotConfig, grants: Record<string, OwnerApprovalGrant>): Promise<void> {
  await mkdir(path.dirname(ownerApprovalGrantsPath(bot)), { recursive: true });
  await writeFile(ownerApprovalGrantsPath(bot), `${JSON.stringify(grants, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function ownerApprovalGrantsPath(bot: BotConfig): string {
  return path.join(stateRoot(), "bots", bot.id, "owner-approval-grants.json");
}

function originFromUrl(value: string | undefined): string {
  if (!value) return "";
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}
