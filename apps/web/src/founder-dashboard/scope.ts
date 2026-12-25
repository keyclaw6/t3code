import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  waitsOnlyOnUserAction,
} from "@t3tools/client-runtime/state/thread-status";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { isListedThreadLineage, type EnvironmentId, type ScheduledTask } from "@t3tools/contracts";
import {
  evaluateLiveTimer,
  isOpenDecision,
  mergeDecisionCopies,
  parseBoardMembers,
  parseRecordedLeadThread,
  parseStrictInstant,
  parseThreeHorizonPlan,
  plainDisplayText,
  parseTimedLanes,
  type CheckoutVcsFacts,
  type DecisionLogEntry,
  type DecisionOrigin,
  type DepartmentSummary,
  type MissionEntry,
  type NonGoalEntry,
  type ParsedDecision,
  type TimedLane,
} from "./decisions";
import { dayOffset, groupBy, parseBlockers } from "./board";
import { cardVersionKey, SENT_EXPIRY_MS } from "./local";
import type { Outbound, Pending } from "./records";

export const COMPANY = "founder.company";
export const INITIAL_OPERATION_LIMIT = 24;

export type Project = Pick<EnvironmentProject, "id" | "environmentId" | "workspaceRoot">;
type Owner = Pick<EnvironmentThreadShell, "projectId" | "environmentId">;

export function belongsTo(thread: Owner, project: Pick<Project, "id" | "environmentId">) {
  return thread.environmentId === project.environmentId && thread.projectId === project.id;
}

export function waiting(
  thread: Pick<EnvironmentThreadShell, "hasPendingApprovals" | "hasPendingUserInput">,
) {
  return thread.hasPendingApprovals || thread.hasPendingUserInput;
}

export function selectThreads<T extends Owner & { archivedAt: string | null }>(
  threads: readonly T[],
  projects: readonly Project[],
  live: ReadonlySet<EnvironmentId>,
) {
  return threads.filter(
    (thread) =>
      !thread.archivedAt &&
      live.has(thread.environmentId) &&
      projects.some((project) => belongsTo(thread, project)),
  );
}

export function originThread<T extends Owner & { id: string }>(
  row: Outbound | Pending,
  project: Project,
  threads: readonly T[],
) {
  const id = row.origin?.threadId ?? row.threadId ?? row.thread;
  if (!id || (row.thread && row.thread !== id)) return;
  for (const binding of [row, row.origin]) {
    if (binding?.environmentId && binding.environmentId !== project.environmentId) return;
    if (binding?.projectId && binding.projectId !== project.id) return;
    if (binding?.threadId && binding.threadId !== id) return;
  }
  return threads.find((thread) => thread.id === id && belongsTo(thread, project));
}

function decisionOriginThread<T extends Owner & { id: string }>(
  origin: DecisionOrigin | null | undefined,
  project: Project,
  threads: readonly T[],
): T | undefined {
  if (!origin?.threadId) return undefined;
  if (origin.environmentId && origin.environmentId !== project.environmentId) return undefined;
  if (origin.projectId && origin.projectId !== project.id) return undefined;
  return threads.find((thread) => thread.id === origin.threadId && belongsTo(thread, project));
}

// A directory listing has no mtime. Prefer newly seen files, then dated operation IDs.
export function operationPage(
  paths: readonly string[],
  limit: number,
  known?: ReadonlySet<string>,
) {
  const priority = (path: string) =>
    known && !known.has(path)
      ? "new"
      : (path.match(/20\d\d-?[01]\d-?[0-3]\d/)?.[0]?.replaceAll("-", "") ?? "");
  return paths
    .map((path) => ({ path, rank: priority(path) }))
    .sort((a, b) => b.rank.localeCompare(a.rank) || b.path.localeCompare(a.path))
    .slice(0, limit)
    .map(({ path }) => path);
}

/** Whether a file in `decisions/` is a question, and not a page about how to write one. */
export function isQuestionFile(path: string): boolean {
  return !/^(?:README|template|example)/i.test(path.slice(path.lastIndexOf("/") + 1));
}

/**
 * The questions that wait for him, from files alone. Copies in several checkouts are merged, and what
 * he has answered or hidden here, or what cannot be read, is left out, as on the board.
 */
export function waitingQuestions(
  found: readonly {
    readonly groupKey: string;
    readonly vcs: CheckoutVcsFacts | null;
    readonly decision: ParsedDecision;
  }[],
  snoozes: Readonly<Record<string, number>>,
  sent: Readonly<Record<string, number>>,
): { readonly question: string; readonly decision: ParsedDecision }[] {
  const copies = groupBy(found, ({ groupKey, decision }) => `${groupKey}:${decision.id}`);
  return [...copies].flatMap(([question, held]) => {
    const merged = mergeDecisionCopies(
      held.map((meta) => ({ env: "", text: meta.decision.raw, vcs: meta.vcs, meta })),
    );
    if (merged.kind !== "one") return [];
    const { groupKey, decision } = merged.use.meta;
    const key = cardVersionKey(groupKey, decision.id, decision.version);
    const waits =
      isOpenDecision(decision.state) && decision.state !== "prepared" && !decision.parseError;
    return waits && snoozes[key] === undefined && sent[key] === undefined
      ? [{ question, decision }]
      : [];
  });
}

/** Work that moves again only when he answers, and that has waited long enough to tell him so. */
export interface Standstill {
  readonly title: string;
  readonly days: number;
  /** The company's own plan names it as in the way. */
  readonly named: boolean;
}

/** A day or two is not a blockade. What the plan itself says he holds up is told sooner. */
const STILL_DAYS = 14;
const NAMED_STILL_DAYS = 3;

/** What the plan says is in the way until he answers a question, by that question. */
export function namedStandstills(
  plans: readonly { readonly groupKey: string; readonly plan: string | null | undefined }[],
): ReadonlyMap<string, string> {
  return new Map(
    plans.flatMap(({ groupKey, plan }) =>
      (parseBlockers(parseThreeHorizonPlan(plan).bottlenecks) ?? []).flatMap((blocker) =>
        blocker.owner === "you" && blocker.question
          ? [[`${groupKey}:${blocker.question}`, blocker.title] as const]
          : [],
      ),
    ),
  );
}

