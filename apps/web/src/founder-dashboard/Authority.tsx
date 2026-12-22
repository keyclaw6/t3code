import { T, useGT } from "gt-react";
import { BanIcon, MessageSquareIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import type { Workspace } from "./Dashboard";
import { parseAuthority } from "./records";
import type { CompanyPlanSummary } from "./scope";
import { card, FounderMarkdown, muted, OpenThread, ThreadReply } from "./shared";

interface AuthorityThreeColumns {
  readonly agentsDecide: string | null;
  readonly goesOutAlone: string | null;
  readonly waitsForYou: string | null;
  readonly spendingAllowance: string | null;
  readonly reservedExceptions: string | null;
}

function dedentLines(lines: readonly string[]): string {
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length === 0) return "";
  const minIndent = Math.min(...nonEmpty.map((l) => /^(\s*)/.exec(l)?.[1]?.length ?? 0));
  return lines
    .map((l) => (l.trim().length > 0 ? l.slice(minIndent) : ""))
    .join("\n")
    .trim();
}

function extractLabeledClause(
  markdown: string,
  labelPattern: RegExp,
  stopPattern?: RegExp,
): string | null {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!labelPattern.test(line)) continue;
    const first = line.replace(/^\s*-\s*\*\*[^*]+\*\*:?\s*/, "").trim();
    const rest: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j]!;
      if (/^##\s+/.test(next) || /^-\s+\*\*/.test(next)) break;
      if (stopPattern && stopPattern.test(next)) break;
      rest.push(next);
    }
    const dedentedRest = dedentLines(rest);
    const joined = [first, dedentedRest].filter(Boolean).join("\n").trim();
    if (!joined) return null;
    return /^[a-z]/.test(joined) ? joined.charAt(0).toUpperCase() + joined.slice(1) : joined;
  }
  return null;
}

function splitReservedExceptions(text: string | null): {
  readonly main: string | null;
  readonly reserved: string | null;
} {
  if (!text) return { main: null, reserved: null };
  // Move explicit founder-reserved exceptions (e.g. "The earlier rules in DECISIONS.md ... wait for him.")
  // out of green "Agents decide" and into amber "Waits for you" without altering original wording.
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/);
  const kept: string[] = [];
  const reserved: string[] = [];
  for (const s of sentences) {
    if (
      /\b(?:wait(?:s)? for (?:him|her|them|the board|you)|reserved to (?:him|her|them|the board|you)|earlier rules in `DECISIONS\.md` still hold)\b/i.test(
        s,
      )
    ) {
      reserved.push(s);
    } else {
      kept.push(s);
    }
  }
  return {
    main: kept.join(" ").trim() || null,
    reserved: reserved.join(" ").trim() || null,
  };
}

function summarizeAuthority(authority: string): AuthorityThreeColumns {
  const rawAgents = extractLabeledClause(authority, /^-\s+\*\*You decide yourself:?\*\*/i);
  const split = splitReservedExceptions(rawAgents);
  return {
    agentsDecide: split.main,
    goesOutAlone: extractLabeledClause(
      authority,
      /^-\s+\*\*What goes out without approval:?\*\*/i,
      /^\s*Every other kind waits\b/i,
    ),
    waitsForYou: extractLabeledClause(authority, /^-\s+\*\*The board decides:?\*\*/i),
    spendingAllowance: extractLabeledClause(
      authority,
      /^-\s+\*\*Standing spending allowance:?\*\*/i,
    ),
    reservedExceptions: split.reserved,
  };
}

