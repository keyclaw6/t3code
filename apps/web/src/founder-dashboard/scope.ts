import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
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
