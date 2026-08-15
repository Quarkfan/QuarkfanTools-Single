import type { LarkMessage } from "./types.js";

export interface RecentImagePolicy {
  enabled: boolean;
  maxMessages: number;
  sameSender: boolean;
  beforeTrigger: boolean;
}

export function selectRecentImageMessages(history: LarkMessage[], trigger: LarkMessage, policy: RecentImagePolicy): LarkMessage[] {
  const triggerTime = messageTime(trigger);
  return history
    .filter((item) => {
      if (item.messageId === trigger.messageId || item.resources.every((resource) => resource.type !== "image")) return false;
      if (policy.sameSender && item.senderId !== trigger.senderId) return false;
      return !policy.beforeTrigger || !triggerTime || !messageTime(item) || messageTime(item) < triggerTime;
    })
    .sort((left, right) => messageTime(right) - messageTime(left))
    .slice(0, policy.maxMessages);
}

export function messageTime(message: LarkMessage): number {
  const value = message.createdAt ?? message.receivedAt;
  if (/^\d+$/.test(value)) {
    const numeric = Number(value);
    return numeric > 10_000_000_000 ? numeric : numeric * 1000;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
