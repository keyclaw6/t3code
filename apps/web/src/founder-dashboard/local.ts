import * as Schema from "effect/Schema";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { newMessageId } from "~/lib/utils";
import { isStarted, type AnswerDraft } from "./board";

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

const DRAFTS_KEY = "founder.answers.v1";
const DRAFTS_LIMIT = 60;

const DraftsSchema = Schema.Record(
  Schema.String,
  Schema.Struct({
    choice: Schema.String,
    comment: Schema.String,
    notes: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        groupKey: Schema.String,
        about: Schema.String,
        piece: Schema.optional(Schema.String),
        quote: Schema.String,
        text: Schema.String,
      }),
    ),
    pieces: Schema.Record(
      Schema.String,
      Schema.Struct({
        body: Schema.optional(Schema.String),
        headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
        yes: Schema.optional(Schema.Boolean),
        out: Schema.optional(Schema.Boolean),
        words: Schema.optional(Schema.String),
        choice: Schema.optional(Schema.String),
      }),
    ),
    showAgain: Schema.Boolean,
    never: Schema.Boolean,
    status: Schema.Literals(["idle", "sending", "sent", "failed"]),
    thread: Schema.NullOr(
      Schema.Struct({
        environmentId: Schema.String,
        threadId: Schema.String,
        guessed: Schema.Boolean,
      }),
    ),
  }),
);

/** Answers he began and did not send, so closing the app loses none of his words. */
export function readDrafts(): Readonly<Record<string, AnswerDraft>> {
  return Object.fromEntries(
    Object.entries(readLocalStorageValue(DRAFTS_KEY, {}, DraftsSchema)).map(([key, draft]) => [
      key,
      // The app closed in the middle of a send, so whether it arrived is not known. An answer not
      // yet sent finds its conversation again, as the old one may be gone.
      draft.status === "sending" || draft.status === "failed"
        ? { ...draft, status: "failed" as const }
        : { ...draft, thread: null },
    ]),
  );
}

export function writeDrafts(drafts: Readonly<Record<string, AnswerDraft>>) {
  const begun = Object.entries(drafts).filter(([, draft]) => isStarted(draft));
  writeLocalStorageValue(
    DRAFTS_KEY,
    // Undefined fields are left out, as the stored form has no word for them.
    JSON.parse(JSON.stringify(Object.fromEntries(begun.slice(-DRAFTS_LIMIT)))),
    {},
    DraftsSchema,
  );
}

const CHECKOUTS_KEY = "founder.checkouts.v2";
const CheckoutsSchema = Schema.Array(
  Schema.Struct({
    groupKey: Schema.String,
    environmentId: Schema.String,
    workspaceRoot: Schema.String,
    vcs: Schema.NullOr(
      Schema.Struct({
        onDefault: Schema.Boolean,
        dirty: Schema.Boolean,
        ahead: Schema.Finite,
        behind: Schema.Finite,
        headSha: Schema.NullOr(Schema.String),
        refName: Schema.NullOr(Schema.String),
        hasUpstream: Schema.Boolean,
      }),
    ),
  }),
);

/** Where the companies' files are, the most trusted copy of each company first. */
export type Checkout = (typeof CheckoutsSchema.Type)[number];

export function readCheckouts(): readonly Checkout[] {
  return readLocalStorageValue(CHECKOUTS_KEY, [], CheckoutsSchema);
}

export function writeCheckouts(checkouts: readonly Checkout[]) {
  writeLocalStorageValue(CHECKOUTS_KEY, checkouts, [], CheckoutsSchema);
}

const SEEN_KEY = "founder.seenTexts.v1";
const SEEN_LIMIT = 60;
const SeenSchema = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String));

/** The texts of a question as he left them when he last answered it, by piece. */
export function readSeenTexts(groupKey: string, id: string): Readonly<Record<string, string>> {
  return readLocalStorageValue(SEEN_KEY, {}, SeenSchema)[JSON.stringify([groupKey, id])] ?? {};
}

export function recordSeenTexts(
  groupKey: string,
  id: string,
  texts: readonly (readonly [piece: string, text: string])[],
) {
  if (!texts.length) return;
  const key = JSON.stringify([groupKey, id]);
  const { [key]: _old, ...others } = readLocalStorageValue(SEEN_KEY, {}, SeenSchema);
  const kept = Object.entries(others).slice(-(SEEN_LIMIT - 1));
  const next = Object.fromEntries([...kept, [key, Object.fromEntries(texts)]]);
  writeLocalStorageValue(SEEN_KEY, next, {}, SeenSchema);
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
