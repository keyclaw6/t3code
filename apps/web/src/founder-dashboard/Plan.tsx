import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  MessageSquareIcon,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import type { Workspace } from "./Dashboard";
import { parseThreeHorizonPlan } from "./decisions";
import { parseAuthority, parsePlan } from "./records";
import type { CompanyPlanSummary } from "./scope";
import { card, FounderMarkdown, muted, OpenThread, ThreadReply } from "./shared";

function MarkdownSections({
  sections,
  cwd,
  environmentId,
  documentPath,
  openFirst = false,
}: {
  sections: readonly { title: string; body: string }[];
  cwd: string | undefined;
  environmentId: EnvironmentId;
  documentPath?: string | undefined;
  openFirst?: boolean | undefined;
}) {
  return (
    <div className="divide-y divide-border/70">
      {sections.map((section, idx) => (
        <details key={section.title} open={openFirst && idx === 0} className="py-2.5 first:pt-0">
          <summary className="cursor-pointer font-medium text-foreground">{section.title}</summary>
          <div className="mt-2">
            <FounderMarkdown
              text={section.body}
              cwd={cwd}
              environmentId={environmentId}
              documentPath={documentPath}
            />
          </div>
        </details>
      ))}
    </div>
  );
}

function firstPlainSummary(markdown: string | null | undefined): string {
  if (!markdown) return "";
  const lines = markdown
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("```") && !l.startsWith("|"));
  return (lines[0] ?? "")
    .replace(/^[-*•]\s+/, "")
    .replace(/\*\*/g, "")
    .slice(0, 180);
}