/**
 * When he was asked for the piece that has waited longest for him, or null when none does or nobody
 * wrote when. His answer starts a piece again, a rewrite he never asked for does not. `_waiting` in the
 * core's `tools/board.py` counts the same way.
 */
function waitsSince(decision: ParsedDecision): number | null {
  const pieces = decision.asks.flatMap((ask) => {
    const answers = decision.reviews.filter((review) => !review.item || review.item === ask.key);
    if (answers.some((review) => review.version >= decision.version)) return [];
    const days = [decision.since, ask.since].map((day) => Date.parse(`${day}T12:00:00`));
    const moments = [decision.readyAt ?? "", ...answers.map((review) => review.at)].map(Date.parse);
    return [Math.max(...[...moments, ...days].filter(Number.isFinite))];
  });
  const oldest = Math.min(...pieces);
  return Number.isFinite(oldest) ? oldest : null;
}

export function findStandstill(
  decision: ParsedDecision,
  named: string | undefined,
  now: number,
): Standstill | null {
  // With a newer version unsent the agents have the next move, and what goes out by itself moves.
  if (decision.draft || decision.publishAt) return null;
  const since = waitsSince(decision);
  if (since === null) return null;
  const days = -dayOffset(since, now);
  if (named && days >= NAMED_STILL_DAYS) return { title: named, days, named: true };
  return decision.blocks && days >= STILL_DAYS
    ? { title: plainDisplayText(decision.blocks), days, named: false }
    : null;
}

