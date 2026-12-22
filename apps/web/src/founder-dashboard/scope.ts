import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import {
  mergeDecisionCopies,
  parseBoardMembers,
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
    readonly threads: readonly (Owner & { id: string; title: string })[];
    readonly files:
      | {
          readonly authority: string | null | undefined;
          readonly plan: string | null | undefined;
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
    const allThreads = members.flatMap((m) => m.threads);
    const leadThread = allThreads.find((t) => /\b(?:lead|ceo|board|wake-?up)\b/i.test(t.title));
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
      leadThread,
      primarySpace: loaded[0] ?? members[0],
    };
  });
}