export function Plan({
  plan,
  waitingCount = 0,
  compactDefault = false,
  onJumpToNow,
}: {
  plan: CompanyPlanSummary<Workspace>;
  waitingCount?: number | undefined;
  compactDefault?: boolean | undefined;
  onJumpToNow?: ((groupKey: string) => void) | undefined;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(!compactDefault);
  const [steerOpen, setSteerOpen] = useState(false);

  const {
    groupKey,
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
  const horizon = parseThreeHorizonPlan(planContents);
  const legacySections = !horizon.isThreeHorizon ? parsePlan(planContents ?? "") : [];
  const visionSections = !planContents && vision ? parsePlan(vision) : [];
  const visionIntro =
    !planContents && vision
      ? (vision.replace(/^# [^\n]+\n+/, "").split(/^## /m)[0] ?? "").trim()
      : "";
  const gtmSections = goToMarket ? parsePlan(goToMarket) : [];
  const cwd = primarySpace?.project.workspaceRoot;
  const environmentId = primarySpace?.project.environmentId;

  const summaryLine =
    firstPlainSummary(horizon.direction) ||
    firstPlainSummary(horizon.pulse) ||
    firstPlainSummary(legacySections[0]?.body) ||
    firstPlainSummary(visionIntro) ||
    (planUrl ? gt`Live business plan kept in ClickUp.` : "");

  // Compact expandable overview card in `All Companies` mode
  if (compactDefault && !expanded) {
    return (
      <article className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                {companyName}
              </h2>
              {horizon.updated && (
                <span className={muted}>
                  <T>Updated</T> {horizon.updated}
                </span>
              )}
              {waitingCount > 0 && onJumpToNow && (
                <button
                  type="button"
                  onClick={() => onJumpToNow(groupKey)}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-2xs font-medium text-foreground hover:bg-muted"
                >
                  {waitingCount} <T>waiting</T>
                  <ArrowRightIcon className="size-3" />
                </button>
              )}
            </div>
            {summaryLine && (
              <p className="line-clamp-2 text-xs text-muted-foreground">{summaryLine}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {planUrl && (
              <a
                className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted/50"
                href={planUrl}
                target="_blank"
                rel="noreferrer noopener"
              >
                ClickUp
                <ExternalLinkIcon className="size-3" />
              </a>
            )}
            <Button size="sm" variant="outline" onClick={() => setExpanded(true)}>
              <ChevronDownIcon className="size-3.5" />
              <T>Open plan</T>
            </Button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-xl font-semibold tracking-tight">{companyName}</h2>
            {horizon.updated && (
              <span className={muted}>
                <T>Updated</T> {horizon.updated}
              </span>
            )}
          </div>
          {boardMembers.length > 0 && (
            <p className={muted}>
              <T>Board</T>: {boardMembers.join(" · ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {compactDefault && (
            <Button size="sm" variant="ghost-muted" onClick={() => setExpanded(false)}>
              <T>Collapse</T>
            </Button>
          )}
          {planUrl && (
            <a
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted/50"
              href={planUrl}
              target="_blank"
              rel="noreferrer noopener"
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

      {/* 1. Pulse & real metrics */}
      {((metrics && metrics.length > 0) || (horizon.pulse && environmentId)) && (
        <article className={card}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <T>Pulse</T>
          </h3>
          {metrics && metrics.length > 0 && (
            <div className="grid gap-4 @sm:grid-cols-2 @3xl:grid-cols-4">
              {metrics.map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-lg border border-border/60 bg-muted/20 p-3"
                >
                  <div className={muted}>{metric.label}</div>
                  <div className="mt-0.5 text-2xl font-semibold tabular-nums">
                    {metric.value.toLocaleString()} {metric.unit}
                  </div>
                  {metric.previous !== undefined && (
                    <span className="text-xs tabular-nums text-muted-foreground">
                      <T>Previous</T> · {metric.previous.toLocaleString()}
                    </span>
                  )}
                  <p className={muted}>
                    {[metric.quality, metric.asOf, metric.source].filter(Boolean).join(" · ")}
                  </p>
                </div>
              ))}
            </div>
          )}
          {horizon.pulse && environmentId && (
            <FounderMarkdown
              text={horizon.pulse}
              cwd={cwd}
              environmentId={environmentId}
              documentPath="lead/PLAN.md"
            />
          )}
        </article>
      )}

      {/* 2. Bottlenecks callout with direct Review in Now CTA */}
      {(horizon.bottlenecks || waitingCount > 0) && (
        <article className="min-w-0 space-y-2.5 rounded-xl border border-warning/35 bg-warning-surface p-4 wrap-anywhere">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-warning-foreground">
              <AlertCircleIcon className="size-3.5" />
              <T>Bottlenecks</T>
            </div>
            {waitingCount > 0 && onJumpToNow && (
              <Button size="sm" variant="outline" onClick={() => onJumpToNow(groupKey)}>
                <T>Review in Now</T> ({waitingCount})
                <ArrowRightIcon className="size-3.5" />
              </Button>
            )}
          </div>
          {horizon.bottlenecks && environmentId ? (
            <FounderMarkdown
              text={horizon.bottlenecks}
              cwd={cwd}
              environmentId={environmentId}
              documentPath="lead/PLAN.md"
            />
          ) : (
            <p className={muted}>
              {waitingCount} <T>item(s) waiting for your decision in Now.</T>
            </p>
          )}
        </article>
      )}

      {/* 3. Three-Horizon Executive Plan (Full-width Direction over paired 2-Month + 2-Week) */}
      {environmentId && horizon.isThreeHorizon && (
        <div className="space-y-4">
          <article className="min-w-0 space-y-2.5 rounded-xl border border-border bg-card p-5 wrap-anywhere">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <T>Overall Direction</T>
              </h3>
            </div>
            {horizon.direction ? (
              <FounderMarkdown
                text={horizon.direction}
                cwd={cwd}
                environmentId={environmentId}
                documentPath="lead/PLAN.md"
              />
            ) : (
              <p className={muted}>
                <T>Not set</T>
              </p>
            )}
          </article>

          <div className="grid items-start gap-4 @3xl:grid-cols-[9fr_11fr]">
            <article className="min-w-0 space-y-2.5 rounded-xl border border-border bg-card p-5 wrap-anywhere">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <T>2-Month Plan</T>
                </h3>
                <span className="text-2xs text-muted-foreground">
                  <T>Next 8 weeks</T>
                </span>
              </div>
              {horizon.twoMonth ? (
                <FounderMarkdown
                  text={horizon.twoMonth}
                  cwd={cwd}
                  environmentId={environmentId}
                  documentPath="lead/PLAN.md"
                />
              ) : (
                <p className={muted}>
                  <T>Not set</T>
                </p>
              )}
            </article>

            <article className="min-w-0 space-y-2.5 rounded-xl border border-foreground/20 bg-card p-5 wrap-anywhere">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  <T>2-Week Plan</T>
                </h3>
                <Badge variant="secondary">
                  <T>Active</T>
                </Badge>
              </div>
              {horizon.twoWeek ? (
                <FounderMarkdown
                  text={horizon.twoWeek}
                  cwd={cwd}
                  environmentId={environmentId}
                  documentPath="lead/PLAN.md"
                />
              ) : (
                <p className={muted}>
                  <T>Not set</T>
                </p>
              )}
            </article>
          </div>

          {horizon.extras.length > 0 && (
            <details className="rounded-xl border border-border/70 bg-card/60 px-4 py-3">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                <T>Additional plan notes</T> ({horizon.extras.length})
              </summary>
              <div className="mt-3">
                <MarkdownSections
                  sections={horizon.extras}
                  cwd={cwd}
                  environmentId={environmentId}
                  documentPath="lead/PLAN.md"
                />
              </div>
            </details>
          )}
        </div>
      )}

      {/* Legacy Plan or Owner-locked Vision fallback (e.g. Belief-changer VISION.md) */}
      {environmentId &&
        !horizon.isThreeHorizon &&
        (legacySections.length > 0 || visionIntro || visionSections.length > 0) && (
          <article className={card}>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {legacySections.length > 0 ? (
                <T>Business plan & priorities</T>
              ) : (
                <T>Vision & objective</T>
              )}
            </h3>
            {legacySections.length > 0 ? (
              <MarkdownSections
                sections={legacySections}
                cwd={cwd}
                environmentId={environmentId}
                documentPath="lead/PLAN.md"
                openFirst
              />
            ) : (
              <div className="space-y-3">
                {visionIntro && (
                  <FounderMarkdown
                    text={visionIntro}
                    cwd={cwd}
                    environmentId={environmentId}
                    documentPath="VISION.md"
                  />
                )}
                {visionSections.length > 0 && (
                  <MarkdownSections
                    sections={visionSections}
                    cwd={cwd}
                    environmentId={environmentId}
                    documentPath="VISION.md"
                  />
                )}
              </div>
            )}
          </article>
        )}

      {/* Active Missions */}
      {missions.length > 0 && environmentId && (
        <article className={card}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <T>Active missions</T>
          </h3>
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
                  <FounderMarkdown
                    text={mission.outcome}
                    cwd={cwd}
                    environmentId={environmentId}
                    documentPath={mission.path}
                  />
                )}
                {mission.now && (
                  <div className="space-y-0.5">
                    <p className="font-medium text-muted-foreground">
                      <T>Now</T>
                    </p>
                    <FounderMarkdown
                      text={mission.now}
                      cwd={cwd}
                      environmentId={environmentId}
                      documentPath={mission.path}
                    />
                  </div>
                )}
                {mission.next && (
                  <div className="space-y-0.5">
                    <p className="font-medium text-muted-foreground">
                      <T>Next</T>
                    </p>
                    <FounderMarkdown
                      text={mission.next}
                      cwd={cwd}
                      environmentId={environmentId}
                      documentPath={mission.path}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </article>
      )}

      {/* Go-to-Market direction (collapsed) */}
      {environmentId && gtmSections.length > 0 && (
        <details className="rounded-xl border border-border/70 bg-card/60 px-4 py-3">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            <T>Go-to-market positioning & channels</T>
          </summary>
          <div className="mt-3">
            <MarkdownSections
              sections={gtmSections}
              cwd={cwd}
              environmentId={environmentId}
              documentPath="lead/go-to-market.md"
            />
          </div>
        </details>
      )}

      {/* Calm fallback when plan lives externally (e.g. ZynexGroup ClickUp) */}
      {!horizon.isThreeHorizon &&
        !legacySections.length &&
        !visionIntro &&
        !missions.length &&
        !metrics?.length &&
        planUrl && (
          <article className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5">
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="font-semibold text-foreground">
                <T>Live business plan in ClickUp</T>
              </h3>
              <p className={muted}>
                <T>
                  This company keeps its priorities, roadmap, and board decisions in ClickUp instead
                  of mirroring them in Git.
                </T>
              </p>
            </div>
            <a
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-secondary px-3 py-2 text-xs font-medium text-secondary-foreground hover:bg-secondary/80"
              href={planUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              <T>Open ClickUp business plan</T>
              <ExternalLinkIcon className="size-3.5" />
            </a>
          </article>
        )}
    </section>
  );
}