export function decisionPage(paths: readonly string[], limit: number) {
  const dateOf = (path: string) =>
    path.match(/20\d\d-?[01]\d-?[0-3]\d/)?.[0]?.replaceAll("-", "") ?? "";
  return paths
    .map((path) => ({ path, date: dateOf(path) }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.path.localeCompare(a.path))
    .slice(0, limit)
    .map(({ path }) => path);
}

export function planOperationReads(
  paths: readonly string[],
  limit: number,
  known: ReadonlySet<string> | undefined,
  cached: ReadonlySet<string>,
  refresh: boolean,
  hotLimit = INITIAL_OPERATION_LIMIT,
) {
  const page = operationPage(paths, limit, known);
  const hot = refresh ? new Set(page.slice(0, hotLimit)) : undefined;
  const toFetch = page.filter((path) => !cached.has(path) || Boolean(hot?.has(path)));
  return { page, toFetch };
}

function groupBySpace<TSpace extends { readonly groupKey: string }>(spaces: readonly TSpace[]) {
  const byGroup = new Map<string, TSpace[]>();
  for (const space of spaces) {
    const list = byGroup.get(space.groupKey);
    if (list) list.push(space);
    else byGroup.set(space.groupKey, [space]);
  }
  return byGroup;
}

function groupThread<
  TSpace extends {
    readonly project: Project;
    readonly threads: readonly (Owner & { id: string })[];
  },
>(row: Outbound | Pending, members: readonly TSpace[]) {
  for (const member of members) {
    const match = originThread(row, member.project, member.threads) as
      | TSpace["threads"][number]
      | undefined;
    if (match) return { space: member, thread: match };
  }
  return undefined;
}

function groupDecisionThread<
  TSpace extends {
    readonly project: Project;
    readonly threads: readonly (Owner & { id: string })[];
  },
>(origin: DecisionOrigin | null | undefined, members: readonly TSpace[]) {
  if (!origin) return undefined;
  for (const member of members) {
    const match = decisionOriginThread(origin, member.project, member.threads) as
      | TSpace["threads"][number]
      | undefined;
    if (match) return { space: member, thread: match };
  }
  return undefined;
}

export interface MergedDecisionConflictCopy<TSpace> {
  readonly env: string;
  readonly space: TSpace;
  readonly decision: ParsedDecision;
  readonly vcs: CheckoutVcsFacts | null;
}

export interface MergedDecisionEntry<
  TSpace extends { readonly threads: readonly (Owner & { id: string })[] },
> {
  readonly groupKey: string;
  readonly companyName: string;
  readonly space: TSpace;
  readonly members: readonly TSpace[];
  readonly decision: ParsedDecision;
  readonly thread: TSpace["threads"][number] | undefined;
  readonly authority: string | null | undefined;
  readonly conflict: readonly MergedDecisionConflictCopy<TSpace>[] | null;
}

export function mergeDecisions<
  TSpace extends {
    readonly groupKey: string;
    readonly groupName: string;
    readonly project: Project & { readonly environmentLabel?: string | null };
    readonly threads: readonly (Owner & { id: string })[];
    readonly vcs?: CheckoutVcsFacts | null | undefined;
    readonly files:
      | {
          readonly authority: string | null | undefined;
          readonly decisions: readonly ParsedDecision[];
        }
      | null
      | undefined;
  },
>(spaces: readonly TSpace[]): MergedDecisionEntry<TSpace>[] {
  const byGroup = groupBySpace(spaces);
  const out: MergedDecisionEntry<TSpace>[] = [];

  for (const [groupKey, members] of byGroup) {
    const authority =
      members.find((m) => typeof m.files?.authority === "string")?.files?.authority ??
      (members.every((m) => m.files?.authority === null) ? null : undefined);
    const companyName = /^# (.+?) — /m.exec(authority ?? "")?.[1] ?? members[0]!.groupName;

    const byId = new Map<
      string,
      { readonly space: TSpace; readonly decision: ParsedDecision; readonly env: string }[]
    >();
    for (const member of members) {
      const env = member.project.environmentLabel ?? member.project.environmentId;
      for (const decision of member.files?.decisions ?? []) {
        const list = byId.get(decision.id);
        if (list) list.push({ space: member, decision, env });
        else byId.set(decision.id, [{ space: member, decision, env }]);
      }
    }

    for (const items of byId.values()) {
      const merged = mergeDecisionCopies(
        items.map((item) => ({
          env: item.env,
          text: item.decision.raw,
          vcs: item.space.vcs ?? null,
          meta: item,
        })),
      );
      if (merged.kind === "one") {
        const chosen = merged.use.meta;
        const localThread = decisionOriginThread(
          chosen.decision.origin,
          chosen.space.project,
          chosen.space.threads,
        ) as TSpace["threads"][number] | undefined;
        const matched = localThread ?? groupDecisionThread(chosen.decision.origin, members)?.thread;
        out.push({
          groupKey,
          companyName,
          space: chosen.space,
          members,
          decision: chosen.decision,
          thread: matched,
          authority,
          conflict: null,
        });
      } else {
        const primary = merged.copies[0]!.meta;
        const matched = groupDecisionThread(primary.decision.origin, members)?.thread;
        out.push({
          groupKey,
          companyName,
          space: primary.space,
          members,
          decision: primary.decision,
          thread: matched,
          authority,
          conflict: merged.copies.map((c) => ({
            env: c.env,
            space: c.meta.space,
            decision: c.meta.decision,
            vcs: c.vcs,
          })),
        });
      }
    }
  }
  return out;
}

export function mergePendingItems<
  TSpace extends {
    readonly groupKey: string;
    readonly project: Project;
    readonly threads: readonly (Owner & { id: string })[];
    readonly files: { readonly pending: readonly Pending[] } | null | undefined;
  },
>(spaces: readonly TSpace[]) {
  type TThread = TSpace["threads"][number];
  const byGroup = groupBySpace(spaces);
  const merged = new Map<
    string,
    { readonly space: TSpace; readonly item: Pending; readonly thread: TThread | undefined }
  >();
  for (const space of spaces) {
    const members = byGroup.get(space.groupKey) ?? [space];
    for (const item of space.files?.pending ?? []) {
      const dedupeKey = JSON.stringify([space.groupKey, item.ref, item.version ?? null]);
      const localThread = originThread(item, space.project, space.threads) as TThread | undefined;
      const matched = localThread ? { space, thread: localThread } : groupThread(item, members);
      const existing = merged.get(dedupeKey);
      if (!existing) {
        merged.set(dedupeKey, { space, item, thread: matched?.thread });
        continue;
      }
      const existingLocal = Boolean(
        originThread(existing.item, existing.space.project, existing.space.threads),
      );
      const existingEnvMatch =
        (existing.item.origin?.environmentId ?? existing.item.environmentId) ===
        existing.space.project.environmentId;
      const nextEnvMatch =
        (item.origin?.environmentId ?? item.environmentId) === space.project.environmentId;
      if (
        (!existingLocal && Boolean(localThread)) ||
        (!existing.thread && matched?.thread) ||
        (!existingLocal && !existingEnvMatch && nextEnvMatch)
      ) {
        merged.set(dedupeKey, { space, item, thread: matched?.thread ?? existing.thread });
      }
    }
  }
  return [...merged.values()];
}

export function mergeOutboundRows<
  TSpace extends {
    readonly groupKey: string;
    readonly project: Project;
    readonly threads: readonly (Owner & { id: string })[];
    readonly files: { readonly rows: readonly Outbound[] } | null | undefined;
  },
>(spaces: readonly TSpace[]) {
  type TThread = TSpace["threads"][number];
  const byGroup = groupBySpace(spaces);
  const merged = new Map<
    string,
    {
      readonly space: TSpace;
      readonly row: Outbound;
      readonly thread: TThread | undefined;
      readonly localThread: boolean;
    }
  >();
  for (const space of spaces) {
    const members = byGroup.get(space.groupKey) ?? [space];
    for (const row of space.files?.rows ?? []) {
      const dedupeKey = JSON.stringify([space.groupKey, Boolean(row.operation), row.ref]);
      const local = originThread(row, space.project, space.threads) as TThread | undefined;
      const thread = local ?? groupThread(row, members)?.thread;
      const existing = merged.get(dedupeKey);
      if (!existing) {
        merged.set(dedupeKey, { space, row, thread, localThread: Boolean(local) });
        continue;
      }
      const existingTime = Date.parse(existing.row.at);
      const nextTime = Date.parse(row.at);
      if (nextTime > existingTime) {
        merged.set(dedupeKey, { space, row, thread, localThread: Boolean(local) });
      } else if (nextTime === existingTime) {
        const existingVerified = existing.row.state === "verified" && Boolean(existing.row.receipt);
        const nextVerified = row.state === "verified" && Boolean(row.receipt);
        if (
          (!existing.localThread && Boolean(local)) ||
          (existing.localThread === Boolean(local) && !existingVerified && nextVerified) ||
          (existing.localThread === Boolean(local) &&
            existingVerified === nextVerified &&
            !existing.row.receipt &&
            Boolean(row.receipt))
        ) {
          merged.set(dedupeKey, { space, row, thread, localThread: Boolean(local) });
        }
      }
    }
  }
  return [...merged.values()].map(({ space, row, thread }) => ({ space, row, thread }));
}

export interface CompanyOverview {
  readonly groupKey: string;
  readonly label: string;
  readonly authority: string | null | undefined;
  readonly plan: string | null | undefined;
}

export interface CompanyPlanSummary<
  TSpace extends { readonly threads: readonly (Owner & { id: string; title: string })[] },
> extends CompanyOverview {
  readonly companyName: string;
  readonly vision: string | null | undefined;
  readonly goToMarket: string | null | undefined;
  readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
  /** The rules in his words, one short line each. The authority file stays the source. */
  readonly rules: string | null;
  readonly missions: readonly {
    readonly mission: MissionEntry;
    readonly thread: TSpace["threads"][number] | undefined;
  }[];
  readonly departments: readonly DepartmentSummary[];
  readonly decisionLog: readonly DecisionLogEntry[];
  readonly timedLanes: readonly TimedLane[];
  readonly boardMembers: readonly string[];
  readonly recordedLead: DecisionOrigin | null;
  readonly leadThread: TSpace["threads"][number] | undefined;
  readonly primarySpace: TSpace | undefined;
  readonly members: readonly TSpace[];
}

export function mergeCompanyOverviews<
  TSpace extends {
    readonly groupKey: string;
    readonly groupName: string;
    readonly project: { readonly environmentLabel?: string | null };
    readonly files:
      | {
          readonly authority: string | null | undefined;
          readonly plan: string | null | undefined;
        }
      | null
      | undefined;
  },
>(spaces: readonly TSpace[]): CompanyOverview[] {
  const byGroup = groupBySpace(spaces);
  const result: CompanyOverview[] = [];
  for (const [groupKey, members] of byGroup) {
    const loaded = members.filter((space) => space.files != null);
    if (!loaded.length) continue;
    const authority =
      loaded.find((s) => typeof s.files?.authority === "string")?.files?.authority ??
      (loaded.every((s) => s.files?.authority === null) ? null : undefined);
    const plan =
      loaded.find((s) => typeof s.files?.plan === "string")?.files?.plan ??
      (loaded.every((s) => s.files?.plan === null) ? null : undefined);
    const baseName = /^# (.+?) — /m.exec(authority ?? "")?.[1] ?? members[0]!.groupName;
    const envs = [
      ...new Set(
        members
          .map((s) => s.project.environmentLabel)
          .filter((label): label is string => Boolean(label)),
      ),
    ];
    const label = envs.length ? `${baseName} · ${envs.join(", ")}` : baseName;
    result.push({ groupKey, label, authority, plan });
  }
  return result;
}

export function mergeCompanyPlans<
  TSpace extends {
    readonly groupKey: string;
    readonly groupName: string;
    readonly project: Project & { readonly environmentLabel?: string | null };
    readonly threads: readonly (Owner & {
      id: string;
      title: string;
      archivedAt?: string | null;
      deletedAt?: string | null;
      settledOverride?: "settled" | "active" | null;
      pinnedAt?: string | null;
      updatedAt?: string;
      lineage?: EnvironmentThreadShell["lineage"];
      delegatedFrom?: EnvironmentThreadShell["delegatedFrom"];
      handoff?: EnvironmentThreadShell["handoff"];
    })[];
    readonly files:
      | {
          readonly authority: string | null | undefined;
          readonly plan: string | null | undefined;
          readonly leadAgents?: string | null | undefined;
          readonly vision: string | null | undefined;
          readonly goToMarket: string | null | undefined;
          readonly rules?: string | null | undefined;
          readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
          readonly missions: readonly MissionEntry[];
          readonly departments: readonly DepartmentSummary[];
          readonly decisionLog: readonly DecisionLogEntry[];
        }
      | null
      | undefined;
  },
>(spaces: readonly TSpace[]): CompanyPlanSummary<TSpace>[] {
  const base = mergeCompanyOverviews(spaces);
  const byGroup = groupBySpace(spaces);
  return base.map((overview) => {
    const members = byGroup.get(overview.groupKey) ?? [];
    const loaded = members.filter((s) => s.files != null);
    const vision =
      loaded.find((s) => typeof s.files?.vision === "string")?.files?.vision ??
      (loaded.every((s) => s.files?.vision === null) ? null : undefined);
    const goToMarket =
      loaded.find((s) => typeof s.files?.goToMarket === "string")?.files?.goToMarket ??
      (loaded.every((s) => s.files?.goToMarket === null) ? null : undefined);
    const nonGoals =
      loaded.find((s) => Array.isArray(s.files?.nonGoals))?.files?.nonGoals ??
      (loaded.every((s) => s.files?.nonGoals === null) ? null : undefined);
    const missionMap = new Map<
      string,
      { readonly mission: MissionEntry; readonly thread: TSpace["threads"][number] | undefined }
    >();
    for (const member of loaded) {
      for (const mission of member.files?.missions ?? []) {
        if (missionMap.has(mission.slug)) continue;
        const thread = groupDecisionThread(mission.origin, members)?.thread;
        missionMap.set(mission.slug, { mission, thread });
      }
    }
    const departmentMap = new Map<string, DepartmentSummary>();
    for (const member of loaded) {
      for (const dept of member.files?.departments ?? []) {
        if (!departmentMap.has(dept.slug)) departmentMap.set(dept.slug, dept);
      }
    }
    const decisionLog =
      loaded.find((s) => (s.files?.decisionLog.length ?? 0) > 0)?.files?.decisionLog ?? [];
    const timedLanes = [...parseTimedLanes(overview.authority).values()];
    const boardMembers = parseBoardMembers(overview.authority);
    const companyName =
      /^# (.+?) — /m.exec(overview.authority ?? "")?.[1] ?? members[0]?.groupName ?? overview.label;
    const leadAgentsText =
      loaded.find((s) => typeof s.files?.leadAgents === "string")?.files?.leadAgents ?? null;
    const recordedLead = parseRecordedLeadThread(leadAgentsText);
    const leadThread = findStandingLeadThread(recordedLead, members);
    return {
      ...overview,
      companyName,
      vision,
      goToMarket,
      rules: loaded.find((s) => s.files?.rules)?.files?.rules ?? null,
      nonGoals,
      missions: [...missionMap.values()],
      departments: [...departmentMap.values()].toSorted((a, b) => a.name.localeCompare(b.name)),
      decisionLog,
      timedLanes,
      boardMembers,
      recordedLead,
      leadThread,
      primarySpace: loaded[0] ?? members[0],
      members,
    };
  });
}

type RoutableThread = {
  readonly id: string;
  readonly environmentId: string;
  readonly projectId: string;
  readonly title: string;
  readonly archivedAt?: string | null | undefined;
  readonly deletedAt?: string | null | undefined;
  readonly settledOverride?: "active" | "settled" | null | undefined;
  readonly pinnedAt?: string | null | undefined;
  readonly updatedAt?: string | undefined;
  readonly lineage?: EnvironmentThreadShell["lineage"];
  readonly delegatedFrom?: EnvironmentThreadShell["delegatedFrom"];
  readonly handoff?: EnvironmentThreadShell["handoff"];
};

function isEligibleReplyThread(thread: RoutableThread): boolean {
  if (thread.archivedAt != null) return false;
  if (thread.deletedAt != null) return false;
  if (thread.settledOverride === "settled") return false;
  if (thread.handoff?.state === "departed" || thread.handoff?.state === "departing") return false;
  if (thread.lineage && !isListedThreadLineage(thread.lineage)) return false;
  if (thread.delegatedFrom != null) return false;
  return true;
}

function findStandingLeadThread<T extends RoutableThread>(
  recordedLead: DecisionOrigin | null,
  members: readonly { readonly project: Project; readonly threads: readonly T[] }[],
): T | undefined {
  // Explicit recorded binding only — a title never routes a write (FORK.md).
  if (!recordedLead?.threadId) return undefined;
  for (const member of members) {
    if (recordedLead.environmentId && recordedLead.environmentId !== member.project.environmentId) {
      continue;
    }
    if (recordedLead.projectId && recordedLead.projectId !== member.project.id) {
      continue;
    }
    const hit = member.threads.find(
      (t) => t.id === recordedLead.threadId && isEligibleReplyThread(t),
    );
    if (hit) return hit;
  }
  return undefined;
}

/**
 * Where something he writes goes, without ever asking him: the conversation the question came from,
 * else the company's lead, else its newest open conversation, else its newest finished one, which a
 * message reopens. The last two are guesses, so they are queued with a note to pass it on.
 */
export function resolveReplyRoute<T extends RoutableThread>(input: {
  readonly origin: DecisionOrigin | null;
  readonly members: readonly { readonly project: Project; readonly threads: readonly T[] }[];
  readonly recordedLead: DecisionOrigin | null;
  /** The conversation an answer was started for, and whether that was a guess. */
  readonly held: {
    readonly environmentId: string;
    readonly threadId: string;
    readonly guessed: boolean;
  } | null;
}): { readonly thread: T; readonly guessed: boolean } | null {
  const threads = input.members.flatMap((member) => member.threads);
  const open = threads.filter(isEligibleReplyThread);
  const finished = threads.filter((thread) =>
    isEligibleReplyThread({ ...thread, settledOverride: null }),
  );
  const find = (ref: DecisionOrigin | null, among: readonly T[]) =>
    ref
      ? among.find(
          (thread) =>
            thread.id === ref.threadId &&
            (!ref.environmentId || thread.environmentId === ref.environmentId) &&
            (!ref.projectId || thread.projectId === ref.projectId),
        )
      : undefined;
  const newest = (candidates: readonly T[]) =>
    candidates.toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0];

  const held = find(input.held, finished);
  if (held) return { thread: held, guessed: input.held!.guessed };
  const known =
    find(input.origin, open) ??
    findStandingLeadThread(input.recordedLead, input.members) ??
    find(input.origin, finished);
  if (known) return { thread: known, guessed: false };
  const guess = newest(open) ?? newest(finished);
  return guess ? { thread: guess, guessed: true } : null;
}

