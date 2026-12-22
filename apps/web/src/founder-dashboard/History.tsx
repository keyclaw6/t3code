import { T, useGT } from "gt-react";
import { BookOpenIcon, CheckCircle2Icon, HistoryIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import type { Workspace } from "./Dashboard";
import { isOpenDecision, type DecisionState } from "./decisions";
import { OutboundFeed } from "./Outbound";
import type { Outbound } from "./records";
import type { CompanyPlanSummary, MergedDecisionEntry } from "./scope";
import { card, FounderMarkdown, muted, OpenThread, type Thread } from "./shared";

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
  companyPlans,
  decisions,
  outboundEntries,
  more,
}: {
  spaces: Workspace[];
  companyPlans: readonly CompanyPlanSummary<Workspace>[];
  decisions: readonly MergedDecisionEntry<Workspace>[];
  outboundEntries: readonly OutboundEntry[];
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

  const filteredFinished = finishedDecisions.filter(
    (entry) => archiveFilter === "all" || stateBucket(entry.decision.state) === archiveFilter,
  );

  const archiveTabs: readonly {
    readonly id: "all" | "decided" | "rejected" | "expired" | "other";
    readonly label: string;
  }[] = [
    { id: "all", label: gt`All` },
    { id: "decided", label: gt`Decided` },
    { id: "rejected", label: gt`Declined` },
    { id: "expired", label: gt`Expired` },
    { id: "other", label: gt`Parked` },
  ];

  // Recently completed T3 runs across selected companies
  const recentRuns: {
    readonly companyName: string;
    readonly thread: Thread;
    readonly at: number;
  }[] = [];
  const seenThreads = new Set<string>();
  for (const space of spaces) {
    for (const thread of space.threads) {
      const key = JSON.stringify([thread.environmentId, thread.id]);
      if (seenThreads.has(key)) continue;
      if (thread.latestRun?.status !== "completed" || !thread.latestRun.completedAt) continue;
      const at = Date.parse(thread.latestRun.completedAt);
      if (!Number.isFinite(at)) continue;
      seenThreads.add(key);
      recentRuns.push({ companyName: space.groupName, thread, at });
    }
  }
  recentRuns.sort((a, b) => b.at - a.at);
  const topRecentRuns = recentRuns.slice(0, 12);

  const companiesWithDecisionLogs = companyPlans.filter((plan) => plan.decisionLog.length > 0);

  return (
    <div className="space-y-8">
      {/* Compact Decision Summary */}
      {decisions.length > 0 && (
        <section className={card}>
          <div className="grid gap-3 @sm:grid-cols-2 @3xl:grid-cols-4">
            <div>
              <div className={muted}>
                <T>Open decisions</T>
              </div>
              <div className="text-xl font-semibold tabular-nums">{openDecisions.length}</div>
            </div>
            <div>
              <div className={muted}>
                <T>Decided</T>
              </div>
              <div className="text-xl font-semibold tabular-nums">{decidedCount}</div>
            </div>
            <div>
              <div className={muted}>
                <T>Declined</T>
              </div>
              <div className="text-xl font-semibold tabular-nums">{rejectedCount}</div>
            </div>
            <div>
              <div className={muted}>
                <T>Expired</T>
              </div>
              <div className="text-xl font-semibold tabular-nums">{expiredCount}</div>
            </div>
          </div>
        </section>
      )}

      {/* Finished Decisions Archive */}
      {finishedDecisions.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <HistoryIcon className="size-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold tracking-tight">
              <T>Past decisions</T> ({finishedDecisions.length})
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
              <T>No decisions in this filter.</T>
            </p>
          ) : (
            <div className="grid items-start gap-3 @3xl:grid-cols-2">
              {filteredFinished.map((entry) => (
                <article key={JSON.stringify([entry.groupKey, entry.decision.id])} className={card}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">{entry.companyName}</span>
                    <Badge variant={stateBadgeVariant(entry.decision.state)}>
                      {entry.decision.state}
                    </Badge>
                  </div>
                  <h3 className="font-semibold">{entry.decision.title}</h3>
                  {entry.decision.statusText && (
                    <FounderMarkdown
                      text={entry.decision.statusText}
                      cwd={entry.space.project.workspaceRoot}
                      environmentId={entry.space.project.environmentId}
                      className="text-xs text-muted-foreground"
                    />
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <details className="flex-1 text-xs text-muted-foreground">
                      <summary className="cursor-pointer font-medium">
                        <T>Full record</T>
                      </summary>
                      <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-border/60 bg-muted/20 p-3">
                        <FounderMarkdown
                          text={entry.decision.raw}
                          cwd={entry.space.project.workspaceRoot}
                          environmentId={entry.space.project.environmentId}
                        />
                      </div>
                    </details>
                    {entry.thread && <OpenThread thread={entry.thread} />}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Company Decision Logs (DECISIONS.md / docs/DECISIONS.md) */}
      {companiesWithDecisionLogs.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <BookOpenIcon className="size-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold tracking-tight">
              <T>Company decision log</T>
            </h2>
          </div>
          {companiesWithDecisionLogs.map((plan) => {
            const cwd = plan.primarySpace?.project.workspaceRoot;
            const environmentId = plan.primarySpace?.project.environmentId;
            return (
              <div key={plan.groupKey} className="space-y-3">
                <h3 className="text-base font-semibold">{plan.companyName}</h3>
                <div className="grid items-start gap-3 @3xl:grid-cols-2">
                  {plan.decisionLog.map((entry) => (
                    <article key={entry.id} className={card}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-semibold">{entry.title}</h4>
                        {entry.date && <span className={muted}>{entry.date}</span>}
                      </div>
                      {entry.body && environmentId && (
                        <FounderMarkdown
                          text={entry.body}
                          cwd={cwd}
                          environmentId={environmentId}
                        />
                      )}
                    </article>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Outbound & Operations Activity */}
      <OutboundFeed spaces={spaces} entries={outboundEntries} more={more} />

      {/* Recently Completed Runs */}
      {topRecentRuns.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle2Icon className="size-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold tracking-tight">
              <T>Recently completed work</T>
            </h2>
          </div>
          <div className="grid gap-3 @3xl:grid-cols-2">
            {topRecentRuns.map(({ companyName, thread, at }) => (
              <article key={JSON.stringify([thread.environmentId, thread.id])} className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className={muted}>
                      {companyName} · {new Date(at).toLocaleString()}
                    </p>
                    <p className="font-medium truncate">{thread.title}</p>
                  </div>
                  <OpenThread thread={thread} />
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
