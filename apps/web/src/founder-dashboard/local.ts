import * as Schema from "effect/Schema";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { newMessageId } from "~/lib/utils";

const SNOOZE_KEY = "founder.snooze.v2";
const SENT_KEY = "founder.sent.v2";
const ACTOR_PREFIX = "founder.actor.v2:";
/** An answer nobody acted on comes back after a day. */
export const SENT_EXPIRY_MS = 24 * 3_600_000;

const NumberMap = Schema.Record(Schema.String, Schema.Finite);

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

export function readSavedActor(groupKey: string): string {
  return readLocalStorageValue(ACTOR_PREFIX + groupKey, "", Schema.String);
}

export function saveActor(groupKey: string, actor: string) {
  writeLocalStorageValue(ACTOR_PREFIX + groupKey, actor, "", Schema.String);
}

const VISIT_KEY = "founder.lastVisit.v1";
const SAID_KEY = "founder.said.v1";
const SAID_LIMIT = 100;

const SaidSchema = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    groupKey: Schema.String,
    at: Schema.Finite,
    about: Schema.String,
    text: Schema.String,
    environmentId: Schema.String,
    threadId: Schema.String,
    decisionId: Schema.optional(Schema.String),
  }),
);

/** Something he sent from the board, kept on this device so Past can show what came of it. */
export type SaidEntry = (typeof SaidSchema.Type)[number];

export function readSaid(): readonly SaidEntry[] {
  return readLocalStorageValue(SAID_KEY, [], SaidSchema);
}

export function recordSaid(entry: Omit<SaidEntry, "id" | "at">) {
  const said = { ...entry, id: newMessageId(), at: Date.now() };
  const next = [said, ...readSaid()].slice(0, SAID_LIMIT);
  writeLocalStorageValue(SAID_KEY, next, [], SaidSchema);
}

export function readLastVisit(): number {
  return readLocalStorageValue(VISIT_KEY, 0, Schema.Finite);
}

export function writeLastVisit(at = Date.now()) {
  writeLocalStorageValue(VISIT_KEY, at, 0, Schema.Finite);
}