export interface ActiveJobRow {
  readonly groupKey: string;
  readonly companyName: string;
  readonly thread: EnvironmentThreadShell;
  readonly mode: "working" | "delegated";
  readonly subagentCount: number;
  readonly startedAt: string | null;
}

function isTopLevelJob(thread: EnvironmentThreadShell): boolean {
  return (
    thread.archivedAt === null &&
    thread.deletedAt === null &&
    thread.settledOverride !== "settled" &&
    thread.handoff?.state !== "departed" &&
    thread.handoff?.state !== "departing" &&
    isListedThreadLineage(thread.lineage) &&
    thread.delegatedFrom == null
  );
}

function isThreadActivelyWorking(thread: EnvironmentThreadShell): boolean {
  const status = resolveThreadListStatus(thread);
  return status === "working" || status === "preparing";
}

function resolveListedAncestorKey(
  thread: EnvironmentThreadShell,
  byKey: ReadonlyMap<string, EnvironmentThreadShell>,
): string | null {
  const visited = new Set<string>();
  let cur: EnvironmentThreadShell | undefined = thread;
  while (cur) {
    const k = JSON.stringify([cur.environmentId, cur.id]);
    if (visited.has(k)) return null;
    visited.add(k);
    if (isTopLevelJob(cur)) return k;
    let nextKey: string | null = null;
    if (!isListedThreadLineage(cur.lineage) && cur.lineage.parentThreadId) {
      nextKey = JSON.stringify([cur.environmentId, cur.lineage.parentThreadId]);
    } else if (cur.delegatedFrom) {
      nextKey = JSON.stringify([cur.delegatedFrom.environmentId, cur.delegatedFrom.threadId]);
    }
    if (!nextKey) return null;
    cur = byKey.get(nextKey);
  }
  return null;
}

