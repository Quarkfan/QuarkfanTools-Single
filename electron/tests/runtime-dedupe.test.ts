import assert from "node:assert/strict";
import test from "node:test";
import { hasProcessedMessage, markProcessedMessage, messageDeliveryFingerprint, processedKeysForMessage } from "../runtime-dedupe.js";

test("dedupes repeated deliveries by message id even when event id changes", () => {
  const processed = new Set<string>();
  markProcessedMessage(processed, { eventId: "evt-first", messageId: "om-shared" });

  assert.deepEqual(processedKeysForMessage({ eventId: "evt-first", messageId: "om-shared" }), [
    "event:evt-first",
    "message:om-shared"
  ]);
  assert.equal(hasProcessedMessage(processed, { eventId: "evt-retry", messageId: "om-shared" }), true);
  assert.equal(hasProcessedMessage(processed, { eventId: "evt-new", messageId: "om-new" }), false);
});

test("keeps compatibility with legacy processed event ids", () => {
  const processed = new Set<string>(["evt-legacy", "om-legacy"]);

  assert.equal(hasProcessedMessage(processed, { eventId: "evt-legacy", messageId: "om-new" }), true);
  assert.equal(hasProcessedMessage(processed, { eventId: "evt-new", messageId: "om-legacy" }), true);
});

test("dedupes cross-delivered lark events with different event and message ids", () => {
  const processed = new Set<string>();
  const first = {
    eventId: "evt-from-work",
    messageId: "om-work-copy",
    chatId: "oc_group",
    senderId: "ou_user",
    messageType: "text",
    text: "魔介的店都哪里有",
    createdAt: "1760000000000",
    receivedAt: "2026-07-14T12:00:01.000Z",
    resources: []
  };
  const duplicate = {
    ...first,
    eventId: "evt-from-mentor",
    messageId: "om-mentor-copy",
    receivedAt: "2026-07-14T12:00:02.000Z"
  };
  const laterRepeat = {
    ...first,
    eventId: "evt-later",
    messageId: "om-later",
    createdAt: "1760000020000"
  };

  assert.match(messageDeliveryFingerprint(first), /^delivery:oc_group:ou_user:text:/);
  markProcessedMessage(processed, first);
  assert.equal(hasProcessedMessage(processed, duplicate), true);
  assert.equal(hasProcessedMessage(processed, laterRepeat), false);
});
