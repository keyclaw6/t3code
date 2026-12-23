import { reportedScheduledRunStatus, type ScheduledTask } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { AlertTriangleIcon, ChevronDownIcon, ExternalLinkIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { ruleItems, type RuleItem } from "./board";
import type { Workspace } from "./Dashboard";
import { plainDisplayText } from "./decisions";
import { CommentButton } from "./Feedback";
import { readPlan, Section } from "./Overview";
import { parseAuthority, parsePlan } from "./records";
import { selectActiveJobs, type CompanyPlanSummary } from "./scope";
import { FounderMarkdown, muted, OpenThread, useDayLabel, clockTime, type Thread } from "./shared";

type Plan = CompanyPlanSummary<Workspace>;
type View = "plan" | "teams" | "rules";

function Doc({ plan, text, path }: { plan: Plan; text: string; path: string }) {
  const project = plan.primarySpace?.project;
  return project ? (
    <div className="max-w-prose">
      <FounderMarkdown text={text} project={project} documentPath={path} />
    </div>
  ) : null;
}

function More({
  title,
  plan,
  sections,
  path,
}: {
  title: string;
  plan: Plan;
  sections: readonly { readonly title: string; readonly body: string }[];
  path: string;
}) {
  if (!sections.length) return null;
  return (
    <details className="border-t border-border pt-4">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        {title}
      </summary>
      <div className="mt-4 space-y-5">
        {sections.map((section) => (
          <div key={section.title} className="space-y-1.5" data-about={section.title}>
            <h3 className="font-semibold">{section.title}</h3>
            <Doc plan={plan} text={section.body} path={path} />
          </div>
        ))}
      </div>
    </details>
  );
}

function PlanView({ plan, now }: { plan: Plan; now: number }) {
  const gt = useGT();
  const { groupKey, missions } = plan;
  const { horizon, planUrl } = readPlan(plan, now);
  const file = "lead/PLAN.md";
  const legacy = horizon.isThreeHorizon ? [] : parsePlan(plan.plan ?? "");
  const vision = plan.plan ? "" : (plan.vision ?? "").replace(/^# [^\n]+\n+/, "");
  const part = (title: string, body: string | null, className?: string) =>
    body && (
      <Section title={title} about={title} groupKey={groupKey} className={className}>
        <Doc plan={plan} text={body} path={file} />
      </Section>
    );
  return (
    <div className="space-y-9">
      {planUrl && (
        <p>
          <a
            className="inline-flex items-center gap-1.5 underline decoration-border underline-offset-2 hover:decoration-foreground"
            href={planUrl}
            target="_blank"
            rel="noreferrer noopener"
          >
            <T>The live business plan is in ClickUp</T>
            <ExternalLinkIcon className="size-3.5" />
          </a>
        </p>
      )}
      <div className="grid items-start gap-x-10 gap-y-9 @3xl:grid-cols-2">
        {part(gt`Direction`, horizon.direction)}
        {part(gt`What is in the way`, horizon.bottlenecks)}
      </div>
      {(horizon.twoMonth || horizon.twoWeek) && (
        <div className="grid items-start gap-x-10 gap-y-9 @3xl:grid-cols-2">
          {part(gt`Next two weeks`, horizon.twoWeek)}
          {part(gt`Next two months`, horizon.twoMonth)}
        </div>
      )}
      {missions.length > 0 && (
        <Section title={gt`Big jobs under way`}>
          <ul className="space-y-5">
            {missions.map(({ mission, thread }) => (
              <li key={mission.slug} data-company={groupKey} data-about={mission.title}>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">{mission.title}</h3>
                  {thread && <OpenThread thread={thread} />}
                </div>
                <Doc plan={plan} text={mission.now || mission.outcome} path={mission.path} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {legacy.map((section) => (
        <Section
          key={section.title}
          title={section.title}
          about={section.title}
          groupKey={groupKey}
        >
          <Doc plan={plan} text={section.body} path={file} />
        </Section>
      ))}
      {vision && !planUrl && (
        <Section title={gt`Vision`} about={gt`Vision`} groupKey={groupKey}>
          <Doc
            plan={plan}
            text={vision.split(/^## /m)[0]!.replace(/^>.*$/gm, "")}
            path="VISION.md"
          />
        </Section>
      )}
      <More
        title={gt`Customers, positioning and channels`}
        plan={plan}
        sections={parsePlan(plan.goToMarket ?? "")}
        path="lead/go-to-market.md"
      />
      <More title={gt`Other plan notes`} plan={plan} sections={horizon.extras} path={file} />
    </div>
  );
}

function useSchedule(now: number) {
  const gt = useGT();
  const dayLabel = useDayLabel(now);
  return (task: ScheduledTask) => {
    const next = Date.parse(task.nextRunAt ?? "");
    return Number.isFinite(next)
      ? `${dayLabel(next)} ${clockTime(next)}`
      : task.schedule.type === "webhook"
        ? gt`When something happens`
        : gt`Not planned`;
  };
}

function TeamsView({
  plan,
  spaces,
  tasks,
  now,
  onPast,
}: {
  plan: Plan;
  spaces: readonly Workspace[];
  tasks: readonly ScheduledTask[];
  now: number;
  onPast: (search: string) => void;
}) {
  const gt = useGT();
  const schedule = useSchedule(now);
  const { groupKey, departments } = plan;
  const projects = new Set(plan.members.map((member) => member.project.id as string));
  const mine = tasks.filter((task) => projects.has(task.projectId));
  // Switched off is a choice somebody made, not a fault. Only a routine that should run and did
  // not is worth his eye.
  const running = mine
    .filter((task) => task.enabled)
    .toSorted((a, b) => (a.nextRunAt ?? "~").localeCompare(b.nextRunAt ?? "~"));
  const off = mine.length - running.length;
  const threads = new Map(
    spaces.flatMap((s) => s.threads.map((t) => [t.id as string, t] as const)),
  );
  const { jobs } = selectActiveJobs(spaces);
  const failing = running.filter((task) => reportedScheduledRunStatus(task) === "failed");
  const dayLabel = useDayLabel(now);
  const told = [
    ...new Map(
      spaces.flatMap((space) =>
        (space.files?.happened ?? []).map((line) => [`${line.at}:${line.what}`, line] as const),
      ),
    ).values(),
  ].toSorted((a, b) => b.at - a.at);
  return (
    <div className="space-y-9">
      <Section title={gt`Working now`}>
        {jobs.length === 0 ? (
          <p className="text-muted-foreground">
            <T>No agents are working right now.</T>
          </p>
        ) : (
          <ul className="space-y-2">
            {jobs.map((job) => (
              <li key={job.thread.id} className="flex items-baseline justify-between gap-3">
                <OpenThread thread={job.thread} title={job.thread.title} inline />
                {job.subagentCount > 0 && (
                  <span className={muted}>
                    {job.subagentCount === 1
                      ? gt`with 1 helper`
                      : gt`with ${{ n: job.subagentCount }} helpers`}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {departments.length > 0 && (
        <Section title={gt`Departments`}>
          <div className="grid items-start gap-x-10 gap-y-6 @3xl:grid-cols-2">
            {departments.map((department) => {
              const results = told
                .filter((line) => line.by.toLowerCase() === department.name.toLowerCase())
                .slice(0, 3);
              const next = running.find(
                (task) => task.nextRunAt && task.title.toLowerCase().includes(department.slug),
              );
              return (
                <article
                  key={department.slug}
                  className="min-w-0 space-y-2 border-t border-border pt-3"
                  data-company={groupKey}
                  data-about={department.name}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold">{department.name}</h3>
                    <span className="flex items-center gap-1">
                      <Button
                        size="xs"
                        variant="ghost-muted"
                        onClick={() => onPast(department.name)}
                      >
                        <T>All results</T>
                      </Button>
                      <CommentButton about={department.name} groupKey={groupKey} />
                    </span>
                  </div>
                  {results.length > 0 ? (
                    <ul className="space-y-1.5">
                      {results.map((line) => (
                        <li
                          key={`${line.at}:${line.what}`}
                          className="flex items-baseline justify-between gap-3"
                        >
                          <span className="leading-snug">{line.what}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {dayLabel(line.at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground">
                      <T>No results written down yet.</T>
                    </p>
                  )}
                  {next && (
                    <p className="text-xs text-muted-foreground">
                      {gt`Works again: ${{ when: schedule(next) }}`}
                    </p>
                  )}
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                      <T>The department's own notes</T>
                    </summary>
                    <div className="mt-3 space-y-4">
                      {department.sections.map((section) => (
                        <div key={section.title}>
                          <h4 className="font-semibold">{section.title}</h4>
                          <Doc
                            plan={plan}
                            text={section.body}
                            path={`departments/${department.slug}/STATE.md`}
                          />
                        </div>
                      ))}
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
        </Section>
      )}

      {mine.length > 0 && (
        <Section
          title={gt`Routines`}
          aside={off > 0 && <span>{gt`${{ n: off }} switched off`}</span>}
        >
          <div className="space-y-3">
            {failing.map((task) => (
              <p key={task.id} className="flex items-center gap-2">
                <AlertTriangleIcon className="size-4 shrink-0 text-warning" />
                {gt`${{ routine: task.title }} failed last time`}
              </p>
            ))}
            <details>
              <summary className="cursor-pointer">{gt`${{ n: running.length }} are on`}</summary>
              <ul className="mt-3">
                {running.map((task) => {
                  const thread = threads.get(task.threadId ?? "") as Thread | undefined;
                  return (
                    <li
                      key={task.id}
                      className="flex items-baseline justify-between gap-4 border-t border-border/70 py-2"
                    >
                      <span className="min-w-0">
                        {thread ? (
                          <OpenThread thread={thread} title={task.title} inline />
                        ) : (
                          task.title
                        )}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {schedule(task)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          </div>
        </Section>
      )}
    </div>
  );
}

interface Rules {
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
  // "The earlier rules in DECISIONS.md … wait for him" sits under what agents decide, but is his.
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

function readRules(authority: string): Rules {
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

function RuleList({ items }: { items: readonly RuleItem[] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.title} className="border-t border-border/70 py-2 first:border-t-0 first:pt-0">
          {item.detail ? (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-2 leading-snug">
                {item.title}
                <ChevronDownIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
            </details>
          ) : (
            <p className="leading-snug">{item.title}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function RulesView({ plan }: { plan: Plan }) {
  const gt = useGT();
  const { authority, nonGoals, timedLanes, groupKey } = plan;
  const { sections } = parseAuthority(authority ?? "");
  const rules = readRules(authority ?? "");
  const limitUnset = /^not (?:yet )?set/i.test(rules.spendingAllowance ?? "");
  if (!authority) {
    return (
      <p className="text-muted-foreground">
        <T>This company has no written rules yet about what agents may do alone.</T>
      </p>
    );
  }
  return (
    <div className="space-y-9">
      <div className="grid items-start gap-x-8 gap-y-9 @3xl:grid-cols-3">
        <Section title={gt`Agents decide`} about={gt`What agents decide`} groupKey={groupKey}>
          <RuleList items={ruleItems(rules.agentsDecide)} />
        </Section>
        <Section
          title={gt`Goes out without you`}
          about={gt`What goes out without you`}
          groupKey={groupKey}
        >
          <RuleList items={ruleItems(rules.goesOutAlone)} />
        </Section>
        <Section title={gt`Waits for you`} about={gt`What waits for you`} groupKey={groupKey}>
          <RuleList
            items={[...ruleItems(rules.waitsForYou), ...ruleItems(rules.reservedExceptions)]}
          />
        </Section>
      </div>

      {rules.spendingAllowance && (
        <Section title={gt`Monthly spending limit`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1">
              {limitUnset ? (
                <T>Not set, so agents ask you about every payment.</T>
              ) : (
                plainDisplayText(rules.spendingAllowance)
              )}
            </p>
            <CommentButton
              about={gt`Monthly spending limit`}
              groupKey={groupKey}
              text={gt`Agents may spend up to … kr. a month without asking me.`}
            >
              {limitUnset ? <T>Set a limit</T> : <T>Change the limit</T>}
            </CommentButton>
          </div>
        </Section>
      )}

      {nonGoals && nonGoals.length > 0 && (
        <Section
          title={gt`You said never`}
          about={gt`What you said never to do`}
          groupKey={groupKey}
        >
          <RuleList
            items={nonGoals.map((goal) => ({
              title: goal.title,
              detail: goal.said ? `“${goal.said}”` : (goal.decision ?? ""),
            }))}
          />
        </Section>
      )}

      {timedLanes.length > 0 && (
        <Section title={gt`Goes out by itself after a wait`}>
          <RuleList
            items={timedLanes.map((lane) => ({
              title: gt`${{ lane: lane.lane.replaceAll("-", " ") }}, after ${{ n: lane.minHours }} hours`,
              detail: lane.covers,
            }))}
          />
        </Section>
      )}

      <More
        title={gt`The full rules, word for word`}
        plan={plan}
        sections={sections}
        path="AUTHORITY.md"
      />
    </div>
  );
}

/** Everything about one company that does not need him today: its plan, its teams, its rules. */
export function Company({
  plan,
  spaces,
  tasks,
  now,
  onPast,
}: {
  plan: Plan;
  spaces: readonly Workspace[];
  tasks: readonly ScheduledTask[];
  now: number;
  onPast: (search: string) => void;
}) {
  const gt = useGT();
  const [view, setView] = useState<View>("plan");
  const views: readonly (readonly [View, string])[] = [
    ["plan", gt`Plan`],
    ["teams", gt`Teams`],
    ["rules", gt`Rules`],
  ];
  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="group" aria-label={gt`Show`}>
          {views.map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={view === id ? "secondary" : "ghost-muted"}
              aria-pressed={view === id}
              onClick={() => setView(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        {plan.leadThread && (
          <OpenThread thread={plan.leadThread} title={gt`Talk to the lead agent`} />
        )}
      </div>
      {view === "plan" ? (
        <PlanView plan={plan} now={now} />
      ) : view === "teams" ? (
        <TeamsView plan={plan} spaces={spaces} tasks={tasks} now={now} onPast={onPast} />
      ) : (
        <RulesView plan={plan} />
      )}
    </div>
  );
}