/**
 * Shared active-job selector for `Teams` (and any running-work summary):
 * - Excludes provider-native subagents, side chats, workflow steps, delegated children, archived/settled/departed threads.
 * - Rolls up active multi-level descendants onto their nearest listed ancestor, respecting `runningSubagentCount` without double-counting.
 * - Separates direct `working` jobs from `delegated` parent threads waiting on active helpers.
 */
export function selectActiveJobs<
  TSpace extends {
    readonly groupKey: string;
    readonly groupName: string;
    readonly threads: readonly EnvironmentThreadShell[];
  },
>(spaces: readonly TSpace[]): ActiveJobRow[] {
  const byKey = new Map<string, EnvironmentThreadShell>();
  const metaByKey = new Map<string, { groupKey: string; companyName: string }>();

  for (const space of spaces) {
    for (const thread of space.threads) {
      const k = JSON.stringify([thread.environmentId, thread.id]);
      if (!byKey.has(k)) {
        byKey.set(k, thread);
        metaByKey.set(k, { groupKey: space.groupKey, companyName: space.groupName });
      }
    }
  }

  const descendantsByRoot = new Map<string, Set<string>>();

  for (const [key, thread] of byKey) {
    if (isTopLevelJob(thread)) continue;
    if (!isThreadActivelyWorking(thread)) continue;
    const rootKey = resolveListedAncestorKey(thread, byKey);
    if (!rootKey) continue;
    let set = descendantsByRoot.get(rootKey);
    if (!set) {
      set = new Set();
      descendantsByRoot.set(rootKey, set);
    }
    set.add(key);
  }

  const jobs: ActiveJobRow[] = [];
  for (const [key, thread] of byKey) {
    if (!isTopLevelJob(thread)) continue;
    if (waiting(thread)) continue;
    const directWorking = isThreadActivelyWorking(thread);
    const visibleDescendants = descendantsByRoot.get(key)?.size ?? 0;
    const serverSubagents =
      typeof thread.runningSubagentCount === "number" ? thread.runningSubagentCount : undefined;
    const subagentCount =
      serverSubagents !== undefined
        ? Math.max(serverSubagents, visibleDescendants)
        : visibleDescendants;
    if (!directWorking && subagentCount === 0) continue;
    const meta = metaByKey.get(key)!;
    jobs.push({
      groupKey: meta.groupKey,
      companyName: meta.companyName,
      thread,
      mode: directWorking ? "working" : "delegated",
      subagentCount,
      startedAt: thread.runtime?.activityStartedAt ?? thread.latestRun?.startedAt ?? null,
    });
  }

  return jobs.sort(
    (a, b) =>
      Number(a.mode === "delegated") - Number(b.mode === "delegated") ||
      (b.startedAt ?? "").localeCompare(a.startedAt ?? "") ||
      a.companyName.localeCompare(b.companyName),
  );
}

