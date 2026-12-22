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

export interface DecisionAsk {
  readonly key: string;
  readonly text: string;
  readonly replies: readonly string[];
  readonly answerLine: string | null;
  readonly copy?: CopyRef | undefined;
  readonly images?: readonly string[] | undefined;
}

export interface DecisionDraftSummary {
  readonly version: number;
  readonly heading: string;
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
  readonly asks: readonly DecisionAsk[];
  readonly images: readonly string[];
  readonly copies: readonly CopyRef[];
  readonly why: string;
  readonly evidence: string;
  readonly detail: string;
  readonly origin: DecisionOrigin | null;
  readonly quick: boolean;
  readonly urgent: boolean;
  readonly batch: string | null;
  readonly lane: string | null;
  readonly reversibility: "reversible" | "compensatable" | "irreversible" | null;
  readonly onTimeout: "hold" | "auto_approve" | null;
  readonly readyAt: string | null;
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
      readonly stale: readonly { readonly env: string; readonly behind: number }[];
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

const JsonItemSchema = Schema.Struct({
  key: nonEmpty,
  revision: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  text: optionalText,
  copy: optionalText,
  heading: optionalText,
  images: Schema.optional(Schema.Array(nonEmpty)),
  choices: Schema.optional(Schema.Array(nonEmpty)),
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
  batch: optionalText,
  lane: optionalText,
  reversibility: Schema.optional(Schema.Literals(["reversible", "compensatable", "irreversible"])),
  onTimeout: Schema.optional(Schema.Literals(["hold", "auto_approve"])),
  readyAt: optionalText,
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

function extractMediaPaths(text: string): string[] {
  const stripped = text.replace(/~~[\s\S]*?~~/g, "");
  const found = [...stripped.matchAll(RASTER_RE)].map((m) => (m[1] ?? m[2])!);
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
  const quoted = lines.filter((l) => l.startsWith(">"));
  const extracted =
    quoted.length > 0
      ? quoted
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
  ] as const) {
    if (value && !Number.isFinite(parseStrictInstant(value))) {
      warnings.push(`${label} must be a valid ISO timestamp with timezone offset`);
    }
  }

  const h1 = markdownSections(extracted.bodyWithoutBlock, 1)[0];
  const title = h1?.title || id;
  const layer0 = textBeforeHeading(h1?.body ?? extracted.bodyWithoutBlock, 2);
  const parts = markdownSections(extracted.bodyWithoutBlock, 2);
  const why = extractDepthSection(parts, 1, warnings);
  const evidence = extractDepthSection(parts, 2, warnings);

  const metaCopies: CopyRef[] = [];
  if (meta.copy) {
    const list = Array.isArray(meta.copy) ? meta.copy : [meta.copy];
    for (const c of list) {
      if (safeRepoPath(c.path)) metaCopies.push(c);
      else warnings.push(`Unsafe copy path rejected: ${c.path}`);
    }
  }
  const itemCopies: CopyRef[] = [];
  const itemImages: string[] = [];
  const asks: DecisionAsk[] = [];

  if (meta.items?.length) {
    const keys = new Set<string>();
    for (const item of meta.items) {
      if (keys.has(item.key)) warnings.push(`Duplicate item key "${item.key}"`);
      keys.add(item.key);
      let copy: CopyRef | undefined;
      if (item.copy && item.heading) {
        if (safeRepoPath(item.copy)) {
          copy = { path: item.copy, heading: item.heading };
          itemCopies.push(copy);
        } else {
          warnings.push(`Unsafe item copy path rejected: ${item.copy}`);
        }
      }
      const imgs = (item.images ?? []).filter(safeRepoPath);
      itemImages.push(...imgs);
      asks.push({
        key: item.key,
        text: item.text ?? layer0,
        replies: item.choices ?? meta.choices ?? [],
        answerLine: null,
        copy,
        images: imgs,
      });
    }
  } else {
    asks.push({
      key: "main",
      text: layer0,
      replies: meta.choices ?? [],
      answerLine: null,
      copy: metaCopies[0],
    });
  }

  const listedImages = (meta.images ?? []).filter((p) => {
    const ok = /^https:\/\//i.test(p) || safeRepoPath(p);
    if (!ok) warnings.push(`Unsafe image path rejected: ${p}`);
    return ok;
  });
  const allImages = [
    ...new Set([...listedImages, ...itemImages, ...extractMediaPaths(layer0)]),
  ].slice(0, 8);
  const allCopies = [
    ...new Map(
      [...metaCopies, ...itemCopies, ...extractCopyRefs(layer0)].map((c) => [
        `${c.path}#${c.heading}`,
        c,
      ]),
    ).values(),
  ];

  const version = meta.presented ?? meta.version ?? 1;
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
    asks,
    images: allImages,
    copies: allCopies,
    why,
    evidence,
    detail: "",
    origin: meta.origin ?? null,
    quick: Boolean(meta.quick),
    urgent: Boolean(meta.urgent),
    batch: meta.batch ?? null,
    lane: meta.lane ?? null,
    reversibility: meta.reversibility ?? null,
    onTimeout: meta.onTimeout ?? null,
    readyAt: meta.readyAt ?? null,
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
    asks,
    images,
    copies,
    why: part(["covers", "waiting on it", "we expect", "falls due"]),
    evidence: part(["rests on", "bring it back if"]),
    detail: shownText.trim(),
    origin: null,
    quick: false,
    urgent: /\burgent\b/i.test(statusPlain) || /\basap\b/i.test(field("falls due")),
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
      asks: [],
      images: [],
      copies: [],
      why: "",
      evidence: "",
      detail: "",
      origin: null,
      quick: false,
      urgent: true,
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

function isCurrentCheckout(vcs: CheckoutVcsFacts | null): boolean {
  return Boolean(vcs && vcs.onDefault && !vcs.dirty && vcs.ahead === 0 && vcs.behind === 0);
}

function isProvablyOlderCheckout(vcs: CheckoutVcsFacts | null): boolean {
  return Boolean(vcs && vcs.onDefault && !vcs.dirty && vcs.ahead === 0 && vcs.behind > 0);
}

export function mergeDecisionCopies<TMeta>(
  copies: readonly DecisionSourceCopy<TMeta>[],
): MergedDecisionCopies<TMeta> {
  const uniqueTexts = new Set(copies.map((c) => c.text));
  if (uniqueTexts.size === 1) {
    const preferred = copies.find((c) => isCurrentCheckout(c.vcs)) ?? copies[0]!;
    return { kind: "one", use: preferred, stale: [] };
  }
  const live = copies.filter((c) => !isProvablyOlderCheckout(c.vcs));
  const liveTexts = new Set(live.map((c) => c.text));
  if (liveTexts.size === 1 && live.some((c) => isCurrentCheckout(c.vcs))) {
    const use = live.find((c) => isCurrentCheckout(c.vcs))!;
    const stale = copies
      .filter((c) => isProvablyOlderCheckout(c.vcs) && !liveTexts.has(c.text))
      .map((c) => ({ env: c.env, behind: c.vcs?.behind ?? 0 }));
    return { kind: "one", use, stale };
  }
  return { kind: "conflict", copies: [...copies] };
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
  readonly reason?: string | undefined;
  readonly suggestNonGoal?: boolean | undefined;
  readonly seen?: readonly SeenReceipt[] | undefined;
}): string {
  const who = input.actor.trim() || "Board";
  const lines = [
    `${who} answered "${input.decision.title}" (${input.company} · ${input.decision.id}, version ${input.decision.version}): ${input.answer.trim()}`,
  ];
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
  readonly inboxCount: number;
  readonly queueCount: number;
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join(" ");
}

export function parseDepartmentState(
  slug: string,
  contents: string,
  inboxCount: number,
  queueCount: number,
): DepartmentSummary {
  const normalized = contents.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const h1 = /^# (.+)$/m.exec(normalized)?.[1]?.trim();
  const cleanTitle = h1 ? h1.replace(/:\s*current state$/i, "").trim() : "";
  const name = cleanTitle || humanizeSlug(slug);
  const sections = markdownSections(normalized, 2)
    .map((sec) => ({ title: sec.title, body: sec.body.trim() }))
    .filter((sec) => sec.title && sec.body);
  return { slug, name, sections, inboxCount, queueCount };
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
