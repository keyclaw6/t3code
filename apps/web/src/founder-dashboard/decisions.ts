import type { ScheduledTask } from "@t3tools/contracts";
import { reportedScheduledRunStatus } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export type DecisionState =
  | "prepared"
  | "waiting"
  | "approved"
  | "decided"
  | "done"
  | "closed"
  | "superseded"
  | "parked"
  | "expired"
  | "rejected"
  | "wont_do"
  | "unknown";

const OPEN_DECISION_STATES = new Set<DecisionState>(["prepared", "waiting", "unknown"]);

export function isOpenDecision(state: DecisionState): boolean {
  return OPEN_DECISION_STATES.has(state);
}

export interface DecisionOrigin {
  readonly environmentId?: string | undefined;
  readonly projectId?: string | undefined;
  readonly threadId: string;
}

export interface CopyRef {
  readonly path: string;
  readonly heading: string;
}

export type ArtifactPlatform = "facebook" | "linkedin";

export type DecisionArtifact =
  | {
      readonly type: "post";
      readonly platforms: readonly ArtifactPlatform[];
      readonly publisher?: string | undefined;
      readonly logo?: string | undefined;
    }
  | {
      readonly type: "page";
      readonly platform: ArtifactPlatform;
      readonly publisher?: string | undefined;
      readonly cover?: string | undefined;
      readonly logo?: string | undefined;
    }
  | {
      readonly type: "email";
    }
  | {
      /** A direct message or a reply in another service. Its Channel and To stand in the text, as a mail's do. */
      readonly type: "message";
    }
  | {
      readonly type: "web";
      readonly before?: string | undefined;
      readonly after: string;
    };

export type ReviewOutcome = "unchanged" | "edited" | "rejected";

export interface DecisionReview {
  readonly version: number;
  readonly item?: string | undefined;
  readonly outcome: ReviewOutcome;
  readonly by: string;
  readonly at: string;
  readonly words?: string | undefined;
  readonly seen?: readonly string[] | undefined;
}

export interface DecisionAsk {
  readonly key: string;
  readonly text: string;
  readonly replies: readonly string[];
  readonly answerLine: string | null;
  readonly copy?: CopyRef | undefined;
  readonly images?: readonly string[] | undefined;
  readonly artifact?: DecisionArtifact | undefined;
  /** When it goes out, in the agents' words, such as "Mon 4 Jan". */
  readonly when?: string | undefined;
  readonly link?: string | undefined;
  /** YYYY-MM-DD, as on the question itself. */
  readonly since?: string | undefined;
}

export interface DecisionDraftSummary {
  readonly version: number;
  readonly heading: string;
  readonly text: string;
}

/** An earlier mail, message, call or meeting. */
export interface Earlier {
  /** YYYY-MM-DD */
  readonly day: string;
  readonly who: string;
  /** Written or said by our own side: `Us: <name>`. */
  readonly ours: boolean;
  readonly text: string;
}

export interface Before {
  readonly summary: string;
  readonly messages: readonly Earlier[];
}

export interface Expected {
  readonly what: string;
  /** YYYY-MM-DD. Absent until he has answered. */
  readonly by: string | null;
}

/** What became of a decision, on the day its result should show. */
export interface TurnedOut {
  readonly at: string;
  readonly result: "as expected" | "better" | "worse";
  readonly text: string;
}

export interface ParsedDecision {
  readonly path: string;
  readonly id: string;
  readonly title: string;
  readonly version: number;
  readonly draft: DecisionDraftSummary | null;
  readonly state: DecisionState;
  readonly statusText: string;
  readonly kind: "decision" | "errand" | "calibration";
  readonly legacy: boolean;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly asks: readonly DecisionAsk[];
  /** What a question with several parts says before them. The parts carry their own text. */
  readonly intro?: string | undefined;
  readonly images: readonly string[];
  readonly copies: readonly CopyRef[];
  readonly why: string;
  readonly evidence: string;
  readonly detail: string;
  readonly origin: DecisionOrigin | null;
  readonly quick: boolean;
  readonly urgent: boolean;
  readonly dueBy: string | null;
  readonly blocks: string | null;
  readonly ifNoAnswer: string | null;
  /** What his answer should lead to, and the day to look at it. */
  readonly expected: Expected | null;
  /** What happened earlier with whom this goes to, by piece. A question without pieces is "main". */
  readonly before: Readonly<Record<string, Before>>;
  readonly turnedOut: TurnedOut | null;
  /** Released by its timer, because he had not answered. Not proof that anything went out. */
  readonly autoApproved?: { readonly at: string } | undefined;
  readonly priority: number | null;
  readonly artifact: DecisionArtifact | null;
  readonly reviews: readonly DecisionReview[];
  readonly batch: string | null;
  readonly lane: string | null;
  readonly reversibility: "reversible" | "compensatable" | "irreversible" | null;
  readonly onTimeout: "hold" | "auto_approve" | null;
  readonly readyAt: string | null;
  /** YYYY-MM-DD, when he was asked later than `readyAt`, or later than his last answer. */
  readonly since?: string | undefined;
  readonly reviewAvailableAt: string | null;
  readonly publishAt: string | null;
  readonly validUntil: string | null;
  readonly taskId: string | null;
  readonly commit: string | null;
  readonly preview: string | null;
  readonly doubt: string | null;
  readonly quickReplyAllowed: boolean;
  readonly warnings: readonly string[];
  readonly parseError: string | null;
  readonly raw: string;
}

export interface TimedLane {
  readonly lane: string;
  readonly minHours: number;
  readonly maxReversibility: "reversible" | "compensatable";
  readonly covers: string;
}

export interface NonGoalEntry {
  readonly title: string;
  readonly said: string | null;
  readonly decision: string | null;
  readonly reviewBy: string | null;
  readonly body: string;
}

export interface MissionEntry {
  readonly path: string;
  readonly slug: string;
  readonly title: string;
  readonly status: string;
  readonly owner: string | null;
  readonly origin: DecisionOrigin | null;
  readonly outcome: string;
  readonly now: string;
  readonly next: string;
}

export interface CheckoutVcsFacts {
  readonly onDefault: boolean;
  readonly dirty: boolean;
  readonly ahead: number;
  readonly behind: number;
  readonly headSha: string | null;
  readonly refName: string | null;
  readonly hasUpstream: boolean;
}

export interface DecisionSourceCopy<TMeta = unknown> {
  readonly env: string;
  readonly text: string;
  readonly vcs: CheckoutVcsFacts | null;
  readonly meta: TMeta;
}

export type MergedDecisionCopies<TMeta = unknown> =
  | {
      readonly kind: "one";
      readonly use: DecisionSourceCopy<TMeta>;
    }
  | {
      readonly kind: "conflict";
      readonly copies: readonly DecisionSourceCopy<TMeta>[];
    };

export type LiveTimerStatus =
  | { readonly kind: "none" }
  | {
      readonly kind: "requires_ok";
      readonly reason:
        | "no_lane"
        | "lane_not_authorized"
        | "irreversible"
        | "exceeds_lane"
        | "window_too_short"
        | "bad_time"
        | "not_ready"
        | "no_task";
      readonly publishAt: number | null;
    }
  | {
      readonly kind: "host_offline";
      readonly host: string;
      readonly publishAt: number;
      readonly lane: TimedLane;
    }
  | {
      readonly kind: "missing_task";
      readonly publishAt: number;
      readonly elapsed: boolean;
      readonly lane: TimedLane;
    }
  | {
      readonly kind: "mismatch";
      readonly reason: string;
      readonly publishAt: number;
      readonly lane: TimedLane;
      readonly task: ScheduledTask;
    }
  | {
      readonly kind: "paused";
      readonly publishAt: number;
      readonly lane: TimedLane;
      readonly task: ScheduledTask;
    }
  | {
      readonly kind: "running_or_queued";
      readonly publishAt: number;
      readonly lane: TimedLane;
      readonly task: ScheduledTask;
      readonly runStatus: string;
    }
  | {
      readonly kind: "elapsed";
      readonly publishAt: number;
      readonly lane: TimedLane;
      readonly task: ScheduledTask;
    }
  | {
      readonly kind: "eligible_armed";
      readonly publishAt: number;
      readonly lane: TimedLane;
      readonly task: ScheduledTask;
    };

const VALID_STATES = new Set<DecisionState>([
  "prepared",
  "waiting",
  "approved",
  "decided",
  "done",
  "closed",
  "superseded",
  "parked",
  "expired",
  "rejected",
  "wont_do",
]);

const STATUS_ALIASES: Readonly<Record<string, DecisionState>> = {
  "prepared (unsent)": "prepared",
  "waiting for the board": "waiting",
  confirmed: "decided",
  revised: "decided",
  reversed: "rejected",
  inconclusive: "closed",
};

const nonEmpty = Schema.Trimmed.check(Schema.isNonEmpty());
const optionalText = Schema.optional(nonEmpty);

const JsonOriginSchema = Schema.Struct({
  environmentId: optionalText,
  projectId: optionalText,
  threadId: nonEmpty,
});

const JsonCopySchema = Schema.Struct({
  path: nonEmpty,
  heading: nonEmpty,
});

const JsonPlatformSchema = Schema.Literals(["facebook", "linkedin"]);

const JsonArtifactSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("post"),
    platforms: Schema.Array(JsonPlatformSchema).check(Schema.isNonEmpty()),
    publisher: optionalText,
    logo: optionalText,
  }),
  Schema.Struct({
    type: Schema.Literal("page"),
    platform: JsonPlatformSchema,
    publisher: optionalText,
    cover: optionalText,
    logo: optionalText,
  }),
  Schema.Struct({
    type: Schema.Literal("email"),
  }),
  Schema.Struct({
    type: Schema.Literal("message"),
  }),
  Schema.Struct({
    type: Schema.Literal("web"),
    before: optionalText,
    after: nonEmpty,
  }),
]);

const JsonReviewSchema = Schema.Struct({
  version: Schema.Int.check(Schema.isGreaterThan(0)),
  item: optionalText,
  outcome: Schema.Literals(["unchanged", "edited", "rejected"]),
  by: nonEmpty,
  at: nonEmpty,
  words: optionalText,
  seen: Schema.optional(Schema.Array(nonEmpty)),
});

const JsonItemSchema = Schema.Struct({
  key: nonEmpty,
  revision: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  text: optionalText,
  copy: optionalText,
  heading: optionalText,
  images: Schema.optional(Schema.Array(nonEmpty)),
  choices: Schema.optional(Schema.Array(nonEmpty)),
  artifact: Schema.optional(JsonArtifactSchema),
  when: optionalText,
  link: optionalText,
  since: optionalText,
});

