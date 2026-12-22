import { reportedScheduledRunStatus, type ScheduledTask } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CalendarClockIcon, HistoryIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import type { Workspace } from "./Dashboard";
import { isOpenDecision, type DecisionState } from "./decisions";
import { OutboundFeed } from "./Outbound";
import type { Outbound } from "./records";
import type { MergedDecisionEntry } from "./scope";
import { card, muted, OpenThread, type Thread } from "./shared";

type OutboundEntry = { row: Outbound; space: Workspace; thread: Thread | undefined };

function stateBucket(state: DecisionState): "decided" | "rejected" | "expired" | "other" {
  if (state === "approved" || state === "decided" || state === "done" || state === "closed") {
    return "decided";
  }
  if (state === "rejected" || state === "wont_do") return "rejected";
  if (state === "expired") return "expired";
  return "other";
}

function stateBadgeVariant(state: DecisionState) {
  const bucket = stateBucket(state);
  if (bucket === "decided") return "success" as const;
  if (bucket === "rejected") return "error" as const;
  if (bucket === "expired") return "warning" as const;
  return "secondary" as const;
}

export function History({
  spaces,
  decisions,
  outboundEntries,
  tasksByEnv,
  more,
}: {
  spaces: Workspace[];
  decisions: readonly MergedDecisionEntry<Workspace>[];
  outboundEntries: readonly OutboundEntry[];
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  more: () => void;
}) {
  const gt = useGT();
  const [archiveFilter, setArchiveFilter] = useState<
    "all" | "decided" | "rejected" | "expired" | "other"
  >("all");

  const openDecisions = decisions.filter((d) => isOpenDecision(d.decision.state));
  const finishedDecisions = decisions
    .filter((d) => !isOpenDecision(d.decision.state))
    .toSorted((a, b) => b.decision.id.localeCompare(a.decision.id));

  const decidedCount = finishedDecisions.filter(
    (d) => stateBucket(d.decision.state) === "decided",
  ).length;
  const rejectedCount = finishedDecisions.filter(
    (d) => stateBucket(d.decision.state) === "rejected",
  ).length;
  const expiredCount = finishedDecisions.filter(
    (d) => stateBucket(d.decision.state) === "expired",
  ).length;

  // Live scheduled tasks belonging to the selected spaces
  const threadLookup = new Map<string, Thread>();
  const projectKeys = new Set<string>();
  for (const space of spaces) {
    projectKeys.add(JSON.stringify([space.project.environmentId, space.project.id]));
    for (const thread of space.threads) {
      threadLookup.set(JSON.stringify([thread.environmentId, thread.id]), thread);
    }
  }
  const scopedTasks: {
    readonly envId: string;
    readonly task: ScheduledTask;
    readonly thread: Thread | undefined;
  }[] = [];
  const seenTaskIds = new Set<string>();
  for (const [envId, tasks] of Object.entries(tasksByEnv)) {
    for (const task of tasks ?? []) {
      const unique = JSON.stringify([envId, task.id]);
      if (seenTaskIds.has(unique)) continue;
      if (!projectKeys.has(JSON.stringify([envId, task.projectId]))) continue;
      seenTaskIds.add(unique);
      const thread = task.threadId
        ? threadLookup.get(JSON.stringify([envId, task.threadId]))
        : undefined;
      scopedTasks.push({ envId, task, thread });
    }
  }

  const filteredFinished = finishedDecisions.filter(
    (entry) => archiveFilter === "all" || stateBucket(entry.decision.state) === archiveFilter,
  );

  const archiveTabs: readonly {
    readonly id: "all" | "decided" | "rejected" | "expired" | "other";
    readonly label: string;
  }[] = [
    { id: "all", label: gt`All` },
    { id: "decided", label: gt`Decided / Approved` },
    { id: "rejected", label: gt`Rejected / Won't do` },
    { id: "expired", label: gt`Expired` },
    { id: "other", label: gt`Parked / Superseded` },
  ];

  return (
    <div className="space-y-6">
      {/* Attention & Outcome Telemetry */}
      <section className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">
            <T>Attention & outcome telemetry</T>
          </h2>
          <span className={muted}>
            <T>Loaded workspace records only</T>
          </span>
        </div>
        <div className="grid gap-3 @sm:grid-cols-2 @3xl:grid-cols-5">
          <div>
            <div className={muted}>
              <T>Open decisions</T>
            </div>
            <div className="text-xl font-semibold tabular-nums">{openDecisions.length}</div>
          </div>
          <div>
            <div className={muted}>
              <T>Decided / Approved</T>
            </div>
            <div className="text-xl font-semibold tabular-nums">{decidedCount}</div>
          </div>
          <div>
            <div className={muted}>
              <T>Rejected / Won't do</T>
            </div>
            <div className="text-xl font-semibold tabular-nums">{rejectedCount}</div>
          </div>
          <div>
            <div className={muted}>
              <T>Expired (untouched)</T>
            </div>
            <div className="text-xl font-semibold tabular-nums">{expiredCount}</div>
          </div>
          <div>
            <div className={muted}>
              <T>Live T3 schedules</T>
            </div>
            <div className="text-xl font-semibold tabular-nums">
              {scopedTasks.filter((t) => t.task.enabled).length} / {scopedTasks.length}
            </div>
          </div>
        </div>
      </section>

      {/* Live Scheduled Timers */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <CalendarClockIcon className="size-4 text-muted-foreground" />
          <h2 className="text-lg font-semibold tracking-tight">
            <T>Live scheduled tasks</T>
          </h2>
        </div>
        {scopedTasks.length === 0 ? (
          <p className={muted}>
            <T>No scheduled tasks found for the selected workspaces.</T>
          </p>
        ) : (
          <div className="grid gap-3 @3xl:grid-cols-2">
            {scopedTasks.map(({ envId, task, thread }) => {
              const status = reportedScheduledRunStatus(task);
              return (
                <article key={JSON.stringify([envId, task.id])} className={card}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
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

      {/* Finished Decisions Archive */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <HistoryIcon className="size-4 text-muted-foreground" />
          <h2 className="text-lg font-semibold tracking-tight">
            <T>Finished decisions</T> ({finishedDecisions.length})
          </h2>
        </div>
        <div className="flex flex-wrap gap-1">
          {archiveTabs.map(({ id, label }) => (
            <Button
              key={id}
              size="sm-pill"
              variant={archiveFilter === id ? "secondary" : "ghost-muted"}
              aria-pressed={archiveFilter === id}
              onClick={() => setArchiveFilter(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        {filteredFinished.length === 0 ? (
          <p className={muted}>
            <T>No finished decisions in this filter.</T>
          </p>
        ) : (
          <div className="grid items-start gap-3 @3xl:grid-cols-2">
            {filteredFinished.map((entry) => (
              <article key={JSON.stringify([entry.groupKey, entry.decision.id])} className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={muted}>
                    {entry.companyName} · {entry.decision.id} · v{entry.decision.version}
                  </span>
                  <Badge variant={stateBadgeVariant(entry.decision.state)}>
                    {entry.decision.state}
                  </Badge>
                </div>
                <h3 className="font-semibold">{entry.decision.title}</h3>
                {entry.decision.statusText && <p className={muted}>{entry.decision.statusText}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <details className={`${muted} flex-1`}>
                    <summary className="cursor-pointer">
                      <T>Decision record</T>
                    </summary>
                    <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap text-2xs">
                      {entry.decision.raw}
                    </pre>
                  </details>
                  {entry.thread && <OpenThread thread={entry.thread} />}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Outbound & Operations Audit Feed */}
      <OutboundFeed spaces={spaces} entries={outboundEntries} more={more} />
    </div>
  );
}