/** What kind of attention an item takes: reply so an agent can go on, choose, approve, or do. */
export type NeedKind = "answer" | "decide" | "approve" | "do";

export type AttentionItem<
  TSpace extends {
    readonly groupKey: string;
    readonly groupName: string;
    readonly threads: readonly (Owner & { id: string })[];
  },
> =
  | {
      readonly kind: "decision";
      readonly key: string;
      readonly groupKey: string;
      readonly companyName: string;
      readonly need: NeedKind;
      /** Among the few to begin with, whatever kind of attention it takes. */
      readonly first: boolean;
      readonly urgent: boolean;
      readonly deadlineMs: number | null;
      readonly readyMs: number;
      readonly priority: number | null;
      readonly reason: AttentionReason | null;
      readonly entry: MergedDecisionEntry<TSpace>;
      /** Finished work of the same kind the agents hold back until this is answered. */
      readonly holdsBack: number;
      readonly stopped: Standstill | null;
    }
  | {
      readonly kind: "pending";
      readonly key: string;
      readonly groupKey: string;
      readonly companyName: string;
      readonly need: NeedKind;
      /** Among the few to begin with, whatever kind of attention it takes. */
      readonly first: boolean;
      readonly urgent: boolean;
      readonly deadlineMs: number | null;
      readonly readyMs: number;
      readonly priority: number | null;
      readonly reason: AttentionReason | null;
      readonly space: TSpace;
      readonly item: Pending;
      readonly thread: TSpace["threads"][number] | undefined;
    }
  | {
      readonly kind: "thread";
      readonly key: string;
      readonly groupKey: string;
      readonly companyName: string;
      readonly need: NeedKind;
      /** Among the few to begin with, whatever kind of attention it takes. */
      readonly first: boolean;
      readonly urgent: boolean;
      readonly deadlineMs: number | null;
      readonly readyMs: number;
      readonly priority: number | null;
      readonly reason: AttentionReason | null;
      readonly space: TSpace;
      readonly thread: EnvironmentThreadShell;
      /** What an agent asked as it finished and left the conversation open. Null for a formal request. */
      readonly question: string | null;
    };

export type AttentionReason =
  | { readonly kind: "overdue" }
  | { readonly kind: "due_today" }
  | { readonly kind: "due_tomorrow" }
  | { readonly kind: "due_date"; readonly date: string }
  | { readonly kind: "deadline"; readonly text: string };

const FORTY_EIGHT_HOURS_MS = 48 * 3_600_000;
/** A date this close goes before everything else, and is named by its weekday. */
const WEEK_DAYS = 7;
/** How many he is asked to begin with, and how long a list must be before it needs a beginning. */
const FIRST_COUNT = 3;
const FIRST_FROM = 6;

function dueAttentionReason(dueMs: number, now: number): AttentionReason {
  const days = dayOffset(dueMs, now);
  if (dueMs < now) return { kind: "overdue" };
  if (days === 0) return { kind: "due_today" };
  if (days === 1) return { kind: "due_tomorrow" };
  return {
    kind: "due_date",
    date: new Date(dueMs).toLocaleDateString(
      undefined,
      days < WEEK_DAYS ? { weekday: "long" } : { month: "short", day: "numeric" },
    ),
  };
}

/** The order he found the list in. Answering one must not move the others about. */
export interface Visit {
  readonly keys: readonly string[];
  readonly first: ReadonlySet<string>;
  readonly needs: readonly NeedKind[];
  /** Something was due so soon that it stood before what stands still. */
  readonly pressing: boolean;
}

interface Listed {
  readonly key: string;
  readonly first: boolean;
  readonly urgent: boolean;
  readonly need: NeedKind;
  readonly stopped?: Standstill | null;
}

export function startVisit(items: readonly Listed[]): Visit {
  return {
    keys: items.map((item) => item.key),
    first: new Set(items.filter((item) => item.first).map((item) => item.key)),
    needs: [
      ...new Set(items.filter((item) => !item.first && !item.stopped).map((item) => item.need)),
    ],
    pressing: items[0]?.first === true,
  };
}

/** The list as it was when he came, less what he has answered. What came since goes last in its kind. */
export function keepOrder<TItem extends Listed>(items: readonly TItem[], visit: Visit): TItem[] {
  const at = new Map(visit.keys.map((key, index) => [key, index] as const));
  const place = (item: TItem) => {
    if (item.stopped) return visit.pressing ? -1 : -2;
    if (item.first) return visit.pressing ? -2 : -1;
    const kind = visit.needs.indexOf(item.need);
    return kind < 0 ? visit.needs.length + NEED_ORDER[item.need] : kind;
  };
  const last = visit.keys.length;
  return items
    .map((item) => ({
      ...item,
      first: visit.first.has(item.key) || (!at.has(item.key) && item.urgent),
    }))
    .toSorted((a, b) => place(a) - place(b) || (at.get(a.key) ?? last) - (at.get(b.key) ?? last));
}

const NEED_ORDER: Record<NeedKind, number> = { decide: 0, approve: 1, answer: 2, do: 3 };

export interface OpenTurn<TSpace> {
  readonly space: TSpace;
  readonly thread: EnvironmentThreadShell;
  /** The question the agent ended on, or null when it only reported. */
  readonly question: string | null;
}

/**
 * Conversations an agent finished and left open. Agents settle theirs once nothing is left, so an
 * open one he has written in may wait for him. Pinned and standing ones (a lead's, one a schedule
 * writes to) are open on purpose, and one behind a decision file is asked there.
 */
export function findOpenTurns<
  TSpace extends { readonly threads: readonly EnvironmentThreadShell[] },
