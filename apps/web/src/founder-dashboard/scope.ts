import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  waitsOnlyOnUserAction,
} from "@t3tools/client-runtime/state/thread-status";
import { isListedThreadLineage, type EnvironmentId, type ScheduledTask } from "@t3tools/contracts";
import {
  evaluateLiveTimer,
  isOpenDecision,
  mergeDecisionCopies,
  parseBoardMembers,
  parseRecordedLeadThread,
  parseStrictInstant,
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
import { cardVersionKey } from "./local";
import type { Metric, Outbound, Pending } from "./records";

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

export function sinceLastVisit(
  previous: number | null,
  threads: readonly Pick<EnvironmentThreadShell, "latestRun">[],
  rows: readonly Pick<Outbound, "at">[],
) {
  if (previous === null) return null;
  return {
    completed: threads.filter(
      ({ latestRun }) =>
        latestRun?.status === "completed" &&
        latestRun.completedAt &&
        Date.parse(latestRun.completedAt) > previous,
    ).length,
    changed: rows.filter((item) => Date.parse(item.at) > previous).length,
  };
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
  readonly stale: readonly { readonly env: string; readonly behind: number }[];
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
          stale: merged.stale,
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
          stale: [],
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
  readonly metrics: readonly Metric[] | null | undefined;
}

export interface CompanyPlanSummary<
  TSpace extends { readonly threads: readonly (Owner & { id: string; title: string })[] },
> extends CompanyOverview {
  readonly companyName: string;
  readonly vision: string | null | undefined;
  readonly goToMarket: string | null | undefined;
  readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
  readonly missions: readonly {
    readonly mission: MissionEntry;
    readonly thread: TSpace["threads"][number] | undefined;
  }[];
  readonly departments: readonly DepartmentSummary[];
  readonly decisionLog: readonly DecisionLogEntry[];
  readonly timedLanes: readonly TimedLane[];
  readonly boardMembers: readonly string[];
  readonly usesClickUpDecisions: boolean;
  readonly recordedLead: DecisionOrigin | null;
  readonly leadThread: TSpace["threads"][number] | undefined;
  readonly primarySpace: TSpace | undefined;
}

function metricsFreshness(metrics: readonly Metric[]) {
  let latest = -Infinity;
  for (const item of metrics) {
    if (item.asOf) {
      const ts = Date.parse(item.asOf);
      if (Number.isFinite(ts) && ts > latest) latest = ts;
    }
  }
  return latest;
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
          readonly metrics: readonly Metric[] | null | undefined;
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
    const withMetrics = loaded.flatMap((s) => (s.files?.metrics ? [s.files.metrics] : []));
    let metrics: readonly Metric[] | null | undefined;
    if (withMetrics.length) {
      metrics = withMetrics.reduce((best, next) => {
        if (best.length === 0 && next.length > 0) return next;
        if (next.length === 0 && best.length > 0) return best;
        return metricsFreshness(next) > metricsFreshness(best) ? next : best;
      });
    } else {
      metrics = loaded.every((s) => s.files?.metrics === null) ? null : undefined;
    }
    const baseName = /^# (.+?) — /m.exec(authority ?? "")?.[1] ?? members[0]!.groupName;
    const envs = [
      ...new Set(
        members
          .map((s) => s.project.environmentLabel)
          .filter((label): label is string => Boolean(label)),
      ),
    ];
    const label = envs.length ? `${baseName} · ${envs.join(", ")}` : baseName;
    result.push({ groupKey, label, authority, plan, metrics });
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
          readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
          readonly missions: readonly MissionEntry[];
          readonly departments: readonly DepartmentSummary[];
          readonly decisionLog: readonly DecisionLogEntry[];
          readonly metrics: readonly Metric[] | null | undefined;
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
    const usesClickUpDecisions = /canonical ClickUp task|ClickUp\s+`?[a-z0-9]{6,}/i.test(
      overview.authority ?? "",
    );
    const leadAgentsText =
      loaded.find((s) => typeof s.files?.leadAgents === "string")?.files?.leadAgents ?? null;
    const recordedLead = parseRecordedLeadThread(leadAgentsText);
    const leadThread = findStandingLeadThread(recordedLead, members);
    return {
      ...overview,
      companyName,
      vision,
      goToMarket,
      nonGoals,
      missions: [...missionMap.values()],
      departments: [...departmentMap.values()].toSorted((a, b) => a.name.localeCompare(b.name)),
      decisionLog,
      timedLanes,
      boardMembers,
      usesClickUpDecisions,
      recordedLead,
      leadThread,
      primarySpace: loaded[0] ?? members[0],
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

export function isEligibleReplyThread(thread: RoutableThread): boolean {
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

export interface ResolvedDecisionRoute<T extends RoutableThread> {
  readonly thread: T | undefined;
  readonly source: "override" | "origin" | "lead" | "saved" | "fallback" | "none";
  readonly dispatchMode: "auto" | "queue";
}

// Priority: 1 one-off override, 2 origin, 3 recorded lead, 4 saved override, 5 newest active (queued).
export function resolveDecisionRoute<T extends RoutableThread>(input: {
  readonly origin: DecisionOrigin | null;
  readonly members: readonly { readonly project: Project; readonly threads: readonly T[] }[];
  readonly recordedLead: DecisionOrigin | null;
  readonly oneOffOverride: { readonly environmentId: string; readonly threadId: string } | null;
  readonly savedOverride: { readonly environmentId: string; readonly threadId: string } | null;
}): ResolvedDecisionRoute<T> {
  const allThreads = input.members.flatMap((m) => m.threads);
  const eligible = allThreads.filter(isEligibleReplyThread);

  const findScoped = (
    ref: { readonly environmentId?: string; readonly threadId: string } | null,
  ) => {
    if (!ref?.threadId) return undefined;
    return eligible.find(
      (t) => t.id === ref.threadId && (!ref.environmentId || t.environmentId === ref.environmentId),
    );
  };

  if (input.oneOffOverride) {
    const hit = findScoped(input.oneOffOverride);
    if (hit) return { thread: hit, source: "override", dispatchMode: "auto" };
  }

  if (input.origin) {
    const hit = eligible.find(
      (t) =>
        t.id === input.origin!.threadId &&
        (!input.origin!.environmentId || t.environmentId === input.origin!.environmentId) &&
        (!input.origin!.projectId || t.projectId === input.origin!.projectId),
    );
    if (hit) return { thread: hit, source: "origin", dispatchMode: "auto" };
  }

  const lead = findStandingLeadThread(input.recordedLead, input.members);
  if (lead) return { thread: lead, source: "lead", dispatchMode: "auto" };

  if (input.savedOverride) {
    const hit = findScoped(input.savedOverride);
    if (hit) return { thread: hit, source: "saved", dispatchMode: "auto" };
  }

  if (eligible.length > 0) {
    const newest = [...eligible].sort((a, b) =>
      (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
    )[0];
    if (newest) return { thread: newest, source: "fallback", dispatchMode: "queue" };
  }

  return { thread: undefined, source: "none", dispatchMode: "queue" };
}

export interface ActiveJobRow {
  readonly groupKey: string;
  readonly companyName: string;
  readonly thread: EnvironmentThreadShell;
  readonly mode: "working" | "delegated";
  readonly subagentCount: number;
  readonly startedAt: string | null;
}

export interface ActiveJobsSummary {
  readonly jobs: readonly ActiveJobRow[];
  readonly orphanHelperCount: number;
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
>(spaces: readonly TSpace[]): ActiveJobsSummary {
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
  let orphanHelperCount = 0;

  for (const [key, thread] of byKey) {
    if (isTopLevelJob(thread)) continue;
    if (!isThreadActivelyWorking(thread)) continue;
    const rootKey = resolveListedAncestorKey(thread, byKey);
    if (!rootKey) {
      orphanHelperCount++;
      continue;
    }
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

  jobs.sort(
    (a, b) =>
      Number(a.mode === "delegated") - Number(b.mode === "delegated") ||
      (b.startedAt ?? "").localeCompare(a.startedAt ?? "") ||
      a.companyName.localeCompare(b.companyName),
  );

  return { jobs, orphanHelperCount };
}

export type AttentionTier = "act_now" | "decide" | "review_drafts" | "only_you";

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
      readonly tier: AttentionTier;
      readonly deadlineMs: number | null;
      readonly readyMs: number;
      readonly priority: number | null;
      readonly reason: AttentionReason | null;
      readonly entry: MergedDecisionEntry<TSpace>;
    }
  | {
      readonly kind: "pending";
      readonly key: string;
      readonly groupKey: string;
      readonly companyName: string;
      readonly tier: AttentionTier;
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
      readonly tier: AttentionTier;
      readonly deadlineMs: number | null;
      readonly readyMs: number;
      readonly priority: number | null;
      readonly reason: AttentionReason | null;
      readonly space: TSpace;
      readonly thread: EnvironmentThreadShell;
      readonly linkedDecisionId: string | undefined;
    };

export type AttentionReason =
  | { readonly kind: "conflict" }
  | { readonly kind: "repair" }
  | { readonly kind: "overdue" }
  | { readonly kind: "due_today" }
  | { readonly kind: "due_tomorrow" }
  | { readonly kind: "due_date"; readonly date: string }
  | { readonly kind: "blocks"; readonly target: string }
  | { readonly kind: "deadline"; readonly text: string }
  | { readonly kind: "waiting_on_you" }
  | { readonly kind: "agent_stopped" };

const FORTY_EIGHT_HOURS_MS = 48 * 3_600_000;

function dueAttentionReason(dueMs: number, now: number): AttentionReason {
  const diffHours = Math.round((dueMs - now) / 3_600_000);
  if (diffHours < 0) return { kind: "overdue" };
  if (diffHours <= 24) return { kind: "due_today" };
  if (diffHours <= 48) return { kind: "due_tomorrow" };
  return {
    kind: "due_date",
    date: new Date(dueMs).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
  };
}

/**
 * One canonical Attention Queue selector feeding BOTH the `Now` tab badge, company switcher
 * waiting counts, and the ranked 4-tier master-detail list.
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
  readonly snoozes: Readonly<Record<string, number>>;
  readonly sentReceipts: Readonly<Record<string, number>>;
  readonly now: number;
  readonly singleCompany: boolean;
}) {
  const items: AttentionItem<TSpace>[] = [];
  const prepared: MergedDecisionEntry<TSpace>[] = [];
  const parked: {
    readonly entry: MergedDecisionEntry<TSpace>;
    readonly reason: "snoozed" | "sent";
    readonly timestamp: number;
  }[] = [];

  const openDecisions = input.decisions.filter((d) => isOpenDecision(d.decision.state));
  const boundDecisionByThread = new Map<string, string>();

  for (const entry of openDecisions) {
    if (entry.thread) {
      boundDecisionByThread.set(
        JSON.stringify([entry.thread.environmentId, entry.thread.id]),
        entry.decision.id,
      );
    }
    if (entry.decision.state === "prepared") {
      prepared.push(entry);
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
      (timer.kind === "eligible_armed" || timer.kind === "running_or_queued") &&
      timer.publishAt - input.now <= FORTY_EIGHT_HOURS_MS;

    const snoozeUntil = input.snoozes[versionKey];
    const sentAt = input.sentReceipts[versionKey];
    if (!armedSoon && snoozeUntil !== undefined) {
      parked.push({ entry, reason: "snoozed", timestamp: snoozeUntil });
      continue;
    }
    if (!armedSoon && sentAt !== undefined) {
      parked.push({ entry, reason: "sent", timestamp: sentAt });
      continue;
    }

    const dueMsRaw = parseStrictInstant(entry.decision.dueBy);
    const dueMs = Number.isFinite(dueMsRaw) ? dueMsRaw : null;
    const timerMs = armedSoon ? timer.publishAt : null;
    const deadlineMs =
      dueMs !== null && timerMs !== null ? Math.min(dueMs, timerMs) : (dueMs ?? timerMs);
    const dueSoon = deadlineMs !== null && deadlineMs - input.now <= FORTY_EIGHT_HOURS_MS;

    const hasVisualDraft =
      Boolean(entry.decision.artifact) ||
      entry.decision.images.length > 0 ||
      entry.decision.copies.some((c) => /social-media\/queue\//i.test(c.path));

    let tier: AttentionTier;
    if (dueSoon || Boolean(entry.conflict) || Boolean(entry.decision.parseError)) {
      tier = "act_now";
    } else if (entry.decision.kind === "errand") {
      tier = "only_you";
    } else if (entry.decision.blocks || !hasVisualDraft) {
      tier = "decide";
    } else {
      tier = "review_drafts";
    }

    const reason: AttentionReason | null = entry.conflict
      ? { kind: "conflict" }
      : entry.decision.parseError
        ? { kind: "repair" }
        : dueSoon && deadlineMs !== null
          ? dueAttentionReason(deadlineMs, input.now)
          : entry.decision.blocks
            ? { kind: "blocks", target: entry.decision.blocks }
            : null;

    const readyMsRaw = entry.decision.readyAt ? Date.parse(entry.decision.readyAt) : NaN;
    items.push({
      kind: "decision",
      key: `decision:${entry.groupKey}:${entry.decision.id}`,
      groupKey: entry.groupKey,
      companyName: entry.companyName,
      tier,
      deadlineMs,
      readyMs: Number.isFinite(readyMsRaw) ? readyMsRaw : Number.MAX_SAFE_INTEGER,
      priority: entry.decision.priority,
      reason,
      entry,
    });
  }

  for (const p of input.pending) {
    const dlRaw = p.item.deadline ? Date.parse(p.item.deadline) : NaN;
    const dlMs = Number.isFinite(dlRaw) ? dlRaw : null;
    const dueSoon = dlMs !== null && dlMs - input.now <= FORTY_EIGHT_HOURS_MS;
    const tier: AttentionTier = dueSoon
      ? "act_now"
      : p.item.kind === "errand"
        ? "only_you"
        : "decide";
    items.push({
      kind: "pending",
      key: `pending:${p.space.groupKey}:${p.item.ref}:${p.item.version ?? 0}`,
      groupKey: p.space.groupKey,
      companyName: p.space.groupName,
      tier,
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
        tier: userActionOnly ? "only_you" : "act_now",
        deadlineMs: null,
        readyMs: Number.isFinite(waitMs) ? waitMs : Number.MAX_SAFE_INTEGER,
        priority: null,
        reason: userActionOnly ? { kind: "waiting_on_you" } : { kind: "agent_stopped" },
        space,
        thread,
        linkedDecisionId: boundDecisionByThread.get(tk),
      });
    }
  }

  const tierOrder: Record<AttentionTier, number> = {
    act_now: 0,
    decide: 1,
    review_drafts: 2,
    only_you: 3,
  };

  items.sort((a, b) => {
    const tDiff = tierOrder[a.tier] - tierOrder[b.tier];
    if (tDiff !== 0) return tDiff;
    // Live stopped threads first within Act now
    const aThread = a.kind === "thread" ? 0 : 1;
    const bThread = b.kind === "thread" ? 0 : 1;
    if (aThread !== bThread) return aThread - bThread;
    // Real deadlines next (earliest first)
    const aDl = a.deadlineMs ?? Number.MAX_SAFE_INTEGER;
    const bDl = b.deadlineMs ?? Number.MAX_SAFE_INTEGER;
    if (aDl !== bDl) return aDl - bDl;
    // Plan priority tie-breaker ONLY inside single-company view
    if (input.singleCompany) {
      const aPri = a.priority ?? Number.MAX_SAFE_INTEGER;
      const bPri = b.priority ?? Number.MAX_SAFE_INTEGER;
      if (aPri !== bPri) return aPri - bPri;
    }
    // Oldest waiting first, then stable key
    if (a.readyMs !== b.readyMs) return a.readyMs - b.readyMs;
    return a.key.localeCompare(b.key);
  });

  const countsByGroup = new Map<string, number>();
  for (const item of items) {
    countsByGroup.set(item.groupKey, (countsByGroup.get(item.groupKey) ?? 0) + 1);
  }

  return { items, prepared, parked, countsByGroup };
}
