import { T, useGT } from "gt-react";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  OctagonPauseIcon,
  TargetIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  besidesPictures,
  bunch,
  dayOffset,
  findVisual,
  numbersBesidesGoals,
  findPictures,
  firstProse,
  parseBlockers,
  planDate,
  type Blocker,
  type DrawnPicture,
  type PastDay,
  type PastEntry,
} from "./board";
import type { Workspace } from "./Dashboard";
import { parseThreeHorizonPlan } from "./decisions";
import { CommentButton } from "./Feedback";
import {
  groupByNeed,
  ItemFacts,
  ItemMark,
  itemTitle,
  splitFirst,
  StillDays,
  useNeedKinds,
  usePieces,
  useReasonLabel,
} from "./needs";
import { useResultLabel } from "./Past";
import { MoverBadge, PictureView } from "./Pictures";
import { parseAuthority } from "./records";
import {
  finishedPieces,
  selectActiveJobs,
  type AttentionItem,
  type CompanyPlanSummary,
} from "./scope";
import { clockTime, FounderMarkdown, muted, useDayLabel, useDuration, type Thread } from "./shared";

type Plan = CompanyPlanSummary<Workspace>;
type Item = AttentionItem<Workspace>;
type Entry = PastEntry<Workspace, Thread>;

export function readPlan(plan: Plan, now: number) {
  const horizon = parseThreeHorizonPlan(plan.plan);
  const near = Date.parse(horizon.updated ?? "") || now;
  const { planUrl } = parseAuthority(plan.authority ?? "");
  return {
    horizon,
    planUrl,
    updated: horizon.updated ? planDate(horizon.updated, now) : null,
    direction: firstProse(horizon.direction ?? (planUrl ? "" : plan.vision), 220),
    goals: findVisual(horizon.twoMonth, "bars"),
    pictures: findPictures(horizon.pulse),
    notes: besidesPictures(horizon.pulse),
    allNumbers: findVisual(horizon.pulse, "kpi")?.rows ?? [],
    numbers: numbersBesidesGoals(
      findVisual(horizon.pulse, "kpi"),
      findVisual(horizon.twoMonth, "bars"),
    ),
    blockers: parseBlockers(horizon.bottlenecks),
    steps: (findVisual(horizon.twoWeek, "timeline")?.rows ?? []).map((row) => ({
      ...row,
      at: planDate(row.date, near),
    })),
  };
}

export type PlanFacts = ReturnType<typeof readPlan>;

/** Something achieved, told in words he can use. A bare agent run says only that one ran. */
function isAchievement(entry: Entry): boolean {
  return (
    !entry.counted && (entry.kind === "result" || entry.kind === "out" || entry.kind === "released")
  );
}

export function Section({
  title,
  about,
  groupKey,
  aside,
  className = "",
  children,
}: {
  title: string;
  about?: string | undefined;
  groupKey?: string | undefined;
  aside?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`min-w-0 space-y-3 ${className}`}
      data-about={about}
      data-company={groupKey}
    >
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">{aside}</div>
      </div>
      {children}
    </section>
  );
}

/** How many standstills are shown before he asks for the rest. */
const STOPPED_SHOWN = 3;