>(input: {
  readonly spaces: readonly TSpace[];
  readonly standing: ReadonlySet<string>;
  readonly now: number;
}): { readonly space: TSpace; readonly thread: EnvironmentThreadShell }[] {
  const now = new Date(input.now).toISOString();
  const seen = new Set<string>();
  return input.spaces.flatMap((space) =>
    space.threads.flatMap((thread) => {
      const key = `${thread.environmentId}:${thread.id}`;
      const open =
        !seen.has(key) &&
        !waiting(thread) &&
        isEligibleReplyThread(thread) &&
        !thread.pinnedAt &&
        !input.standing.has(thread.id) &&
        // An older server leaves this out. Better to show such a conversation than to hide it.
        thread.latestUserAuthoredMessageAt !== null &&
        thread.latestRun?.status === "completed" &&
        Number.isFinite(Date.parse(thread.latestRun.completedAt ?? "")) &&
        !thread.runtime?.activeRunId &&
        !thread.runningSubagentCount &&
        thread.pendingBackgroundTasks.length === 0 &&
        !thread.source.latestRunQuiet &&
        !effectiveSnoozed(thread, { now });
      seen.add(key);
      return open ? [{ space, thread }] : [];
    }),
  );
}

/** Something finished that he only has to look at and say yes to, as opposed to a choice. */
function isReadyWork(decision: ParsedDecision) {
  return (
    decision.artifact !== null ||
    decision.images.length > 0 ||
    decision.copies.length > 0 ||
    decision.preview !== null ||
    /\b(?:godkend|approve)\b/i.test(decision.title) ||
    decision.asks.some((ask) => ask.artifact || ask.copy || (ask.images?.length ?? 0) > 0)
  );
}

/** How many finished pieces one answer releases. The small choices beside them are not pieces. */
export function finishedPieces(decision: ParsedDecision): number {
  return decision.asks.filter((ask) => ask.copy || ask.artifact || ask.images?.length).length;
}

/**
 * The one queue behind the counts, the Overview and Needs you. What stands still because of him comes
 * first, unless something is due by tomorrow. Then the few that matter most, whatever kind of attention
 * they take. The rest follow by kind. A decision file nobody can act on (unreadable,
 * or different on two machines) is the agents' to repair, so it is returned apart as `broken`.
 */
export function buildAttentionQueue<
  TSpace extends {
    readonly key: string;
    readonly groupKey: string;
    readonly groupName: string;
    readonly project: Project;
    readonly threads: readonly EnvironmentThreadShell[];
    readonly waits: readonly EnvironmentThreadShell[];
  },
