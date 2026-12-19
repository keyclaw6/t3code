import * as Schema from "effect/Schema";

const text = Schema.Trimmed.check(Schema.isNonEmpty());
const optional = Schema.optional(text);
const maybe = Schema.optional(Schema.NullOr(Schema.String));
const binding = Schema.Struct({
  environmentId: optional,
  projectId: optional,
  threadId: optional,
});
const material = {
  ...binding.fields,
  origin: Schema.optional(binding),
  thread: optional,
  title: optional,
  body: optional,
  image: optional,
  images: Schema.optional(Schema.Array(text)),
  assets: Schema.optional(Schema.Struct({ before: optional, after: optional, image: optional })),
};
const outbound = Schema.Struct({
  ...material,
  type: text,
  ref: text,
  at: text,
  lane: text,
  state: text,
  receipt: maybe,
  autonomous: Schema.optional(Schema.Boolean),
  mode: optional,
  subject: optional,
  to: optional,
  from: optional,
  before: optional,
  after: optional,
});
const operation = Schema.Struct({
  id: text,
  target: text,
  status: text,
  updated_at: text,
  provider_result: maybe,
  authorization_ref: maybe,
  fingerprint: maybe,
  log_id: maybe,
  history: Schema.optional(Schema.Array(Schema.Struct({ at: text, event: text, note: maybe }))),
});
const pending = Schema.Struct({
  ...material,
  ref: text,
  kind: optional,
  question: optional,
  material: optional,
  work: optional,
  deadline: optional,
  urgent: Schema.optional(Schema.Boolean),
  choices: Schema.optional(Schema.Array(text)),
  status: optional,
  version: Schema.optional(Schema.Union([Schema.Number, text])),
});
const metric = Schema.Struct({
  id: optional,
  label: optional,
  value: Schema.optional(Schema.Finite),
  unit: optional,
  previous: Schema.optional(Schema.Finite),
  asOf: optional,
  quality: optional,
  source: optional,
});
const metrics = Schema.Array(metric);

export type Outbound = typeof outbound.Type & {
  readonly operation?: typeof operation.Type;
};
export type Pending = typeof pending.Type;
export type Metric = ReturnType<typeof parseMetrics>[number];
const decodeMetrics = Schema.decodeUnknownSync(Schema.Union([metrics, Schema.Struct({ metrics })]));
const isHoldFile = Schema.is(
  Schema.Struct({
    holds: Schema.Array(Schema.Struct({ lane: text, state: text })),
  }),
);

export function parseMetrics(contents: string) {
  let input: unknown;
  try {
    input = JSON.parse(contents);
  } catch {
    // The proposal also allows separate definition and reading lines.
    input = contents
      .split("\n")
      .filter((line) => line.trim())
      .map((line): unknown => JSON.parse(line));
  }
  const value = decodeMetrics(input);
  const rows = "metrics" in value ? value.metrics : value;
  const labels = new Map<string, typeof metric.Type>();
  for (const row of rows) {
    if (row.value !== undefined) continue;
    if (!row.id || !row.label || labels.has(row.id)) throw new Error("Ambiguous metric");
    labels.set(row.id, row);
  }
  return rows.flatMap((row) => {
    if (row.value === undefined) return [];
    const def = row.id ? labels.get(row.id) : undefined;
    const label = row.label ?? def?.label;
    if (!label || (def?.unit && row.unit && def.unit !== row.unit))
      throw new Error("Unmatched metric");
    return [{ ...def, ...row, label, value: row.value }];
  });
}

export function parsePending(contents: string) {
  const item = Schema.decodeUnknownSync(pending)(JSON.parse(contents));
  if (!item.question && !item.title && !item.material && !item.work)
    throw new Error("Missing question");
  return !item.status || /^(open|pending|waiting|waiting for the board)$/i.test(item.status)
    ? item
    : null;
}

function dated(item: Outbound) {
  if (!Number.isFinite(Date.parse(item.at))) throw new Error("Invalid date");
  return item;
}

export function parseOutbound(contents: string) {
  const rows = new Map<string, Outbound>();
  let invalid = 0;
  for (const line of contents.split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = dated(Schema.decodeUnknownSync(outbound)(JSON.parse(line)));
      rows.set(row.ref, row);
    } catch {
      invalid++;
    }
  }
  return { rows: [...rows.values()], invalid };
}

export function parseOperation(contents: string): Outbound {
  const row = Schema.decodeUnknownSync(operation)(JSON.parse(contents));
  return dated({
    type: "operation",
    ref: row.id,
    at: row.updated_at,
    title: row.target,
    lane: "",
    state: row.status,
    receipt: row.provider_result ?? row.log_id,
    operation: row,
  });
}

export function category(row: Outbound) {
  const kind = row.operation ? row.operation.target : row.type;
  if (/e-?mail|gmail|reply/i.test(kind)) return "email";
  if (/website|deploy|web_change/i.test(kind)) return "website";
  if (/social|ad_creative|linkedin|facebook|instagram/i.test(kind)) return "social";
  if (/document|deck|presentation|pdf/i.test(kind)) return "document";
  return "other";
}

export function isAutonomous(row: Outbound) {
  return row.autonomous ?? row.mode?.toLowerCase() === "autonomous";
}

export function images(item: Pending | Outbound) {
  return [
    ...new Set(
      [item.image, item.assets?.image, ...(item.images ?? [])].filter(
        (path): path is string => !!path,
      ),
    ),
  ];
}

export function parseAuthority(contents: string) {
  const sections = contents.split(/^(?=- \*\*|## )/m).flatMap((part) => {
    const match =
      /^- \*\*(You decide yourself|What goes out without approval|Graduating|The board decides|Standing spending allowance):?\*\*:?\s*([\s\S]+)/i.exec(
        part,
      );
    return match?.[1] && match[2] ? [{ title: match[1], body: match[2].trim() }] : [];
  });
  const delegated = sections.find((part) => part.title.startsWith("What goes"))?.body;
  const graduation = delegated
    ?.split(/(?<=[.!?])\s+(?=[A-Z])/)
    .filter(
      (sentence) =>
        /\bgraduat(?:e|es|ing|ion)\b/i.test(sentence) && !sentence.includes("moves to going out"),
    );
  const title = "Graduating";
  if (graduation?.length && !sections.some((part) => part.title === title)) {
    sections.push({ title, body: graduation.join(" ") });
  }
  const task = /business plan[^\n]*?ClickUp\s+\x60?([a-z0-9]{6,})\b/i.exec(contents)?.[1];
  return { sections, planUrl: task ? "https://app.clickup.com/t/" + task : undefined };
}

export function parsePlan(contents: string) {
  return contents
    .split(/^##\s+/m)
    .slice(1)
    .map((part) => {
      const [title, ...body] = part.trim().split("\n");
      return { title: title ?? "", body: body.join("\n").trim() };
    });
}

// The stock write RPC replaces a whole file. Refuse an unfamiliar shape rather than erasing it.
export function requestHold(contents: string | null, item: Outbound, at: string) {
  if (!item.lane) throw new Error("No lane");
  const file: unknown = contents === null ? { holds: [] } : JSON.parse(contents);
  if (!isHoldFile(file)) throw new Error("Unexpected holds format");
  if (file.holds.some((hold) => hold.lane === item.lane && hold.state !== "released")) {
    return null;
  }
  const entry = { lane: item.lane, state: "requested", ref: item.ref, at };
  return JSON.stringify({ ...file, holds: [...file.holds, entry] }, null, 2) + "\n";
}