/** Work that moves again only when he answers. Absent on a good day. */
function Standstills({
  items,
  leads,
  showCompany,
  onOpen,
}: {
  items: ReturnType<typeof splitFirst>["stopped"];
  /** Whether this is where he begins, or something due by tomorrow stands above it. */
  leads: boolean;
  showCompany: boolean;
  onOpen: (key: string) => void;
}) {
  const gt = useGT();
  const pieces = usePieces();
  const reason = useReasonLabel();
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const more = items.length - STOPPED_SHOWN;
  return (
    <section
      aria-label={gt`You are the blocker`}
      className="rounded-xl border border-warning/60 bg-warning/6"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3.5 pb-2.5">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <OctagonPauseIcon className="size-5 text-warning" aria-hidden />
          <T>You are the blocker</T>
        </h2>
        <p className="text-muted-foreground @max-2xl:order-1 @max-2xl:basis-full">
          {items.length === 1
            ? gt`1 thing stands still`
            : gt`${{ n: items.length }} things stand still`}
        </p>
        {leads && (
          <Button className="ml-auto" onClick={() => onOpen(items[0]!.key)}>
            <T>Begin</T>
            <ArrowRightIcon />
          </Button>
        )}
      </div>
      <ul>
        {(all ? items : items.slice(0, STOPPED_SHOWN)).map((item) => (
          <li key={item.key} data-company={item.groupKey} data-about={item.stopped.title}>
            <button
              type="button"
              onClick={() => onOpen(item.key)}
              className="group flex w-full items-center gap-x-4 border-t border-warning/25 px-4 py-2.5 text-left hover:bg-warning/8"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-base leading-snug font-semibold">
                  {item.stopped.title}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {[
                    showCompany && item.companyName,
                    finishedPieces(item.entry.decision) > 1
                      ? gt`${{ pieces: pieces(item)! }}, one answer`
                      : pieces(item),
                    reason(item.reason),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="hidden w-60 shrink-0 @2xl:block">
                <StillDays days={item.stopped.days} />
              </span>
              <span className="w-16 shrink-0 text-right font-semibold tabular-nums">
                {gt`${{ n: item.stopped.days }} days`}
              </span>
              <ArrowRightIcon
                className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
                aria-hidden
              />
            </button>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <div className="border-t border-warning/25 px-2 py-1.5">
          <Button size="sm" variant="ghost-muted" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? gt`Show fewer` : gt`Show ${{ n: more }} more`}
            <ChevronDownIcon className={all ? "rotate-180" : ""} />
          </Button>
        </div>
      )}
    </section>
  );
}

/** What to begin with, as cards. A short list is shown whole, a long one names the rest by kind. */
function StartHere({
  items,
  elsewhere,
  showCompany,
  now,
  onOpen,
}: {
  items: readonly Item[];
  elsewhere: ReturnType<typeof asksElsewhere>;
  showCompany: boolean;
  now: number;
  onOpen: (key: string) => void;
}) {
  const gt = useGT();
  const kinds = useNeedKinds();
  const { stopped, stoppedLeads: after, first, rest } = splitFirst(items);
  const cards = first.length ? first : rest;
  const groups = first.length ? groupByNeed(rest) : [];
  // With nothing else to do, the standstills are the whole beginning.
  if (stopped.length > 0 && cards.length === 0 && elsewhere.length === 0) return null;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            {cards.length === 0
              ? stopped.length > 0
                ? gt`Nothing else waits for you here`
                : elsewhere.length > 0
                  ? gt`Nothing waits for you here`
                  : gt`Nothing needs you`
              : first.length
                ? first.length === 1
                  ? after
                    ? gt`Then this`
                    : gt`Start with this`
                  : after
                    ? gt`Then these ${{ n: first.length }}`
                    : gt`Start with these ${{ n: first.length }}`
                : cards.length === 1
                  ? stopped.length > 0
                    ? gt`1 more thing needs you`
                    : gt`1 thing needs you`
                  : stopped.length > 0
                    ? gt`${{ n: cards.length }} more things need you`
                    : gt`${{ n: cards.length }} things need you`}
          </h1>
          {elsewhere.length > 0 && (
            <p className="mt-0.5 flex flex-wrap gap-x-4 text-muted-foreground">
              {elsewhere.map((entry) => (
                <ElsewhereLink key={entry.plan.groupKey} {...entry} />
              ))}
            </p>
          )}
        </div>
        {cards[0] && !after && (
          <Button size="lg" onClick={() => onOpen(cards[0]!.key)}>
            <T>Begin</T>
            <ArrowRightIcon />
          </Button>
        )}
      </div>
      {cards.length > 0 && (
        <ul className="grid gap-3 @2xl:grid-cols-2 @4xl:grid-cols-3">
          {cards.map((item) => {
            const { label, Icon, tint } = kinds[item.need];
            return (
              <li key={item.key} data-company={item.groupKey} data-about={itemTitle(item)}>
                <button
                  type="button"
                  onClick={() => onOpen(item.key)}
                  className={`flex h-full w-full flex-col gap-2 rounded-xl border bg-card px-4 py-3.5 text-left hover:border-foreground/40 ${
                    item.urgent ? "border-warning/60" : "border-border"
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Icon className={`size-3.5 ${tint}`} aria-hidden />
                    {label}
                  </span>
                  <span className="flex min-w-0 flex-1 items-start gap-2.5">
                    <ItemMark item={item} onlyOwn />
                    <span className="line-clamp-3 min-w-0 flex-1 text-base leading-snug font-semibold">
                      {itemTitle(item)}
                    </span>
                  </span>
                  <ItemFacts item={item} showCompany={showCompany} now={now} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {groups.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-muted-foreground">{gt`And ${{ n: rest.length }} more:`}</span>
          {groups.map((group) => {
            const { label, Icon, tint } = kinds[group.need];
            return (
              <Button
                key={group.need}
                size="sm"
                variant="outline"
                onClick={() => onOpen(group.items[0]!.key)}
              >
                <Icon className={tint} />
                {label}
                <span className="tabular-nums text-muted-foreground">{group.items.length}</span>
              </Button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** How long a result stays on the front page. After that it is found under Past. */
const RESULT_DAYS = 14;
const RESULTS_SHOWN = 3;

/** What his earlier decisions led to, on the day it should show. Absent when none has come due. */
function TurnedOut({
  past,
  showCompany,
  now,
  onPast,
}: {
  past: readonly PastDay<Workspace, Thread>[];
  showCompany: boolean;
  now: number;
  onPast: () => void;
}) {
  const gt = useGT();
  const resultLabel = useResultLabel();
  const dayLabel = useDayLabel(now);
  const checked = past
    .flatMap((day) => day.entries)
    .filter((entry) => entry.kind === "checked" && dayOffset(entry.at, now) > -RESULT_DAYS);
  if (checked.length === 0) return null;
  return (
    <Section
      title={gt`Did it turn out as expected?`}
      aside={
        checked.length > RESULTS_SHOWN && (
          <Button size="xs" variant="ghost-muted" onClick={onPast}>
            <T>See everything</T>
            <ArrowRightIcon />
          </Button>
        )
      }
    >
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {checked.slice(0, RESULTS_SHOWN).map((entry) => {
          const { expected, turnedOut } = entry.decision!.decision;
          const worse = turnedOut!.result === "worse";
          return (
            <li
              key={entry.key}
              className="space-y-1.5 px-4 py-3"
              data-company={entry.groupKey}
              data-about={entry.title}
            >
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-base leading-snug font-semibold">{entry.title}</span>
                <span className="flex-1 text-xs text-muted-foreground">
                  {[showCompany && entry.companyName, dayLabel(entry.at)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <Badge variant={worse ? "warning" : "success"}>
                  <TargetIcon aria-hidden />
                  {resultLabel(turnedOut!.result)}
                </Badge>
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                <dt className="text-muted-foreground">
                  <T>Expected</T>
                </dt>
                <dd className="text-muted-foreground">{expected?.what}</dd>
                <dt>
                  <T>Happened</T>
                </dt>
                <dd>{entry.note}</dd>
              </dl>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** Companies whose questions are kept in another system, so an empty list here proves nothing. */
export function asksElsewhere(plans: readonly Plan[]) {
  return plans.flatMap((plan) => {
    const { planUrl } = parseAuthority(plan.authority ?? "");
    return planUrl && !plan.primarySpace?.files?.decisionsTotal ? [{ plan, url: planUrl }] : [];
  });
}

export function ElsewhereLink({ plan, url }: ReturnType<typeof asksElsewhere>[number]) {
  const gt = useGT();
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-center gap-1 text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
    >
      {gt`${{ company: plan.companyName }} asks its questions in ClickUp`}
      <ExternalLinkIcon className="size-3.5" />
    </a>
  );
}

function Numbers({ facts, compact = false }: { facts: PlanFacts; compact?: boolean }) {
  // A number a goal already shows is left out only where that goal is on the page.
  const rows = compact && facts.pictures.length > 0 ? facts.allNumbers : facts.numbers;
  return (
    <dl
      className={
        compact
          ? "grid grid-cols-3 gap-x-4"
          : "grid grid-cols-2 gap-x-10 gap-y-4 @3xl:auto-cols-fr @3xl:grid-flow-col"
      }
    >
      {rows.slice(0, compact ? 3 : undefined).map((row) => (
        // Three shared rows, so a label over two lines does not push its own figure down.
        <div key={row.label} className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0">
          <dt className={`self-end ${muted}`}>{row.label}</dt>
          <dd className={`font-semibold tabular-nums ${compact ? "text-lg" : "text-2xl"}`}>
            {row.value}
          </dd>
          {row.note && <dd className={`${muted} ${compact ? "line-clamp-2" : ""}`}>{row.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Goals({ facts, compact = false }: { facts: PlanFacts; compact?: boolean }) {
  return (
    <ul className={compact ? "space-y-1.5" : "space-y-3.5"}>
      {facts.goals?.rows.map((row) => {
        const pct = Math.min(100, Math.round((row.value / row.max) * 100));
        return (
          <li key={row.label} className={compact ? "space-y-1" : "space-y-1.5"}>
            <div className="flex items-baseline justify-between gap-3">
              <span>{row.label}</span>
              <span className="tabular-nums">
                {/* A count without a goal is only itself: the longest bar is not a target. */}
                <span className={compact ? "font-semibold" : "text-base font-semibold"}>
                  {facts.goals?.mode === "ratio" ? row.value : row.display}
                </span>
                {facts.goals?.mode === "ratio" && (
                  <span className="text-muted-foreground">
                    {" "}
                    / {[row.max, row.unit].filter(Boolean).join(" ")}
                  </span>
                )}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={row.label}
              aria-valuenow={row.value}
              aria-valuemin={0}
              aria-valuemax={row.max}
              className="h-1.5 overflow-hidden rounded-full bg-foreground/15"
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A drawing of where the company stands, under the sentence that says what it shows. */
function Drawn({ drawn, compact = false }: { drawn: DrawnPicture; compact?: boolean }) {
  return (
    <div className="min-w-0 space-y-2.5">
      {drawn.says && (
        <p
          className={`leading-snug font-semibold ${compact ? "" : "flex min-h-7 items-center text-base"}`}
        >
          {drawn.says}
        </p>
      )}
      <PictureView picture={drawn.picture} compact={compact} />
    </div>
  );
}

/** What has become of a question he does not see on his desk. */
export type Away = Readonly<Record<string, "answered" | "hidden">>;

function BlockerRow({
  blocker,
  plan,
  items,
  away,
  onOpenItem,
}: {
  blocker: Blocker;
  plan: Plan;
  items: readonly Item[];
  away: Away;
  onOpenItem: (key: string) => void;
}) {
  const question = items.find(
    (item) => item.kind === "decision" && item.entry.decision.id === blocker.question,
  );
  // Answered, whatever the plan still says until it is written again.
  const gone = away[`${plan.groupKey}:${blocker.question}`];
  const [open, setOpen] = useState(false);
  return (
    <li className="border-t border-border/70 first:border-t-0" data-about={blocker.title}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start gap-3 py-2.5 text-left"
      >
        <span className="w-14 shrink-0 pt-px">
          {blocker.owner === "hold" ? (
            <Badge variant="secondary">
              <T>On hold</T>
            </Badge>
          ) : (
            <MoverBadge mover={blocker.owner} />
          )}
        </span>
        <span className="min-w-0 flex-1 leading-snug">{blocker.title}</span>
        <ChevronDownIcon
          className={`mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-2 pb-3 pl-17 text-muted-foreground">
          <FounderMarkdown
            text={blocker.detail}
            project={plan.primarySpace?.project}
            documentPath="lead/PLAN.md"
          />
          {blocker.unblocks && (
            <p>
              <span className="text-foreground">
                <T>What ends it:</T>
              </span>{" "}
              {blocker.unblocks}
            </p>
          )}
          {question ? (
            <Button size="sm" variant="outline" onClick={() => onOpenItem(question.key)}>
              <T>Go to the question</T>
              <ArrowRightIcon />
            </Button>
          ) : gone ? (
            <p className="text-foreground">
              {gone === "answered" ? (
                <T>You have answered it. The agents take it on.</T>
              ) : (
                <T>You have hidden the question until tomorrow.</T>
              )}
            </p>
          ) : (
            <CommentButton about={blocker.title} groupKey={plan.groupKey}>
              <T>Write to the agents about this</T>
            </CommentButton>
          )}
        </div>
      )}
    </li>
  );
}

function Steps({ steps, now }: { steps: PlanFacts["steps"]; now: number }) {
  const gt = useGT();
  const dayLabel = useDayLabel(now);
  return (
    <ol>
      {steps.map((step) => {
        const offset = step.at === null ? null : dayOffset(step.at, now);
        const current = step.status === "now" || (offset === 0 && step.status !== "done");
        return (
          <li
            key={`${step.date}:${step.event}`}
            className="flex gap-4 border-l-2 border-border py-1.5 pl-3.5 data-current:border-primary"
            data-current={current || undefined}
          >
            <span
              className={`w-24 shrink-0 ${current ? "font-semibold" : "text-muted-foreground"}`}
            >
              {step.at === null ? step.date : dayLabel(step.at)}
            </span>
            <span className="min-w-0 flex-1 leading-snug">
              {step.status === "done" ? (
                // The mark stays with the last word, never alone on a line of its own.
                <>
                  {step.event.slice(0, step.event.lastIndexOf(" ") + 1)}
                  <span className="whitespace-nowrap">
                    {step.event.slice(step.event.lastIndexOf(" ") + 1)}
                    <CheckIcon
                      className="ml-1.5 inline size-3.5 text-success"
                      aria-label={gt`Done`}
                    />
                  </span>
                </>
              ) : (
                step.event
              )}
              {step.status === "blocked" && (
                <span className="text-warning">
                  {" "}
                  <T>(blocked)</T>
                </span>
              )}
              {step.status !== "done" &&
                step.status !== "blocked" &&
                offset !== null &&
                offset < 0 && (
                  <span className="text-muted-foreground">
                    {" "}
                    <T>(still going)</T>
                  </span>
                )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function CompanyOverview({
  plan,
  facts,
  past,
  now,
  lastVisit,
  items,
  away,
  onOpenItem,
  onPast,
}: {
  plan: Plan;
  facts: PlanFacts;
  past: readonly PastDay<Workspace, Thread>[];
  now: number;
  lastVisit: number;
  items: readonly Item[];
  away: Away;
  onOpenItem: (key: string) => void;
  onPast: () => void;
}) {
  const gt = useGT();
  const dayLabel = useDayLabel(now);
  const { groupKey } = plan;
  const obstacles = facts.horizon.bottlenecks?.trim();
  const recent = past.flatMap((day) => bunch(day.entries.filter(isAchievement), 2)).slice(0, 4);
  // Places need the whole width, for what each of them waits for.
  const wide = facts.pictures.filter(({ picture }) => picture.kind === "units");
  const narrow = facts.pictures.filter(({ picture }) => picture.kind !== "units");
  const isNew = (entry: Entry) => lastVisit > 0 && entry.at > lastVisit;

  return (
    <>
      {(facts.numbers.length > 0 || wide.length > 0 || facts.notes) && (
        <Section
          title={gt`Where ${{ company: plan.companyName }} is`}
          about={gt`Where the company is`}
          groupKey={groupKey}
          aside={
            facts.updated !== null && (
              <span>{gt`Plan updated: ${{ day: dayLabel(facts.updated) }}`}</span>
            )
          }
        >
          <Numbers facts={facts} />
          {wide.map((drawn) => (
            <div key={drawn.says} className="pt-4" data-about={drawn.says}>
              <Drawn drawn={drawn} />
            </div>
          ))}
          {facts.notes && (
            <div className="max-w-prose pt-1 text-muted-foreground">
              <FounderMarkdown
                text={facts.notes}
                project={plan.primarySpace?.project}
                documentPath="lead/PLAN.md"
              />
            </div>
          )}
        </Section>
      )}

      {/* In pairs, so a company without goals or dates leaves no hole. */}
      <div className="grid gap-x-10 gap-y-9 @3xl:grid-cols-2">
        {narrow.map((drawn) => (
          <div key={drawn.says} data-about={drawn.says} data-company={groupKey}>
            <Drawn drawn={drawn} />
          </div>
        ))}
        {facts.goals && (
          <Section
            title={gt`Goals for the next two months`}
            about={gt`Two-month goals`}
            groupKey={groupKey}
          >
            <Goals facts={facts} />
          </Section>
        )}
        {obstacles && (
          <Section
            title={gt`What is in the way`}
            about={gt`What is in the way`}
            groupKey={groupKey}
          >
            <ul>
              {facts.blockers?.map((blocker) => (
                <BlockerRow
                  key={blocker.title}
                  blocker={blocker}
                  plan={plan}
                  items={items}
                  away={away}
                  onOpenItem={onOpenItem}
                />
              ))}
            </ul>
            {!facts.blockers && (
              <FounderMarkdown text={obstacles} project={plan.primarySpace?.project} />
            )}
          </Section>
        )}
        {facts.steps.length > 0 && (
          <Section
            title={gt`Next two weeks`}
            about={gt`Two-week plan`}
            groupKey={groupKey}
            aside={
              facts.planUrl && (
                <a
                  className="inline-flex items-center gap-1 hover:text-foreground"
                  href={facts.planUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <T>The whole plan is in ClickUp</T>
                  <ExternalLinkIcon className="size-3.5" />
                </a>
              )
            }
          >
            <Steps steps={facts.steps} now={now} />
          </Section>
        )}
        <Section
          title={gt`Just finished`}
          aside={
            <Button size="xs" variant="ghost-muted" onClick={onPast}>
              <T>See everything</T>
              <ArrowRightIcon />
            </Button>
          }
        >
          {recent.length === 0 ? (
            <p className="text-muted-foreground">
              <T>No results written down yet. See everything for the agents' runs.</T>
            </p>
          ) : (
            <ul className="space-y-2.5">
              {recent.map(({ entry, more }) => (
                <li key={entry.key} className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0 leading-snug">
                    <span className="line-clamp-2">
                      {entry.mail && entry.row?.operation
                        ? gt`Email sent: ${{ subject: entry.title }}`
                        : entry.kind === "released"
                          ? gt`Released without you: ${{ what: entry.title }}`
                          : entry.title}
                      {isNew(entry) && (
                        <Badge variant="info" size="sm" className="ml-2">
                          <T>New</T>
                        </Badge>
                      )}
                    </span>
                    {more.length > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {gt`+ ${{ n: more.length }} more from ${{ team: entry.note ?? "" }}`}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {dayOffset(entry.at, now) === 0 ? clockTime(entry.at) : dayLabel(entry.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}

/** One company among several: how far it is, what is stuck, what it last achieved. */
function CompanyCard({
  plan,
  facts,
  spaces,
  past,
  now,
  onOpen,
}: {
  plan: Plan;
  facts: PlanFacts;
  spaces: readonly Workspace[];
  past: readonly PastDay<Workspace, Thread>[];
  now: number;
  onOpen: () => void;
}) {
  const gt = useGT();
  const duration = useDuration();
  const jobs = selectActiveJobs(spaces).length;
  const last = past
    .flatMap((day) => day.entries)
    .find((entry) => entry.groupKey === plan.groupKey && isAchievement(entry));
  const blocker = facts.blockers?.find((b) => b.owner === "you") ?? facts.blockers?.[0];
  return (
    <article
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-border p-4"
      data-company={plan.groupKey}
      data-about={plan.companyName}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h2 className="text-lg font-semibold tracking-tight">{plan.companyName}</h2>
          <span className={muted}>
            {jobs === 0
              ? gt`no agents working`
              : jobs === 1
                ? gt`1 job running`
                : gt`${{ n: jobs }} jobs running`}
          </span>
        </div>
        <Button size="sm" variant="outline" onClick={onOpen}>
          <T>Open</T>
          <ArrowRightIcon />
        </Button>
      </div>
      {facts.numbers.length > 0 && <Numbers facts={facts} compact />}
      {facts.pictures[0] ? (
        <Drawn drawn={facts.pictures[0]} compact />
      ) : facts.goals ? (
        <Goals facts={facts} compact />
      ) : facts.steps.length > 0 ? (
        <Steps
          steps={facts.steps
            .filter((step) => step.status !== "done" && (step.at ?? now) >= now - 86_400_000)
            .slice(0, 4)}
          now={now}
        />
      ) : (
        facts.numbers.length === 0 && (
          <p className="leading-snug text-muted-foreground">
            {facts.planUrl
              ? gt`Its plan is kept in ClickUp`
              : facts.direction || gt`No plan written yet`}
          </p>
        )
      )}
      <dl className="mt-auto space-y-1.5 border-t border-border pt-3 text-xs">
        {blocker && (
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-muted-foreground">
              <T>In the way</T>
            </dt>
            <dd className="line-clamp-2 min-w-0">{blocker.title}</dd>
          </div>
        )}
        <div className="flex gap-3">
          <dt className="w-16 shrink-0 text-muted-foreground">
            <T>Latest</T>
          </dt>
          <dd className="line-clamp-2 min-w-0">
            {!last
              ? gt`No results written down yet`
              : last.kind === "released"
                ? gt`Released without you: ${{ what: last.title }}`
                : last.title}
            {last && (
              <span className="text-muted-foreground">
                {" "}
                · {gt`${{ time: duration(now - last.at) }} ago`}
              </span>
            )}
          </dd>
        </div>
      </dl>
    </article>
  );
}

export function Overview({
  plans,
  spaces,
  items,
  away,
  past,
  focused,
  now,
  lastVisit,
  onOpenItem,
  onOpenCompany,
  onPast,
}: {
  plans: readonly Plan[];
  spaces: readonly Workspace[];
  items: readonly Item[];
  away: Away;
  past: readonly PastDay<Workspace, Thread>[];
  focused: boolean;
  now: number;
  lastVisit: number;
  onOpenItem: (key: string) => void;
  onOpenCompany: (groupKey: string) => void;
  onPast: () => void;
}) {
  const plan = focused ? plans[0] : undefined;
  const { stopped, stoppedLeads } = splitFirst(items);
  const standstills = (
    <Standstills items={stopped} leads={stoppedLeads} showCompany={!focused} onOpen={onOpenItem} />
  );
  return (
    <div className="space-y-9">
      {stoppedLeads && standstills}
      <StartHere
        items={items}
        elsewhere={asksElsewhere(plans)}
        showCompany={!focused}
        now={now}
        onOpen={onOpenItem}
      />
      {!stoppedLeads && standstills}
      <TurnedOut past={past} showCompany={!focused} now={now} onPast={onPast} />

      {plan ? (
        <CompanyOverview
          plan={plan}
          facts={readPlan(plan, now)}
          past={past}
          now={now}
          lastVisit={lastVisit}
          items={items}
          away={away}
          onOpenItem={onOpenItem}
          onPast={onPast}
        />
      ) : (
        <div className="grid gap-4 @3xl:grid-cols-2">
          {plans.map((company) => (
            <CompanyCard
              key={company.groupKey}
              plan={company}
              facts={readPlan(company, now)}
              spaces={spaces.filter((space) => space.groupKey === company.groupKey)}
              past={past}
              now={now}
              onOpen={() => onOpenCompany(company.groupKey)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
