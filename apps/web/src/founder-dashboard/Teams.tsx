import { reportedScheduledRunStatus, type ScheduledTask } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { AlertTriangleIcon } from "lucide-react";
import { Badge } from "~/components/ui/badge";
import type { Workspace } from "./Dashboard";
import { plainDisplayText, reflowCopyText } from "./decisions";
import { selectActiveJobs, type CompanyPlanSummary } from "./scope";
import { FounderMarkdown, muted, OpenThread, type Thread } from "./shared";

function formatElapsed(startedAt: string | null, now: number): string | null {
  if (!startedAt) return null;
  const ts = Date.parse(startedAt);
  if (!Number.isFinite(ts)) return null;
  const mins = Math.max(0, Math.floor((now - ts) / 60_000));
  if (mins < 1) return "<1m";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function firstDepartmentSnippet(
  sections: readonly { readonly title: string; readonly body: string }[],
): string {
  const blocks: string[] = [];
  for (const section of sections) {
    for (const raw of section.body.replaceAll("\r\n", "\n").split(/\n{2,}/)) {
      const trimmed = raw.trim();
      if (
        trimmed &&
        !trimmed.startsWith("#") &&
        !trimmed.startsWith("```") &&
        !trimmed.startsWith("|")
      ) {
        blocks.push(trimmed);
      }
    }
  }
  const chosen =
    blocks.find(
      (b) =>
        !/^(?:made by the takeover run|in \[?[^\]]*-AGENTS\.md|\*\*[^*]+:?\*\*:?\s*its state file)/i.test(
          b,
        ),
    ) ??
    blocks[0] ??
    "";
  const clean = plainDisplayText(reflowCopyText(chosen).replace(/^[-*•]\s+/, ""))
    .replace(/\(\s*https?:\/\/[^)\s]+\s*\)/g, "")
    .replace(/https?:\/\/(?:www\.)?facebook\.com\/profile\.php\?id=\d+\S*/gi, "Facebook Page")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
  if (clean.length <= 140) return clean;
  const cut = clean.slice(0, 139);
  const lastSpace = cut.lastIndexOf(" ");
  let trimmed = (lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-–—]+$/, "");
  // Avoid leaving a dangling opening quote when truncated
  if ((trimmed.match(/"/g)?.length ?? 0) % 2 === 1) {
    trimmed = trimmed.replace(/\s*"[^"]*$/, "").replace(/[,;:\-–—]+$/, "");
  }
  return `${trimmed}…`;
}

