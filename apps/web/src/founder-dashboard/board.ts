import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isListedThreadLineage } from "@t3tools/contracts";
import {
  isOpenDecision,
  parseBoardMembers,
  parseVisualFence,
  plainDisplayText,
  reflowCopyText,
  summarizeLegacyDecider,
  type ReviewOutcome,
  type VisualBlock,
} from "./decisions";
import type { SaidEntry } from "./local";
import type { Outbound } from "./records";
import type { MergedDecisionEntry } from "./scope";

const VISUAL_FENCE = /```visual[ \t]+(\w+)[^\n]*\n([\s\S]*?)```\n?/g;

/** The first `visual <kind>` block of a plan section, so the Overview can draw it on its own. */
export function findVisual<K extends VisualBlock["kind"]>(
  markdown: string | null | undefined,
  kind: K,
): Extract<VisualBlock, { kind: K }> | null {
  for (const [, rawKind, body] of (markdown ?? "").matchAll(VISUAL_FENCE)) {
    if (rawKind !== kind) continue;
    const block = parseVisualFence(rawKind, body ?? "");
    if (block?.kind === kind) return block as Extract<VisualBlock, { kind: K }>;
  }
  return null;
}

/** First sentences of the first prose paragraph: what the company is, never a notice or a table. */
export function firstProse(markdown: string | null | undefined, max = 170): string {
  const paragraph = (markdown ?? "")
    .replaceAll("\r\n", "\n")
    .replace(VISUAL_FENCE, "")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .find((block) => /^[\p{L}"“*]/u.test(block));
  return shorten(plainDisplayText(reflowCopyText(paragraph ?? "")), max);
}

/** Cuts at a sentence when one ends in time, else at a word. Never mid-word. */
export function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const sentence = head.lastIndexOf(". ");
  if (sentence > max * 0.4) return head.slice(0, sentence + 1);
  return `${head.slice(0, head.lastIndexOf(" ")).replace(/[\s,;:–—-]+$/, "")}…`;
}

/** The question an agent ended on, in one sentence, so a list can show what it wants to know. */
export function lastQuestion(message: string): string | null {
  const question = message
    .replaceAll("\r\n", "\n")
    .replace(/```[\s\S]*?```/g, "")
    // Tables and quoted text are not the agent asking.
    .replace(/^\s*[|>].*$/gm, "\n")
    // A heading or a list item is its own thought, whether or not a blank line sets it apart.
    .split(/\n{2,}|\n(?=\s*(?:#{1,6}\s|[-*•]\s|\d+[.)]\s))|(?<=^#{1,6}\s[^\n]*)\n/m)
    .flatMap((block) =>
      plainDisplayText(block.trim().replace(/^(?:#{1,6}|[-*•]|\d+[.)])\s+/, "")).split(
        /(?<=[.!?])\s+/,
      ),
    )
    .findLast((sentence) => sentence.endsWith("?"));
  return question ? shorten(question, 160) : null;
}

export interface Blocker {
  readonly title: string;
  readonly detail: string;
  readonly unblocks: string | null;
  readonly owner: "you" | "agents" | "others";
}

/**
 * Reads the plan's numbered bottlenecks, `**Title:** what is going on. *Unblocks:* what ends it.`
 * `*Unblocks (others):*` says that neither he nor the agents can end it.
 * Returns null when the section is written another way, so the caller shows the original text.
 */
export function parseBlockers(markdown: string | null | undefined): Blocker[] | null {
  const items = (markdown ?? "")
    .replaceAll("\r\n", "\n")
    .split(/^\d+[.)]\s+/m)
    .slice(1);
  if (!items.length) return null;
  const blockers: Blocker[] = [];
  for (const raw of items) {
    const text = raw.replace(/\s*\n\s*/g, " ").trim();
    const lead = /^\*\*(.+?)\*\*:?\s*(.*)$/.exec(text);
    if (!lead) return null;
    const [detail = "", others, unblocks] = lead[2]!.split(
      /\s*\*{0,2}\bUnblocks(\s*\(others\))?(?::\*{0,2}|\*{0,2}:)\s*/i,
    );
    blockers.push({
      title: plainDisplayText(lead[1]!).replace(/:$/, ""),
      detail: capitalize(plainDisplayText(detail)),
      unblocks: unblocks ? capitalize(plainDisplayText(unblocks)) : null,
      owner: others
        ? "others"
        : /\b(?:you|your|yours|dig|dit|din|dine)\b/i.test(unblocks ?? "")
          ? "you"
          : "agents",
    });
  }
  return blockers;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "23 Dec", "5 Jan" or an ISO date, in the year that lies closest to `near`. */
export function planDate(text: string, near: number): number | null {
  const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(text)?.[0];
  if (iso) {
    const at = Date.parse(`${iso}T12:00:00`);
    return Number.isFinite(at) ? at : null;
  }
  const match =
    /\b([1-9]|[12]\d|3[01])\.?\s+(jan|feb|mar|apr|maj|may|jun|jul|aug|sep|okt|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember|uar|ruar|ts|i)?\b/i.exec(
      text,
    );
  if (!match) return null;
  const month = MONTHS.indexOf(match[2]!.toLowerCase().replace("maj", "may").replace("okt", "oct"));
  const year = new Date(near).getFullYear();
  return [year - 1, year, year + 1]
    .map((y) => new Date(y, month, Number(match[1]), 12).getTime())
    .reduce((best, next) => (Math.abs(next - near) < Math.abs(best - near) ? next : best));
}

function startOfDay(ms: number): number {
  return new Date(ms).setHours(0, 0, 0, 0);
}

export type ChoiceKind = "yes" | "edit" | "no" | "other";

export function choiceKind(choice: string): ChoiceKind {
  const words = choice.replace(/^\d+[.):\s]+/, "");
  if (/^(?:no|nej|reject|afvis|stop|drop|don't|withdraw|park)\b/i.test(words)) return "no";
  if (/^(?:ret|ændr|edit|change|revise|juster)\b/i.test(words)) return "edit";
  if (!/\b(?:ja|yes|ok|approved?|godkendt?)\b/i.test(words)) return "other";
  return /\b(?:not|ikke|don't)\b/i.test(words) ? "no" : "yes";
}

/** A choice in plain words: no list number, and no mark the button shows in its own way. */
export function choiceLabel(choice: string): string {
  return choice.replace(/^\d+[.):\s]+(?=\S)/, "").replace(/\s*\((?:anbefalet|recommended)\)/i, "");
}

/** Whether the question marks this choice as the agents' advice, on the button or in its table. */
export function isRecommended(choice: string, question: string): boolean {
  const mark = /\((?:anbefalet|recommended)\)/i;
  if (mark.test(choice)) return true;
  const number = /^\d+/.exec(choice)?.[0];
  return (
    number !== undefined &&
    question.split("\n").some((line) => mark.test(line) && line.trim().startsWith(`${number}.`))
  );
}

/** Drops key numbers a goal already shows, such as "Website guides 14" beside "SEO guides 14 / 20". */
export function numbersBesidesGoals(
  numbers: Extract<VisualBlock, { kind: "kpi" }> | null,
  goals: Extract<VisualBlock, { kind: "bars" }> | null,
) {
  const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}]{4,}/gu));
  return (numbers?.rows ?? []).filter(
    (row) =>
      !goals?.rows.some(
        (goal) =>
          Number.parseFloat(row.value) === goal.value &&
          [...words(goal.label)].some((word) => words(row.label).has(word)),
      ),
  );
}

/** Whole calendar days from `now` to `ms`: 0 today, 1 tomorrow, -1 yesterday. */
export function dayOffset(ms: number, now: number): number {
  return Math.round((startOfDay(ms) - startOfDay(now)) / 86_400_000);
}

/** Splits an errand's bold "Facebook → Settings → Save" trail into steps he can follow. */
export function errandSteps(text: string): {
  readonly before: string;
  readonly steps: readonly string[];
  readonly after: string;
} | null {
  const trail = /\*\*([^*]*→[^*]*→[^*]*)\*\*/.exec(text.replace(/\s*\n\s*/g, " "));
  if (!trail) return null;
  const flat = text.replace(/\s*\n\s*/g, " ");
  return {
    before: flat.slice(0, trail.index).trim(),
    steps: trail[1]!
      .split("→")
      // A name to type stands as it must be typed.
      .map((step) => {
        const text = plainDisplayText(step);
        return step.trim().startsWith("`") ? text : capitalize(text);
      })
      .filter(Boolean),
    after: flat
      .slice(trail.index + trail[0].length)
      .replace(/^[\s.,;:]+/, "")
      .trim(),
  };
}

export type OperationKind =
  | "email"
  | "publish"
  | "draft"
  | "file"
  | "calendar"
  | "tracker"
  | "other";

/** What a recorded operation did, from the tool or sentence its record names as the target. */
function operationKind(target: string): OperationKind {
  if (/GMAIL_(?:SEND|REPLY|FORWARD)/.test(target)) return "email";
  if (/\bdraft\b|GMAIL_/i.test(target)) return "draft";
  if (/\b(?:deploy|publish)|WEBSITE|LINKEDIN_|FACEBOOK_|INSTAGRAM_/i.test(target)) return "publish";
  if (/GOOGLE(?:DRIVE|DOCS|SHEETS|SLIDES)_|\bdrive\b/i.test(target)) return "file";
  if (/CALENDAR/i.test(target)) return "calendar";
  if (/clickup/i.test(target)) return "tracker";
  return "other";
}

/** "faarvang-v016-soeren-morten-20261222" reads as "Faarvang v016 soeren morten". */
function readableRef(ref: string): string {
  const words = ref
    .replace(/20\d\d-?[01]\d-?[0-3]\d(?:T\d+)?/g, "")
    .split(/[-_\s]+/)
    .filter((word) => word && !/^[0-9a-f]{8,}$/i.test(word) && !/^(?:send|sent|mail)$/i.test(word));
  return (
    capitalize(words.join(" "))
      .replace(/\blinkedin\b/i, "LinkedIn")
      .replace(/\bfacebook\b/i, "Facebook") || ref
  );
}

export interface HappenedLine {
  readonly at: number;
  readonly by: string;
  readonly what: string;
  readonly link: string | null;
}

/**
 * Reads `board/happened.md`: `- 2026-12-23 11:11 | Marketing | Guide 18 is live. | https://…`, one
 * plain line per result, written by the run that achieved it. Other lines are ignored.
 */
export function parseHappened(contents: string): HappenedLine[] {
  return contents.split("\n").flatMap((line) => {
    const match =
      /^-\s+(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?\s*\|([^|]+)\|([^|]+)(?:\|(.*))?$/.exec(
        line.trim(),
      );
    if (!match) return [];
    const at = Date.parse(`${match[1]}T${match[2] ?? "12:00"}:00`);
    const link = /https?:\/\/[^\s<>]*[^\s<>).,;:]/.exec(match[5] ?? "")?.[0] ?? null;
    return Number.isFinite(at)
      ? [{ at, by: match[3]!.trim(), what: plainDisplayText(match[4]!), link }]
      : [];
  });
}

/** `result`: a plain line an agent wrote for him. `finished`: a bare agent run, named by its thread. */
export type PastKind = "decided" | "out" | "result" | "finished" | "said";

export interface PastEntry<TSpace, TThread> {
  readonly key: string;
  readonly kind: PastKind;
  readonly at: number;
  readonly groupKey: string;
  readonly companyName: string;
  readonly title: string;
  /** His own words, or a short line on how it ended. */
  readonly note: string | null;
  readonly outcome: ReviewOutcome | "answered" | null;
  readonly link?: string | null | undefined;
  readonly space: TSpace | undefined;
  readonly thread: TThread | undefined;
  readonly decision?: MergedDecisionEntry<never> | undefined;
  readonly row?: Outbound | undefined;
  readonly said?: SaidEntry | undefined;
  /** Told better by plain lines: shown only when he asks for agent runs. */
  readonly counted?: boolean | undefined;
}

export interface PastDay<TSpace, TThread> {
  readonly day: number;
  readonly entries: readonly PastEntry<TSpace, TThread>[];
  /** Routine bookkeeping of that day, counted instead of listed. */
  readonly quiet: Quiet;
}

/** Lets a team show its newest results of a day, and folds the rest behind the last of them. */
export function bunch<TSpace, TThread>(
  entries: readonly PastEntry<TSpace, TThread>[],
  keep: number,
): { readonly entry: PastEntry<TSpace, TThread>; readonly more: PastEntry<TSpace, TThread>[] }[] {
  const shown = new Map<string, { count: number; readonly more: PastEntry<TSpace, TThread>[] }>();
  return entries.flatMap((entry) => {
    if (entry.kind !== "result" || !entry.note) return [{ entry, more: [] }];
    const key = `${entry.groupKey}:${entry.note}`;
    const team = shown.get(key) ?? { count: 0, more: [] };
    shown.set(key, team);
    if (team.count >= keep) {
      team.more.push(entry);
      return [];
    }
    team.count += 1;
    return [{ entry, more: team.count === keep ? team.more : [] }];
  });
}

export type Quiet = Readonly<Partial<Record<OperationKind | "run", number>>>;

function finishedAt(thread: EnvironmentThreadShell): number | null {
  if (!isListedThreadLineage(thread.lineage) || thread.delegatedFrom) return null;
  if (thread.latestRun?.status !== "completed" || thread.source?.latestRunQuiet) return null;
  const at = Date.parse(thread.latestRun.completedAt ?? "");
  return Number.isFinite(at) ? at : null;
}

/**
 * Everything that happened, newest day first: his decisions, what went out, what agents achieved.
 * Once a company tells its past in plain lines, bare run names are only counted.
 */
export function buildPast<
  TSpace extends {
    readonly groupKey: string;
    readonly groupName: string;
    readonly threads: readonly EnvironmentThreadShell[];
    readonly files: { readonly happened: readonly HappenedLine[] } | null | undefined;
  },
>(input: {
  readonly spaces: readonly TSpace[];
  readonly decisions: readonly MergedDecisionEntry<TSpace>[];
  readonly outbound: readonly {
    readonly space: TSpace;
    readonly row: Outbound;
    readonly thread: TSpace["threads"][number] | undefined;
  }[];
  readonly said: readonly SaidEntry[];
}): PastDay<TSpace, EnvironmentThreadShell>[] {
  type Entry = PastEntry<TSpace, EnvironmentThreadShell>;
  const entries: Entry[] = [];
  const quiet = new Map<number, Partial<Record<OperationKind | "run", number>>>();
  const countQuietly = (at: number, kind: OperationKind | "run") => {
    const day = quiet.get(startOfDay(at)) ?? {};
    day[kind] = (day[kind] ?? 0) + 1;
    quiet.set(startOfDay(at), day);
  };

  // Two checkouts of one company hold the same lines.
  const told = new Set<string>();
  const tellers = new Set<string>();
  for (const space of input.spaces) {
    for (const line of space.files?.happened ?? []) {
      const key = `result:${space.groupKey}:${line.at}:${line.what}`;
      if (told.has(key)) continue;
      told.add(key);
      tellers.add(space.groupKey);
      entries.push({
        key,
        kind: "result",
        at: line.at,
        groupKey: space.groupKey,
        companyName: space.groupName,
        title: line.what,
        note: line.by,
        outcome: null,
        link: line.link,
        space,
        thread: undefined,
      });
    }
  }

  for (const entry of input.decisions) {
    const { decision } = entry;
    const board = parseBoardMembers(entry.authority);
    const isBoard = (name: string) =>
      board.length === 0 || board.some((member) => member.toLowerCase() === name.toLowerCase());
    const base = {
      kind: "decided" as const,
      groupKey: entry.groupKey,
      companyName: entry.companyName,
      title: plainDisplayText(decision.title),
      space: entry.space,
      thread: entry.thread as EnvironmentThreadShell | undefined,
      decision: entry as unknown as MergedDecisionEntry<never>,
    };
    const reviews = decision.reviews.filter((review) => isBoard(review.by));
    for (const review of reviews) {
      const at = Date.parse(review.at);
      if (!Number.isFinite(at)) continue;
      // An earlier answer keeps the subject it was about. The question above it may have moved on.
      const subject = review.item
        ? `${readableRef(decision.id)}: ${readableRef(review.item).toLowerCase()}`
        : isOpenDecision(decision.state)
          ? readableRef(decision.id)
          : base.title;
      entries.push({
        ...base,
        title: subject,
        key: `review:${entry.groupKey}:${decision.id}:${review.version}:${review.at}`,
        at,
        note: review.words?.replace(/^[“”"']+|[“”"']+$/g, "").trim() || null,
        outcome: review.item ? "answered" : review.outcome,
      });
    }
    if (reviews.length || isOpenDecision(decision.state)) continue;
    const decider = summarizeLegacyDecider(decision.decidedBy, board);
    const at = Date.parse(decision.decidedAt ?? "");
    if (!decider.isBoard || !Number.isFinite(at)) continue;
    entries.push({
      ...base,
      key: `decided:${entry.groupKey}:${decision.id}`,
      at,
      note: null,
      outcome: "answered",
      // The record says he decided, but not in his words, so plain lines tell it better.
      counted: tellers.has(entry.groupKey),
    });
  }

  for (const { space, row, thread } of input.outbound) {
    const at = Date.parse(row.at);
    if (!Number.isFinite(at)) continue;
    const kind = row.operation ? operationKind(row.operation.target) : "publish";
    if (kind !== "email" && kind !== "publish") {
      countQuietly(at, kind);
      continue;
    }
    if (/fail|ambiguous|prepared|attempting/i.test(row.state)) continue;
    entries.push({
      key: `out:${space.groupKey}:${row.ref}`,
      kind: "out",
      at,
      groupKey: space.groupKey,
      companyName: space.groupName,
      title: row.operation
        ? readableRef(row.ref)
        : (row.title ?? row.subject ?? readableRef(row.ref)),
      note: row.to ?? null,
      outcome: null,
      space,
      thread: thread as EnvironmentThreadShell | undefined,
      row,
    });
  }

  const seen = new Set<string>();
  for (const space of input.spaces) {
    for (const thread of space.threads) {
      const at = finishedAt(thread);
      const key = `thread:${thread.environmentId}:${thread.id}`;
      if (at === null || seen.has(key)) continue;
      seen.add(key);
      entries.push({
        key,
        kind: "finished",
        at,
        groupKey: space.groupKey,
        companyName: space.groupName,
        title: capitalize(thread.title),
        note: null,
        outcome: null,
        space,
        thread,
        counted: tellers.has(space.groupKey),
      });
      if (tellers.has(space.groupKey)) countQuietly(at, "run");
    }
  }

  for (const said of input.said) {
    const homes = input.spaces.filter((space) => space.groupKey === said.groupKey);
    const home = homes.find((space) => space.threads.some((t) => t.id === said.threadId));
    const space = home ?? homes[0];
    if (!space) continue;
    // The agents' own record of an answer replaces what this app remembered sending.
    if (
      said.decisionId &&
      entries.some(
        (e) =>
          e.kind === "decided" &&
          e.groupKey === said.groupKey &&
          e.key.includes(`:${said.decisionId}:`) &&
          e.at >= said.at - 60_000,
      )
    ) {
      continue;
    }
    entries.push({
      key: `said:${said.id}`,
      kind: said.decisionId ? "decided" : "said",
      at: said.at,
      groupKey: said.groupKey,
      companyName: space.groupName,
      title: said.about,
      note: said.text,
      outcome: said.decisionId ? "answered" : null,
      space,
      thread: space.threads.find((thread) => thread.id === said.threadId),
      said,
    });
  }

  const days = new Map<number, Entry[]>();
  for (const entry of entries) {
    const day = startOfDay(entry.at);
    const list = days.get(day);
    if (list) list.push(entry);
    else days.set(day, [entry]);
  }
  for (const day of quiet.keys()) if (!days.has(day)) days.set(day, []);
  return [...days]
    .sort(([a], [b]) => b - a)
    .map(([day, list]) => ({
      day,
      entries: list.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key)),
      quiet: quiet.get(day) ?? {},
    }));
}

export interface FeedbackNote {
  /** The piece of a question the words stand in. */
  readonly piece?: string | undefined;
  readonly id: string;
  readonly groupKey: string;
  /** Where on the board he was: "2-week plan", "Marketing", a past item. */
  readonly about: string;
  readonly quote: string;
  readonly text: string;
}

/** One plain message per company, written so the agent needs nothing but this text to act. */
export function formatFeedback(input: {
  readonly actor: string;
  readonly company: string;
  readonly notes: readonly FeedbackNote[];
  readonly fallback: boolean;
}): string {
  const lines = [`Board feedback from ${input.actor.trim() || "the board"} (${input.company})`, ""];
  input.notes.forEach((note, index) => {
    const about = note.about ? `On ${note.about}` : "In general";
    lines.push(`${input.notes.length > 1 ? `${index + 1}. ` : ""}${about}:`);
    if (note.quote) lines.push(`> ${note.quote.replace(/\s*\n\s*/g, "\n> ")}`);
    lines.push(note.text.trim(), "");
  });
  lines.push(
    "Do what this asks. If it is a lasting preference, record it where your instructions say, and correct the source the board shows so it does not come back.",
  );
  if (input.fallback) lines.push("If this isn't yours, pass it to the lead.");
  lines.push("From: Founder Dashboard");
  return lines.join("\n");
}

/** An answer he is writing. Kept while he looks elsewhere, until it is sent. */
/** What he did to one text or one piece of a question. A single text is the piece "main". */
export interface PieceDraft {
  /** The text as he left it. Absent until he types in it. */
  readonly body?: string | undefined;
  /** Mail and page fields he changed, by name. An emptied one is dropped. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly out?: boolean | undefined;
  readonly choice?: string | undefined;
  /** Why he leaves it out. */
  readonly words?: string | undefined;
}

export const MAIN_PIECE = "main";

export interface AnswerDraft {
  readonly choice: string;
  readonly comment: string;
  readonly notes: readonly FeedbackNote[];
  readonly pieces: Readonly<Record<string, PieceDraft>>;
  readonly showAgain: boolean;
  readonly never: boolean;
  readonly status: "idle" | "sending" | "sent" | "failed";
  /** Held from the first keystroke, so a live thread list cannot redirect the answer. */
  readonly thread: {
    readonly environmentId: string;
    readonly threadId: string;
    readonly guessed: boolean;
  } | null;
}

export const EMPTY_ANSWER: AnswerDraft = {
  choice: "",
  comment: "",
  notes: [],
  pieces: {},
  showAgain: false,
  never: false,
  status: "idle",
  thread: null,
};

export function isStarted(draft: AnswerDraft | undefined): boolean {
  return Boolean(
    draft &&
    (draft.choice ||
      draft.comment.trim() ||
      draft.notes.length ||
      Object.values(draft.pieces).some(
        (piece) => piece.out || piece.choice || piece.body !== undefined || piece.headers,
      )),
  );
}

/** A text as the agents wrote it: the fields of a mail or a page, and what stands under them. */
export interface OriginalText {
  readonly headers: readonly { readonly key: string; readonly value: string }[];
  readonly body: string;
}

/** A mail needs these, so clearing one is not a change to send. Any other field may go. */
const REQUIRED_FIELD = /^(?:to|subject|name|navn)$/i;

/** He has cleared the text, or a field it cannot do without: neither a new text nor a yes to the old. */
function emptied(original: OriginalText | null, piece: PieceDraft | undefined): boolean {
  if (!original || !piece) return false;
  return (
    (Boolean(original.body.trim()) && piece.body !== undefined && !piece.body.trim()) ||
    Object.entries(piece.headers ?? {}).some(
      ([key, value]) => REQUIRED_FIELD.test(key) && !value.trim(),
    )
  );
}

/** The whole text with his changes in it, or null when it says what it said before. */
function rewritten(original: OriginalText | null, piece: PieceDraft | undefined): string | null {
  if (!original || !piece || emptied(original, piece)) return null;
  const body = (piece.body ?? original.body).trim();
  const headers = original.headers.map(({ key, value }) => ({
    key,
    value: (piece.headers?.[key] ?? value).trim(),
  }));
  if (
    body === original.body.trim() &&
    headers.every(({ value }, index) => value === original.headers[index]!.value.trim())
  ) {
    return null;
  }
  const lines = headers.filter(({ value }) => value).map(({ key, value }) => `${key}: ${value}`);
  return [lines.join("\n"), body].filter(Boolean).join("\n\n");
}

function remark(note: FeedbackNote): string {
  return ["On", `“${note.quote.trim()}”:`, note.text.trim()].join(" ");
}

/** What he wrote about marked words, with the name of the piece when nothing else says it. */
function remarksOf(draft: AnswerDraft): readonly FeedbackNote[] {
  return draft.notes.filter((note) => note.text.trim());
}

const named = (note: FeedbackNote) =>
  note.about ? remark(note).replace("”: ", `” (${note.about}): `) : remark(note);

/**
 * What his answer says, from everything on screen and nothing else. The choice he made last
 * decides: a rewrite belongs to a yes or a change, so after a no it is kept but never sent.
 */
export function readAnswer(
  draft: AnswerDraft,
  kind: ChoiceKind | null,
  original: OriginalText | null,
) {
  const piece = draft.pieces[MAIN_PIECE];
  const rewriting = kind !== "no" && kind !== "other";
  const rewrite = rewriting ? rewritten(original, piece) : null;
  const canAskAgain = kind === "edit" || rewrite !== null;
  const again = canAskAgain && draft.showAgain;
  const remarks = remarksOf(draft);
  const comment = draft.comment.trim();

  const parts = [
    // His rewritten text says it all. "Change the text" or a yes before "show me again" would confuse.
    rewrite !== null && (kind === "edit" || again) ? "" : draft.choice.trim(),
    comment,
    ...remarks.map(named),
  ].filter(Boolean);
  if (rewrite !== null) {
    parts.push(
      `${again ? "Use my wording below, and show me the finished version before it goes out." : "Approved with my wording. Use exactly this text:"}\n\n${rewrite}\n`,
    );
  } else if (again) {
    parts.push("Show me the new version before it goes out.");
  }

  const bare = !comment && remarks.length === 0;
  const outcome: ReviewOutcome | undefined =
    kind === "no"
      ? "rejected"
      : rewrite !== null || kind === "edit"
        ? "edited"
        : kind === "yes"
          ? bare
            ? "unchanged"
            : "edited"
          : undefined;
  return {
    text: parts.join("\n"),
    outcome,
    rewriting,
    canAskAgain,
    again,
    hasRewrite: rewrite !== null,
    emptied: rewriting && emptied(original, piece),
    /** "Change the text" alone tells an agent nothing. Nor does a yes to a text he has emptied. */
    needsWords:
      (kind === "edit" && rewrite === null && bare) || (rewriting && emptied(original, piece)),
    onlyRemarks: !draft.choice && !comment && remarks.length > 0 && rewrite === null,
  };
}

/** One piece of a campaign or of any question with several parts. */
export interface Piece {
  readonly key: string;
  readonly original: OriginalText | null;
  /** Its own options, for a piece that is a small choice and not a finished text. */
  readonly choices: readonly string[];
}

// Written to the agents, who read English whatever language he uses the board in.
const OWN_WORDS = "yes, with my wording. Use exactly this text" as const;
const OWN_WORDS_AGAIN =
  "use my wording below, and show me the finished version before it goes out" as const;

export type PieceState =
  | "open"
  | "empty"
  | "yes"
  /** A yes with something he wrote about words in it. */
  | "noted"
  | "edited"
  | "out"
  | "no"
  | "picked";

/** Where one piece stands, given his yes or no to all the finished ones. */
function pieceState(
  piece: Piece,
  draft: PieceDraft | undefined,
  all: "yes" | "no" | null,
  noted: boolean,
): PieceState {
  // A small choice has its own answer. No yes or no to all speaks for it.
  if (piece.choices.length) return draft?.choice ? "picked" : "open";
  if (all === "no") return "no";
  if (draft?.out) return "out";
  if (emptied(piece.original, draft)) return "empty";
  if (rewritten(piece.original, draft) !== null) return "edited";
  return all === "yes" ? (noted ? "noted" : "yes") : "open";
}

/**
 * One answer to all the pieces at once: his yes covers every piece he has not changed or left out.
 * The message has a line for each, so an agent never has to work out what a yes covered.
 */
export function readBatch(draft: AnswerDraft, pieces: readonly Piece[], all: "yes" | "no" | null) {
  const remarks = remarksOf(draft);
  const about = (key: string) => remarks.filter((note) => note.piece === key);
  const states = pieces.map((piece) =>
    pieceState(piece, draft.pieces[piece.key], all, about(piece.key).length > 0),
  );
  const count = (...wanted: PieceState[]) => states.filter((s) => wanted.includes(s)).length;
  const counts = {
    yes: count("yes"),
    noted: count("noted"),
    edited: count("edited"),
    out: count("out"),
    picked: count("picked"),
    open: count("open", "empty"),
  };
  const comment = draft.comment.trim();
  const touched = all !== null || counts.edited + counts.out + counts.picked + count("empty") > 0;
  const again = counts.edited > 0 && draft.showAgain;

  const lines = pieces.map((piece, index) => {
    const mine = draft.pieces[piece.key];
    const why = mine?.out && mine.words?.trim() ? `. “${mine.words.trim()}”` : "";
    const notes = about(piece.key).map((note) => `. ${remark(note)}`);
    const says = (): string => {
      switch (states[index]!) {
        case "yes":
          return "yes, unchanged";
        case "noted":
          return "yes, with this comment";
        case "no":
          return `no${why}`;
        case "out":
          return `left out${why}`;
        case "picked":
          return choiceLabel(mine!.choice!);
        case "edited":
          // The text itself follows, after anything he said about it.
          return again ? OWN_WORDS_AGAIN : OWN_WORDS;
        default:
          return "not answered yet";
      }
    };
    const text = states[index] === "edited" ? `:\n\n${rewritten(piece.original, mine)}\n` : "";
    return `- ${piece.key}: ${says()}${notes.join("")}${text}`;
  });
  const said = [
    counts.yes && `yes to ${counts.yes}`,
    counts.noted && `yes to ${counts.noted} with a comment`,
    counts.edited && `${counts.edited} with my wording`,
    all === "no" && `no to all ${count("no")}`,
    counts.picked && `${counts.picked} answered`,
    counts.out && `${counts.out} left out`,
  ].filter(Boolean);
  const head = `${capitalize(said.join(", "))}.`;
  const loose = remarks.filter((note) => !touched || !note.piece).map(named);

  const texts = pieces.filter((piece) => !piece.choices.length).length;
  const outcome: ReviewOutcome | undefined =
    all === "no" || (texts > 0 && counts.out === texts)
      ? "rejected"
      : counts.yes + counts.noted + counts.edited + counts.out === 0
        ? undefined
        : counts.edited || counts.noted || counts.out || comment || loose.length
          ? "edited"
          : "unchanged";
  return {
    text: [touched ? [head, ...lines].join("\n") : "", comment, ...loose]
      .filter(Boolean)
      .join("\n"),
    /** The same in one line, for his own list of what he said. */
    summary: [touched ? head : "", comment, ...loose].filter(Boolean).join(" "),
    outcome,
    states,
    counts,
    again,
    /** Something is answered and something is not, so the message would leave him a question. */
    incomplete: touched && all !== "no" && counts.open > 0,
    onlyRemarks: !touched && !comment && remarks.length > 0,
  };
}

/** Whether a waiting question is one this obstacle is about, by a name they share. */
export function sharesSubject(
  blocker: Pick<Blocker, "title" | "detail">,
  question: string,
  company: string,
): boolean {
  const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}]{6,}/gu));
  const own = words(company);
  const about = words(question);
  return [...words(`${blocker.title} ${blocker.detail}`)].some(
    (word) => about.has(word) && !own.has(word),
  );
}
