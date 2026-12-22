import { reportedScheduledRunStatus, type ScheduledTask } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { Building2Icon, CalendarClockIcon, RadioIcon } from "lucide-react";
import { Badge } from "~/components/ui/badge";
import type { Workspace } from "./Dashboard";
import { waiting, type CompanyPlanSummary } from "./scope";
import { card, FounderMarkdown, muted, OpenThread, type Thread } from "./shared";

export function Teams({
  spaces,
  companyPlans,
  tasksByEnv,
}: {
  spaces: Workspace[];
  companyPlans: readonly CompanyPlanSummary<Workspace>[];
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
}) {
  const gt = useGT();

  const runningByGroup = new Map<string, Thread[]>();
  const threadLookup = new Map<string, Thread>();
  const projectKeys = new Map<string, string>();

  for (const space of spaces) {
    projectKeys.set(
      JSON.stringify([space.project.environmentId, space.project.id]),
      space.groupName,
    );
    for (const thread of space.threads) {
      threadLookup.set(JSON.stringify([thread.environmentId, thread.id]), thread);
      if (thread.runtime?.status === "running" && !waiting(thread)) {
        const list = runningByGroup.get(space.groupKey);
        if (list) list.push(thread);
        else runningByGroup.set(space.groupKey, [thread]);
      }
    }
  }

  const scopedTasks: {
    readonly envId: string;
    readonly companyName: string;
    readonly task: ScheduledTask;
    readonly thread: Thread | undefined;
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
      scopedTasks.push({ envId, companyName, task, thread });
    }
  }
  scopedTasks.sort((a, b) => Number(b.task.enabled) - Number(a.task.enabled));

  const allRunning = [...runningByGroup.entries()];

  return (
    <div className="space-y-8">
      {/* Running now */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <RadioIcon className="size-4 text-muted-foreground" />
          <h2 className="text-xl font-semibold tracking-tight">
            <T>Running now</T>
          </h2>
        </div>
        {allRunning.length === 0 ? (
          <div className={card}>
            <p className={muted}>
              <T>No agent threads are actively running right now.</T>
            </p>
          </div>
        ) : (
          <div className="grid gap-3 @3xl:grid-cols-2">
            {allRunning.flatMap(([groupKey, list]) => {
              const companyName =
                companyPlans.find((p) => p.groupKey === groupKey)?.companyName ??
                spaces.find((s) => s.groupKey === groupKey)?.groupName ??
                groupKey;
              return list.map((thread) => (
                <article key={JSON.stringify([thread.environmentId, thread.id])} className={card}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className={muted}>{companyName}</p>
                      <p className="font-medium truncate">{thread.title}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="info">
                        <T>Running</T>
                      </Badge>
                      <OpenThread thread={thread} />
                    </div>
                  </div>
                </article>
              ));
            })}
          </div>
        )}
      </section>

      {/* Company Departments */}
      <section className="space-y-5">
        <div className="flex items-center gap-2">
          <Building2Icon className="size-4 text-muted-foreground" />
          <h2 className="text-xl font-semibold tracking-tight">
            <T>Departments & state</T>
          </h2>
        </div>
        {companyPlans.every((plan) => plan.departments.length === 0) ? (
          <div className={card}>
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
                      <h3 className="text-base font-semibold">{plan.companyName}</h3>
                      {plan.leadThread && (
                        <OpenThread thread={plan.leadThread} title={gt`Open lead`} />
                      )}
                    </div>
                    <div className="grid items-start gap-4 @3xl:grid-cols-2">
                      {plan.departments.map((dept) => (
                        <article key={dept.slug} className={card}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-base font-semibold">{dept.name}</h4>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {dept.inboxCount > 0 && (
                                <Badge variant="secondary">
                                  {dept.inboxCount} <T>inbox</T>
                                </Badge>
                              )}
                              {dept.queueCount > 0 && (
                                <Badge variant="outline">
                                  {dept.queueCount} <T>queued</T>
                                </Badge>
                              )}
                            </div>
                          </div>
                          {environmentId && dept.sections.length > 0 && (
                            <div className="divide-y divide-border/70">
                              {dept.sections.map((section, idx) => (
                                <details
                                  key={section.title}
                                  open={idx < 2}
                                  className="py-2 first:pt-0"
                                >
                                  <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                                    {section.title}
                                  </summary>
                                  <div className="mt-1.5">
                                    <FounderMarkdown
                                      text={section.body}
                                      cwd={cwd}
                                      environmentId={environmentId}
                                    />
                                  </div>
                                </details>
                              ))}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </section>

      {/* Scheduled Routines */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <CalendarClockIcon className="size-4 text-muted-foreground" />
          <h2 className="text-xl font-semibold tracking-tight">
            <T>Scheduled routines</T>
          </h2>
        </div>
        {scopedTasks.length === 0 ? (
          <div className={card}>
            <p className={muted}>
              <T>No scheduled routines active for the selected companies.</T>
            </p>
          </div>
        ) : (
          <div className="grid gap-3 @3xl:grid-cols-2">
            {scopedTasks.map(({ envId, companyName, task, thread }) => {
              const status = reportedScheduledRunStatus(task);
              return (
                <article key={JSON.stringify([envId, task.id])} className={card}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className={muted}>{companyName}</p>
                      <p className="font-medium truncate">{task.title}</p>
                      <p className={muted}>
                        {task.schedule.type === "once"
                          ? `${gt`Once`} · ${new Date(task.schedule.runAt).toLocaleString()}`
                          : task.schedule.type}
                        {task.nextRunAt
                          ? ` · ${gt`Next`} ${new Date(task.nextRunAt).toLocaleString()}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={task.enabled ? "info" : "warning"}>
                        {task.enabled ? gt`Enabled` : gt`Paused`}
                      </Badge>
                      <Badge variant="outline">{status}</Badge>
                      {thread && <OpenThread thread={thread} />}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