const JsonDecisionMetaSchema = Schema.Struct({
  schema: Schema.optional(Schema.Literal(2)),
  id: optionalText,
  status: nonEmpty,
  version: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  presented: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  prepared: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  kind: Schema.optional(
    Schema.Literals(["decision", "errand", "calibration", "checker-calibration"]),
  ),
  origin: Schema.optional(JsonOriginSchema),
  quick: Schema.optional(Schema.Boolean),
  urgent: Schema.optional(Schema.Boolean),
  dueBy: optionalText,
  blocks: optionalText,
  ifNoAnswer: optionalText,
  expected: Schema.optional(Schema.Struct({ what: nonEmpty, by: optionalText })),
  turnedOut: Schema.optional(
    Schema.Struct({
      at: nonEmpty,
      result: Schema.Literals(["as expected", "better", "worse"]),
      text: nonEmpty,
    }),
  ),
  autoApproved: Schema.optional(Schema.Struct({ at: nonEmpty })),
  priority: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  artifact: Schema.optional(JsonArtifactSchema),
  reviews: Schema.optional(Schema.Array(JsonReviewSchema)),
  batch: optionalText,
  lane: optionalText,
  reversibility: Schema.optional(Schema.Literals(["reversible", "compensatable", "irreversible"])),
  onTimeout: Schema.optional(Schema.Literals(["hold", "auto_approve"])),
  readyAt: optionalText,
  since: optionalText,
  reviewAvailableAt: optionalText,
  publishAt: optionalText,
  validUntil: optionalText,
  task: optionalText,
  commit: optionalText,
  preview: optionalText,
  choices: Schema.optional(Schema.Array(nonEmpty)),
  images: Schema.optional(Schema.Array(nonEmpty)),
  copy: Schema.optional(Schema.Union([JsonCopySchema, Schema.Array(JsonCopySchema)])),
  items: Schema.optional(Schema.Array(JsonItemSchema)),
});

const decodeJsonDecisionMeta = Schema.decodeUnknownSync(JsonDecisionMetaSchema);

