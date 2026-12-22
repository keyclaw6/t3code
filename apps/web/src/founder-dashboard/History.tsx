import { T, useGT } from "gt-react";
import { AwardIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "~/components/ui/sheet";
import type { Workspace } from "./Dashboard";
import { DecisionArtifactPreview } from "./DecisionArtifact";
import {
  computeLaneStreaks,
  detectLegacyArtifact,
  isOpenDecision,
  parseBoardMembers,
  plainDisplayText,
  stripTechnicalIds,
  summarizeLegacyDecider,
  type DecisionReview,
  type LaneStreak,
} from "./decisions";
import { OutboundFeed } from "./Outbound";
import type { Outbound } from "./records";
import type { CompanyPlanSummary, MergedDecisionEntry } from "./scope";
import { card, FounderMarkdown, muted, OpenThread, ThreadReply, type Thread } from "./shared";

type OutboundEntry = { row: Outbound; space: Workspace; thread: Thread | undefined };
type CatalogFilter = "answered" | "all" | "unchanged" | "edited" | "rejected" | "agent";

interface CatalogItem {
  readonly key: string;
  readonly entry: MergedDecisionEntry<Workspace>;
  readonly latestReview: DecisionReview | null;
  readonly outcomeCategory:
    | "unchanged"
    | "edited"
    | "rejected"
    | "earlier_step"
    | "accepted_legacy"
    | "parked"
    | "agent";
  readonly isOpenWithEarlierReview: boolean;
  readonly deciderLabel: string | null;
  readonly dateLabel: string | null;
  readonly sortMs: number;
  readonly previewTrusted: boolean;
}

function classifyCatalogItem(
  entry: MergedDecisionEntry<Workspace>,
  boardMembers: readonly string[],
): CatalogItem | null {
  const { decision, space } = entry;
  const open = isOpenDecision(decision.state);
  const reviews = decision.reviews;

  // Include finished decisions, AND open decisions that have a completed earlier version/step review.
  if (open && reviews.length === 0) return null;

  const allowedBoard = new Set(boardMembers.map((m) => m.toLowerCase()));
  const boardReviews = reviews.filter(
    (r) => allowedBoard.size === 0 || allowedBoard.has(r.by.toLowerCase()),
  );
  const latestReview =
    [...boardReviews].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ??
    [...reviews].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ??
    null;

  const legacyDecider = summarizeLegacyDecider(decision.decidedBy, boardMembers);
  const isOpenWithEarlierReview = open && Boolean(latestReview);

  let outcomeCategory: CatalogItem["outcomeCategory"];
  if (isOpenWithEarlierReview && latestReview) {
    // NEVER show a still-open decision as "Approved unchanged" — distinguish earlier version/step explicitly!
    outcomeCategory =
      latestReview.outcome === "rejected"
        ? "rejected"
        : latestReview.outcome === "edited"
          ? "edited"
          : "earlier_step";
  } else if (latestReview) {
    outcomeCategory = latestReview.outcome;
  } else if (decision.state === "rejected" || decision.state === "wont_do") {
    outcomeCategory = "rejected";
  } else if (decision.state === "parked") {
    outcomeCategory = legacyDecider.isAgent ? "agent" : "parked";
  } else if (
    decision.state === "approved" ||
    decision.state === "decided" ||
    decision.state === "done" ||
    decision.state === "closed"
  ) {
    if (legacyDecider.isAgent) {
      outcomeCategory = "agent";
    } else if (legacyDecider.isBoard) {
      outcomeCategory = "accepted_legacy";
    } else {
      outcomeCategory = "agent";
    }
  } else {
    outcomeCategory = "agent";
  }

  // Truthfulness check for historical previews:
  // If we have `latestReview.seen`, verify current resolved copy bytes still match the recorded blob SHA.
  // If the file is still open or moved on (e.g., v2 draft changed the copy section), refuse to show newer bytes.
  let previewTrusted = !open;
  const latestSeen = latestReview?.seen ?? [];
  if (previewTrusted && latestSeen.length > 0) {
    for (const receipt of latestSeen) {
      const atIdx = receipt.lastIndexOf("@");
      if (atIdx <= 0) continue;
      const label = receipt.slice(0, atIdx);
      const recordedBlob = receipt.slice(atIdx + 1);
      if (label.includes("#")) {
        const found = space.files?.copySections[label];
        if (!found || !found.blob || found.blob !== recordedBlob) {
          previewTrusted = false;
          break;
        }
      }
    }
  } else if (open || decision.draft !== null) {
    previewTrusted = false;
  }

  const dateRaw = latestReview?.at ?? decision.decidedAt ?? decision.readyAt;
  const sortMs = dateRaw && Number.isFinite(Date.parse(dateRaw)) ? Date.parse(dateRaw) : 0;
  const dateLabel =
    dateRaw && Number.isFinite(Date.parse(dateRaw))
      ? new Date(dateRaw).toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : null;
  const deciderLabel = latestReview?.by ?? legacyDecider.label;

  return {
    key: JSON.stringify([entry.groupKey, decision.id]),
    entry,
    latestReview,
    outcomeCategory,
    isOpenWithEarlierReview,
    deciderLabel,
    dateLabel,
    sortMs,
    previewTrusted,
  };
}

function formatSlugTitle(slug: string): string {
  const words = slug
    .replace(/^\d{4}-\d{2}-\d{2}-/, "")
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w, idx) => {
      const lower = w.toLowerCase();
      if (lower === "linkedin") return "LinkedIn";
      // oxlint-disable-next-line t3code/no-untranslated-copy -- platform brand name
      if (lower === "facebook") return "Facebook";
      if (lower === "economic") return "e-conomic";
      return idx === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    });
  return words.join(" ");
}

