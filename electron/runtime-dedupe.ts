import type { ChatMessage } from "./types.js";

type DedupeMessage = Partial<Pick<ChatMessage, "eventId" | "messageId" | "chatId" | "senderId" | "text" | "messageType" | "createdAt" | "receivedAt" | "resources">>;

export function processedKeysForMessage(message: DedupeMessage): string[] {
  return [
    message.eventId ? `event:${message.eventId}` : "",
    message.messageId ? `message:${message.messageId}` : "",
    messageDeliveryFingerprint(message)
  ].filter(Boolean);
}

export function hasProcessedMessage(processed: Set<string> | undefined, message: DedupeMessage): boolean {
  if (!processed) return false;
  return processedKeysForMessage(message).some((key) => processed.has(key))
    || Boolean(message.eventId && processed.has(message.eventId))
    || Boolean(message.messageId && processed.has(message.messageId));
}

export function markProcessedMessage(processed: Set<string>, message: DedupeMessage): void {
  for (const key of processedKeysForMessage(message)) processed.add(key);
}

export function messageDeliveryFingerprint(message: DedupeMessage): string {
  if (!message.chatId || !message.senderId || !message.text) return "";
  const timestamp = message.createdAt ? parseMessageTimestamp(message.createdAt) : parseMessageTimestamp(message.receivedAt ?? "");
  if (!Number.isFinite(timestamp)) return "";
  const timeBucket = Math.floor(timestamp / 10_000);
  const resourceKeys = (message.resources ?? [])
    .map((resource) => `${resource.type}:${resource.key}`)
    .sort()
    .join(",");
  const normalizedText = message.text.trim().replace(/\s+/g, " ");
  return `delivery:${message.chatId}:${message.senderId}:${message.messageType ?? "text"}:${timeBucket}:${normalizedText}:${resourceKeys}`;
}

function parseMessageTimestamp(value: string): number {
  const raw = Number(value);
  return Number.isFinite(raw)
    ? raw < 10_000_000_000 ? raw * 1000 : raw
    : Date.parse(value);
}
