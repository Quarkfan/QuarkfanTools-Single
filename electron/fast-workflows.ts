import { parseSlashCommand } from "./commands.js";
import type { BotConfig, FastWorkflow } from "./types.js";

export interface FastWorkflowMessage {
  text: string;
  chatId: string;
  chatType: string;
  mentions?: Array<{ id?: { openId?: string } }>;
  resources?: unknown[];
}

export type FastWorkflowMatch =
  | { status: "none" }
  | { status: "ambiguous"; workflows: FastWorkflow[] }
  | { status: "matched"; workflow: FastWorkflow; commandArgs: string; trigger: "command" | "keyword" };

const RESERVED_COMMANDS = new Set(["new", "continue", "owner", "help"]);

export function matchFastWorkflow(workflows: FastWorkflow[] | undefined, bot: BotConfig, message: FastWorkflowMessage): FastWorkflowMatch {
  const command = parseSlashCommand(message.text);
  const text = message.text.trim().toLocaleLowerCase();
  const candidates: Array<{ workflow: FastWorkflow; commandArgs: string; trigger: "command" | "keyword" }> = [];
  for (const workflow of workflows ?? []) {
    if (!workflow.enabled || !workflow.botIds.includes(bot.id) || !isInScope(workflow, message)) continue;
    const commands = workflow.triggers.commands ?? [];
    if (command && commands.some((name) => name === command.name)) {
      candidates.push({ workflow, commandArgs: command.args, trigger: "command" });
      continue;
    }
    if (!command && (workflow.triggers.keywords ?? []).some((keyword) => keyword && text.includes(keyword.toLocaleLowerCase()))) {
      candidates.push({ workflow, commandArgs: "", trigger: "keyword" });
    }
  }
  if (candidates.length === 0) return { status: "none" };
  candidates.sort((a, b) => b.workflow.priority - a.workflow.priority || a.workflow.id.localeCompare(b.workflow.id));
  const highest = candidates.filter((item) => item.workflow.priority === candidates[0]!.workflow.priority);
  if (highest.length > 1) return { status: "ambiguous", workflows: highest.map((item) => item.workflow) };
  return { status: "matched", ...candidates[0]! };
}

export function renderFastWorkflowTemplate(template: string, context: {
  botName: string;
  workflowName: string;
  messageText: string;
  commandArgs: string;
  resourceCount: number;
}): string {
  return template.replace(/{{(botName|workflowName|messageText|commandArgs|resourceCount)}}/g, (_match, key: keyof typeof context) => String(context[key] ?? ""));
}

export function normalizeFastWorkflows(value: unknown, knownBotIds: Set<string>): FastWorkflow[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: FastWorkflow[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const source = item as Record<string, unknown>;
    const id = String(source.id ?? "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(id) || seen.has(id)) continue;
    const triggerSource = source.triggers && typeof source.triggers === "object" ? source.triggers as Record<string, unknown> : {};
    const commands = words(triggerSource.commands).filter((name) => /^[a-z0-9_-]+$/.test(name) && !RESERVED_COMMANDS.has(name));
    const keywords = words(triggerSource.keywords).filter(Boolean);
    if (!commands.length && !keywords.length) continue;
    const actionSource = source.action && typeof source.action === "object" ? source.action as Record<string, unknown> : {};
    const actionType = actionSource.type === "command" ? "command" : "reply";
    const commandName = String(actionSource.commandName ?? "").trim().toLowerCase();
    const replyTemplate = String(actionSource.replyTemplate ?? "").trim();
    if (actionType === "command" && !/^[a-z0-9_-]+$/.test(commandName)) continue;
    if (actionType === "reply" && !replyTemplate) continue;
    const scopeSource = source.scope && typeof source.scope === "object" ? source.scope as Record<string, unknown> : {};
    const chatTypes = words(scopeSource.chatTypes).filter((type): type is "group" | "p2p" => type === "group" || type === "p2p");
    result.push({
      id,
      name: String(source.name ?? id).trim().slice(0, 80) || id,
      enabled: source.enabled !== false,
      botIds: words(source.botIds).filter((botId) => knownBotIds.has(botId)),
      priority: Math.max(0, Math.min(1000, Math.floor(Number(source.priority) || 100))),
      triggers: { commands, keywords },
      scope: {
        chatTypes,
        chatIds: words(scopeSource.chatIds),
        requireMention: scopeSource.requireMention === true
      },
      action: actionType === "command"
        ? { type: "command", commandName }
        : { type: "reply", replyTemplate },
      description: typeof source.description === "string" && source.description.trim() ? source.description.trim().slice(0, 300) : undefined
    });
    seen.add(id);
  }
  return result;
}

function words(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.flatMap((item) => String(item).split(/[\s,，]+/)).map((item) => item.trim().toLowerCase()).filter(Boolean))]
    : [];
}

function isInScope(workflow: FastWorkflow, message: FastWorkflowMessage): boolean {
  const scope = workflow.scope;
  if (scope?.chatTypes?.length && !scope.chatTypes.includes(message.chatType as "group" | "p2p")) return false;
  if (scope?.chatIds?.length && !scope.chatIds.includes(message.chatId)) return false;
  if (scope?.requireMention && !(message.mentions?.length)) return false;
  return true;
}