function outcomeBadge(
  item: CatalogItem,
  gt: ReturnType<typeof useGT>,
): {
  readonly label: string;
  readonly variant: "success" | "secondary" | "warning" | "error" | "outline";
} {
  const { outcomeCategory, latestReview, isOpenWithEarlierReview } = item;
  if (outcomeCategory === "unchanged") return { label: gt`Approved unchanged`, variant: "success" };
  if (outcomeCategory === "edited") {
    return {
      label: isOpenWithEarlierReview
        ? gt`Earlier version edited · v${{ v: latestReview?.version ?? 1 }}`
        : gt`Approved with edits`,
      variant: "warning",
    };
  }
  if (outcomeCategory === "earlier_step") {
    return {
      label: gt`Direction given · v${{ v: latestReview?.version ?? 1 }}`,
      variant: "outline",
    };
  }
  if (outcomeCategory === "rejected") return { label: gt`Rejected`, variant: "error" };
  if (outcomeCategory === "accepted_legacy") return { label: gt`Decided`, variant: "secondary" };
  if (outcomeCategory === "parked") return { label: gt`Parked`, variant: "outline" };
  return { label: gt`Agent-closed`, variant: "outline" };
}

function matchesFilter(item: CatalogItem, filter: CatalogFilter): boolean {
  if (filter === "all") return true;
  if (filter === "answered") {
    return (
      item.outcomeCategory === "unchanged" ||
      item.outcomeCategory === "edited" ||
      item.outcomeCategory === "rejected" ||
      item.outcomeCategory === "earlier_step" ||
      item.outcomeCategory === "accepted_legacy"
    );
  }
  if (filter === "unchanged") return item.outcomeCategory === "unchanged";
  if (filter === "edited") return item.outcomeCategory === "edited";
  if (filter === "rejected") return item.outcomeCategory === "rejected";
  return item.outcomeCategory === "agent";
}

