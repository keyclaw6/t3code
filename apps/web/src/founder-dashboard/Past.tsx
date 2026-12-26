import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  MessageSquareIcon,
  SearchIcon,
  SendIcon,
  UserCheckIcon,
  BotIcon,
  TargetIcon,
  TimerIcon,
} from "lucide-react";
import { Fragment, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { bunch, type OperationKind, type PastDay, type PastEntry, type Quiet } from "./board";
import type { Workspace } from "./Dashboard";
import { DecisionArtifactPreview } from "./DecisionArtifact";
import {
  computeLaneStreaks,
  detectLegacyArtifact,
  isOpenDecision,
  parseBoardMembers,
  type TurnedOut,
} from "./decisions";
import { CommentButton } from "./Feedback";
import { images } from "./records";
import type { CompanyPlanSummary, MergedDecisionEntry } from "./scope";
import {
  clockTime,
  FounderMarkdown,
  muted,
  OpenThread,
  ThreadReport,
  useDayLabel,
  Visual,
  type Thread,
} from "./shared";

type Entry = PastEntry<Workspace, Thread>;
type Filter = "all" | "you" | "result" | "out" | "without";

const DAYS_PER_PAGE = 7;
/** Yes, unchanged, this many times in a row: worth asking whether agents can do it alone. */
const DELEGATE_AFTER = 3;

/** What the agents say went out, or was released, without his answer. Only what a record proves. */
const withoutHim = ({ kind, row }: Entry) =>
  kind === "released" || row?.autonomous === true || row?.mode === "autonomous";

/** The pictures and text he judged, only while the files still hold those exact versions. */
function DecidedPreview({ entry }: { entry: MergedDecisionEntry<Workspace> }) {
  const { decision, space } = entry;
  const sections = space.files?.copySections ?? {};
  const receipts = decision.reviews.flatMap((review) => review.seen ?? []);
  const changed = receipts.some((receipt) => {
    const at = receipt.lastIndexOf("@");
    const label = receipt.slice(0, at);
    return label.includes("#") && sections[label]?.blob !== receipt.slice(at + 1);
  });
  if (isOpenDecision(decision.state) || decision.draft || changed) return null;
  const texts = decision.copies.flatMap((ref) => {
    const text = sections[`${ref.path}#${ref.heading}`]?.text;
    return text ? [text] : [];
  });
  const artifact = detectLegacyArtifact(decision, entry.companyName, texts);
  if (!artifact && !texts.length && !decision.images.length) return null;
  return (
    <DecisionArtifactPreview
      artifact={artifact}
      companyName={entry.companyName}
      project={space.project}
      copyText={texts[0] ?? null}
      images={decision.images}
      previewUrl={decision.preview}
    />
  );
}

function EntryDetail({ entry }: { entry: Entry }) {
  const gt = useGT();
  const { row, space, thread } = entry;
  const decision = entry.decision as MergedDecisionEntry<Workspace> | undefined;
  const pictures = row ? [row.assets?.after ?? row.after, ...images(row)].filter(Boolean) : [];
  const team = entry.kind === "result" && entry.note ? `${entry.note}: ` : "";
  const about = `${team}${entry.title} (${new Date(entry.at).toLocaleDateString()})`;
  return (
    <div className="space-y-4 pb-5 pl-9">
      {entry.kind === "finished" && thread && (
        <div className="max-h-[60vh] max-w-prose overflow-y-auto border-l-2 border-border pl-4">
          <ThreadReport thread={thread} />
        </div>
      )}
      {decision && <DecidedPreview entry={decision} />}
      {entry.said && (
        <div className="max-w-prose space-y-3">
          <p className="whitespace-pre-line">{entry.said.text}</p>
          {thread?.latestRun?.status === "completed" &&
            Date.parse(thread.latestRun.completedAt ?? "") > entry.at && (
              <div className="border-l-2 border-border pl-4">
                <p className={muted}>
                  <T>Latest in that conversation</T>
                </p>
                <ThreadReport thread={thread} />
              </div>
            )}
        </div>
      )}
      {row?.body && space && (
        <div className="max-w-prose border-l-2 border-border pl-4">
          <FounderMarkdown text={row.body} project={space.project} />
        </div>
      )}
      {space &&
        pictures.map((path) => (
          <Visual key={path} path={path!} label={entry.title} project={space.project} natural />
        ))}
      {row?.operation && <p className={`${muted} max-w-prose`}>{row.operation.target}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {entry.kind !== "said" && (
          <>
            <CommentButton about={about} groupKey={entry.groupKey} text={gt`More like this. `}>
              <T>More like this</T>
            </CommentButton>
            <CommentButton about={about} groupKey={entry.groupKey} text={gt`Not like this. `}>
              <T>Not like this</T>
            </CommentButton>
          </>
        )}
        <CommentButton about={about} groupKey={entry.groupKey}>
          <T>Correct it</T>
        </CommentButton>
        {entry.link && (
          <a
            href={entry.link}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 px-2 underline decoration-border underline-offset-2 hover:decoration-foreground"
          >
            <T>See it</T>
            <ExternalLinkIcon className="size-3.5" />
          </a>
        )}
        {thread && <OpenThread thread={thread} title={gt`Open the conversation`} />}
      </div>
    </div>
  );
}

export function useResultLabel() {
  const gt = useGT();
  return (result: TurnedOut["result"]): string =>
    result === "better"
      ? gt`Better than expected`
      : result === "worse"
        ? gt`Worse than expected`
        : gt`As expected`;
}

/** "10 Jan", from the day the agents wrote. */
export function expectedDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
}

/** What became of something he sent: the conversation it went to tells. */
function useTrail() {
  const gt = useGT();
  return ({ said, thread, at }: Entry): string | null => {
    if (!said) return null;
    if (thread?.runtime?.activeRunId) return gt`being worked on`;
    return thread?.latestRun?.status === "completed" &&
      Date.parse(thread.latestRun.completedAt ?? "") > at
      ? gt`the conversation has moved on`
      : gt`sent`;
  };
}

function EntryRow({ entry, showCompany }: { entry: Entry; showCompany: boolean }) {
  const gt = useGT();
  const trail = useTrail();
  const [open, setOpen] = useState(false);
  const resultLabel = useResultLabel();
  const { expected = null, turnedOut = null } =
    (entry.decision as MergedDecisionEntry<Workspace> | undefined)?.decision ?? {};
  const checked = entry.kind === "checked" ? turnedOut : null;
  const [Icon, tint] =
    entry.kind === "decided"
      ? [UserCheckIcon, "text-foreground"]
      : entry.kind === "released"
        ? [TimerIcon, "text-warning"]
        : entry.kind === "out"
          ? [SendIcon, "text-info"]
          : entry.kind === "said"
            ? [MessageSquareIcon, "text-foreground"]
            : entry.kind === "checked"
              ? [TargetIcon, checked?.result === "worse" ? "text-warning" : "text-success"]
              : entry.kind === "result"
                ? [CheckIcon, "text-success"]
                : [BotIcon, "text-muted-foreground"];
  const outcome =
    entry.outcome === "unchanged"
      ? gt`You said yes`
      : entry.outcome === "edited"
        ? gt`You changed it`
        : entry.outcome === "rejected"
          ? gt`You said no`
          : entry.outcome === "answered"
            ? gt`You answered`
            : entry.kind === "out"
              ? entry.mail
                ? gt`Email sent`
                : gt`Published`
              : entry.kind === "released"
                ? gt`Released by the timer, you had not answered`
                : entry.kind === "said"
                  ? gt`You commented`
                  : checked
                    ? resultLabel(checked.result)
                    : null;
  return (
    <li data-company={entry.groupKey} data-about={entry.title}>
      <div className="flex items-start gap-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="group flex min-w-0 flex-1 items-start gap-3 py-2 text-left hover:bg-foreground/5"
        >
          <Icon className={`mt-0.5 size-4 shrink-0 ${tint}`} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block leading-snug">{entry.title}</span>
            {(outcome || showCompany || (entry.note && entry.kind !== "result")) && (
              <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                {[showCompany && entry.companyName, outcome, !entry.cameOf && trail(entry)]
                  .filter(Boolean)
                  .join(" · ")}
                {entry.note && entry.kind !== "result" && (
                  <>
                    {(showCompany || outcome) && ": "}
                    {entry.outcome || entry.said ? `“${entry.note}”` : entry.note}
                  </>
                )}
              </span>
            )}
            {expected && (checked || (entry.kind === "decided" && !turnedOut)) && (
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {expected.by && !checked
                  ? gt`Expected by ${{ day: expectedDay(expected.by) }}: ${{ what: expected.what }}`
                  : gt`Expected: ${{ what: expected.what }}`}
              </span>
            )}
            {entry.cameOf?.map((line) => (
              <span key={line.what} className="mt-0.5 flex items-start gap-1.5 text-xs">
                <CheckIcon className="mt-0.5 size-3 shrink-0 text-success" aria-hidden />
                <span className="min-w-0">{line.what}</span>
              </span>
            ))}
          </span>
          <span className="shrink-0 text-xs leading-5 tabular-nums text-muted-foreground">
            {entry.kind === "result" && entry.note && `${entry.note} · `}
            {/* The agents write the day of a result, not the hour. */}
            {!checked && clockTime(entry.at)}
          </span>
          <ChevronRightIcon
            className={`mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
            aria-hidden
          />
        </button>
      </div>
      {entry.image && entry.space && (
        <div className="mb-3 ml-7 h-24 w-40 overflow-hidden rounded-md border border-border [&_img]:h-24 [&_img]:w-40 [&_img]:object-cover [&_img]:object-top">
          <Visual path={entry.image} label={entry.title} project={entry.space.project} compact />
        </div>
      )}
      {open && <EntryDetail entry={entry} />}
    </li>
  );
}

/** The rest of a day's series from one team, behind its newest. */
function MoreRows({ entries, showCompany }: { entries: readonly Entry[]; showCompany: boolean }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return open ? (
    entries.map((entry) => <EntryRow key={entry.key} entry={entry} showCompany={showCompany} />)
  ) : (
    <li className="pb-2 pl-7">
      <button
        type="button"
        className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        onClick={() => setOpen(true)}
      >
        {gt`${{ n: entries.length }} more from ${{ team: entries[0]?.note ?? "" }} that day`}
      </button>
    </li>
  );
}

function useQuietLine() {
  const gt = useGT();
  return (quiet: Quiet) => {
    const names: Record<OperationKind | "run", readonly [one: string, many: string]> = {
      run: [gt`agent run`, gt`agent runs`],
      email: [gt`email`, gt`emails`],
      publish: [gt`published`, gt`published`],
      draft: [gt`email draft`, gt`email drafts`],
      file: [gt`file`, gt`files`],
      calendar: [gt`calendar change`, gt`calendar changes`],
      tracker: [gt`task update`, gt`task updates`],
      other: [gt`other record`, gt`other records`],
    };
    return Object.entries(quiet)
      .map(([kind, n]) => `${n} ${names[kind as OperationKind | "run"][n === 1 ? 0 : 1]}`)
      .join(", ");
  };
}

export function Past({
  days,
  plans,
  decisions,
  spaces,
  showCompany,
  now,
  initialSearch,
  onMore,
}: {
  days: readonly PastDay<Workspace, Thread>[];
  plans: readonly CompanyPlanSummary<Workspace>[];
  decisions: readonly MergedDecisionEntry<Workspace>[];
  spaces: readonly Workspace[];
  showCompany: boolean;
  now: number;
  initialSearch: string;
  onMore: () => void;
}) {
  const gt = useGT();
  const dayLabel = useDayLabel(now);
  const quietLine = useQuietLine();
  const [filter, setFilter] = useState<Filter>(initialSearch ? "result" : "all");
  const [search, setSearch] = useState(initialSearch);
  const [pages, setPages] = useState(1);

  const query = search.trim().toLowerCase();
  const wanted = (entry: Entry) =>
    ((filter === "all" && !entry.counted) ||
      (filter === "you" && (entry.kind === "decided" || entry.kind === "said")) ||
      (filter === "result" && entry.kind === "checked") ||
      (filter === "without" && withoutHim(entry)) ||
      filter === entry.kind) &&
    (!query ||
      `${entry.title} ${entry.note ?? ""} ${entry.companyName}`.toLowerCase().includes(query));
  const narrowed = filter !== "all" || query !== "";
  const shown = days
    .map((day) => ({ ...day, entries: day.entries.filter(wanted) }))
    // A day with nothing but background work tells him nothing.
    .filter((day) => day.entries.length > 0);
  // Looking for something specific searches everything, not just the days on screen.
  const visible = narrowed ? shown : shown.slice(0, pages * DAYS_PER_PAGE);
  const moreRecords = spaces.some(({ files }) => files && files.shown < files.total);

  const streaks = computeLaneStreaks(
    decisions.map((entry) => ({
      groupKey: entry.groupKey,
      companyName: entry.companyName,
      decision: entry.decision,
      boardMembers: parseBoardMembers(entry.authority),
      capped: false,
    })),
  ).filter((streak) => streak.consecutiveUnchanged >= DELEGATE_AFTER);

  const filters: readonly (readonly [Filter, string])[] = [
    ["all", gt`Everything`],
    ["you", gt`From you`],
    ["result", gt`Results`],
    ["out", gt`Went out`],
    ...(days.some((day) => day.entries.some(withoutHim))
      ? [["without", gt`Without you`] as const]
      : []),
  ];
  const logs = plans.filter((plan) => plan.decisionLog.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label={gt`Show`}>
          {filters.map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={filter === id ? "secondary" : "ghost-muted"}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        <label className="relative w-full max-w-64">
          <SearchIcon className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={gt`Search the past`}
            placeholder={gt`Search`}
            className="h-8 w-full rounded-md border border-input bg-background pr-2 pl-8.5"
          />
        </label>
      </div>

      {streaks.map((streak) => (
        <div
          key={`${streak.groupKey}:${streak.lane}`}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/40 bg-card px-4 py-3"
        >
          <p className="min-w-0 flex-1">
            {gt`You approved ${{ n: streak.consecutiveUnchanged }} in a row without changes: ${{ lane: streak.lane.replaceAll("-", " ") }} (${{ company: streak.companyName }}). Agents could do these alone.`}
          </p>
          <CommentButton
            about={gt`Letting agents do “${{ lane: streak.lane }}” alone`}
            groupKey={streak.groupKey}
            text={gt`Bring me the exact rule change that would let agents do this without asking. Change nothing before I have said yes.`}
          >
            <T>Ask for a proposal</T>
          </CommentButton>
        </div>
      ))}

      {visible.length === 0 ? (
        <p className="py-6 text-muted-foreground">
          {narrowed ? <T>Nothing matches.</T> : <T>Nothing has happened in the last two weeks.</T>}
        </p>
      ) : (
        visible.map((day) => {
          const quiet = narrowed ? "" : quietLine(day.quiet);
          return (
            <section
              key={day.day}
              aria-label={dayLabel(day.day)}
              className="grid gap-x-6 gap-y-1 border-t border-border pt-3 first-of-type:border-t-0 first-of-type:pt-0 @2xl:grid-cols-[7rem_minmax(0,1fr)]"
            >
              <h2 className="py-2 font-semibold leading-snug">{dayLabel(day.day)}</h2>
              <div className="min-w-0">
                <ul>
                  {/* A search shows every match. Otherwise a long series is one line that opens. */}
                  {(query
                    ? day.entries.map((entry) => ({ entry, more: [] }))
                    : bunch(day.entries, 3)
                  ).map(({ entry, more }) => (
                    <Fragment key={entry.key}>
                      <EntryRow entry={entry} showCompany={showCompany} />
                      {more.length > 0 && <MoreRows entries={more} showCompany={showCompany} />}
                    </Fragment>
                  ))}
                </ul>
                {quiet && (
                  <p className="py-2 pl-7 text-xs text-muted-foreground">
                    <T>In the background:</T> {quiet}
                  </p>
                )}
              </div>
            </section>
          );
        })
      )}

      {!narrowed && (shown.length > visible.length || moreRecords) && (
        <Button
          variant="outline"
          onClick={() => {
            setPages((n) => n + 1);
            if (moreRecords) onMore();
          }}
        >
          <T>Show older days</T>
        </Button>
      )}

      {logs.length > 0 && !narrowed && (
        <details className="border-t border-border pt-4">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            <T>Every standing decision, as the agents wrote it down</T>
          </summary>
          <div className="mt-4 space-y-6">
            {logs.map((plan) => (
              <div
                key={plan.groupKey}
                className="max-w-prose space-y-4"
                data-company={plan.groupKey}
              >
                {showCompany && <h3 className="font-semibold">{plan.companyName}</h3>}
                {plan.decisionLog.map((log) => (
                  <details key={log.id} data-about={log.title}>
                    <summary className="cursor-pointer">
                      {log.title} {log.date && <Badge variant="outline">{log.date}</Badge>}
                    </summary>
                    {plan.primarySpace && (
                      <div className="mt-2 pl-4">
                        <FounderMarkdown text={log.body} project={plan.primarySpace.project} />
                      </div>
                    )}
                  </details>
                ))}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
