import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import type { Outbound, Pending } from "./records";

export const COMPANY = "founder.company";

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