export function Teams({
  spaces,
  companyPlans,
  tasksByEnv,
  singleCompany,
  now,
}: {
  spaces: Workspace[];
  companyPlans: readonly CompanyPlanSummary<Workspace>[];
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  singleCompany: boolean;
  now: number;
}) {
  const gt = useGT();

  // Top-level active jobs only — provider subagents, side chats & delegated children roll up onto their parent!
  const activeSummary = selectActiveJobs(spaces);

  const threadLookup = new Map<string, Thread>();
  const projectKeys = new Map<string, string>();
  for (const space of spaces) {
    projectKeys.set(
      JSON.stringify([space.project.environmentId, space.project.id]),
      space.groupName,
    );
    for (const thread of space.threads) {
      threadLookup.set(JSON.stringify([thread.environmentId, thread.id]), thread);
    }
  }

  const scopedTasks: {
    readonly envId: string;
    readonly companyName: string;
    readonly task: ScheduledTask;
    readonly thread: Thread | undefined;
    readonly status: ReturnType<typeof reportedScheduledRunStatus>;
    readonly needsAttention: boolean;
  }[] = [];
  const seenTaskIds = new Set<string>();
  for (const [envId, tasks] of Object.entries(tasksByEnv)) {
    for (const task of tasks ?? []) {
      const unique = JSON.stringify([envId, task.id]);
      if (seenTaskIds.has(unique)) continue;
      const companyName = projectKeys.get(JSON.stringify([envId, task.projectId]));
      if (!companyName) continue;
      seenTaskIds.add(unique);
      const thread = task.threadId
        ? threadLookup.get(JSON.stringify([envId, task.threadId]))
        : undefined;
      const status = reportedScheduledRunStatus(task);
      const needsAttention = !task.enabled || status === "failed";
      scopedTasks.push({ envId, companyName, task, thread, status, needsAttention });
    }
  }

  const attentionTasks = scopedTasks.filter((t) => t.needsAttention);
  const healthyTasks = scopedTasks.filter((t) => !t.needsAttention);

  return (
    <div className="space-y-8">
      {/* 1. Active work (compact top-level jobs list — zero Screen 03..12 noise!) */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">
            <T>Active work</T>
          </h2>
          {activeSummary.jobs.length > 0 && (
            <span className={muted}>
              {activeSummary.jobs.length}{" "}
              {activeSummary.jobs.length === 1 ? <T>job</T> : <T>jobs</T>}
            </span>
          )}
        </div>

        {activeSummary.jobs.length === 0 ? (
          <div className="rounded-xl border border-border/70 bg-card/60 px-4 py-4">
            <p className={muted}>
              <T>No agent jobs are actively running right now.</T>
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
            {activeSummary.jobs.map((job) => {
              const elapsed = formatElapsed(job.startedAt, now);
              const helperLabel =
                job.subagentCount > 0
                  ? `${job.mode === "working" ? gt`Working` : gt`Delegated`} · ${job.subagentCount} ${job.subagentCount === 1 ? gt`sub-agent` : gt`sub-agents`}`
                  : null;
              return (
                <div
                  key={JSON.stringify([job.thread.environmentId, job.thread.id])}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className={`size-2 shrink-0 rounded-full ${
                        job.mode === "working" ? "bg-success" : "bg-info"
                      }`}
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {!singleCompany && (
                          <span className="text-xs font-medium text-muted-foreground">
                            {job.companyName}
                          </span>
                        )}
                        <OpenThread thread={job.thread} title={job.thread.title} inline />
                      </div>
                      {helperLabel ? (
                        <p className="text-xs text-muted-foreground">{helperLabel}</p>
                      ) : (
                        <span className="sr-only">
                          <T>Working</T>
                        </span>
                      )}
                    </div>
                  </div>
                  {elapsed && (
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {elapsed}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {activeSummary.orphanHelperCount > 0 && (
          <p className={muted}>
            + {activeSummary.orphanHelperCount}{" "}
            {activeSummary.orphanHelperCount === 1 ? (
              <T>background helper thread active</T>
            ) : (
              <T>background helper threads active</T>
            )}
          </p>
        )}
      </section>

      {/* 2. Departments & state (collapsed by default, clean scannable cards) */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          <T>Departments</T>
        </h2>
        {companyPlans.every((plan) => plan.departments.length === 0) ? (
          <div className="rounded-xl border border-border/70 bg-card/60 px-4 py-4">
            <p className={muted}>
              <T>No departments configured yet for the selected companies.</T>
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {companyPlans
              .filter((plan) => plan.departments.length > 0)
              .map((plan) => {
                const cwd = plan.primarySpace?.project.workspaceRoot;
                const environmentId = plan.primarySpace?.project.environmentId;
                return (
                  <div key={plan.groupKey} className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{plan.companyName}</h3>
                      {plan.leadThread && (
                        <OpenThread thread={plan.leadThread} title={gt`Open lead`} />
                      )}
                    </div>
                    <div className="grid items-start gap-3 @3xl:grid-cols-2">
                      {plan.departments.map((dept) => {
                        const snippet = firstDepartmentSnippet(dept.sections);
                        return (
                          <details
                            key={dept.slug}
                            className="group min-w-0 rounded-xl border border-border bg-card px-4 py-3.5 wrap-anywhere"
                          >
                            <summary className="cursor-pointer list-none">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-semibold text-foreground">{dept.name}</span>
                                <span className="text-xs text-muted-foreground group-open:hidden">
                                  <T>Expand</T>
                                </span>
                                <span className="hidden text-xs text-muted-foreground group-open:inline">
                                  <T>Hide</T>
                                </span>
                              </div>
                              {snippet && (
                                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground group-open:hidden">
                                  {snippet}
                                </p>
                              )}
                            </summary>
                            {environmentId && dept.sections.length > 0 && (
                              <div className="mt-3 space-y-3 border-t border-border/70 pt-3">
                                {dept.sections.map((section) => (
                                  <div key={section.title} className="space-y-1">
                                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                      {section.title}
                                    </h4>
                                    <FounderMarkdown
                                      text={section.body}
                                      cwd={cwd}
                                      environmentId={environmentId}
                                      documentPath={`departments/${dept.slug}/STATE.md`}
                                    />
                                  </div>
                                ))}
                              </div>
                            )}
                          </details>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </section>

      {/* 3. Scheduled routines (failures/paused surfaced first; healthy routines folded calmly) */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">
          <T>Scheduled routines</T>
        </h2>
        {scopedTasks.length === 0 ? (
          <div className="rounded-xl border border-border/70 bg-card/60 px-4 py-4">
            <p className={muted}>
              <T>No scheduled routines active for the selected companies.</T>
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {attentionTasks.length > 0 && (
              <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-warning/40 bg-card">
                {attentionTasks.map(({ envId, companyName, task, thread, status }) => (
                  <div
                    key={JSON.stringify([envId, task.id])}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {!singleCompany && (
                            <span className="text-xs text-muted-foreground">{companyName}</span>
                          )}
                          <span className="truncate font-medium text-foreground">{task.title}</span>
                        </div>
                        <p className={muted}>
                          {!task.enabled
                            ? task.schedule.type === "once"
                              ? `${gt`One-time schedule`} · ${gt`Disabled in Scheduled Tasks`}`
                              : gt`Disabled in Scheduled Tasks`
                            : status}
                          {task.nextRunAt
                            ? ` · ${gt`Next`} ${new Date(task.nextRunAt).toLocaleString()}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={status === "failed" ? "error" : "warning"}>
                        {status === "failed" ? gt`Failed` : gt`Paused`}
                      </Badge>
                      {thread && <OpenThread thread={thread} />}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {healthyTasks.length > 0 && (
              <details className="rounded-xl border border-border/70 bg-card/60 px-4 py-3">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                  {healthyTasks.length}{" "}
                  {healthyTasks.length === 1 ? (
                    <T>routine running normally</T>
                  ) : (
                    <T>routines running normally</T>
                  )}
                </summary>
                <div className="mt-3 divide-y divide-border/60">
                  {healthyTasks.map(({ envId, companyName, task, thread }) => (
                    <div
                      key={JSON.stringify([envId, task.id])}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-foreground">
                          {!singleCompany ? `${companyName} · ` : ""}
                          {task.title}
                        </span>
                        <p className={muted}>
                          {task.schedule.type === "once"
                            ? `${gt`Once`} · ${new Date(task.schedule.runAt).toLocaleString()}`
                            : task.schedule.type}
                          {task.nextRunAt
                            ? ` · ${gt`Next`} ${new Date(task.nextRunAt).toLocaleString()}`
                            : ""}
                        </p>
                      </div>
                      {thread && <OpenThread thread={thread} />}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
