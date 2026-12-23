import type { ScheduledTask } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, ExternalLinkIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  capitalize,
  dayOffset,
  findVisual,
  numbersBesidesGoals,
  firstProse,
  parseBlockers,
  planDate,
  sharesSubject,
  type Blocker,
  type PastDay,
  type PastEntry,
} from "./board";
import type { Workspace } from "./Dashboard";
import { parseThreeHorizonPlan } from "./decisions";
import { CommentButton } from "./Feedback";
import {
  groupByNeed,
  ItemMark,
  itemTitle,
  useNeedKinds,
  useReasonLabel,
  waitingSince,
} from "./needs";
import { parseAuthority } from "./records";
import { selectActiveJobs, type AttentionItem, type CompanyPlanSummary } from "./scope";
import {
  clockTime,
  FounderMarkdown,
  muted,
  OpenThread,
  useDayLabel,
  useDuration,
  type Thread,
} from "./shared";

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
  return entry.kind === "result" || entry.kind === "out";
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
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          {aside}
          {about && groupKey && <CommentButton about={about} groupKey={groupKey} />}
        </div>
      </div>
      {children}
    </section>
  );
}

/** What waits for him, one column per kind of attention, each row opening that item. */
function NeedColumns({
  items,
  showCompany,
  now,
  onOpen,
}: {
  items: readonly Item[];
  showCompany: boolean;
  now: number;
  onOpen: (key: string) => void;
}) {
  const kinds = useNeedKinds();
  const duration = useDuration();
  const reasonLabel = useReasonLabel();
  return (
    <div className="grid gap-px overflow-hidden rounded-xl border border-border bg-border @4xl:auto-cols-fr @4xl:grid-flow-col">
      {groupByNeed(items).map((group) => {
        const { label, hint, Icon, tint } = kinds[group.need];
        return (
          <section key={group.need} aria-label={label} className="min-w-0 bg-card">
            <div className="flex items-start gap-2.5 px-4 pt-3.5 pb-2">
              <Icon className={`mt-0.5 size-4 shrink-0 ${tint}`} aria-hidden />
              <div className="min-w-0">
                <h3 className="font-semibold">
                  {label} <span className="tabular-nums">{group.items.length}</span>
                </h3>
                <p className={muted}>{hint}</p>
              </div>
            </div>
            <ul className="pb-2">
              {group.items.slice(0, 4).map((item) => {
                const since = waitingSince(item);
                const due = reasonLabel(item.reason);
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => onOpen(item.key)}
                      className="flex w-full items-start gap-2.5 px-4 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    >
                      <ItemMark item={item} />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 leading-snug">{itemTitle(item)}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {due && <span className="font-medium text-warning">{due} · </span>}
                          {showCompany && `${item.companyName}${since ? " · " : ""}`}
                          {since !== null && duration(now - since)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {group.items.length > 4 && (
                <li className="px-4 py-1.5">
                  <button
                    type="button"
                    className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    onClick={() => onOpen(group.items[4]!.key)}
                  >
                    + {group.items.length - 4} <T>more</T>
                  </button>
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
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

/** The one line he reads first, with the one thing to do next. */
function Headline({
  items,
  elsewhere,
  now,
  onStart,
}: {
  items: readonly Item[];
  elsewhere: ReturnType<typeof asksElsewhere>;
  now: number;
  onStart: () => void;
}) {
  const gt = useGT();
  const duration = useDuration();
  const oldest = Math.min(...items.map((item) => waitingSince(item) ?? Infinity));
  const first = items[0];
  const held = first?.kind === "decision" ? first.holdsBack : 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">
          {items.length === 0
            ? elsewhere.length > 0
              ? gt`Nothing waits for you here`
              : gt`Nothing needs you`
            : items.length === 1
              ? gt`1 thing needs you`
              : gt`${{ n: items.length }} things need you`}
        </h1>
        <p className="mt-0.5 flex flex-wrap gap-x-4 text-muted-foreground">
          {Number.isFinite(oldest) && (
            <span>{gt`The oldest has waited ${{ time: duration(now - oldest) }}`}</span>
          )}
          {elsewhere.map((entry) => (
            <ElsewhereLink key={entry.plan.groupKey} {...entry} />
          ))}
        </p>
      </div>
      {first && (
        <div className="flex items-center gap-4">
          {held > 0 && (
            <span className="text-muted-foreground">
              {held === 1
                ? gt`The first holds back 1 more`
                : gt`The first holds back ${{ n: held }} more`}
            </span>
          )}
          <Button size="lg" onClick={onStart}>
            <T>Start with the first</T>
            <ArrowRightIcon />
          </Button>
        </div>
      )}
    </div>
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
                <span className={compact ? "font-semibold" : "text-base font-semibold"}>
                  {row.value}
                </span>
                <span className="text-muted-foreground"> / {row.max}</span>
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

function BlockerRow({
  blocker,
  groupKey,
  items,
  onOpenItem,
}: {
  blocker: Blocker;
  groupKey: string;
  items: readonly Item[];
  onOpenItem: (key: string) => void;
}) {
  const gt = useGT();
  // The plan says when its answer is on this board. Only the board knows which questions are left.
  const askedHere = /\bneeds you\b/i.test(blocker.unblocks ?? "");
  const related = items.filter((item) =>
    sharesSubject(
      blocker,
      [
        itemTitle(item),
        ...(item.kind === "decision" && item.entry.decision.artifact?.type === "post"
          ? item.entry.decision.artifact.platforms
          : []),
      ].join(" "),
      item.companyName,
    ),
  );
  const first = related[0] ?? items[0];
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
          <Badge variant={blocker.owner === "you" ? "warning" : "secondary"}>
            {blocker.owner === "you" ? <T>You</T> : <T>Agents</T>}
          </Badge>
        </span>
        <span className="min-w-0 flex-1 leading-snug">{blocker.title}</span>
        <ChevronDownIcon
          className={`mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-2 pb-3 pl-17 text-muted-foreground">
          <p>{blocker.detail}</p>
          {blocker.unblocks && (
            <p>
              <span className="text-foreground">
                <T>What ends it:</T>
              </span>{" "}
              {blocker.unblocks}
            </p>
          )}
          {askedHere && first ? (
            <Button size="sm" variant="outline" onClick={() => onOpenItem(first.key)}>
              {related.length === 0
                ? gt`Open Needs you`
                : related.length === 1
                  ? gt`Go to the question`
                  : gt`Go to the ${{ n: related.length }} questions`}
            </Button>
          ) : askedHere ? (
            <p className="text-foreground">
              <T>You have answered everything here. The agents take it on.</T>
            </p>
          ) : (
            <CommentButton about={blocker.title} groupKey={groupKey}>
              <T>Write to the agents about this</T>
            </CommentButton>
          )}
        </div>
      )}
    </li>
  );
}

function upcoming(facts: PlanFacts, plan: Plan, tasks: readonly ScheduledTask[], now: number) {
  if (facts.steps.length) return facts.steps;
  const roots = new Set(plan.members.map((member) => member.project.id as string));
  return tasks
    .flatMap((task) => {
      const at = Date.parse(task.nextRunAt ?? "");
      return task.enabled && roots.has(task.projectId) && Number.isFinite(at) && at > now
        ? [{ status: "next" as const, date: "", event: capitalize(task.title), at }]
        : [];
    })
    .toSorted((a, b) => a.at - b.at)
    .slice(0, 5);
}

function Steps({ steps, now }: { steps: ReturnType<typeof upcoming>; now: number }) {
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
              {step.event}
              {step.status === "done" && (
                <CheckIcon className="ml-1.5 inline size-3.5 text-success" aria-label={gt`Done`} />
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
  spaces,
  tasks,
  past,
  now,
  lastVisit,
  items,
  onOpenItem,
  onPast,
}: {
  plan: Plan;
  facts: PlanFacts;
  spaces: readonly Workspace[];
  tasks: readonly ScheduledTask[];
  past: readonly PastDay<Workspace, Thread>[];
  now: number;
  lastVisit: number;
  items: readonly Item[];
  onOpenItem: (key: string) => void;
  onPast: () => void;
}) {
  const gt = useGT();
  const duration = useDuration();
  const dayLabel = useDayLabel(now);
  const { groupKey } = plan;
  const jobs = selectActiveJobs(spaces);
  const obstacles = facts.horizon.bottlenecks?.trim();
  const steps = upcoming(facts, plan, tasks, now);
  const recent = past
    .flatMap((day) => day.entries)
    .filter(isAchievement)
    .slice(0, 5);
  const isNew = (entry: Entry) => lastVisit > 0 && entry.at > lastVisit;

  return (
    <>
      {facts.numbers.length > 0 && (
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
          <dl className="grid grid-cols-2 gap-x-10 gap-y-4 @3xl:auto-cols-fr @3xl:grid-flow-col">
            {facts.numbers.map((row) => (
              <div key={row.label}>
                <dt className={muted}>{row.label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{row.value}</dd>
                {row.note && <dd className={muted}>{row.note}</dd>}
              </div>
            ))}
          </dl>
        </Section>
      )}

      {(facts.goals || obstacles) && (
        <div className="grid gap-x-10 gap-y-9 @3xl:grid-cols-2">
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
                    groupKey={groupKey}
                    items={items}
                    onOpenItem={onOpenItem}
                  />
                ))}
              </ul>
              {!facts.blockers && (
                <FounderMarkdown text={obstacles} project={plan.primarySpace?.project} />
              )}
            </Section>
          )}
        </div>
      )}

      <div className="grid gap-x-10 gap-y-9 @3xl:grid-cols-2">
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
              {recent.map((entry) => (
                <li key={entry.key} className="flex items-baseline justify-between gap-4">
                  <span className="line-clamp-2 min-w-0 leading-snug">
                    {entry.kind === "out" && entry.row?.operation
                      ? gt`Email sent: ${{ subject: entry.title }}`
                      : entry.title}
                    {isNew(entry) && (
                      <Badge variant="info" size="sm" className="ml-2">
                        <T>New</T>
                      </Badge>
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
        {steps.length > 0 && (
          <Section
            title={facts.steps.length ? gt`Next two weeks` : gt`Coming up`}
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
            <Steps steps={steps} now={now} />
          </Section>
        )}
      </div>

      <Section title={gt`Working now`}>
        {jobs.length === 0 ? (
          <p className="text-muted-foreground">
            <T>No agents are working right now.</T>
          </p>
        ) : (
          <ul className="flex flex-wrap gap-x-10 gap-y-2.5">
            {jobs.map((job) => (
              <li
                key={`${job.thread.environmentId}:${job.thread.id}`}
                className="flex min-w-0 items-baseline gap-2.5"
              >
                <span
                  className="size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-success"
                  aria-hidden
                />
                <OpenThread thread={job.thread} title={job.thread.title} inline />
                {job.startedAt && (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {duration(now - Date.parse(job.startedAt))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

/** One company among several: how far it is, what is stuck, what it last achieved. */
function CompanyRow({
  plan,
  facts,
  items,
  spaces,
  past,
  now,
  onOpen,
}: {
  plan: Plan;
  facts: PlanFacts;
  items: readonly Item[];
  spaces: readonly Workspace[];
  past: readonly PastDay<Workspace, Thread>[];
  now: number;
  onOpen: () => void;
}) {
  const gt = useGT();
  const kinds = useNeedKinds();
  const duration = useDuration();
  const jobs = selectActiveJobs(spaces).length;
  const last = past
    .flatMap((day) => day.entries)
    .find((entry) => entry.groupKey === plan.groupKey && isAchievement(entry));
  const blocker = facts.blockers?.find((b) => b.owner === "you") ?? facts.blockers?.[0];
  const [elsewhere] = asksElsewhere([plan]);
  return (
    <article
      className="border-t border-border py-5 first:border-t-0 first:pt-0"
      data-company={plan.groupKey}
      data-about={plan.companyName}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold tracking-tight">{plan.companyName}</h3>
          <p className="mt-0.5 max-w-3xl text-muted-foreground">
            {jobs === 0
              ? gt`No agents are working right now`
              : jobs === 1
                ? gt`1 job is running`
                : gt`${{ n: jobs }} jobs are running`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <CommentButton about={plan.companyName} groupKey={plan.groupKey} />
          <Button size="sm" variant="outline" onClick={onOpen}>
            <T>Open</T>
            <ArrowRightIcon />
          </Button>
        </div>
      </div>
      <div className="mt-4 grid gap-x-8 gap-y-5 @3xl:grid-cols-3">
        <div className="space-y-1.5">
          <h4 className={muted}>
            <T>Needs you</T>
          </h4>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {groupByNeed(items).map((group) => {
              const { label, Icon, tint } = kinds[group.need];
              return (
                <span key={group.need} className="inline-flex items-center gap-1.5">
                  <Icon className={`size-4 ${tint}`} aria-hidden />
                  {label} {group.items.length}
                </span>
              );
            })}
            {elsewhere ? (
              <a
                href={elsewhere.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 underline decoration-border underline-offset-2 hover:decoration-foreground"
              >
                <T>Look in ClickUp</T>
                <ExternalLinkIcon className="size-3.5" />
              </a>
            ) : (
              items.length === 0 && <T>Nothing</T>
            )}
          </div>
          {blocker && (
            <p className="leading-snug text-muted-foreground">
              {gt`In the way: ${{ what: blocker.title }}`}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <h4 className={muted}>
            {facts.goals ? gt`Goals` : facts.planUrl ? gt`Plan` : gt`What it is for`}
          </h4>
          {facts.goals ? (
            <Goals facts={facts} compact />
          ) : (
            <p className="leading-snug">
              {facts.planUrl ? gt`Kept in ClickUp` : facts.direction || gt`Not written yet`}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <h4 className={muted}>
            {last ? gt`Latest, ${{ time: duration(now - last.at) }} ago` : gt`Latest`}
          </h4>
          <p className="leading-snug">{last ? last.title : gt`No results written down yet`}</p>
        </div>
      </div>
    </article>
  );
}

export function Overview({
  plans,
  spaces,
  items,
  past,
  tasks,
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
  past: readonly PastDay<Workspace, Thread>[];
  tasks: readonly ScheduledTask[];
  focused: boolean;
  now: number;
  lastVisit: number;
  onOpenItem: (key: string) => void;
  onOpenCompany: (groupKey: string) => void;
  onPast: () => void;
}) {
  const gt = useGT();
  const plan = focused ? plans[0] : undefined;
  return (
    <div className="space-y-9">
      <div className="space-y-5">
        <Headline
          items={items}
          elsewhere={asksElsewhere(plans)}
          now={now}
          onStart={() => items[0] && onOpenItem(items[0].key)}
        />
        {items.length > 0 && (
          <NeedColumns items={items} showCompany={!focused} now={now} onOpen={onOpenItem} />
        )}
      </div>

      {plan ? (
        <CompanyOverview
          plan={plan}
          facts={readPlan(plan, now)}
          spaces={spaces}
          tasks={tasks}
          past={past}
          now={now}
          lastVisit={lastVisit}
          items={items}
          onOpenItem={onOpenItem}
          onPast={onPast}
        />
      ) : (
        <Section title={gt`Your companies`}>
          {plans.map((company) => (
            <CompanyRow
              key={company.groupKey}
              plan={company}
              facts={readPlan(company, now)}
              items={items.filter((item) => item.groupKey === company.groupKey)}
              spaces={spaces.filter((space) => space.groupKey === company.groupKey)}
              past={past}
              now={now}
              onOpen={() => onOpenCompany(company.groupKey)}
            />
          ))}
        </Section>
      )}
    </div>
  );
}