function CatalogDetailSheet({ item, onClose }: { item: CatalogItem; onClose: () => void }) {
  const { entry, latestReview } = item;
  const { decision, space } = entry;
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetPopup>
        <SheetHeader>
          <SheetTitle>{decision.title}</SheetTitle>
        </SheetHeader>
        <div className="space-y-5 overflow-y-auto p-5 text-sm wrap-anywhere">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">
              {entry.companyName} · {decision.state}
            </span>
            {entry.thread && <OpenThread thread={entry.thread} />}
          </div>

          {latestReview && (
            <div className="space-y-1 rounded-lg border border-border bg-muted/25 p-3 text-xs">
              <p className="font-medium text-foreground">
                {latestReview.by} · {latestReview.outcome} (v{latestReview.version})
              </p>
              {latestReview.words && (
                <p className="italic text-foreground/90">
                  “{latestReview.words.replace(/^[“”"']+|[“”"']+$/g, "").trim()}”
                </p>
              )}
              <p className={muted}>{new Date(latestReview.at).toLocaleString()}</p>
            </div>
          )}

          {decision.reviews.length > 1 && (
            <div className="space-y-1.5 text-xs">
              <h4 className="font-semibold text-muted-foreground">
                <T>All recorded reviews</T>
              </h4>
              <ul className="space-y-1">
                {decision.reviews.map((rev) => (
                  <li
                    key={`${rev.version}:${rev.at}:${rev.by}`}
                    className="rounded border border-border/60 p-2"
                  >
                    <span className="font-medium">
                      v{rev.version} · {rev.by} · {rev.outcome}
                    </span>
                    {rev.words && (
                      <p className="mt-0.5 italic">
                        “{rev.words.replace(/^[“”"']+|[“”"']+$/g, "").trim()}”
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {decision.why && (
            <div className="space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <T>Why & tradeoffs</T>
              </h4>
              <FounderMarkdown
                text={decision.why}
                project={space.project}
                documentPath={decision.path}
              />
            </div>
          )}

          <details className="text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">
              <T>Full record</T>
            </summary>
            <div className="mt-2 rounded-lg border border-border/60 bg-muted/20 p-3">
              <FounderMarkdown
                text={decision.raw}
                project={space.project}
                documentPath={decision.path}
              />
            </div>
          </details>
        </div>
      </SheetPopup>
    </Sheet>
  );
}

export function History({
  spaces,
  companyPlans,
  decisions,
  outboundEntries,
  singleCompany,
  more,
}: {
  spaces: Workspace[];
  companyPlans: readonly CompanyPlanSummary<Workspace>[];
  decisions: readonly MergedDecisionEntry<Workspace>[];
  outboundEntries: readonly OutboundEntry[];
  singleCompany?: boolean | undefined;
  more: () => void;
}) {
  const gt = useGT();
  const [subView, setSubView] = useState<"decisions" | "outbound">("decisions");
  const [filter, setFilter] = useState<CatalogFilter>("answered");
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [proposalStreak, setProposalStreak] = useState<LaneStreak | null>(null);
  const [logSearch, setLogSearch] = useState("");

  const planByGroup = new Map(companyPlans.map((p) => [p.groupKey, p] as const));

  // Unchanged-approval streaks per (company, lane, board reviewer)
  const streaks = computeLaneStreaks(
    decisions.map((entry) => ({
      groupKey: entry.groupKey,
      companyName: entry.companyName,
      decision: entry.decision,
      boardMembers: parseBoardMembers(entry.authority),
      capped: (entry.space.files?.decisionsShown ?? 0) < (entry.space.files?.decisionsTotal ?? 0),
    })),
  ).filter((s) => s.consecutiveUnchanged > 0);

  const catalogItems = decisions
    .map((entry) => classifyCatalogItem(entry, parseBoardMembers(entry.authority)))
    .filter((item): item is CatalogItem => item !== null)
    .toSorted(
      (a, b) => b.sortMs - a.sortMs || b.entry.decision.id.localeCompare(a.entry.decision.id),
    );

  const filteredItems = catalogItems.filter((item) => matchesFilter(item, filter));

  const filterChips: readonly { readonly id: CatalogFilter; readonly label: string }[] = [
    { id: "answered", label: gt`Answered` },
    { id: "all", label: gt`All` },
    { id: "unchanged", label: gt`Unchanged` },
    { id: "edited", label: gt`Edited` },
    { id: "rejected", label: gt`Rejected` },
    { id: "agent", label: gt`Agent-decided` },
  ];

  // Searchable DECISIONS.md entries across companies
  const query = logSearch.trim().toLowerCase();
  const companiesWithLogs = companyPlans
    .map((plan) => ({
      plan,
      entries: plan.decisionLog.filter(
        (e) =>
          !query ||
          e.title.toLowerCase().includes(query) ||
          e.body.toLowerCase().includes(query) ||
          (e.date ?? "").toLowerCase().includes(query),
      ),
    }))
    .filter((c) => c.plan.decisionLog.length > 0);

  const proposalLeadThread = proposalStreak
    ? planByGroup.get(proposalStreak.groupKey)?.leadThread
    : undefined;

  return (
    <div className="space-y-6">
      {/* Sub-view switcher: Your decisions (default) | Left the company */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-muted/25 p-1">
          <Button
            size="sm"
            variant={subView === "decisions" ? "secondary" : "ghost-muted"}
            aria-pressed={subView === "decisions"}
            onClick={() => setSubView("decisions")}
          >
            <T>Your decisions</T>
          </Button>
          <Button
            size="sm"
            variant={subView === "outbound" ? "secondary" : "ghost-muted"}
            aria-pressed={subView === "outbound"}
            onClick={() => setSubView("outbound")}
          >
            <T>Published & sent</T>
          </Button>
        </div>
      </div>

      {subView === "decisions" ? (
        <div className="space-y-6">
          {/* Unchanged-approval Streak Strip (graduation readiness — drafts proposal only, never mutates AUTHORITY.md) */}
          {streaks.length > 0 && (
            <section className="space-y-3 rounded-xl border border-border bg-card p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <AwardIcon className="size-3.5 text-success" />
                <T>Unchanged approval streaks</T>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {streaks.map((s) => (
                  <div
                    key={`${s.groupKey}:${s.lane}:${s.reviewer}`}
                    className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border/80 bg-muted/20 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-foreground">{s.lane}</span>
                      {!singleCompany && (
                        <span className="text-muted-foreground"> · {s.companyName}</span>
                      )}
                      <p className={muted}>
                        {s.atLeast ? gt`At least ` : ""}
                        {s.consecutiveUnchanged} <T>unchanged in a row</T> ({s.reviewer})
                      </p>
                    </div>
                    {planByGroup.get(s.groupKey)?.leadThread && (
                      <Button size="sm" variant="outline" onClick={() => setProposalStreak(s)}>
                        <T>Propose delegation…</T>
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              {proposalStreak && proposalLeadThread && (
                <div className="border-t border-border/70 pt-3">
                  <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">
                      <T>Draft delegation proposal to lead</T> ({proposalStreak.companyName})
                    </span>
                    <button
                      type="button"
                      className="text-muted-foreground underline hover:text-foreground"
                      onClick={() => setProposalStreak(null)}
                    >
                      <T>Close</T>
                    </button>
                  </div>
                  <ThreadReply
                    key={`${proposalStreak.groupKey}:${proposalStreak.lane}`}
                    thread={proposalLeadThread}
                    context={`Authority graduation review (${proposalStreak.companyName} · ${proposalStreak.lane})`}
                    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt sent to lead thread
                    initialText={`Lane "${proposalStreak.lane}" has ${proposalStreak.atLeast ? "at least " : ""}${proposalStreak.consecutiveUnchanged} consecutive unchanged approvals by ${proposalStreak.reviewer}. Please prepare a concrete proposal for whether this lane should move to autonomous or timed approval in AUTHORITY.md (do not change AUTHORITY.md until I approve).`}
                  />
                </div>
              )}
            </section>
          )}

          {/* Filter pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {filterChips.map(({ id, label }) => {
              const active = filter === id;
              return (
                <Button
                  key={id}
                  size="sm-pill"
                  variant={active ? "outline" : "ghost-muted"}
                  aria-pressed={active}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </Button>
              );
            })}
          </div>

          {/* Visual Preview Gallery */}
          {filteredItems.length === 0 ? (
            <div className="rounded-xl border border-border/70 bg-card/60 px-4 py-8 text-center">
              <p className={muted}>
                <T>No decisions match this filter yet.</T>
              </p>
            </div>
          ) : (
            <div className="grid items-start gap-5 @3xl:grid-cols-2">
              {filteredItems.map((item) => {
                const {
                  entry,
                  latestReview,
                  isOpenWithEarlierReview,
                  deciderLabel,
                  dateLabel,
                  previewTrusted,
                } = item;
                const { decision, space } = entry;
                const badge = outcomeBadge(item, gt);
                const copies = decision.copies.map((ref) => ({
                  ref,
                  found: space.files?.copySections[`${ref.path}#${ref.heading}`],
                }));
                const copyTexts = copies
                  .map((c) => c.found?.text)
                  .filter((t): t is string => Boolean(t));
                const artifact = detectLegacyArtifact(decision, entry.companyName, copyTexts);
                const hasPreviewMaterial =
                  Boolean(artifact) || copies.length > 0 || decision.images.length > 0;
                const metaParts: {
                  readonly key: string;
                  readonly text: string;
                  readonly strong?: boolean;
                }[] = [];
                if (!singleCompany) {
                  metaParts.push({ key: "company", text: entry.companyName, strong: true });
                }
                if (dateLabel) metaParts.push({ key: "date", text: dateLabel });
                if (deciderLabel) metaParts.push({ key: "decider", text: deciderLabel });

                return (
                  <article key={item.key} className={`${card} space-y-3.5`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                        {metaParts.length > 0 ? (
                          metaParts.map((part, idx) => (
                            <span
                              key={part.key}
                              className={part.strong ? "font-medium text-foreground" : undefined}
                            >
                              {idx > 0 ? `· ${part.text}` : part.text}
                            </span>
                          ))
                        ) : (
                          <span>
                            <T>Date not recorded</T>
                          </span>
                        )}
                      </div>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </div>

                    <div className="space-y-1">
                      <h3 className="text-base font-semibold leading-snug text-foreground">
                        {isOpenWithEarlierReview && latestReview
                          ? latestReview.item
                            ? `${formatSlugTitle(decision.id)} · ${formatSlugTitle(latestReview.item)} (v${latestReview.version})`
                            : `${formatSlugTitle(decision.id)} (v${latestReview.version})`
                          : plainDisplayText(decision.title)}
                      </h3>
                      {isOpenWithEarlierReview && (
                        <p className="text-xs text-muted-foreground">
                          {decision.state === "prepared" ? (
                            <T>Newer draft staged in Prepared</T>
                          ) : (
                            <T>Newer question still waiting in Now</T>
                          )}
                          :{" "}
                          <span className="text-foreground/80">
                            {plainDisplayText(decision.title)}
                          </span>
                        </p>
                      )}
                    </div>

                    {/* Authentic visual preview only when bytes still match the reviewed version */}
                    {hasPreviewMaterial && previewTrusted ? (
                      <DecisionArtifactPreview
                        artifact={artifact}
                        companyName={entry.companyName}
                        project={space.project}
                        copyText={copies[0]?.found?.text ?? null}
                        images={decision.images}
                        previewUrl={decision.preview}
                        draftLabel={latestReview ? `v${latestReview.version}` : gt`Recorded`}
                      />
                    ) : hasPreviewMaterial || isOpenWithEarlierReview ? (
                      <p className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                        <T>
                          Historical preview unavailable (newer draft or updated file since review).
                        </T>
                      </p>
                    ) : null}

                    {/* Exact founder words as caption */}
                    {latestReview?.words ? (
                      <blockquote className="border-l-2 border-border pl-3 text-xs italic text-foreground/90">
                        “{latestReview.words.replace(/^[“”"']+|[“”"']+$/g, "").trim()}”
                        <span className="ml-1.5 not-italic text-muted-foreground">
                          · {latestReview.by}
                        </span>
                      </blockquote>
                    ) : decision.statusText ? (
                      <p className="line-clamp-3 text-xs text-muted-foreground">
                        {stripTechnicalIds(plainDisplayText(decision.statusText))}
                      </p>
                    ) : null}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Button size="sm" variant="outline" onClick={() => setSelectedItem(item)}>
                        <T>Inspect record</T>
                      </Button>
                      {entry.thread && <OpenThread thread={entry.thread} />}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Folded searchable DECISIONS.md archive */}
          {companiesWithLogs.length > 0 && (
            <details className="rounded-xl border border-border/70 bg-card/60 px-4 py-3.5">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                <T>Company decision log (DECISIONS.md)</T>
              </summary>
              <div className="mt-3 space-y-4">
                <div className="relative max-w-sm">
                  <SearchIcon className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
                  <input
                    type="search"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder={gt`Filter decision log…`}
                    className="w-full rounded-md border border-input bg-background py-1.5 pr-3 pl-8 text-xs"
                  />
                </div>
                {companiesWithLogs.map(({ plan, entries }) => {
                  const cwd = plan.primarySpace?.project.workspaceRoot;
                  const environmentId = plan.primarySpace?.project.environmentId;
                  if (entries.length === 0) return null;
                  return (
                    <div key={plan.groupKey} className="space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {plan.companyName}
                      </h3>
                      <div className="grid items-start gap-3 @3xl:grid-cols-2">
                        {entries.map((entry) => (
                          <article key={entry.id} className={card}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="font-semibold text-sm">{entry.title}</h4>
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
              </div>
            </details>
          )}
        </div>
      ) : (
        <OutboundFeed spaces={spaces} entries={outboundEntries} more={more} />
      )}

      {selectedItem && (
        <CatalogDetailSheet item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}
    </div>
  );
}
