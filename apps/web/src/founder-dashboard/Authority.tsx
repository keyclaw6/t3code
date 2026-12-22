import { T, useGT } from "gt-react";
import { BanIcon, ClockIcon, MessageSquareIcon, ShieldCheckIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import type { Workspace } from "./Dashboard";
import { parseAuthority } from "./records";
import type { CompanyPlanSummary } from "./scope";
import { card, FounderMarkdown, muted, OpenThread, ThreadReply } from "./shared";

function CompanyAuthority({ plan }: { plan: CompanyPlanSummary<Workspace> }) {
  const gt = useGT();
  const [steerOpen, setSteerOpen] = useState(false);
  const { companyName, authority, nonGoals, timedLanes, boardMembers, leadThread, primarySpace } =
    plan;
  const { sections } = parseAuthority(authority ?? "");
  const cwd = primarySpace?.project.workspaceRoot;
  const environmentId = primarySpace?.project.environmentId;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{companyName}</h2>
          {boardMembers.length > 0 && (
            <p className={muted}>
              <T>Board</T>: {boardMembers.join(" · ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {leadThread && (
            <Button size="sm" variant="outline" onClick={() => setSteerOpen((v) => !v)}>
              <MessageSquareIcon className="size-3.5" />
              <T>Steer authority</T>
            </Button>
          )}
          {leadThread && <OpenThread thread={leadThread} title={gt`Open lead`} />}
        </div>
      </div>

      {steerOpen && leadThread && (
        <article className={card}>
          <p className="text-xs font-medium text-foreground">
            <T>Ask the lead to propose an authority change or add a standing non-goal</T>
          </p>
          <ThreadReply thread={leadThread} context={`Authority & guardrails (${companyName})`} />
        </article>
      )}

      {/* Authority lanes from AUTHORITY.md */}
      {sections.length > 0 && environmentId ? (
        <div className="grid items-start gap-4 @3xl:grid-cols-2">
          {sections.map((section) => (
            <article key={section.title} className={card}>
              <div className="flex items-center gap-2">
                <ShieldCheckIcon className="size-4 shrink-0 text-muted-foreground" />
                <h3 className="font-semibold">{section.title}</h3>
              </div>
              <FounderMarkdown text={section.body} cwd={cwd} environmentId={environmentId} />
            </article>
          ))}
        </div>
      ) : (
        <article className={card}>
          <p className={muted}>
            <T>No written authority rules recorded yet for this company.</T>
          </p>
        </article>
      )}

      {/* Timed auto-approve lanes */}
      <article className={card}>
        <div className="flex items-center gap-2">
          <ClockIcon className="size-4 text-muted-foreground" />
          <h3 className="font-semibold">
            <T>Timed auto-approve lanes</T>
          </h3>
        </div>
        {timedLanes.length > 0 ? (
          <div className="space-y-2 text-xs">
            {timedLanes.map((lane) => (
              <div
                key={lane.lane}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 p-3"
              >
                <div>
                  <p className="font-medium">{lane.lane}</p>
                  <p className={muted}>{lane.covers}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline">
                    <T>Min</T> {lane.minHours}h
                  </Badge>
                  <Badge variant="secondary">{lane.maxReversibility}</Badge>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className={muted}>
            <T>
              No timed auto-approve lanes enabled. Everything outside standing delegations waits for
              your explicit OK.
            </T>
          </p>
        )}
      </article>

      {/* Standing Non-Goals (shown when populated) */}
      {nonGoals && nonGoals.length > 0 && (
        <article className={card}>
          <div className="flex items-center gap-2">
            <BanIcon className="size-4 text-muted-foreground" />
            <h3 className="font-semibold">
              <T>Standing non-goals</T>
            </h3>
          </div>
          <div className="grid gap-3 @3xl:grid-cols-2">
            {nonGoals.map((ng) => (
              <div
                key={ng.title}
                className="space-y-1.5 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{ng.title}</span>
                  {ng.reviewBy && (
                    <Badge variant="outline">
                      <T>Review by</T> {ng.reviewBy}
                    </Badge>
                  )}
                </div>
                {ng.said && <p className="italic text-foreground/90">“{ng.said}”</p>}
                {ng.decision && <p className={muted}>{ng.decision}</p>}
              </div>
            ))}
          </div>
        </article>
      )}
    </section>
  );
}

export function Authority({
  companyPlans,
}: {
  companyPlans: readonly CompanyPlanSummary<Workspace>[];
}) {
  return (
    <div className="space-y-10">
      {companyPlans.map((plan) => (
        <CompanyAuthority key={plan.groupKey} plan={plan} />
      ))}
    </div>
  );
}
