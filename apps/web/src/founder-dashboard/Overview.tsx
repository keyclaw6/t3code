import { T, useGT } from "gt-react";
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, ExternalLinkIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  bunch,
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
import { groupByNeed, ItemFacts, ItemMark, itemTitle, splitFirst, useNeedKinds } from "./needs";
import { parseAuthority } from "./records";
import { selectActiveJobs, type AttentionItem, type CompanyPlanSummary } from "./scope";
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
        <div className="flex items-center gap-1 text-xs text-muted-foreground">{aside}</div>
      </div>
      {children}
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
  const { first, rest } = splitFirst(items);
  const cards = first.length ? first : rest;
  const groups = first.length ? groupByNeed(rest) : [];
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            {items.length === 0
              ? elsewhere.length > 0
                ? gt`Nothing waits for you here`
                : gt`Nothing needs you`
              : first.length
                ? gt`Start with these ${{ n: first.length }}`
                : items.length === 1
                  ? gt`1 thing needs you`
                  : gt`${{ n: items.length }} things need you`}
          </h1>
          {elsewhere.length > 0 && (
            <p className="mt-0.5 flex flex-wrap gap-x-4 text-muted-foreground">
              {elsewhere.map((entry) => (
                <ElsewhereLink key={entry.plan.groupKey} {...entry} />
              ))}
            </p>
          )}
        </div>
        {cards[0] && (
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
                    <ItemMark item={item} />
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
          <span className="mr-1 text-muted-foreground">{gt`Then ${{ n: rest.length }} more:`}</span>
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
  return (
    <dl
      className={
        compact
          ? "grid grid-cols-3 gap-x-4"
          : "grid grid-cols-2 gap-x-10 gap-y-4 @3xl:auto-cols-fr @3xl:grid-flow-col"
      }
    >
      {facts.numbers.slice(0, compact ? 3 : undefined).map((row) => (
        <div key={row.label} className="min-w-0">
          <dt className={muted}>{row.label}</dt>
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
            {blocker.owner === "you" ? (
              <T>You</T>
            ) : blocker.owner === "others" ? (
              <T>Others</T>
            ) : (
              <T>Agents</T>
            )}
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
  past,
  now,
  lastVisit,
  items,
  onOpenItem,
  onPast,
}: {
  plan: Plan;
  facts: PlanFacts;
  past: readonly PastDay<Workspace, Thread>[];
  now: number;
  lastVisit: number;
  items: readonly Item[];
  onOpenItem: (key: string) => void;
  onPast: () => void;
}) {
  const gt = useGT();
  const dayLabel = useDayLabel(now);
  const { groupKey } = plan;
  const obstacles = facts.horizon.bottlenecks?.trim();
  const recent = past.flatMap((day) => bunch(day.entries.filter(isAchievement), 2)).slice(0, 4);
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
          <Numbers facts={facts} />
        </Section>
      )}

      {/* In pairs, so a company without goals or dates leaves no hole. */}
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
                      {entry.kind === "out" && entry.row?.operation
                        ? gt`Email sent: ${{ subject: entry.title }}`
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
      {facts.goals ? (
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
            {last ? last.title : gt`No results written down yet`}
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
  past: readonly PastDay<Workspace, Thread>[];
  focused: boolean;
  now: number;
  lastVisit: number;
  onOpenItem: (key: string) => void;
  onOpenCompany: (groupKey: string) => void;
  onPast: () => void;
}) {
  const plan = focused ? plans[0] : undefined;
  return (
    <div className="space-y-9">
      <StartHere
        items={items}
        elsewhere={asksElsewhere(plans)}
        showCompany={!focused}
        now={now}
        onOpen={onOpenItem}
      />

      {plan ? (
        <CompanyOverview
          plan={plan}
          facts={readPlan(plan, now)}
          past={past}
          now={now}
          lastVisit={lastVisit}
          items={items}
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