>(input: {
  readonly spaces: readonly TSpace[];
  readonly decisions: readonly MergedDecisionEntry<TSpace>[];
  readonly pending: readonly {
    readonly space: TSpace;
    readonly item: Pending;
    readonly thread: TSpace["threads"][number] | undefined;
  }[];
  readonly tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  readonly offlineEnvs: ReadonlyMap<string, string>;
  readonly openTurns: readonly OpenTurn<TSpace>[];
  readonly snoozes: Readonly<Record<string, number>>;
  readonly sentReceipts: Readonly<Record<string, number>>;
  /** From `namedStandstills`. */
  readonly named?: ReadonlyMap<string, string>;
  readonly now: number;
}) {
  const items: AttentionItem<TSpace>[] = [];
  const prepared: MergedDecisionEntry<TSpace>[] = [];
  const broken: MergedDecisionEntry<TSpace>[] = [];
  const parked: {
    readonly entry: MergedDecisionEntry<TSpace>;
    readonly reason: "snoozed" | "sent";
    readonly timestamp: number;
  }[] = [];

  for (const entry of input.decisions) {
    // Two machines disagree and one of them still asks: he hears of it, whichever is shown.
    if (entry.conflict?.some(({ decision }) => decision.state === "waiting")) {
      broken.push(entry);
      continue;
    }
    if (!isOpenDecision(entry.decision.state)) continue;
    if (entry.decision.state === "prepared") {
      prepared.push(entry);
      continue;
    }

    if (entry.conflict || entry.decision.parseError) {
      broken.push(entry);
      continue;
    }

    const versionKey = cardVersionKey(entry.groupKey, entry.decision.id, entry.decision.version);
    const taskEnvId = (entry.decision.origin?.environmentId ??
      entry.space.project.environmentId) as EnvironmentId;
    const linkedTask = entry.decision.taskId
      ? (input.tasksByEnv[taskEnvId] ?? []).find((t) => t.id === entry.decision.taskId)
      : undefined;
    const offlineHost = input.offlineEnvs.get(taskEnvId) ?? null;
    const timer = evaluateLiveTimer(
      entry.decision,
      entry.authority,
      linkedTask,
      offlineHost ? { host: offlineHost } : null,
      input.now,
    );
    const armedSoon =
      (timer.kind === "eligible_armed" ||
        timer.kind === "running_or_queued" ||
        timer.kind === "host_offline") &&
      timer.publishAt - input.now <= FORTY_EIGHT_HOURS_MS;

    const snoozeUntil = input.snoozes[versionKey];
    const sentAt = input.sentReceipts[versionKey];
    if (!armedSoon && snoozeUntil !== undefined && snoozeUntil > input.now) {
      parked.push({ entry, reason: "snoozed", timestamp: snoozeUntil });
      continue;
    }
    if (!armedSoon && sentAt !== undefined && input.now - sentAt < SENT_EXPIRY_MS) {
      parked.push({ entry, reason: "sent", timestamp: sentAt });
      continue;
    }

    const dueMsRaw = parseStrictInstant(entry.decision.dueBy);
    const dueMs = Number.isFinite(dueMsRaw) ? dueMsRaw : null;
    const timerMs = armedSoon ? timer.publishAt : null;
    const deadlineMs =
      dueMs !== null && timerMs !== null ? Math.min(dueMs, timerMs) : (dueMs ?? timerMs);
    const dueSoon = deadlineMs !== null && dayOffset(deadlineMs, input.now) <= WEEK_DAYS;

    // With a newer unsent version there is nothing to approve yet, only agents to answer.
    const need: NeedKind =
      entry.decision.kind === "errand"
        ? "do"
        : entry.decision.draft
          ? "answer"
          : isReadyWork(entry.decision)
            ? "approve"
            : "decide";
    const reason = deadlineMs !== null ? dueAttentionReason(deadlineMs, input.now) : null;

    items.push({
      kind: "decision",
      key: `decision:${entry.groupKey}:${entry.decision.id}`,
      groupKey: entry.groupKey,
      companyName: entry.companyName,
      need,
      first: false,
      urgent: dueSoon,
      deadlineMs,
      readyMs: waitsSince(entry.decision) ?? Number.MAX_SAFE_INTEGER,
      priority: entry.decision.priority,
      reason,
      entry,
      holdsBack: 0,
      stopped: findStandstill(
        entry.decision,
        input.named?.get(`${entry.groupKey}:${entry.decision.id}`),
        input.now,
      ),
    });
  }

  // Counted once, on the oldest question of that kind: answering it is what gets the rest moving.
  for (const held of prepared) {
    const first = items
      .filter(
        (item) =>
          item.kind === "decision" &&
          item.groupKey === held.groupKey &&
          held.decision.lane !== null &&
          item.entry.decision.lane === held.decision.lane,
      )
      .toSorted((a, b) => a.readyMs - b.readyMs)[0];
    if (first?.kind !== "decision") continue;
    items[items.indexOf(first)] = { ...first, holdsBack: first.holdsBack + 1 };
  }

  for (const p of input.pending) {
    const dlRaw = p.item.deadline ? Date.parse(p.item.deadline) : NaN;
    const dlMs = Number.isFinite(dlRaw) ? dlRaw : null;
    const dueSoon = dlMs !== null && dayOffset(dlMs, input.now) <= WEEK_DAYS;
    const need: NeedKind = p.item.kind === "errand" ? "do" : "decide";
    items.push({
      kind: "pending",
      key: `pending:${p.space.groupKey}:${p.item.ref}:${p.item.version ?? 0}`,
      groupKey: p.space.groupKey,
      companyName: p.space.groupName,
      need,
      first: false,
      urgent: dueSoon,
      deadlineMs: dlMs,
      readyMs: Number.MAX_SAFE_INTEGER,
      priority: null,
      reason: p.item.deadline ? { kind: "deadline", text: p.item.deadline } : null,
      space: p.space,
      item: p.item,
      thread: p.thread,
    });
  }

  const seenThreads = new Set<string>();
  for (const space of input.spaces) {
    for (const thread of space.waits) {
      const tk = JSON.stringify([thread.environmentId, thread.id]);
      if (seenThreads.has(tk)) continue;
      seenThreads.add(tk);
      const userActionOnly = waitsOnlyOnUserAction(thread);
      const waitMs = Date.parse(thread.pendingUserInputAt ?? thread.updatedAt);
      items.push({
        kind: "thread",
        key: `thread:${thread.environmentId}:${thread.id}`,
        groupKey: space.groupKey,
        companyName: space.groupName,
        need: userActionOnly ? "do" : "answer",
        first: false,
        urgent: false,
        deadlineMs: null,
        readyMs: Number.isFinite(waitMs) ? waitMs : Number.MAX_SAFE_INTEGER,
        priority: null,
        reason: null,
        space,
        thread,
        question: null,
      });
    }
  }
  for (const { space, thread, question } of input.openTurns) {
    if (question === null) continue;
    items.push({
      kind: "thread",
      key: `thread:${thread.environmentId}:${thread.id}`,
      groupKey: space.groupKey,
      companyName: space.groupName,
      need: "answer",
      first: false,
      urgent: false,
      deadlineMs: null,
      readyMs: Date.parse(thread.latestRun?.completedAt ?? thread.updatedAt),
      priority: null,
      reason: null,
      space,
      thread,
      question,
    });
  }

  const holdsBack = (item: AttentionItem<TSpace>) =>
    item.kind === "decision" ? item.holdsBack : 0;
  const last = Number.MAX_SAFE_INTEGER;
  // A date this week, then an agent that has stopped, then what the company's own plan ranks first.
  // Age says little about importance, so it only settles what is left.
  const byImportance = (a: AttentionItem<TSpace>, b: AttentionItem<TSpace>) => {
    const tier = (item: AttentionItem<TSpace>) =>
      item.urgent ? 0 : item.kind === "thread" && item.question === null ? 1 : 2;
    return (
      tier(a) - tier(b) ||
      (a.urgent ? a.deadlineMs! - b.deadlineMs! : 0) ||
      (a.priority ?? last) - (b.priority ?? last) ||
      (a.deadlineMs ?? last) - (b.deadlineMs ?? last) ||
      holdsBack(b) - holdsBack(a) ||
      a.readyMs - b.readyMs ||
      a.key.localeCompare(b.key)
    );
  };
  items.sort(byImportance);
  const dueBy = (item: AttentionItem<TSpace>, days: number) =>
    item.deadlineMs !== null && dayOffset(item.deadlineMs, input.now) <= days;
  // What is due this week, then what the plan names, then the most finished work, then the oldest.
  const stopped = items
    .flatMap((item) =>
      item.kind === "decision" && item.stopped ? [{ item, ...item.stopped }] : [],
    )
    .toSorted(
      (a, b) =>
        Number(b.item.urgent) - Number(a.item.urgent) ||
        (a.item.urgent ? a.item.deadlineMs! - b.item.deadlineMs! : 0) ||
        Number(b.named) - Number(a.named) ||
        finishedPieces(b.item.entry.decision) - finishedPieces(a.item.entry.decision) ||
        b.days - a.days,
    )
    .map(({ item }) => item);
  const others = items.filter((item) => item.kind !== "decision" || !item.stopped);
  const pressing = others.some((item) => dueBy(item, 1));
  const dueThisWeek = others.filter((item) => item.urgent).length;
  // A short list needs no beginning. In a long one, everything due this week belongs to it. Above what
  // stands still, only what has a date.
  const firstCount =
    pressing && stopped.length > 0
      ? dueThisWeek
      : others.length < FIRST_FROM
        ? 0
        : Math.max(FIRST_COUNT, dueThisWeek);
  const place = (need: NeedKind) =>
    firstCount ? NEED_ORDER[need] : others.findIndex((item) => item.need === need);
  const first = others.slice(0, firstCount).map((item) => ({ ...item, first: true }));
  const ordered = [
    ...(pressing ? [...first, ...stopped] : [...stopped, ...first]),
    ...others.slice(firstCount).toSorted((a, b) => place(a.need) - place(b.need)),
  ];

  const countsByGroup = new Map<string, number>();
  for (const item of items) {
    countsByGroup.set(item.groupKey, (countsByGroup.get(item.groupKey) ?? 0) + 1);
  }

  return { items: ordered, prepared, parked, broken, countsByGroup };
}
