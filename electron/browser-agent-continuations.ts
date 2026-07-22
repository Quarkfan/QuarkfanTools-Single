import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { stateRoot } from "./paths.js";
import type { BotConfig, BrowserAgentTaskRequest, ChatMessage } from "./types.js";

export interface BrowserAgentContinuation {
  conversationKey: string;
  task: BrowserAgentTaskRequest;
  workspace: string;
  approvalScope: string;
  originalUserText: string;
  sourceMessageId: string;
  updatedAt: string;
  expiresAt?: string;
}

export function browserAgentContinuationCard(task: BrowserAgentTaskRequest, conversationKey?: string): unknown {
  const title = task.startUrl ? "扫码/登录完成后继续" : "人工认证完成后继续";
  return {
    config: { wide_screen_mode: true },
    header: { template: "blue", title: { tag: "plain_text", content: "浏览器 Agent 等待认证" } },
    elements: [
      { tag: "div", text: { tag: "plain_text", content: "二维码或登录页面已发送。请完成扫码/人工认证后点击下方按钮，浏览器 Agent 将复用当前会话继续执行原任务。" } },
      { tag: "div", text: { tag: "plain_text", content: "如果二维码过期，请回复“超时了”或重新发起任务。" } },
      {
        tag: "action",
        actions: [{
          tag: "button",
          text: { tag: "plain_text", content: title },
          type: "primary",
          value: {
            qft_browser_agent_continue: "扫码完成了继续",
            ...(conversationKey ? { qft_browser_agent_continue_key: conversationKey } : {})
          }
        }]
      }
    ]
  };
}

export function browserAgentContinuationCommandFromCardAction(payload: any): string {
  const value = payload?.event?.action?.value ?? payload?.event?.action ?? payload?.action?.value ?? payload?.action ?? {};
  return typeof value?.qft_browser_agent_continue === "string" ? value.qft_browser_agent_continue.trim() : "";
}

export function browserAgentContinuationKeyFromCardAction(payload: any): string {
  const value = payload?.event?.action?.value ?? payload?.event?.action ?? payload?.action?.value ?? payload?.action ?? {};
  return typeof value?.qft_browser_agent_continue_key === "string" ? value.qft_browser_agent_continue_key.trim() : "";
}

export function isBrowserAgentContinuationCardActionEvent(payload: any): boolean {
  const eventType = payload?.header?.event_type ?? payload?.event_type ?? "";
  return eventType === "card.action.trigger" && Boolean(browserAgentContinuationCommandFromCardAction(payload));
}

export function isBrowserAgentContinuationConfirmation(text: string): boolean {
  const normalized = normalizeBrowserAgentContinuationText(text);
  if (!normalized || normalized.length > 120) return false;
  return /^(好了|好|继续|已登录|登录成功|认证成功|扫码完成了继续|扫码完成|扫完了|已扫码|已经扫码|我扫了|完成了继续)$/i.test(normalized)
    || /扫码.*(完成|好了|成功|继续)|登录.*(完成|成功|继续)|认证.*(完成|成功|继续)/i.test(normalized);
}

function normalizeBrowserAgentContinuationText(text: string): string {
  let normalized = text.trim();
  normalized = normalized.replace(/^@_user_\d+\s*/i, "").trim();
  if (normalized.startsWith("@")) {
    const match = normalized.match(/(扫码完成了继续|认证成功|登录成功|扫码完成|完成了继续|已登录|扫完了|已扫码|已经扫码|我扫了|好了|继续|扫码|登录|认证|好)/i);
    if (match && typeof match.index === "number" && match.index > 0) {
      normalized = normalized.slice(match.index).trim();
    }
  }
  return normalized.replace(/^[：:，,。.!！\s　]+/, "").trim();
}