function CompanyAuthority({ plan }: { plan: CompanyPlanSummary<Workspace> }) {
  const gt = useGT();
  const [proposeOpen, setProposeOpen] = useState(false);
  const { companyName, authority, nonGoals, timedLanes, boardMembers, leadThread, primarySpace } =
    plan;
  const { sections } = parseAuthority(authority ?? "");
  const columns = summarizeAuthority(authority ?? "");
  const hasThreeColumns = Boolean(
    columns.agentsDecide || columns.goesOutAlone || columns.waitsForYou,
  );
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
            <Button size="sm" variant="outline" onClick={() => setProposeOpen((v) => !v)}>
              <MessageSquareIcon className="size-3.5" />
              <T>Propose a rule change</T>
            </Button>
          )}
          {leadThread && <OpenThread thread={leadThread} title={gt`Open lead`} />}
        </div>
      </div>

      {proposeOpen && leadThread && (
        <article className={card}>
          <p className="text-xs font-medium text-foreground">
            <T>Ask the lead to propose an authority change or add a standing non-goal</T>
          </p>
          <ThreadReply thread={leadThread} context={`Authority & guardrails (${companyName})`} />
        </article>
      )}

      {/* Scannable 3-column Authority summary */}
      {environmentId && hasThreeColumns ? (
        <div className="grid items-start gap-4 @4xl:grid-cols-3">
          <article className="min-w-0 space-y-2 rounded-xl border border-border bg-card p-4 wrap-anywhere">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-success">
              <T>Agents decide</T>
            </h3>
            {columns.agentsDecide ? (
              <FounderMarkdown
                text={columns.agentsDecide}
                cwd={cwd}
                environmentId={environmentId}
                documentPath="AUTHORITY.md"
                className="text-xs"
              />
            ) : (
              <p className={muted}>
                <T>Not listed separately.</T>
              </p>
            )}
          </article>

          <article className="min-w-0 space-y-2 rounded-xl border border-border bg-card p-4 wrap-anywhere">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-info">
              <T>Goes out without you</T>
            </h3>
            {columns.goesOutAlone ? (
              <FounderMarkdown
                text={columns.goesOutAlone}
                cwd={cwd}
                environmentId={environmentId}
                documentPath="AUTHORITY.md"
                className="text-xs"
              />
            ) : (
              <p className={muted}>
                <T>Nothing goes out without your approval.</T>
              </p>
            )}
          </article>

          <article className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 wrap-anywhere">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-warning">
              <T>Waits for you</T>
            </h3>
            {columns.waitsForYou ? (
              <FounderMarkdown
                text={columns.waitsForYou}
                cwd={cwd}
                environmentId={environmentId}
                documentPath="AUTHORITY.md"
                className="text-xs"
              />
            ) : (
              <p className={muted}>
                <T>See full policy below.</T>
              </p>
            )}
            {columns.spendingAllowance && (
              <div className="space-y-1 rounded-lg border border-warning/35 bg-warning-surface px-3 py-2.5 text-xs">
                <p className="font-semibold text-warning-foreground">
                  <T>Standing spending allowance</T>
                </p>
                <FounderMarkdown
                  text={columns.spendingAllowance}
                  cwd={cwd}
                  environmentId={environmentId}
                  documentPath="AUTHORITY.md"
                  className="text-xs"
                />
              </div>
            )}
            {columns.reservedExceptions && (
              <div className="space-y-1 border-t border-border/70 pt-2.5 text-xs">
                <p className="font-semibold text-foreground/90">
                  <T>Also reserved to you</T>
                </p>
                <FounderMarkdown
                  text={columns.reservedExceptions}
                  cwd={cwd}
                  environmentId={environmentId}
                  documentPath="AUTHORITY.md"
                  className="text-xs"
                />
              </div>
            )}
            <p className="text-2xs text-muted-foreground">
              <T>Full exceptions and scope details live in Full AUTHORITY.md policy below.</T>
            </p>
          </article>
        </div>
      ) : !sections.length ? (
        <article className={card}>
          <p className={muted}>
            <T>No written authority rules recorded yet for this company.</T>
          </p>
        </article>
      ) : null}

      {/* Quiet timed auto-approve lanes line (expands only when enabled) */}
      {timedLanes.length > 0 ? (
        <article className={card}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <T>Timed auto-approve lanes</T>
          </h3>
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
        </article>
      ) : (
        <p className={muted}>
          <T>
            Timed auto-approve lanes: none enabled. Everything outside standing delegations waits
            for your explicit OK.
          </T>
        </p>
      )}

      {/* Standing Non-Goals (shown when populated) */}
      {nonGoals && nonGoals.length > 0 && (
        <article className={card}>
          <div className="flex items-center gap-2">
            <BanIcon className="size-4 text-muted-foreground" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
                  <span className="text-sm font-semibold">{ng.title}</span>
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

      {/* Full AUTHORITY.md expandable */}
      {sections.length > 0 && environmentId && (
        <details
          open={!hasThreeColumns}
          className="rounded-xl border border-border/70 bg-card/60 px-4 py-3"
        >
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            <T>Full AUTHORITY.md policy</T>
          </summary>
          <div className="mt-3 space-y-4">
            {sections.map((section) => (
              <div key={section.title} className="space-y-1.5">
                <h4 className="font-semibold text-foreground">{section.title}</h4>
                <FounderMarkdown
                  text={section.body}
                  cwd={cwd}
                  environmentId={environmentId}
                  documentPath="AUTHORITY.md"
                />
              </div>
            ))}
          </div>
        </details>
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
