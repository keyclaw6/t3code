import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CompassIcon, ExternalLinkIcon, MegaphoneIcon, MessageSquareIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import type { Workspace } from "./Dashboard";
import { parseAuthority, parsePlan } from "./records";
import type { CompanyPlanSummary } from "./scope";
import { card, FounderMarkdown, muted, OpenThread, ThreadReply } from "./shared";

function MarkdownSections({
  sections,
  cwd,
  environmentId,
  openFirst = false,
}: {
  sections: readonly { title: string; body: string }[];
  cwd: string | undefined;
  environmentId: EnvironmentId;
  openFirst?: boolean | undefined;
}) {
  return (
    <div className="divide-y divide-border/70">
      {sections.map((section, idx) => (
        <details key={section.title} open={openFirst && idx === 0} className="py-2.5 first:pt-0">
          <summary className="cursor-pointer font-medium text-foreground">{section.title}</summary>
          <div className="mt-2">
            <FounderMarkdown text={section.body} cwd={cwd} environmentId={environmentId} />
          </div>
        </details>
      ))}
    </div>
  );
}

export function Plan({ plan }: { plan: CompanyPlanSummary<Workspace> }) {
  const gt = useGT();
  const [steerOpen, setSteerOpen] = useState(false);
  const {
    companyName,
    authority,
    plan: planContents,
    vision,
    goToMarket,
    metrics,
    missions,
    boardMembers,
    leadThread,
    primarySpace,
  } = plan;

  const { planUrl } = parseAuthority(authority ?? "");
  const planSections = parsePlan(planContents ?? "");
  const visionSections = !planContents && vision ? parsePlan(vision) : [];
  const visionIntro =
    !planContents && vision
      ? (vision.replace(/^# [^\n]+\n+/, "").split(/^## /m)[0] ?? "").trim()
      : "";
  const gtmSections = goToMarket ? parsePlan(goToMarket) : [];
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
          {planUrl && (
            <a
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted/50"
              href={planUrl}
              target="_blank"
              rel="noreferrer"
            >
              <T>Business plan in ClickUp</T>
              <ExternalLinkIcon className="size-3.5" />
            </a>
          )}
          {leadThread && (
            <Button size="sm" variant="outline" onClick={() => setSteerOpen((v) => !v)}>
              <MessageSquareIcon className="size-3.5" />
              <T>Steer direction</T>
            </Button>
          )}
          {leadThread && <OpenThread thread={leadThread} title={gt`Open lead`} />}
        </div>
      </div>

      {steerOpen && leadThread && (
        <article className={card}>
          <p className="text-xs font-medium text-foreground">
            <T>Send a strategic direction note to the lead thread</T>
          </p>
          <ThreadReply thread={leadThread} context={`Direction update (${companyName})`} />
        </article>
      )}

      {/* Metrics (shown only when real readings exist) */}
      {metrics && metrics.length > 0 && (
        <article className={card}>
          <h3 className="font-semibold">
            <T>Key metrics</T>
          </h3>
          <div className="grid gap-4 @sm:grid-cols-2 @3xl:grid-cols-4">
            {metrics.map((metric) => (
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
      )}

      {/* Active Missions (shown when present) */}
      {missions.length > 0 && environmentId && (
        <article className={card}>
          <div className="flex items-center gap-2">
            <CompassIcon className="size-4 text-muted-foreground" />
            <h3 className="font-semibold">
              <T>Active missions</T>
            </h3>
          </div>
          <div className="grid gap-3 @3xl:grid-cols-2">
            {missions.map(({ mission, thread }) => (
              <div
                key={mission.slug}
                className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold">{mission.title}</span>
                    <Badge variant="outline">{mission.status}</Badge>
                    {mission.owner && <span className={muted}>{mission.owner}</span>}
                  </div>
                  {thread && <OpenThread thread={thread} />}
                </div>
                {mission.outcome && (
                  <FounderMarkdown text={mission.outcome} cwd={cwd} environmentId={environmentId} />
                )}
                {mission.now && (
                  <div className="space-y-0.5">
                    <p className="font-medium text-muted-foreground">
                      <T>Now</T>
                    </p>
                    <FounderMarkdown text={mission.now} cwd={cwd} environmentId={environmentId} />
                  </div>
                )}
                {mission.next && (
                  <div className="space-y-0.5">
                    <p className="font-medium text-muted-foreground">
                      <T>Next</T>
                    </p>
                    <FounderMarkdown text={mission.next} cwd={cwd} environmentId={environmentId} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </article>
      )}

      {/* Company Plan or Vision */}
      {environmentId && (planSections.length > 0 || visionIntro || visionSections.length > 0) && (
        <article className={card}>
          <div className="flex items-center gap-2">
            <CompassIcon className="size-4 text-muted-foreground" />
            <h3 className="font-semibold">
              {planSections.length > 0 ? (
                <T>Business plan & priorities</T>
              ) : (
                <T>Vision & objective</T>
              )}
            </h3>
          </div>
          {planSections.length > 0 ? (
            <MarkdownSections
              sections={planSections}
              cwd={cwd}
              environmentId={environmentId}
              openFirst
            />
          ) : (
            <div className="space-y-3">
              {visionIntro && (
                <FounderMarkdown text={visionIntro} cwd={cwd} environmentId={environmentId} />
              )}
              {visionSections.length > 0 && (
                <MarkdownSections
                  sections={visionSections}
                  cwd={cwd}
                  environmentId={environmentId}
                />
              )}
            </div>
          )}
        </article>
      )}

      {/* Go-to-Market direction (when present) */}
      {environmentId && gtmSections.length > 0 && (
        <article className={card}>
          <details>
            <summary className="flex cursor-pointer items-center gap-2 font-semibold">
              <MegaphoneIcon className="size-4 text-muted-foreground" />
              <T>Go-to-market positioning & channels</T>
            </summary>
            <div className="mt-3">
              <MarkdownSections sections={gtmSections} cwd={cwd} environmentId={environmentId} />
            </div>
          </details>
        </article>
      )}

      {/* Calm fallback when plan lives externally (e.g. ClickUp only) */}
      {!planSections.length && !visionIntro && !missions.length && !metrics?.length && planUrl && (
        <article className={card}>
          <p className={muted}>
            <T>
              This company keeps its live business plan in ClickUp. Use the button above to open it
              directly, or check Teams and Authority for live department state and guardrails.
            </T>
          </p>
        </article>
      )}
    </section>
  );
}