export async function getBrowserAgentContinuation(bot: BotConfig, conversationKey: string, now = new Date()): Promise<BrowserAgentContinuation | null> {
  const records = await readContinuations(bot);
  const record = records[conversationKey];
  if (!record) return null;
  if (record.expiresAt && Date.parse(record.expiresAt) <= now.getTime()) {
    delete records[conversationKey];
    await writeContinuations(bot, records);
    return null;
  }
  return record;
}

export async function setBrowserAgentContinuation(bot: BotConfig, record: BrowserAgentContinuation): Promise<void> {
  const records = await readContinuations(bot);
  records[record.conversationKey] = {
    ...record,
    updatedAt: new Date().toISOString()
  };
  await writeContinuations(bot, records);
}

export async function clearBrowserAgentContinuation(bot: BotConfig, conversationKey: string): Promise<void> {
  const records = await readContinuations(bot);
  if (!records[conversationKey]) return;
  delete records[conversationKey];
  await writeContinuations(bot, records);
}

export function buildBrowserAgentContinuationTask(record: BrowserAgentContinuation, message: ChatMessage): BrowserAgentTaskRequest {
  const task = record.task;
  const sessionLabel = task.sessionKey || record.task.startUrl || "上一轮浏览器会话";
  return {
    ...task,
    goal: [
      "用户已确认上一轮扫码/人工认证完成。请严格复用上一轮浏览器会话和登录态继续执行，不要重新发起新的登录流程。",
      `上一轮用户原始需求：${record.originalUserText}`,
      `上一轮浏览器任务：${task.goal}`,
      `当前用户确认：${message.text}`,
      `会话标识：${sessionLabel}`,
      "先检查当前页面是否已进入已登录状态；如果仍停留在登录页或二维码页，等待 3 秒后再检查一次，必要时打开同域首页确认。若仍未登录成功，截图说明未认证成功并停止，不要循环刷新。",
      "如果已登录，请继续完成用户原始需求。涉及提交、付款、删除、发布、发送消息、权限、会员等级变更等敏感动作时，必须先截图说明即将操作的页面和关键字段，暂停等待 Owner 确认后才能提交。",
      "默认使用中文界面和中文结果。不要操作飞书，不要尝试发送飞书消息，不要保存 PDF。"
    ].join("\n"),
    startUrl: continuationStartUrl(task.startUrl),
    sessionKey: task.sessionKey,
    persistSession: true,
    keepAlive: true,
    manualAuthContinuation: true,
    requireOwnerApproval: false,
    source: "agent",
    requester: {
      ...task.requester,
      chatId: task.requester?.chatId ?? message.chatId,
      senderId: task.requester?.senderId ?? message.senderId,
      messageId: message.messageId
    },
    riskPolicy: "confirm-sensitive-actions",
    locale: task.locale || "zh-CN",
    artifacts: task.artifacts?.length ? task.artifacts : ["screenshots", "steps"],
    maxSteps: Math.max(task.maxSteps ?? 30, 60)
  };
}

function continuationStartUrl(startUrl: string | undefined): string | undefined {
  if (!startUrl) return undefined;
  try {
    const url = new URL(startUrl);
    if (/\.?yld365\.cn$/i.test(url.hostname)) return `${url.protocol}//${url.host}/welcome`;
  } catch {
    return startUrl;
  }
  return startUrl;
}

async function readContinuations(bot: BotConfig): Promise<Record<string, BrowserAgentContinuation>> {
  try {
    const parsed = JSON.parse(await readFile(continuationsPath(bot), "utf8")) as Record<string, BrowserAgentContinuation>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeContinuations(bot: BotConfig, records: Record<string, BrowserAgentContinuation>): Promise<void> {
  await mkdir(path.dirname(continuationsPath(bot)), { recursive: true });
  await writeFile(continuationsPath(bot), `${JSON.stringify(records, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function continuationsPath(bot: BotConfig): string {
  return path.join(stateRoot(), "bots", bot.id, "browser-agent-continuations.json");
}
