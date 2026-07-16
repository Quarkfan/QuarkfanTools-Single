import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { stateRoot } from "./paths.js";
import { primaryProvider } from "./platform-connectors.js";
import type { BotConfig, LarkMessage } from "./types.js";
import type { EscalationRequest, EscalationType } from "./escalation-protocol.js";

export { ownerDecision, parseEscalation } from "./escalation-protocol.js";

export interface PendingEscalation extends EscalationRequest {
  messageId: string;
  senderId: string;
  createdAt: string;
}

export function escalationCard(bot: BotConfig, request: PendingEscalation): unknown {
  const actionHint = request.type === "approval"
    ? `/owner ${request.id} 通过 或 /owner ${request.id} 拒绝`
    : `/owner ${request.id} 回复 你的回复内容`;
  return {
    config: { wide_screen_mode: true },
    header: { template: request.type === "approval" ? "orange" : "blue", title: { tag: "plain_text", content: `${bot.name} 请求人工${request.type === "approval" ? "授权" : "协助"}` } },
    elements: [
      { tag: "div", text: { tag: "lark_md", content: `**请求编号：** ${request.id}\n\n${request.summary}` } },
      { tag: "hr" },
      { tag: "div", text: { tag: "lark_md", content: `请直接回复机器人：\n\`${actionHint}\`` } }
    ]
  };
}

export function validateOwnerRecipient(bot: BotConfig): string | null {
  if (!bot.ownerOpenId.trim()) return "该 Bot 未配置 Owner open_id。";
  if (primaryProvider(bot) !== "lark") return null;
  if (!/^ou_[A-Za-z0-9]+$/.test(bot.ownerOpenId.trim())) {
    return "Owner 飞书 open_id 格式不正确，应填写以 ou_ 开头的 open_id，不要填写姓名、邮箱、user_id 或 chat_id。";
  }
  return null;
}

export async function addEscalation(bot: BotConfig, request: EscalationRequest, message: LarkMessage): Promise<PendingEscalation> {
  const pending = await readPending(bot);
  const value: PendingEscalation = { ...request, messageId: message.messageId, senderId: message.senderId, createdAt: new Date().toISOString() };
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
