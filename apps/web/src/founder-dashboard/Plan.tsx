import { T, useGT } from "gt-react";
import { BanIcon, ClockIcon, CompassIcon, ExternalLinkIcon, ShieldCheckIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import type { Workspace } from "./Dashboard";
import { parseAuthority, parsePlan } from "./records";
import type { CompanyPlanSummary } from "./scope";
import { card, muted, OpenThread } from "./shared";
import { AUTHORITY, METRICS, MISSIONS, NON_GOALS, PLAN } from "./workspace";

function Source({ path, contents }: { path: string; contents: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {path}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{path}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <pre className="whitespace-pre-wrap text-xs leading-relaxed wrap-anywhere">
              {contents}
            </pre>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function Sections({ sections }: { sections: { title: string; body: string }[] }) {
  return sections.map((section) => (
    <details key={section.title} className="border-t py-2">
      <summary className="cursor-pointer font-medium">{section.title}</summary>
      <p className="mt-2 leading-relaxed whitespace-pre-wrap">
        {section.body.replaceAll("**", "").replaceAll("`", "")}
      </p>
    </details>
  ));
}

function Missing({ path }: { path: string }) {
  return (
    <p className={muted}>
      <T>Not wired yet</T> · <code>{path}</code>
    </p>
  );
}

export function Plan({ plan }: { plan: CompanyPlanSummary<Workspace> }) {
  const gt = useGT();
  const {
    label,
    authority,
    plan: planContents,
    metrics,
    nonGoals,
    missions,
    timedLanes,
    boardMembers,
    leadThread,
  } = plan;
  const { sections, planUrl } = parseAuthority(authority ?? "");
  const horizons = parsePlan(planContents ?? "");

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{label}</h2>
          {boardMembers.length > 0 && (
            <p className={muted}>
              <T>Board authority</T>: {boardMembers.join(" · ")}
            </p>
          )}
        </div>
        {leadThread && <OpenThread thread={leadThread} title={gt`Start new direction`} />}
      </div>

      {/* Metrics */}
      <article className={card}>
        <h3 className="font-semibold">
          <T>Metrics</T>
        </h3>
        {metrics === null && <Missing path={METRICS} />}
        {metrics?.length === 0 && (
          <p className={muted}>
            <T>No readings yet.</T>
          </p>
        )}
        <div className="grid gap-4 @sm:grid-cols-2 @3xl:grid-cols-4">
          {metrics?.map((metric) => (
            <div key={metric.label}>
              <div className={muted}>{metric.label}</div>
              <div className="text-2xl font-semibold tabular-nums">
                {metric.value.toLocaleString()} {metric.unit}
              </div>
              {metric.previous !== undefined && (
                <span className="text-xs tabular-nums">
                  <T>Previous</T> · {metric.previous.toLocaleString()}
                </span>
              )}
              <p className={muted}>
                {[metric.quality, metric.asOf, metric.source].filter(Boolean).join(" · ")}
              </p>
            </div>
          ))}
        </div>
      </article>

      {/* Active Missions & Standing Non-Goals */}
      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        <article className={card}>
          <div className="flex items-center gap-2">
            <CompassIcon className="size-4 text-muted-foreground" />
            <h3 className="font-semibold">
              <T>Active Missions</T>
            </h3>
          </div>
          {missions.length === 0 ? (
            <Missing path={MISSIONS + "/"} />
          ) : (
            <div className="space-y-3">
              {missions.map(({ mission, thread }) => (
                <div
                  key={mission.slug}
                  className="space-y-1.5 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm">{mission.title}</span>
                      <Badge variant="outline">{mission.status}</Badge>
                      {mission.owner && <span className={muted}>{mission.owner}</span>}
                    </div>
                    {thread && <OpenThread thread={thread} />}
                  </div>
                  {mission.outcome && (
                    <p>
                      <strong>
                        <T>Outcome</T>:
                      </strong>{" "}
                      {mission.outcome}
                    </p>
                  )}
                  {mission.now && (
                    <p className={muted}>
                      <strong>
                        <T>Now</T>:
                      </strong>{" "}
                      {mission.now}
                    </p>
                  )}
                  {mission.next && (
                    <p className={muted}>
                      <strong>
                        <T>Next</T>:
                      </strong>{" "}
                      {mission.next}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </article>

        <article className={card}>
          <div className="flex items-center gap-2">
            <BanIcon className="size-4 text-muted-foreground" />
            <h3 className="font-semibold">
              <T>Standing Non-Goals</T>
            </h3>
          </div>
          {nonGoals === null ? (
            <Missing path={NON_GOALS} />
          ) : nonGoals && nonGoals.length === 0 ? (
            <p className={muted}>
              <T>No standing non-goals recorded yet.</T>
            </p>
          ) : (
            <div className="space-y-2">
              {nonGoals?.map((entry) => (
                <details key={entry.title} className="border-t py-2 text-xs">
                  <summary className="cursor-pointer font-medium text-sm">{entry.title}</summary>
                  <div className="mt-1.5 space-y-1">
                    {entry.said && <p className="italic">“{entry.said}”</p>}
                    <p className={muted}>
                      {[
                        entry.decision && `Decision: ${entry.decision}`,
                        entry.reviewBy && `Review by: ${entry.reviewBy}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </details>
              ))}
            </div>
          )}
        </article>
      </div>

      {/* Living Horizons & Autonomy Map */}
      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        <article className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              <T>Living Horizons & Pivot Log</T>
            </h3>
            {planContents && <Source path={PLAN} contents={planContents} />}
          </div>
          {planUrl && (
            <a
              className="inline-flex items-center gap-1 underline"
              href={planUrl}
              target="_blank"
              rel="noreferrer"
            >
              <T>Business plan in ClickUp</T>
              <ExternalLinkIcon className="size-3" />
            </a>
          )}
          {planContents === null && !planUrl && <Missing path={PLAN} />}
          <Sections sections={horizons} />
        </article>

        <article className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ShieldCheckIcon className="size-4 text-muted-foreground" />
              <h3 className="font-semibold">
                <T>Autonomy Map & Timed Lanes</T>
              </h3>
            </div>
            {authority && <Source path={AUTHORITY} contents={authority} />}
          </div>
          {authority === null && <Missing path={AUTHORITY} />}
          {authority && (
            <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-medium">
                <ClockIcon className="size-3.5 text-muted-foreground" />
                <T>Timed auto-approve lanes</T> ({timedLanes.length})
              </div>
              {timedLanes.length === 0 ? (
                <p className={`${muted} mt-1`}>
                  <T>None authorized in AUTHORITY.md. All timed items require your explicit OK.</T>
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {timedLanes.map((lane) => (
                    <li key={lane.lane}>
                      <code>{lane.lane}</code> · <T>min</T> {lane.minHours}h ·{" "}
                      {lane.maxReversibility}: {lane.covers}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {authority && !sections.length && (
            <p className={muted}>
              <T>See the source for this format.</T>
            </p>
          )}
          <Sections sections={sections} />
        </article>
      </div>
    </section>
  );
}