function plain(text: string): string {
  return text
    .replace(/[*`_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function safeRepoPath(path: string): boolean {
  return (
    !/^[./\\~]|[\\:?#%\0]|(?:^|\/)\.|\/\//.test(path) &&
    !/(?:credential|secret|password|token|\.key$|\.pem$)/i.test(path)
  );
}

function isRealDay(day: string): boolean {
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(at.getTime()) && at.toISOString().startsWith(day);
}

/** `## Before this`: a summary, then `### <YYYY-MM-DD> | <who>` with what was written or said. */
export function parseBefore(body: string): Before {
  return {
    summary: textBeforeHeading(body, 3).trim(),
    messages: markdownSections(body, 3).flatMap(({ title, body: text }) => {
      const head = /^(\d{4}-\d{2}-\d{2})\s*\|\s*(us:\s*)?(\S.*)$/i.exec(title);
      if (!head || !isRealDay(head[1]!)) return [];
      // Written as a quote, so no line in it can be taken for a heading of the file's own.
      const plain = text.replace(/^>[ \t]?/gm, "").trim();
      return plain
        ? [{ day: head[1]!, who: head[3]!.trim(), ours: Boolean(head[2]), text: plain }]
        : [];
    }),
  };
}

/**
 * Strict ISO-8601 instant with mandatory timezone offset, validated against real calendar
 * days (rejects Feb 30) and real clock/offset bounds (rejects +00:60 or 25:00).
 */
export function parseStrictInstant(value: string | null | undefined): number {
  if (typeof value !== "string") return NaN;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|([+-])(\d{2}):(\d{2}))$/.exec(
      value.trim(),
    );
  if (!m) return NaN;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return NaN;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const maxDay = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (!maxDay || day < 1 || day > maxDay) return NaN;
  if (m[7] !== "Z") {
    const offH = Number(m[9]);
    const offM = Number(m[10]);
    if (offH > 14 || offM > 59 || (offH === 14 && offM > 0)) return NaN;
  }
  const parsed = Date.parse(value.trim());
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * Splits markdown into headings of `level` outside fenced code blocks.
 */
function markdownSections(
  body: string,
  level: number,
): { readonly title: string; readonly body: string }[] {
  const mark = "#".repeat(level) + " ";
  const out: { title: string; body: string }[] = [];
  let fence: { char: string; len: number } | null = null;
  for (const line of body
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .split("\n")) {
    const fm = /^[ ]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fm) {
      const char = fm[1]![0]!;
      const len = fm[1]!.length;
      if (fence === null) {
        fence = { char, len };
      } else if (
        char === fence.char &&
        len >= fence.len &&
        line.slice(fm[0].length).trim() === ""
      ) {
        fence = null;
      }
    }
    if (fence === null && line.startsWith(mark)) {
      out.push({ title: line.slice(mark.length).trim(), body: "" });
    } else if (out.length) {
      out[out.length - 1]!.body += line + "\n";
    }
  }
  return out;
}

function linesOutsideFences(text: string): string[] {
  const out: string[] = [];
  let fence: { char: string; len: number } | null = null;
  let inHtmlComment = false;
  for (const rawLine of text.replaceAll("\r\n", "\n").split("\n")) {
    let line = rawLine;
    const fm = /^[ ]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fm && !inHtmlComment) {
      const char = fm[1]![0]!;
      const len = fm[1]!.length;
      if (fence === null) {
        fence = { char, len };
      } else if (
        char === fence.char &&
        len >= fence.len &&
        line.slice(fm[0].length).trim() === ""
      ) {
        fence = null;
      }
      continue;
    }
    if (fence !== null) continue;
    if (inHtmlComment) {
      const endIdx = line.indexOf("-->");
      if (endIdx < 0) continue;
      inHtmlComment = false;
      line = line.slice(endIdx + 3);
    }
    line = line.replace(/<!--[\s\S]*?-->/g, "");
    const openIdx = line.indexOf("<!--");
    if (openIdx >= 0) {
      inHtmlComment = true;
      line = line.slice(0, openIdx);
    }
    out.push(line);
  }
  return out;
}

function textBeforeHeading(text: string, level: number): string {
  const mark = "#".repeat(level) + " ";
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    const fm = /^[ \t]*(`{3,}|~{3,})/.exec(line);
    if (fm) {
      if (fence === null) fence = fm[1]![0]!;
      else if (fm[1]![0] === fence) fence = null;
    }
    if (fence === null && line.startsWith(mark)) break;
    out.push(line);
  }
  return out.join("\n").trim();
}

const RASTER_RE =
  /`([^`\s]+\/[^`\s]+\.(?:png|jpe?g|gif|webp|avif))`|!\[[^\]]*\]\(([^)\s]+\.(?:png|jpe?g|gif|webp|avif))\)/gi;

/** Where a picture in a text lies: counted from the text's own folder, as Markdown does. */
export function resolveDocumentImagePath(
  rawSrc: string | undefined,
  documentPath: string | undefined,
): string | null {
  if (!rawSrc) return null;
  const trimmed = rawSrc.trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("/") || trimmed.includes("\\")) {
    return null;
  }
  const baseParts = documentPath ? documentPath.split("/").slice(0, -1) : [];
  const combined = [...baseParts, ...trimmed.split("/")];
  const resolved: string[] = [];
  for (const part of combined) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (resolved.length === 0) return null;
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }
  const joined = resolved.join("/");
  if (
    !joined ||
    /(?:credential|secret|password|token|\.key$|\.pem$)/i.test(joined) ||
    !/\.(?:png|jpe?g|gif|webp|avif)$/i.test(joined)
  ) {
    return null;
  }
  return joined;
}

function extractMediaPaths(text: string, documentPath?: string): string[] {
  const stripped = text.replace(/~~[\s\S]*?~~/g, "");
  const found = [...stripped.matchAll(RASTER_RE)].flatMap(
    (m) => m[1] ?? (documentPath ? resolveDocumentImagePath(m[2], documentPath) : m[2]) ?? [],
  );
  return [...new Set(found)].filter(safeRepoPath).slice(0, 8);
}

function extractCopyRefs(text: string): CopyRef[] {
  const re = /"(Text \(v\d+, \w+\))"\s+(?:section\s+)?of\s+`([^`\s]+\.md)`/g;
  const out = new Map<string, CopyRef>();
  for (const [, heading, path] of text.matchAll(re)) {
    if (path && heading && safeRepoPath(path)) {
      out.set(`${path}#${heading}`, { path, heading });
    }
  }
  return [...out.values()];
}

/**
 * Extracts exact copy under a single unique `## <heading>` section (normalized to LF,
 * outer blank lines trimmed). If quoted (`>` lines), unquotes them; otherwise uses section text.
 * Returns null if missing, empty, or duplicated so the card refuses quick-reply.
 */
export function extractCopySection(fileContents: string, heading: string): string | null {
  const hits = markdownSections(fileContents, 2).filter((s) => s.title === heading);
  if (hits.length !== 1) return null;
  const rawBody = hits[0]!.body.replace(/^\n+|\s+$/g, "");
  if (!rawBody) return null;
  const lines = rawBody.split("\n");
  // Quoted from top to bottom, the marks are not part of the text. A mail with an earlier reply
  // quoted in it is one text, and dropping the rest of it would show him the wrong words.
  const extracted = lines.every((l) => l.startsWith(">") || !l.trim())
    ? lines
        .filter((l) => l.startsWith(">"))
        .map((l) => l.replace(/^> ?/, ""))
        .join("\n")
        .replace(/^\n+|\s+$/g, "")
    : rawBody;
  return extracted ? extracted + "\n" : null;
}

/**
 * Computes Git's native SHA-1 blob object ID (`blob <len>\0<bytes>`) so agents can verify
 * with `git hash-object` and recover exact approved bytes via `git cat-file`.
 */
export async function gitBlobId(bytes: Uint8Array): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const digest = await crypto.subtle.digest("SHA-1", all);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function gitTextBlobId(text: string): Promise<string | null> {
  return gitBlobId(new TextEncoder().encode(text));
}

function hasDuplicateJsonKeys(source: string): string | null {
  let i = 0;
  const n = source.length;
  function skipWs() {
    while (i < n && /[ \t\r\n]/.test(source[i]!)) i++;
  }
  function parseString(): string {
    i++; // opening "
    let out = "";
    while (i < n) {
      const ch = source[i++]!;
      if (ch === '"') return out;
      if (ch === "\\") {
        const esc = source[i++]!;
        if (esc === "u") {
          const hex = source.slice(i, i + 4);
          i += 4;
          out += String.fromCharCode(Number.parseInt(hex, 16));
        } else {
          out += esc;
        }
      } else {
        out += ch;
      }
    }
    return out;
  }
  function scanValue(): string | null {
    skipWs();
    if (i >= n) return null;
    const ch = source[i]!;
    if (ch === '"') {
      parseString();
      return null;
    }
    if (ch === "{") {
      i++;
      const keys = new Set<string>();
      skipWs();
      if (source[i] === "}") {
        i++;
        return null;
      }
      while (i < n) {
        skipWs();
        if (source[i] !== '"') return null;
        const key = parseString();
        if (keys.has(key)) return key;
        keys.add(key);
        skipWs();
        if (source[i] !== ":") return null;
        i++;
        const dup = scanValue();
        if (dup) return dup;
        skipWs();
        if (source[i] === ",") {
          i++;
          continue;
        }
        if (source[i] === "}") {
          i++;
          return null;
        }
        return null;
      }
      return null;
    }
    if (ch === "[") {
      i++;
      skipWs();
      if (source[i] === "]") {
        i++;
        return null;
      }
      while (i < n) {
        const dup = scanValue();
        if (dup) return dup;
        skipWs();
        if (source[i] === ",") {
          i++;
          continue;
        }
        if (source[i] === "]") {
          i++;
          return null;
        }
        return null;
      }
      return null;
    }
    while (i < n && !/[,}\]\s]/.test(source[i]!)) i++;
    return null;
  }
  return scanValue();
}

interface FencedDecisionExtract {
  readonly json: string;
  readonly bodyWithoutBlock: string;
  readonly count: number;
}

function extractFencedDecisionBlocks(input: string): FencedDecisionExtract | null {
  const normalized = input.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const lines = normalized.split("\n");
  let insideFence: string | null = null;
  let seenH2 = false;
  let capturing = false;
  let blockLines: string[] = [];
  let firstJson: string | null = null;
  let count = 0;
  const keptLines: string[] = [];

  for (const line of lines) {
    if (capturing) {
      if (/^[ \t]*(`{3,}|~{3,})[ \t]*$/.test(line) && line.trim()[0] === insideFence) {
        if (firstJson === null) firstJson = blockLines.join("\n");
        capturing = false;
        insideFence = null;
        blockLines = [];
      } else {
        blockLines.push(line);
      }
      continue;
    }
    const open = /^[ \t]*(`{3,}|~{3,})[ \t]*(.*)$/.exec(line);
    if (open) {
      const char = open[1]![0]!;
      if (insideFence === null) {
        const info = open[2]!.trim().toLowerCase();
        if (!seenH2 && (info === "json decision" || info === "decision")) {
          count++;
          insideFence = char;
          capturing = true;
          blockLines = [];
          continue;
        }
        insideFence = char;
      } else if (char === insideFence && !open[2]!.trim()) {
        insideFence = null;
      }
      keptLines.push(line);
      continue;
    }
    if (insideFence === null && line.startsWith("## ")) {
      seenH2 = true;
    }
    keptLines.push(line);
  }
  if (capturing) {
    throw new Error("Unclosed ```json decision block");
  }
  if (count === 0 || firstJson === null) return null;
  return { json: firstJson, bodyWithoutBlock: keptLines.join("\n"), count };
}

function extractDepthSection(
  parts: readonly { readonly title: string; readonly body: string }[],
  n: 1 | 2,
  warnings: string[],
): string {
  const pattern = n === 1 ? /^Depth 1(?:\b|:|\s|$)|^Why\b/i : /^Depth 2(?:\b|:|\s|$)|^Evidence\b/i;
  const hits = parts.filter((p) => pattern.test(p.title));
  if (hits.length > 1) warnings.push(`Multiple Depth ${n} sections found`);
  return hits[0]?.body.trim() ?? "";
}

function parseV2Decision(
  path: string,
  id: string,
  extracted: FencedDecisionExtract,
  raw: string,
): ParsedDecision {
  const warnings: string[] = [];
  if (extracted.count > 1) {
    throw new Error("More than one ```json decision block before the first ## heading");
  }
  const dupKey = hasDuplicateJsonKeys(extracted.json);
  if (dupKey) throw new Error(`Duplicate JSON key: ${dupKey}`);
  const parsedUnknown: unknown = JSON.parse(extracted.json);
  const meta = decodeJsonDecisionMeta(parsedUnknown);

  if (meta.id && meta.id !== id) warnings.push(`id "${meta.id}" differs from filename "${id}"`);
  const rawStatus = meta.status.toLowerCase();
  const mappedStatus = STATUS_ALIASES[rawStatus] ?? (rawStatus as DecisionState);
  const state: DecisionState = VALID_STATES.has(mappedStatus) ? mappedStatus : "unknown";
  if (state === "unknown") warnings.push(`Unknown status "${meta.status}"`);

  if (meta.origin && !meta.origin.environmentId) {
    warnings.push("origin.threadId is present without origin.environmentId");
  }
  if (meta.commit && !/^[0-9a-f]{40}$/.test(meta.commit)) {
    warnings.push("commit must be a 40-character hexadecimal SHA");
  }
  for (const [label, value] of [
    ["readyAt", meta.readyAt],
    ["reviewAvailableAt", meta.reviewAvailableAt],
    ["publishAt", meta.publishAt],
    ["validUntil", meta.validUntil],
    ["dueBy", meta.dueBy],
  ] as const) {
    if (value && !Number.isFinite(parseStrictInstant(value))) {
      warnings.push(`${label} must be a valid ISO timestamp with timezone offset`);
    }
  }

  const collectArtifactImages = (art: DecisionArtifact | undefined): string[] => {
    if (!art) return [];
    const rawPaths: string[] = [];
    if (art.type === "post" && art.logo) rawPaths.push(art.logo);
    if (art.type === "page") {
      if (art.cover) rawPaths.push(art.cover);
      if (art.logo) rawPaths.push(art.logo);
    }
    if (art.type === "web") {
      if (art.before) rawPaths.push(art.before);
      rawPaths.push(art.after);
    }
    const valid: string[] = [];
    for (const p of rawPaths) {
      if (safeRepoPath(p)) valid.push(p);
      else warnings.push(`Unsafe artifact image path rejected: ${p}`);
    }
    return valid;
  };

  const h1 = markdownSections(extracted.bodyWithoutBlock, 1)[0];
  const title = h1?.title || id;
  const layer0 = textBeforeHeading(h1?.body ?? extracted.bodyWithoutBlock, 2);
  const parts = markdownSections(extracted.bodyWithoutBlock, 2);
  const why = extractDepthSection(parts, 1, warnings);
  const evidence = extractDepthSection(parts, 2, warnings);
  const before: Record<string, Before> = {};
  for (const { title, body } of parts) {
    const match = /^Before this(?::\s*(.+))?$/i.exec(title);
    if (!match) continue;
    const key = match[1]?.trim() || "main";
    if (before[key]) warnings.push(`Two sections "${title}"`);
    before[key] ??= parseBefore(body);
  }

  const metaCopies: CopyRef[] = [];
  if (meta.copy) {
    const list = Array.isArray(meta.copy) ? meta.copy : [meta.copy];
    for (const c of list) {
      if (safeRepoPath(c.path)) metaCopies.push(c);
      else warnings.push(`Unsafe copy path rejected: ${c.path}`);
    }
  }
  if (meta.copy && meta.items?.length) {
    warnings.push("Do not combine root copy with items[]; bind copy per item");
  }
  const itemCopies: CopyRef[] = [];
  const itemImages: string[] = [...collectArtifactImages(meta.artifact)];
  const asks: DecisionAsk[] = [];
  const itemKeySet = new Set<string>();

  if (meta.items?.length) {
    for (const item of meta.items) {
      if (itemKeySet.has(item.key)) warnings.push(`Duplicate item key "${item.key}"`);
      itemKeySet.add(item.key);
      let copy: CopyRef | undefined;
      if (item.copy && item.heading) {
        if (safeRepoPath(item.copy)) {
          copy = { path: item.copy, heading: item.heading };
          itemCopies.push(copy);
        } else {
          warnings.push(`Unsafe item copy path rejected: ${item.copy}`);
        }
      }
      const imgs = [
        ...(item.images ?? []).filter(safeRepoPath),
        ...collectArtifactImages(item.artifact),
      ];
      itemImages.push(...imgs);
      asks.push({
        key: item.key,
        text: item.text ?? layer0,
        replies: item.choices ?? [],
        answerLine: null,
        copy,
        images: [...new Set(imgs)],
        artifact: item.artifact,
        when: item.when,
        link: item.link && /^https:\/\//i.test(item.link) ? item.link : undefined,
        since: item.since,
      });
    }
  } else {
    asks.push({
      key: "main",
      text: layer0,
      replies: meta.choices ?? [],
      answerLine: null,
      copy: metaCopies[0],
      artifact: meta.artifact,
    });
  }

  const listedImages = (meta.images ?? []).filter((p) => {
    const ok = /^https:\/\//i.test(p) || safeRepoPath(p);
    if (!ok) warnings.push(`Unsafe image path rejected: ${p}`);
    return ok;
  });
  const distinctImages = [
    ...new Set([...listedImages, ...itemImages, ...extractMediaPaths(layer0, path)]),
  ];
  // Eight pictures for one question, or for each piece of a campaign.
  const imageLimit = 8 * Math.max(1, meta.items?.length ?? 1);
  if (distinctImages.length > imageLimit) {
    warnings.push(
      `Decision declares ${distinctImages.length} distinct images (maximum ${imageLimit} for verified quick reply)`,
    );
  }
  const allImages = distinctImages.slice(0, imageLimit);
  const checkArtifactCopy = (
    art: DecisionArtifact | undefined,
    hasCopy: boolean,
    label: string,
  ) => {
    if (!art) return;
    if (["post", "email", "message"].includes(art.type) && !hasCopy) {
      warnings.push(`${label} (${art.type}) requires bound copy`);
    } else if (art.type === "page" && !hasCopy && !art.cover) {
      warnings.push(`${label} (page) requires bound copy or cover`);
    }
  };
  checkArtifactCopy(meta.artifact, metaCopies.length > 0, "artifact");
  if (meta.items?.length) {
    for (const ask of asks) {
      checkArtifactCopy(ask.artifact, Boolean(ask.copy), `items[${ask.key}].artifact`);
    }
  }
  const allCopies = [
    ...new Map(
      [...metaCopies, ...itemCopies, ...extractCopyRefs(layer0)].map((c) => [
        `${c.path}#${c.heading}`,
        c,
      ]),
    ).values(),
  ];

  const version = meta.presented ?? meta.version ?? 1;
  const maxVersion = Math.max(version, meta.prepared ?? 1, meta.version ?? 1);
  const validReviews: DecisionReview[] = [];
  for (const rev of meta.reviews ?? []) {
    if (rev.version > maxVersion) {
      warnings.push(`review version ${rev.version} exceeds highest known version ${maxVersion}`);
      continue;
    }
    if (rev.item && itemKeySet.size > 0 && rev.version === version && !itemKeySet.has(rev.item)) {
      warnings.push(`review references unknown item "${rev.item}"`);
      continue;
    }
    if (!Number.isFinite(parseStrictInstant(rev.at))) {
      warnings.push(`review.at must be a valid ISO timestamp with timezone offset`);
      continue;
    }
    validReviews.push(rev);
  }
  const draft: DecisionDraftSummary | null =
    meta.prepared && meta.prepared > version
      ? {
          version: meta.prepared,
          heading: `v${meta.prepared}`,
          text: "",
        }
      : null;

  const kind = meta.kind === "checker-calibration" ? "calibration" : (meta.kind ?? "decision");
  const quickReplyAllowed =
    state === "waiting" &&
    kind !== "errand" &&
    draft === null &&
    warnings.length === 0 &&
    Boolean(title);

  return {
    path,
    id,
    title,
    version,
    draft,
    state,
    statusText: meta.status,
    kind,
    legacy: false,
    decidedBy: null,
    decidedAt: null,
    asks,
    intro: meta.items?.length ? layer0.trim() : undefined,
    images: allImages,
    copies: allCopies,
    why,
    evidence,
    detail: "",
    origin: meta.origin ?? null,
    quick: Boolean(meta.quick),
    urgent: Boolean(meta.urgent),
    dueBy: meta.dueBy && Number.isFinite(parseStrictInstant(meta.dueBy)) ? meta.dueBy : null,
    blocks: meta.blocks ?? null,
    ifNoAnswer: meta.ifNoAnswer ?? null,
    before,
    expected: meta.expected ? { what: meta.expected.what, by: meta.expected.by ?? null } : null,
    turnedOut: meta.turnedOut ?? null,
    autoApproved: meta.autoApproved,
    priority: meta.priority ?? null,
    artifact: meta.artifact ?? null,
    reviews: validReviews,
    batch: meta.batch ?? null,
    lane: meta.lane ?? null,
    reversibility: meta.reversibility ?? null,
    onTimeout: meta.onTimeout ?? null,
    readyAt: meta.readyAt ?? null,
    since: meta.since,
    reviewAvailableAt: meta.reviewAvailableAt ?? null,
    publishAt: meta.publishAt ?? null,
    validUntil: meta.validUntil ?? null,
    taskId: meta.task ?? null,
    commit: meta.commit && /^[0-9a-f]{40}$/.test(meta.commit) ? meta.commit : null,
    preview: meta.preview && /^https:\/\//i.test(meta.preview) ? meta.preview : null,
    doubt: null,
    quickReplyAllowed,
    warnings,
    parseError: null,
    raw,
  };
}

interface LegacyRevision {
  readonly n: number;
  readonly heading: string;
  readonly shown: boolean;
  readonly contradictory: boolean;
  readonly body: string;
}

const LEGACY_SENT_RE =
  /^(?:Sent|Shown|Resent|Follow-up)\b[^:\n]*:\s*\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}\b/m;
const LEGACY_UNSENT_RE = /\b(?:unsent|not sent yet|never sent)\b/i;
const LEGACY_HEAD_SHOWN_RE = /\bshown to\b/i;
const LEGACY_WAIT_RE =
  /waiting for (?:the board|kristian|søren)|\bneeds (?:kristian|søren|the board)\b/i;
const LEGACY_DONE_PATTERNS: readonly (readonly [DecisionState, RegExp])[] = [
  ["superseded", /^(?:superseded|replaced)\b/i],
  ["parked", /^parked\b/i],
  ["expired", /^expired\b/i],
  ["wont_do", /^(?:won['’]t[ _]do|rejected|withdrawn)\b/i],
  ["closed", /^(?:closed|resolved)\b/i],
  ["decided", /^(?:decided|approved|executed)\b/i],
];

function extractLegacyRevisions(body: string): LegacyRevision[] {
  const out: {
    n: number;
    heading: string;
    shown: boolean;
    contradictory: boolean;
    body: string;
  }[] = [];
  let fence: string | null = null;
  let cur: (typeof out)[number] | null = null;
  for (const line of body
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .split("\n")) {
    const fm = /^[ \t]*(`{3,}|~{3,})/.exec(line);
    if (fm) {
      if (fence === null) fence = fm[1]![0]!;
      else if (fm[1]![0] === fence) fence = null;
    }
    const m = fence === null ? /^### Version (\d+)\b(.*)$/i.exec(line) : null;
    if (m) {
      cur = {
        n: Number(m[1]),
        heading: m[2]!.trim(),
        shown: false,
        contradictory: false,
        body: "",
      };
      out.push(cur);
      continue;
    }
    if (fence === null && /^#{1,3} /.test(line)) {
      cur = null;
      continue;
    }
    if (cur) cur.body += line + "\n";
  }
  for (const r of out) {
    const sent = LEGACY_SENT_RE.test(r.body) || LEGACY_HEAD_SHOWN_RE.test(r.heading);
    r.shown = sent;
    r.contradictory = sent && LEGACY_UNSENT_RE.test(r.heading);
  }
  return out.sort((a, b) => b.n - a.n);
}

function classifyLegacyRevisions(
  body: string,
  statusKind: "waits" | "closed" | "other",
  closedState: DecisionState = "closed",
) {
  const waits = statusKind === "waits";
  const revs = extractLegacyRevisions(body);
  const nums = revs.map((r) => r.n);
  const presented = revs.find((r) => r.shown) ?? null;
  const drafts = revs.filter((r) => !r.shown && r.n > (presented?.n ?? 0));
  const head = body.split(/^## /m)[0] ?? "";
  const claims = [...head.matchAll(/version (\d+)(?: \([^)]*\))? shown/gi)].map((m) =>
    Number(m[1]),
  );
  const doubt =
    new Set(nums).size !== nums.length
      ? "two sections share a version number"
      : revs.some((r) => r.contradictory && r.n >= (presented?.n ?? 0))
        ? "marked unsent but has a send line"
        : claims.some((n) => n !== presented?.n)
          ? "header and send lines name different versions"
          : null;
  const open = waits && presented ? presented.n : null;
  const state: DecisionState =
    statusKind === "closed"
      ? closedState
      : open
        ? "waiting"
        : waits || drafts.length > 0
          ? "prepared"
          : closedState;
  const draft = state === closedState && statusKind === "closed" ? null : (drafts[0]?.n ?? null);
  return {
    state,
    open,
    draft,
    doubt,
    quickReply: state === "waiting" && draft === null && doubt === null,
    presentedRev: presented,
    draftRev: draft !== null ? (drafts[0] ?? null) : null,
    latestRev: revs[0] ?? null,
  };
}

function legacyAsksFromSection(section: string, title: string): DecisionAsk[] {
  const lead = /\*\*(?:Short version|Short ask)[^\n]*/i.exec(section);
  if (lead) {
    const quoted: string[] = [];
    let block: string[] = [];
    let seen = false;
    for (const line of section.slice(lead.index + lead[0].length).split("\n")) {
      if (line.startsWith(">")) {
        seen = true;
        block.push(line.replace(/^> ?/, ""));
        continue;
      }
      if (block.length) {
        quoted.push(block.join("\n").trim());
        block = [];
      }
      if (seen && line.trim()) break;
    }
    if (block.length) quoted.push(block.join("\n").trim());
    const texts = quoted.length
      ? quoted
      : [
          lead[0]
            .replace(/^.*?:\*\*\s*/, "")
            .replace(/^[*"“]+|[*"”]+$/g, "")
            .trim(),
        ];
    return texts.filter(Boolean).map((text, idx) => {
      const answer = /\*\*(?:Svar|Your answer|Answer):?\*\*:?\s*([\s\S]*)$|(Svar »[\s\S]*)$/i.exec(
        text,
      );
      const line = answer ? (answer[1] ?? answer[2])!.trim() : null;
      const replies = line
        ? [...line.matchAll(/»([^«]+)«/g)].map((m) => m[1]!.replace(/\s+/g, " "))
        : [];
      return {
        key: texts.length === 1 ? "main" : `item-${idx + 1}`,
        text: (answer ? text.slice(0, answer.index) : text).trim(),
        replies: [...new Set(replies)],
        answerLine: line,
      };
    });
  }
  const decision = /\*\*The decision:\*\*\s*([\s\S]*?)(?:\n\n|$)/i.exec(section);
  return [
    {
      key: "main",
      text: decision ? decision[1]!.trim() : title,
      replies: [],
      answerLine: null,
    },
  ];
}

function parseLegacyDecision(path: string, id: string, raw: string): ParsedDecision {
  const body = raw.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const title = /^# (.+)$/m.exec(body)?.[1]?.trim() ?? id;
  const head = body.split(/^## /m)[0] ?? "";
  const fields = new Map<string, string>();
  for (const m of head.matchAll(/^- \*\*([^*:\n]+):\*\*([\s\S]*?)(?=^- \*\*|(?![\s\S]))/gm)) {
    fields.set(m[1]!.toLowerCase(), m[2]!.trim());
  }
  const field = (name: string) => fields.get(name) ?? "";
  const statusText = field("status");
  const statusPlain = plain(statusText).replace(/^[-–\s]+/, "");
  const errand = /\bneeds (?:kristian|søren) to\b/i.test(statusPlain);
  const waits = LEGACY_WAIT_RE.test(statusPlain);
  const doneMatch = LEGACY_DONE_PATTERNS.find(([, re]) => re.test(statusPlain));
  const statusKind: "waits" | "closed" | "other" = waits ? "waits" : doneMatch ? "closed" : "other";
  const closedState: DecisionState = doneMatch?.[0] ?? "unknown";

  const classified = classifyLegacyRevisions(body, statusKind, closedState);
  // Show ONLY the presented revision when waiting, never silently substitute a newer unsent draft!
  const activeRev =
    classified.state === "waiting"
      ? classified.presentedRev
      : (classified.draftRev ?? classified.latestRev);
  const shownText = (activeRev?.body ?? "").split(/^Sent: |^Resent|^<details>/m)[0] ?? "";
  const part = (names: readonly string[]) =>
    names
      .flatMap((n) =>
        fields.get(n) ? [`**${n[0]!.toUpperCase()}${n.slice(1)}:** ${fields.get(n)}`] : [],
      )
      .join("\n\n");

  const asks: DecisionAsk[] = errand
    ? [{ key: "main", text: statusPlain, replies: [], answerLine: null }]
    : legacyAsksFromSection(shownText, title);

  const version =
    classified.open ??
    classified.draft ??
    activeRev?.n ??
    Number(/version (\d+)/i.exec(field("reference"))?.[1] ?? 1);

  const draft: DecisionDraftSummary | null =
    classified.draftRev && classified.draft !== null
      ? {
          version: classified.draft,
          heading: `Version ${classified.draft} ${classified.draftRev.heading}`.trim(),
          text: (classified.draftRev.body.split(/^Sent: |^<details>/m)[0] ?? "").trim(),
        }
      : null;

  const firstReadyRaw = field("first ready");
  const readyAt = firstReadyRaw || null;
  const images = extractMediaPaths(
    activeRev ? `${shownText}\n${classified.draftRev ? "" : field("covers")}` : body,
  );
  const copies = extractCopyRefs(shownText);

  const finalState: DecisionState = !fields.has("status")
    ? "unknown"
    : errand && waits
      ? "waiting"
      : classified.state;

  const decidedByRaw = plain(field("decided by")).trim() || null;
  const decidedAt =
    extractExplicitEnglishDate(decidedByRaw) ?? extractExplicitEnglishDate(statusPlain);

  return {
    path,
    id,
    title,
    version,
    draft,
    state: finalState,
    statusText,
    kind: errand ? "errand" : "decision",
    legacy: true,
    decidedBy: decidedByRaw,
    decidedAt,
    asks,
    images,
    copies,
    why: part(["covers", "waiting on it", "we expect", "falls due"]),
    evidence: part(["rests on", "bring it back if"]),
    detail: shownText.trim(),
    origin: null,
    quick: false,
    urgent: /\burgent\b/i.test(statusPlain) || /\basap\b/i.test(field("falls due")),
    dueBy: null,
    blocks: null,
    ifNoAnswer: null,
    before: {},
    expected: null,
    turnedOut: null,
    priority: null,
    artifact: null,
    reviews: [],
    batch: null,
    lane: null,
    reversibility: null,
    onTimeout: null,
    readyAt,
    reviewAvailableAt: null,
    publishAt: null,
    validUntil: null,
    taskId: null,
    commit: null,
    preview: null,
    doubt: classified.doubt,
    quickReplyAllowed: classified.quickReply && !errand,
    warnings: [],
    parseError: null,
    raw,
  };
}

export function parseDecisionFile(path: string, contents: string): ParsedDecision {
  const id = path.split("/").pop()!.replace(/\.md$/i, "");
  try {
    const fenced = extractFencedDecisionBlocks(contents);
    if (fenced) {
      return parseV2Decision(path, id, fenced, contents);
    }
    return parseLegacyDecision(path, id, contents);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not parse decision file";
    return {
      path,
      id,
      title: id,
      version: 1,
      draft: null,
      state: "unknown",
      statusText: "unreadable",
      kind: "decision",
      legacy: false,
      decidedBy: null,
      decidedAt: null,
      asks: [],
      images: [],
      copies: [],
      why: "",
      evidence: "",
      detail: "",
      origin: null,
      quick: false,
      urgent: true,
      dueBy: null,
      blocks: null,
      ifNoAnswer: null,
      before: {},
      expected: null,
      turnedOut: null,
      priority: null,
      artifact: null,
      reviews: [],
      batch: null,
      lane: null,
      reversibility: null,
      onTimeout: null,
      readyAt: null,
      reviewAvailableAt: null,
      publishAt: null,
      validUntil: null,
      taskId: null,
      commit: null,
      preview: null,
      doubt: null,
      quickReplyAllowed: false,
      warnings: [],
      parseError: message,
      raw: contents,
    };
  }
}

const TIMED_LANE_RE =
  /^- `([a-z0-9][a-z0-9-]*)` \| min (\d{1,4})h \| (reversible|compensatable) \| ([^ \n][^\n]*)$/;

/**
 * Parses `## Timed auto-approve lanes` from AUTHORITY.md, strictly ignoring lines inside
 * code fences (so illustrative examples never become active lanes) and invalidating duplicate lane names.
 */
export function parseTimedLanes(authority: string | null | undefined): Map<string, TimedLane> {
  const hits = markdownSections(authority ?? "", 2).filter(
    (s) => s.title === "Timed auto-approve lanes",
  );
  const lanes = new Map<string, TimedLane>();
  if (hits.length !== 1) return lanes;
  const seen = new Set<string>();
  for (const line of linesOutsideFences(hits[0]!.body)) {
    if (/^(?: {4}|\t)/.test(line)) continue;
    const m = TIMED_LANE_RE.exec(line.trim());
    if (!m) continue;
    const lane = m[1]!;
    if (seen.has(lane)) {
      lanes.delete(lane);
    } else {
      lanes.set(lane, {
        lane,
        minHours: Number(m[2]),
        maxReversibility: m[3] as TimedLane["maxReversibility"],
        covers: m[4]!.trim(),
      });
    }
    seen.add(lane);
  }
  return lanes;
}

/**
 * Detects board members named in AUTHORITY.md (`Kristian Bilstrup`, `Søren Lund Pedersen`).
 */
export function parseBoardMembers(authority: string | null | undefined): string[] {
  if (!authority) return [];
  const line = /- \*\*The board\*\*[^\n]*/i.exec(authority)?.[0] ?? authority.slice(0, 1000);
  const found: string[] = [];
  if (/Kristian Bilstrup/i.test(line)) found.push("Kristian Bilstrup");
  if (/Søren Lund Pedersen/i.test(line)) found.push("Søren Lund Pedersen");
  return found;
}

export function canDisableScheduledTask(decision: ParsedDecision, task: ScheduledTask): boolean {
  return (
    Boolean(decision.taskId) &&
    task.id === decision.taskId &&
    task.schedule.type === "once" &&
    Boolean(decision.origin?.threadId) &&
    task.threadId === decision.origin?.threadId &&
    task.enabled
  );
}

export function evaluateLiveTimer(
  decision: ParsedDecision,
  authority: string | null | undefined,
  task: ScheduledTask | undefined,
  targetHostOffline: { readonly host: string } | null,
  now: number,
): LiveTimerStatus {
  if (!isOpenDecision(decision.state) || (!decision.publishAt && !decision.lane)) {
    return { kind: "none" };
  }
  const publishMs = parseStrictInstant(decision.publishAt);
  const startMs = parseStrictInstant(decision.reviewAvailableAt);
  const req = (
    reason: Extract<LiveTimerStatus, { kind: "requires_ok" }>["reason"],
  ): LiveTimerStatus => ({
    kind: "requires_ok",
    reason,
    publishAt: Number.isFinite(publishMs) ? publishMs : null,
  });

  if (!decision.lane) return req("no_lane");
  if (
    decision.state !== "waiting" ||
    decision.kind === "errand" ||
    decision.draft !== null ||
    decision.onTimeout === "hold" ||
    decision.warnings.length > 0 ||
    decision.parseError
  ) {
    return req("not_ready");
  }
  if (!Number.isFinite(publishMs) || !Number.isFinite(startMs)) return req("bad_time");
  const lane = parseTimedLanes(authority).get(decision.lane);
  if (!lane) return req("lane_not_authorized");
  if (decision.reversibility === "irreversible") return req("irreversible");
  if (decision.reversibility === "compensatable" && lane.maxReversibility === "reversible") {
    return req("exceeds_lane");
  }
  if (publishMs - startMs < lane.minHours * 3_600_000) return req("window_too_short");
  if (!decision.taskId) return req("no_task");
  if (targetHostOffline && !task) {
    return { kind: "host_offline", host: targetHostOffline.host, publishAt: publishMs, lane };
  }
  if (!task) {
    return { kind: "missing_task", publishAt: publishMs, elapsed: now >= publishMs, lane };
  }
  if (task.schedule.type !== "once") {
    return {
      kind: "mismatch",
      reason: "linked schedule is not a one-time task",
      publishAt: publishMs,
      lane,
      task,
    };
  }
  if (decision.origin?.threadId && task.threadId !== decision.origin.threadId) {
    return {
      kind: "mismatch",
      reason: "linked schedule targets a different thread",
      publishAt: publishMs,
      lane,
      task,
    };
  }
  const runStatus = reportedScheduledRunStatus(task);
  if (runStatus === "running" || runStatus === "queued" || task.lastRunInProgress) {
    return { kind: "running_or_queued", publishAt: publishMs, lane, task, runStatus };
  }
  if (!task.enabled) {
    return { kind: "paused", publishAt: publishMs, lane, task };
  }
  const taskRunMs = parseStrictInstant(task.schedule.runAt);
  if (!Number.isFinite(taskRunMs) || Math.abs(taskRunMs - publishMs) > 60_000) {
    return {
      kind: "mismatch",
      reason: "timer run time disagrees with publishAt",
      publishAt: publishMs,
      lane,
      task,
    };
  }
  if (runStatus === "succeeded" || !task.nextRunAt || now >= publishMs) {
    return { kind: "elapsed", publishAt: publishMs, lane, task };
  }
  return { kind: "eligible_armed", publishAt: publishMs, lane, task };
}

/**
 * How far a checkout trails the shared main branch, or null when it says something of its own: another
 * branch, or commits nobody else has. Loose files on a machine do not count: every machine has some.
 */
function commitsMissing(vcs: CheckoutVcsFacts | null): number | null {
  return vcs?.onDefault && vcs.ahead === 0 ? vcs.behind : null;
}

/** The newest shared version speaks. Versions that cannot be put in order are a conflict. */
export function mergeDecisionCopies<TMeta>(
  copies: readonly DecisionSourceCopy<TMeta>[],
): MergedDecisionCopies<TMeta> {
  const shared = copies.flatMap((copy) => {
    const missing = commitsMissing(copy.vcs);
    return missing === null ? [] : [{ copy, missing }];
  });
  const least = Math.min(...shared.map((s) => s.missing));
  const newest = shared.filter((s) => s.missing === least).map((s) => s.copy);
  const own = copies.filter((copy) => commitsMissing(copy.vcs) === null);
  const texts = new Set([...newest, ...own].map((copy) => copy.text));
  return texts.size === 1
    ? { kind: "one", use: newest[0] ?? own[0]! }
    : { kind: "conflict", copies: [...copies] };
}

export function parseNonGoals(contents: string): NonGoalEntry[] {
  return markdownSections(contents, 2).map((sec) => {
    const said =
      /^- \*\*Said:\*\*\s*(.+)$/im.exec(sec.body)?.[1]?.trim() ??
      /^- Said:\s*(.+)$/im.exec(sec.body)?.[1]?.trim() ??
      null;
    const decision =
      /^- \*\*Decision:\*\*\s*(.+)$/im.exec(sec.body)?.[1]?.trim() ??
      /^- Decision:\s*(.+)$/im.exec(sec.body)?.[1]?.trim() ??
      null;
    const reviewBy =
      /^- \*\*Review by:\*\*\s*(.+)$/im.exec(sec.body)?.[1]?.trim() ??
      /^- Review by:\s*(.+)$/im.exec(sec.body)?.[1]?.trim() ??
      null;
    return { title: sec.title, said, decision, reviewBy, body: sec.body.trim() };
  });
}

export function parseMissionFile(path: string, contents: string): MissionEntry {
  const slug = path.split("/").pop()!.replace(/\.md$/i, "");
  const normalized = contents.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const title = /^# (.+)$/m.exec(normalized)?.[1]?.trim() ?? slug;
  const status =
    /^(?:- \*\*Status:\*\*|status:)\s*(.+)$/im.exec(normalized)?.[1]?.trim() ?? "active";
  const owner = /^(?:- \*\*Owner:\*\*|owner:)\s*(.+)$/im.exec(normalized)?.[1]?.trim() ?? null;
  const envId = /^environment(?:Id)?:\s*(.+)$/im.exec(normalized)?.[1]?.trim();
  const threadId = /^(?:origin|threadId):\s*(.+)$/im.exec(normalized)?.[1]?.trim();
  const secs = markdownSections(normalized, 2);
  const pick = (name: string) =>
    secs.find((s) => s.title.toLowerCase().startsWith(name))?.body.trim() ?? "";
  return {
    path,
    slug,
    title,
    status,
    owner,
    origin: threadId ? { environmentId: envId, threadId } : null,
    outcome: pick("outcome"),
    now: pick("now"),
    next: pick("next"),
  };
}

export interface SeenReceipt {
  readonly label: string;
  readonly blob: string | null;
}

export function formatDecisionReply(input: {
  readonly actor: string;
  readonly company: string;
  readonly decision: Pick<ParsedDecision, "id" | "title" | "version" | "commit">;
  readonly answer: string;
  readonly outcome?: ReviewOutcome | undefined;
  readonly reason?: string | undefined;
  readonly suggestNonGoal?: boolean | undefined;
  readonly seen?: readonly SeenReceipt[] | undefined;
  readonly fallbackNote?: string | undefined;
}): string {
  const who = input.actor.trim() || "Board";
  const lines = [
    `${who} answered "${plainDisplayText(input.decision.title)}" (${input.company} · ${input.decision.id}, version ${input.decision.version}): ${input.answer.trim()}`,
  ];
  if (input.outcome) {
    lines.push(`Outcome: ${input.outcome}`);
  }
  if (input.reason?.trim()) {
    lines.push(`Reason: ${input.reason.trim()}`);
  }
  if (input.suggestNonGoal) {
    lines.push("Preference: Add this to lead/NON-GOALS.md (quoting my exact words above).");
  }
  if (input.decision.commit) {
    lines.push(`Commit: ${input.decision.commit}`);
  }
  for (const item of input.seen ?? []) {
    lines.push(`Seen: ${item.blob ? `${item.label}@${item.blob}` : `${item.label} (unverified)`}`);
  }
  if (input.fallbackNote?.trim()) {
    lines.push(input.fallbackNote.trim());
  }
  lines.push("From: Founder Dashboard");
  return lines.join("\n");
}

export function formatStopTimerMessage(input: {
  readonly actor: string;
  readonly company: string;
  readonly decision: Pick<ParsedDecision, "id" | "title" | "version">;
}): string {
  const who = input.actor.trim() || "Board";
  const lines = [
    `${who} stopped timer for "${input.decision.title}" (${input.company} · ${input.decision.id}, version ${input.decision.version}): Do not proceed without my explicit OK.`,
    "From: Founder Dashboard",
  ];
  return lines.join("\n");
}

export interface CompanyCoreProbe {
  readonly hasCore: boolean;
  readonly hasAuthority: boolean;
  readonly hasLead: boolean;
  readonly hasVision: boolean;
  readonly hasRegistry: boolean;
  readonly explicitlyInactive: boolean;
}

export function parseCompanyStateInactive(contents: string | null): boolean {
  if (!contents) return false;
  try {
    const parsed: unknown = JSON.parse(contents);
    if (!parsed || typeof parsed !== "object") return false;
    const rec = parsed as Record<string, unknown>;
    if (rec.live_business_authority_activated === false) return true;
    if (rec.active === false || rec.archived === true) return true;
    return false;
  } catch {
    return false;
  }
}

export function isActiveCoreCompany(probe: CompanyCoreProbe): boolean {
  if (!probe.hasCore || probe.explicitlyInactive) return false;
  if (probe.hasRegistry && !probe.hasAuthority && !probe.hasLead) return false;
  return probe.hasAuthority || probe.hasLead || probe.hasVision;
}

export interface DepartmentSection {
  readonly title: string;
  readonly body: string;
}

export interface DepartmentSummary {
  readonly slug: string;
  readonly name: string;
  readonly sections: readonly DepartmentSection[];
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join(" ");
}

export function parseDepartmentState(slug: string, contents: string): DepartmentSummary {
  const normalized = contents.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const h1 = /^# (.+)$/m.exec(normalized)?.[1]?.trim();
  const cleanTitle = h1 ? h1.replace(/:\s*current state$/i, "").trim() : "";
  const name = cleanTitle || humanizeSlug(slug);
  const sections = markdownSections(normalized, 2)
    .map((sec) => ({ title: sec.title, body: sec.body.trim() }))
    .filter((sec) => sec.title && sec.body);
  return { slug, name, sections };
}

export interface DecisionLogEntry {
  readonly id: string;
  readonly date: string | null;
  readonly title: string;
  readonly body: string;
}

export function parseDecisionsLog(contents: string, limit = 12): DecisionLogEntry[] {
  const normalized = contents.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const lines = normalized.split("\n");
  const tableHeaderIdx = lines.findIndex((line) =>
    /^\|\s*Date\s*\|\s*Decision\s*\|\s*Detail\s*\|/i.test(line.trim()),
  );
  if (tableHeaderIdx >= 0) {
    const out: DecisionLogEntry[] = [];
    for (let i = tableHeaderIdx + 2; i < lines.length && out.length < limit; i++) {
      const line = lines[i]!.trim();
      if (!line.startsWith("|")) break;
      const cells = line
        .slice(1, line.endsWith("|") ? -1 : undefined)
        .split("|")
        .map((c) => c.trim());
      if (cells.length < 2 || !cells[1]) continue;
      out.push({
        id: `row-${i}`,
        date: cells[0] || null,
        title: cells[1]!,
        body: cells[2] ?? "",
      });
    }
    return out;
  }

  const secs = markdownSections(normalized, 2).filter((s) => s.title && s.body.trim());
  if (!secs.length) return [];
  const firstDate = Date.parse(secs[0]!.title.split(/\s+[—-]\s+/)[0] ?? "");
  const lastDate = Date.parse(secs[secs.length - 1]!.title.split(/\s+[—-]\s+/)[0] ?? "");
  const ordered =
    Number.isFinite(firstDate) && Number.isFinite(lastDate) && lastDate > firstDate
      ? [...secs].reverse()
      : secs;
  return ordered.slice(0, limit).map((sec, idx) => {
    const parts = sec.title.split(/\s+[—–-]\s+/);
    const maybeDate = parts.length > 1 ? parts[0]!.trim() : null;
    const title = parts.length > 1 ? parts.slice(1).join(" - ").trim() : sec.title;
    return {
      id: `sec-${idx}-${sec.title.slice(0, 24)}`,
      date: maybeDate,
      title,
      body: sec.body.trim(),
    };
  });
}

export function parseRecordedLeadThread(
  contents: string | null | undefined,
): DecisionOrigin | null {
  if (!contents) return null;
  for (const line of linesOutsideFences(contents)) {
    const m = /^(?:-\s*)?(?:\*\*)?Lead thread:?(?:\*\*)?\s*`?([^\s`]+)`?/i.exec(line.trim());
    if (!m?.[1]) continue;
    const raw = m[1].trim().replace(/[.,;)]+$/, "");
    if (!raw) continue;
    const slash = raw.indexOf("/");
    if (slash > 0 && slash < raw.length - 1) {
      return { environmentId: raw.slice(0, slash), threadId: raw.slice(slash + 1) };
    }
    return { threadId: raw };
  }
  return null;
}

export type VisualBlock =
  | {
      readonly kind: "kpi";
      readonly rows: readonly {
        readonly label: string;
        readonly value: string;
        readonly note: string;
      }[];
    }
  | {
      readonly kind: "bars";
      readonly mode: "ratio" | "count";
      readonly rows: readonly {
        readonly label: string;
        readonly value: number;
        readonly max: number;
        readonly display: string;
        readonly unit: string;
      }[];
    }
  | {
      readonly kind: "timeline";
      readonly rows: readonly {
        readonly status: "done" | "now" | "next" | "blocked";
        readonly date: string;
        readonly event: string;
      }[];
    }
  | {
      readonly kind: "compare";
      readonly headers: readonly string[];
      readonly rows: readonly (readonly string[])[];
    }
  | Picture;

/** Whose move something is, as the agents write it in front of what it waits for. */
export type Mover = "you" | "agents" | "others";

/** A drawing that carries a whole state, not a list of values. */
export type Picture =
  | {
      /** How many of something each place has, by how far along they are. */
      readonly kind: "units";
      readonly states: readonly string[];
      readonly rows: readonly {
        readonly label: string;
        readonly counts: readonly number[];
        readonly mover: Mover | null;
        readonly waits: string;
      }[];
    }
  | {
      /** One number over time, with a second, rare one as dots under it. */
      readonly kind: "trend";
      readonly name: string;
      readonly dots: string | null;
      readonly rows: readonly {
        readonly date: string;
        readonly value: number;
        readonly dots: number;
      }[];
    }
  | {
      /** How many are left at each step on the way. */
      readonly kind: "funnel";
      readonly rows: readonly {
        readonly label: string;
        readonly value: number;
        readonly note: string;
      }[];
    }
  | {
      /** What there is, and whether it covers each thing it has to pay for. */
      readonly kind: "budget";
      readonly unit: string;
      readonly have: { readonly label: string; readonly value: number };
      readonly rows: readonly { readonly label: string; readonly value: number }[];
    };

function splitPipeRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === "\\" && line[i + 1] === "|") {
      cur += "|";
      i++;
      continue;
    }
    if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

const MAX_VISUAL_ROWS = 12;
/** How many lines each kind may have, its header line included. */
const VISUAL_LINES: Readonly<Record<string, number>> = {
  compare: MAX_VISUAL_ROWS + 1,
  units: 9,
  trend: 32,
  funnel: 6,
  budget: 5,
};
const MAX_UNITS = 40;
const MAX_DOTS = 6;

const plainNumber = (cell: string | undefined): number | null =>
  cell !== undefined && /^\d+(?:\.\d+)?$/.test(cell) ? Number(cell) : null;
const wholeNumber = (cell: string | undefined): number | null =>
  cell !== undefined && /^\d+$/.test(cell) ? Number(cell) : null;

/** The kinds that draw a state. Each reads like the table it is, and is refused whole if a row is off. */
function parsePicture(kind: string, rows: readonly string[][]): Picture | null {
  if (kind === "units") {
    const [head, ...places] = rows;
    if (!head || head.length < 3 || head.length > 5 || !places.length) return null;
    const parsed = places.map((cells) => {
      const counts = cells.slice(1, -1).map(wholeNumber);
      const said = /^(you|agents|others)\s*:\s*(.+)$/i.exec(cells.at(-1) ?? "");
      const total = counts.reduce<number>((sum, n) => sum + (n ?? 0), 0);
      return cells.length === head.length &&
        cells[0] &&
        counts.every((n) => n !== null) &&
        total <= MAX_UNITS
        ? {
            label: cells[0],
            counts: counts as number[],
            mover: (said?.[1]?.toLowerCase() as Mover | undefined) ?? null,
            waits: said?.[2] ?? cells.at(-1)!,
          }
        : null;
    });
    return parsed.every((row) => row !== null)
      ? { kind, states: head.slice(1, -1), rows: parsed }
      : null;
  }
  if (kind === "trend") {
    const [head, ...points] = rows;
    if (!head || head.length < 2 || head.length > 3 || !head[1] || points.length < 2) return null;
    const parsed = points.map((cells) => {
      const value = plainNumber(cells[1]);
      const dots = head.length === 3 ? wholeNumber(cells[2]) : 0;
      return cells.length === head.length &&
        cells[0] &&
        value !== null &&
        dots !== null &&
        dots <= MAX_DOTS
        ? { date: cells[0], value, dots }
        : null;
    });
    return parsed.every((row) => row !== null)
      ? { kind, name: head[1], dots: head[2] || null, rows: parsed }
      : null;
  }
  if (kind === "funnel") {
    const parsed = rows.map((cells) => {
      const value = plainNumber(cells[1]);
      return cells.length <= 3 && cells[0] && value !== null
        ? { label: cells[0], value, note: cells[2] ?? "" }
        : null;
    });
    if (parsed.length < 2 || !parsed.every((row) => row !== null) || !parsed[0]!.value) return null;
    return { kind, rows: parsed };
  }
  if (kind === "budget") {
    const parsed = rows.map((cells) => {
      const value = plainNumber(cells[1]);
      return cells.length <= 3 && cells[0] && value !== null ? { label: cells[0], value } : null;
    });
    if (parsed.length < 2 || !parsed.every((row) => row !== null)) return null;
    return { kind, unit: rows[0]![2] ?? "", have: parsed[0]!, rows: parsed.slice(1) };
  }
  return null;
}

export const PICTURE_KINDS: readonly string[] = ["units", "trend", "funnel", "budget"];

/**
 * Parses safe, declarative pipe-separated `visual <kind>` Markdown blocks (`kpi`, `bars`,
 * `timeline`, `compare`). Returns null on malformed syntax so the caller renders plain code.
 */
export function parseVisualFence(kindRaw: string, body: string): VisualBlock | null {
  const kind = kindRaw.trim().toLowerCase().split(/\s+/)[0] ?? "";
  const lines = body
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length || lines.length > (VISUAL_LINES[kind] ?? MAX_VISUAL_ROWS)) return null;
  if (PICTURE_KINDS.includes(kind)) return parsePicture(kind, lines.map(splitPipeRow));

  if (kind === "kpi") {
    if (lines.length > MAX_VISUAL_ROWS) return null;
    const rows: { label: string; value: string; note: string }[] = [];
    for (const line of lines) {
      const cells = splitPipeRow(line);
      if (cells.length < 2 || cells.length > 3 || !cells[0] || !cells[1]) return null;
      rows.push({ label: cells[0], value: cells[1], note: cells[2] ?? "" });
    }
    return { kind: "kpi", rows };
  }

  if (kind === "bars") {
    if (lines.length > MAX_VISUAL_ROWS) return null;
    const parsed: {
      label: string;
      value: number;
      max: number | null;
      unit: string;
      display: string;
    }[] = [];
    for (const line of lines) {
      const cells = splitPipeRow(line);
      if (cells.length < 2 || cells.length > 4 || !cells[0]) return null;
      if (
        cells.length >= 3 &&
        /^\d+(?:\.\d+)?$/.test(cells[1]!) &&
        /^\d+(?:\.\d+)?$/.test(cells[2]!)
      ) {
        const value = Number(cells[1]);
        const max = Number(cells[2]);
        if (
          !Number.isFinite(value) ||
          !Number.isFinite(max) ||
          max <= 0 ||
          value < 0 ||
          value > max
        ) {
          return null;
        }
        const unit = cells[3] ?? "";
        parsed.push({
          label: cells[0],
          value,
          max,
          unit,
          display: unit ? `${cells[1]}/${cells[2]} ${unit}` : `${cells[1]}/${cells[2]}`,
        });
      } else {
        const ratio = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)(?:\s+(.+))?$/.exec(cells[1]!);
        if (ratio) {
          const value = Number(ratio[1]);
          const max = Number(ratio[2]);
          if (
            !Number.isFinite(value) ||
            !Number.isFinite(max) ||
            max <= 0 ||
            value < 0 ||
            value > max
          ) {
            return null;
          }
          const unit = cells[2] ?? ratio[3] ?? "";
          parsed.push({
            label: cells[0],
            value,
            max,
            unit,
            display: unit ? `${ratio[1]}/${ratio[2]} ${unit}` : `${ratio[1]}/${ratio[2]}`,
          });
        } else {
          // Reject bare percentages ("82%") and non-plain numbers ("1_000", "1e3")
          if (/%/.test(cells[1]!) || !/^\d+(?:\.\d+)?$/.test(cells[1]!)) return null;
          const count = Number(cells[1]);
          if (!Number.isFinite(count) || count < 0) return null;
          const unit = cells[2] ?? "";
          parsed.push({
            label: cells[0],
            value: count,
            max: null,
            unit,
            display: unit ? `${cells[1]} ${unit}` : cells[1]!,
          });
        }
      }
    }
    const allRatio = parsed.every((r) => r.max !== null);
    const allCount = parsed.every((r) => r.max === null);
    if (!allRatio && !allCount) return null;
    const maxCount = Math.max(1, ...parsed.map((r) => r.value));
    return {
      kind: "bars",
      mode: allRatio ? "ratio" : "count",
      rows: parsed.map((r) => ({
        label: r.label,
        value: r.value,
        max: r.max ?? maxCount,
        display: r.display,
        unit: r.unit,
      })),
    };
  }

  if (kind === "timeline") {
    if (lines.length > MAX_VISUAL_ROWS) return null;
    const valid = new Set(["done", "now", "next", "blocked"]);
    const rows: { status: "done" | "now" | "next" | "blocked"; date: string; event: string }[] = [];
    for (const line of lines) {
      const cells = splitPipeRow(line);
      if (cells.length !== 3 || !cells[2]) return null;
      const st = cells[0]!.toLowerCase();
      if (!valid.has(st)) return null;
      rows.push({
        status: st as "done" | "now" | "next" | "blocked",
        date: cells[1]!,
        event: cells[2],
      });
    }
    return { kind: "timeline", rows };
  }

  if (kind === "compare") {
    if (lines.length < 2) return null;
    const headers = splitPipeRow(lines[0]!);
    if (headers.length < 2 || headers.length > 4) return null;
    const rows: string[][] = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = splitPipeRow(lines[i]!);
      if (cells.length !== headers.length) return null;
      rows.push(cells);
    }
    if (rows.length > MAX_VISUAL_ROWS) return null;
    return { kind: "compare", headers, rows };
  }

  return null;
}

const MONTH_INDEX: Readonly<Record<string, number>> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function extractExplicitEnglishDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const matches = [
    ...text.matchAll(
      /\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})\b/gi,
    ),
  ];
  const last = matches.at(-1);
  if (!last) return null;
  const day = Number(last[1]);
  const month = MONTH_INDEX[last[2]!.slice(0, 3).toLowerCase()];
  const year = Number(last[3]);
  if (month === undefined || day < 1 || day > 31) return null;
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}T12:00:00Z`;
}

/**
 * Classifies a legacy `- **Decided by:**` line truthfully against known board members without
 * guessing missing names. Returns who decided and whether it was a board member or an agent/lead.
 */
export function summarizeLegacyDecider(
  decidedBy: string | null | undefined,
  boardMembers: readonly string[],
): { readonly label: string | null; readonly isBoard: boolean; readonly isAgent: boolean } {
  const raw = decidedBy?.trim() ?? "";
  if (!raw) return { label: null, isBoard: false, isAgent: false };
  if (/^(?:lead|agent|implemented by lead|system|bot)\b/i.test(raw)) {
    // oxlint-disable-next-line t3code/no-untranslated-copy -- canonical role token from repo records
    return { label: "Lead", isBoard: false, isAgent: true };
  }
  const head = raw.split(/[,(—–]/)[0]?.trim() ?? raw;
  for (const member of boardMembers) {
    const mLower = member.toLowerCase();
    const first = mLower.split(/\s+/)[0] ?? "";
    const headLower = head.toLowerCase();
    if (headLower === mLower || (first.length >= 3 && headLower.startsWith(first))) {
      return { label: member, isBoard: true, isAgent: false };
    }
  }
  if (/^(?:board|founder)\b/i.test(head)) {
    return { label: head, isBoard: true, isAgent: false };
  }
  return { label: head.slice(0, 40) || null, isBoard: false, isAgent: false };
}

/**
 * Strips inline Markdown syntax (`code`, **bold**, *italic*, [label](url)) for clean
 * plain-text display in UI headings, queue items, and snippets. Never mutates source bytes.
 */
export function plainDisplayText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Reflows soft 80-column Markdown line wraps inside paragraphs into clean continuous
 * sentences while preserving blank lines, bullet lists, numbered lists, header lines,
 * and deliberate short line breaks (e.g., email salutations and sign-offs).
 * Never mutates the original hashed bytes used for Git blob receipts.
 */
export function reflowCopyText(text: string): string {
  const normalized = text
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .trim();
  if (!normalized) return "";
  const blocks = normalized.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split("\n");
      if (lines.length <= 1) return block.trim();
      const out: string[] = [];
      let cur = "";
      let prevRawLine = "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        const isStructured =
          /^[-*•]\s+/.test(line) ||
          /^\d+[.)]\s+/.test(line) ||
          /^[A-ZÆØÅ][A-Za-zÆØÅæøå0-9 -]{1,20}:\s+\S/.test(line) ||
          /^#{1,4}\s+/.test(line);
        const isIntentionalShortBreak =
          prevRawLine.length > 0 &&
          prevRawLine.length <= 32 &&
          !/[.!?]$/.test(prevRawLine) &&
          /^[A-ZÆØÅ]/.test(line);
        if (!cur) {
          cur = line;
        } else if (isStructured || isIntentionalShortBreak) {
          out.push(cur);
          cur = line;
        } else {
          cur += " " + line;
        }
        prevRawLine = line;
      }
      if (cur) out.push(cur);
      return out.join("\n");
    })
    .join("\n\n");
}

export interface HeaderedCopy {
  readonly headers: readonly { readonly key: string; readonly value: string }[];
  readonly body: string;
}

const KNOWN_COPY_HEADERS = new Set([
  "channel",
  "from",
  "to",
  "cc",
  "bcc",
  "subject",
  "reply-to",
  "attachments",
  "name",
  "navn",
  "tagline",
  "slogan",
  "website",
  "hjemmeside",
  "category",
  "kategori",
  "industry",
  "branche",
  "organization type",
  "organisationstype",
]);

/**
 * Parses leading `Key: value` lines before the first blank line inside a hashed copy section
 * (for email and page-setup previews where every approved word lives in the hashed copy).
 */
export function parseHeaderedCopy(text: string): HeaderedCopy {
  const normalized = text
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .trim();
  const lines = normalized.split("\n");
  const headers: { key: string; value: string }[] = [];
  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx]!.trim();
    if (!line) {
      idx++;
      break;
    }
    const m = /^([A-Za-zÆØÅæøå -]{2,24}):\s*(.+)$/.exec(line);
    if (!m || !KNOWN_COPY_HEADERS.has(m[1]!.trim().toLowerCase())) {
      if (headers.length === 0) return { headers: [], body: normalized };
      break;
    }
    headers.push({ key: m[1]!.trim(), value: m[2]!.trim() });
    idx++;
  }
  const rest = lines.slice(idx).join("\n").trim();
  return { headers, body: rest };
}

/**
 * First-match-wins truthful artifact detection for legacy decisions without an explicit
 * `artifact` field in JSON. Returns null when uncertain so we never invent a platform.
 */
export function detectLegacyArtifact(
  decision: Pick<ParsedDecision, "artifact" | "title" | "copies" | "images" | "raw">,
  companyName: string,
  copyTexts: readonly string[],
): DecisionArtifact | null {
  if (decision.artifact) return decision.artifact;

  const titleAndRaw = `${decision.title}\n${decision.copies.map((c) => c.path).join("\n")}`;
  const isSocialQueue = decision.copies.some((c) => /social-media\/queue\//i.test(c.path));
  const hasCoverImg = decision.images.some((p) => /cover|banner|\/li-[a-z]|\/fb-[a-z]/i.test(p));
  const mentionsFb = /\bfacebook\b/i.test(titleAndRaw);
  const mentionsLi = /\blinkedin\b/i.test(titleAndRaw);

  if (hasCoverImg || /page-setup|page-profile|page-covers/i.test(titleAndRaw)) {
    return {
      type: "page",
      platform: mentionsLi && !mentionsFb ? "linkedin" : "facebook",
      publisher: companyName,
      cover: decision.images.find((p) => /cover|\/li-|\/fb-/i.test(p)),
      logo: decision.images.find((p) => /logo/i.test(p)),
    };
  }

  if (isSocialQueue && copyTexts.length > 0) {
    const platforms: ArtifactPlatform[] = [];
    if (mentionsFb || /\bfacebook\b/i.test(decision.raw)) platforms.push("facebook");
    if (mentionsLi || /\blinkedin\b/i.test(decision.raw)) platforms.push("linkedin");
    if (platforms.length > 0) {
      return { type: "post", platforms, publisher: companyName };
    }
  }

  for (const text of copyTexts) {
    const parsed = parseHeaderedCopy(text);
    const keys = new Set(parsed.headers.map((h) => h.key.toLowerCase()));
    if (keys.has("to") && keys.has("subject")) {
      return { type: "email" };
    }
    if (keys.has("to") && keys.has("channel")) return { type: "message" };
  }

  return null;
}

export interface ThreeHorizonPlan {
  readonly isThreeHorizon: boolean;
  readonly updated: string | null;
  readonly intro: string;
  readonly pulse: string | null;
  readonly bottlenecks: string | null;
  readonly direction: string | null;
  readonly twoMonth: string | null;
  readonly twoWeek: string | null;
  readonly extras: readonly { readonly title: string; readonly body: string }[];
}

/**
 * Extracts the standardized founder-facing 3-horizon plan sections (`Pulse`, `Bottlenecks`,
 * `Overall Direction`, `2-Month Plan`, `2-Week Plan`) from `lead/PLAN.md`.
 */
export function parseThreeHorizonPlan(contents: string | null | undefined): ThreeHorizonPlan {
  if (!contents?.trim()) {
    return {
      isThreeHorizon: false,
      updated: null,
      intro: "",
      pulse: null,
      bottlenecks: null,
      direction: null,
      twoMonth: null,
      twoWeek: null,
      extras: [],
    };
  }
  const normalized = contents
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .replace(/<!--[\s\S]*?-->/g, "");
  const beforeH2 = textBeforeHeading(normalized, 2)
    .replace(/^# [^\n]+\n?/, "")
    .trim();
  const updatedMatch = /^Updated\s+(.+)$/im.exec(beforeH2);
  const updated = updatedMatch?.[1]?.trim() ?? null;
  const intro = updatedMatch ? beforeH2.replace(updatedMatch[0], "").trim() : beforeH2;

  const sections = markdownSections(normalized, 2);
  let pulse: string | null = null;
  let bottlenecks: string | null = null;
  let direction: string | null = null;
  let twoMonth: string | null = null;
  let twoWeek: string | null = null;
  const extras: { title: string; body: string }[] = [];

  for (const sec of sections) {
    const key = sec.title.trim().toLowerCase();
    const body = sec.body.trim();
    if (!body) continue;
    if (key === "pulse" || key === "where we stand") {
      pulse = body;
    } else if (key === "bottlenecks" || key === "active bottlenecks") {
      bottlenecks = body;
    } else if (/^overall direction$|^north star$|^direction$/i.test(key)) {
      direction = body;
    } else if (/^2-?month\b|^two-?month\b/i.test(key)) {
      twoMonth = body;
    } else if (/^2-?week\b|^two-?week\b/i.test(key)) {
      twoWeek = body;
    } else {
      extras.push({ title: sec.title, body });
    }
  }

  const isThreeHorizon = Boolean(direction || twoMonth || twoWeek);
  return {
    isThreeHorizon,
    updated,
    intro,
    pulse,
    bottlenecks,
    direction,
    twoMonth,
    twoWeek,
    extras,
  };
}

export interface LaneStreak {
  readonly groupKey: string;
  readonly companyName: string;
  readonly lane: string;
  readonly reviewer: string;
  readonly consecutiveUnchanged: number;
  readonly totalReviews: number;
  readonly atLeast: boolean;
  readonly latestOutcome: ReviewOutcome;
  readonly latestAt: string;
}

/**
 * Computes truthful consecutive unchanged-approval streaks per `(company, lane, board reviewer)`
 * from explicit version-bound `reviews[]` events. Batches count once, edits/rejections reset
 * the streak, and lead/agent closures never count as founder approvals.
 */
export function computeLaneStreaks(
  entries: readonly {
    readonly groupKey: string;
    readonly companyName: string;
    readonly decision: Pick<ParsedDecision, "id" | "lane" | "batch" | "reviews"> & {
      readonly state?: DecisionState | undefined;
    };
    readonly boardMembers: readonly string[];
    readonly capped: boolean;
  }[],
): LaneStreak[] {
  interface Event {
    readonly groupKey: string;
    readonly companyName: string;
    readonly lane: string;
    readonly reviewer: string;
    readonly outcome: ReviewOutcome;
    readonly atMs: number;
    readonly at: string;
    readonly unitKey: string;
    readonly capped: boolean;
  }

  const byKey = new Map<string, Event[]>();
  for (const entry of entries) {
    const lane = entry.decision.lane;
    if (!lane || !entry.decision.reviews.length) continue;
    // Never count still-open decisions toward an autonomous delegation streak.
    if (entry.decision.state !== undefined && isOpenDecision(entry.decision.state)) continue;
    const allowedBoard = new Set(entry.boardMembers.map((m) => m.toLowerCase()));
    for (const rev of entry.decision.reviews) {
      // Partial sub-item answers (e.g. choosing an admin route on a setup file) never count as whole-lane approvals.
      if (rev.item && !entry.decision.batch) continue;
      if (allowedBoard.size > 0 && !allowedBoard.has(rev.by.toLowerCase())) continue;
      const atMs = parseStrictInstant(rev.at);
      if (!Number.isFinite(atMs)) continue;
      const bucketKey = JSON.stringify([entry.groupKey, lane, rev.by.toLowerCase()]);
      const unitKey = entry.decision.batch
        ? `batch:${entry.decision.batch}`
        : `dec:${entry.decision.id}:v${rev.version}:${rev.item ?? "main"}`;
      const ev: Event = {
        groupKey: entry.groupKey,
        companyName: entry.companyName,
        lane,
        reviewer: rev.by,
        outcome: rev.outcome,
        atMs,
        at: rev.at,
        unitKey,
        capped: entry.capped,
      };
      const list = byKey.get(bucketKey);
      if (list) list.push(ev);
      else byKey.set(bucketKey, [ev]);
    }
  }

  const out: LaneStreak[] = [];
  for (const rawEvents of byKey.values()) {
    // Deduplicate batches / same decision unit: any non-unchanged outcome inside a batch wins.
    const byUnit = new Map<string, Event>();
    for (const ev of rawEvents) {
      const existing = byUnit.get(ev.unitKey);
      if (!existing) {
        byUnit.set(ev.unitKey, ev);
      } else {
        const rank = (o: ReviewOutcome) => (o === "rejected" ? 2 : o === "edited" ? 1 : 0);
        if (
          rank(ev.outcome) > rank(existing.outcome) ||
          (rank(ev.outcome) === rank(existing.outcome) && ev.atMs > existing.atMs)
        ) {
          byUnit.set(ev.unitKey, ev);
        }
      }
    }
    const ordered = [...byUnit.values()].sort((a, b) => b.atMs - a.atMs);
    if (!ordered.length) continue;
    let streak = 0;
    for (const ev of ordered) {
      if (ev.outcome === "unchanged") streak++;
      else break;
    }
    const newest = ordered[0]!;
    out.push({
      groupKey: newest.groupKey,
      companyName: newest.companyName,
      lane: newest.lane,
      reviewer: newest.reviewer,
      consecutiveUnchanged: streak,
      totalReviews: ordered.length,
      atLeast: streak === ordered.length && ordered.some((e) => e.capped),
      latestOutcome: newest.outcome,
      latestAt: newest.at,
    });
  }

  return out.sort(
    (a, b) =>
      b.consecutiveUnchanged - a.consecutiveUnchanged ||
      a.companyName.localeCompare(b.companyName) ||
      a.lane.localeCompare(b.lane),
  );
}
