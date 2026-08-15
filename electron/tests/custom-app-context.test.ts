import assert from "node:assert/strict";
import test from "node:test";
import { selectRecentImageMessages } from "../custom-app-context.js";
import type { LarkMessage } from "../types.js";

const message = (id: string, senderId: string, createdAt: string, image = true): LarkMessage => ({
  eventId: id,
  messageId: id,
  chatId: "oc_event",
  chatType: "group",
  senderId,
  messageType: image ? "image" : "text",
  text: "",
  resources: image ? [{ key: `img-${id}`, type: "image" }] : [],
  createdAt,
  receivedAt: createdAt,
  provider: "lark",
  raw: {}
});

test("selects only the triggering sender's earlier image messages in newest-first order", () => {
  const trigger = message("trigger", "ou_a", "2026-08-09T10:00:00Z", false);
  const selected = selectRecentImageMessages([
    message("older", "ou_a", "2026-08-09T09:57:00Z"),
    message("other", "ou_b", "2026-08-09T09:59:30Z"),
    message("newer", "ou_a", "2026-08-09T09:59:00Z"),
    message("future", "ou_a", "2026-08-09T10:01:00Z"),
    message("text", "ou_a", "2026-08-09T09:58:00Z", false)
  ], trigger, { enabled: true, maxMessages: 20, sameSender: true, beforeTrigger: true });
  assert.deepEqual(selected.map((item) => item.messageId), ["newer", "older"]);
});
