import * as Schema from "effect/Schema";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";

const SNOOZE_KEY = "founder.snooze.v2";
const SENT_KEY = "founder.sent.v2";
const REPLY_THREAD_PREFIX = "founder.replyThread.v2:";
const ACTOR_PREFIX = "founder.actor.v2:";
const SENT_EXPIRY_MS = 24 * 3_600_000;

const NumberMap = Schema.Record(Schema.String, Schema.Finite);

const ReplyThreadSchema = Schema.NullOr(
  Schema.Struct({
    environmentId: Schema.String,
    projectId: Schema.String,
    threadId: Schema.String,
  }),
);

export type SavedReplyThread = Exclude<typeof ReplyThreadSchema.Type, null>;

export function cardVersionKey(groupKey: string, id: string, version: number): string {
  return JSON.stringify([groupKey, id, version]);
}

export function readSnoozes(now = Date.now()): Record<string, number> {
  const raw = readLocalStorageValue(SNOOZE_KEY, {}, NumberMap);
  const active: Record<string, number> = {};
  for (const [key, until] of Object.entries(raw)) {
    if (until > now) active[key] = until;
  }
  return active;
}

export function setSnooze(groupKey: string, id: string, version: number, untilMs: number) {
  const next = { ...readSnoozes(), [cardVersionKey(groupKey, id, version)]: untilMs };
  writeLocalStorageValue(SNOOZE_KEY, next, {}, NumberMap);
  return next;
}

export function clearSnooze(groupKey: string, id: string, version: number) {
  const next = { ...readSnoozes() };
  delete next[cardVersionKey(groupKey, id, version)];
  writeLocalStorageValue(SNOOZE_KEY, next, {}, NumberMap);
  return next;
}

export function readSentReceipts(now = Date.now()): Record<string, number> {
  const raw = readLocalStorageValue(SENT_KEY, {}, NumberMap);
  const active: Record<string, number> = {};
  for (const [key, sentAt] of Object.entries(raw)) {
    if (now - sentAt < SENT_EXPIRY_MS) active[key] = sentAt;
  }
  return active;
}

export function markDecisionSent(
  groupKey: string,
  id: string,
  version: number,
  sentAt = Date.now(),
) {
  const next = { ...readSentReceipts(sentAt), [cardVersionKey(groupKey, id, version)]: sentAt };
  writeLocalStorageValue(SENT_KEY, next, {}, NumberMap);
  return next;
}

export function clearDecisionSent(groupKey: string, id: string, version: number) {
  const next = { ...readSentReceipts() };
  delete next[cardVersionKey(groupKey, id, version)];
  writeLocalStorageValue(SENT_KEY, next, {}, NumberMap);
  return next;
}

export function readSavedReplyThread(groupKey: string): SavedReplyThread | null {
  return readLocalStorageValue(REPLY_THREAD_PREFIX + groupKey, null, ReplyThreadSchema);
}

export function saveReplyThread(groupKey: string, target: SavedReplyThread | null) {
  writeLocalStorageValue(REPLY_THREAD_PREFIX + groupKey, target, null, ReplyThreadSchema);
}

export function readSavedActor(groupKey: string): string {
  return readLocalStorageValue(ACTOR_PREFIX + groupKey, "", Schema.String);
}

export function saveActor(groupKey: string, actor: string) {
  writeLocalStorageValue(ACTOR_PREFIX + groupKey, actor, "", Schema.String);
}
