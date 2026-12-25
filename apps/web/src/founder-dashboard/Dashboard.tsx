import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScheduledTask } from "@t3tools/contracts";
import { useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { ArrowLeftIcon, MoreHorizontalIcon, WifiOffIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import type { SidebarProjectGroupMember } from "~/sidebarProjectGrouping";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentIdentities } from "~/state/environments";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { buildPast, EMPTY_ANSWER } from "./board";
import { Company } from "./Company";
import {
  isActiveCoreCompany,
  isOpenDecision,
  parseRecordedLeadThread,
  type CheckoutVcsFacts,
  type CompanyCoreProbe,
} from "./decisions";
import { FeedbackProvider } from "./Feedback";
import {
  clearDecisionSent,
  clearSnooze,
  markDecisionSent,
  readDrafts,
  readLastVisit,
  readSaid,
  readSentReceipts,
  readSnoozes,
  setSnooze,
  writeCheckouts,
  writeDrafts,
  writeLastVisit,
} from "./local";
import { answerKey, isTypingTarget, NeedsYou } from "./NeedsYou";
import { Overview } from "./Overview";
import { Past } from "./Past";
import {
  belongsTo,
  buildAttentionQueue,
  COMPANY,
  findOpenTurns,
  INITIAL_OPERATION_LIMIT,
  keepOrder,
  mergeCompanyPlans,
  mergeDecisions,
  mergeOutboundRows,
  mergePendingItems,
  namedStandstills,
  selectThreads,
  startVisit,
  waiting,
  type Visit,
} from "./scope";
import { OpenTurnReader, type Thread } from "./shared";
import {
  EnvironmentTasksObserver,
  useQuestionCount,
  WorkspaceCoreProbe,
  WorkspaceReader,
  WorkspaceVcsObserver,
  type Files,
} from "./workspace";

export interface Workspace {
  key: string;
  groupKey: string;
  groupName: string;
  project: SidebarProjectGroupMember;
  label: string;
  threads: Thread[];
  waits: Thread[];
  files: Files | null | undefined;
  vcs: CheckoutVcsFacts | null | undefined;
}

type View = "overview" | "needs" | "past" | "company";

const VIEW_KEYS: Readonly<Record<string, View>> = {
  o: "overview",
  n: "needs",
  p: "past",
  c: "company",
};

/** Which checkout of a company to believe first: the main branch, with the fewest commits missing. */
function checkoutAge(vcs: CheckoutVcsFacts | null | undefined): number {
  return vcs ? (vcs.onDefault ? 0 : 10_000) + vcs.behind : 100_000;
}

function displayCompanyName(raw: string): string {
  return /^zynexbot$/i.test(raw) ? "ZynexGroup" : raw;
}

export default function Dashboard() {
  const gt = useGT();
  const router = useRouter();
  const navigate = useNavigate();
  const allGroups = useSidebarProjectGroups().filter(
    (group) => !group.isScratch && !group.archived,
  );
  const [focus, setFocus] = useLocalStorage(COMPANY, "", Schema.String);
  const [view, setView] = useState<View>("overview");
  const [selected, setSelected] = useState<string | null>(null);
  const [pastSearch, setPastSearch] = useState("");
  // Answers he is writing, kept until they are sent, also when the app closes.
  const [answers, setAnswers] = useState(readDrafts);
  // What each open conversation ended on, by the run that ended it. Unknown until read.
  const [questions, setQuestions] = useState<Readonly<Record<string, string | null>>>({});
  // How far back each company's past is read, once he has asked for more.
  const [limits, setLimits] = useState<Readonly<Record<string, number>>>({});
  const [refresh, setRefresh] = useState(0);
  const [probes, setProbes] = useState<Record<string, CompanyCoreProbe>>({});
  const [sources, setSources] = useState<Record<string, Files | null>>({});
  const [vcsByKey, setVcsByKey] = useState<Record<string, CheckoutVcsFacts | null>>({});
  const [tasksByEnv, setTasksByEnv] = useState<Record<string, readonly ScheduledTask[] | null>>({});
  const [snoozes, setSnoozes] = useState<Record<string, number>>(() => readSnoozes());
  const [sentReceipts, setSentReceipts] = useState<Record<string, number>>(() =>
    readSentReceipts(),
  );
  const [said, setSaid] = useState(() => readSaid());
  const [lastVisit] = useState(() => readLastVisit());
  const [now, setNow] = useState(() => Date.now());
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [visits, setVisits] = useState<Readonly<Record<string, Visit>>>({});
  const chordRef = useRef(0);
  const dockRef = useRef<HTMLTextAreaElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);

  const handleRefresh = () => {
    setRefresh((r) => r + 1);
    const ts = Date.now();
    setNow(ts);
    setSnoozes(readSnoozes(ts));
    setSentReceipts(readSentReceipts(ts));
  };

  function show(next: View, item: string | null = null, search = "") {
    setView(next);
    setSelected(item);
    setPastSearch(search);
    pageRef.current?.scrollTo({ top: 0 });
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remember when he last looked, and keep waiting times current
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 60_000);
    const leave = () => writeLastVisit();
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(clock);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- what he has written outlives the app
  useEffect(() => writeDrafts(answers), [answers]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
    const key = event.key.toLowerCase();
    const inChord = Date.now() - chordRef.current < 800;
    chordRef.current = key === "g" ? Date.now() : 0;
    const target = VIEW_KEYS[key];
    if (inChord && target) {
      event.preventDefault();
      show(target);
    } else if (key === "?") {
      event.preventDefault();
      setShortcutsOpen((open) => !open);
    } else if (key === "c" && dockRef.current) {
      event.preventDefault();
      dockRef.current.focus();
    } else if (key === "r") {
      event.preventDefault();
      handleRefresh();
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard shortcuts
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const shells = useQuietThreadShells();
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const environments = useEnvironmentIdentities();

  // Lightweight probe targets: all live non-archived checkouts across all project groups.
  const probeTargets = allGroups.flatMap((group) =>
    group.memberProjects
      .filter((project) => !project.archivedAt && live.has(project.environmentId))
      .map((project) => ({
        key: JSON.stringify([project.environmentId, project.id, project.workspaceRoot]),
        groupKey: group.projectKey,
        project,
      })),
  );

  // Active companies carrying agent-company-core.
  const activeCompanyGroups = allGroups.filter((group) =>
    group.memberProjects.some((project) => {
      if (project.archivedAt || !live.has(project.environmentId)) return false;
      const key = JSON.stringify([project.environmentId, project.id, project.workspaceRoot]);
      const probe = probes[key];
      return Boolean(probe && isActiveCoreCompany(probe));
    }),
  );

  const probesPending = probeTargets.some((t) => probes[t.key] === undefined);

  // Do NOT silently broaden a selected company to `All` when its host disconnects!
  const focusedGroup = focus ? allGroups.find((g) => g.projectKey === focus) : undefined;
  const focusedGroupIsOffline = Boolean(
    focusedGroup &&
    !activeCompanyGroups.some((g) => g.projectKey === focusedGroup.projectKey) &&
    focusedGroup.memberProjects.some((p) => !p.archivedAt && !live.has(p.environmentId)),
  );
  const effectiveFocus =
    focusedGroup &&
    (activeCompanyGroups.some((g) => g.projectKey === focusedGroup.projectKey) ||
      focusedGroupIsOffline)
      ? focusedGroup.projectKey
      : "";

  // Build spaces for ALL active companies so switcher waiting counts stay accurate when focused on one company.
  const allActiveProjects = activeCompanyGroups.flatMap((group) =>
    group.memberProjects.filter((p) => !p.archivedAt),
  );
  const allThreads = selectThreads(shells, allActiveProjects, live);
  const allOffline = environments.filter((env) => !live.has(env.environmentId));
  const offlineEnvs = new Map<string, string>(
    allOffline.map((env) => [env.environmentId, env.label]),
  );

  const allSpaces: Workspace[] = activeCompanyGroups.flatMap((group) => {
    const groupName = displayCompanyName(group.displayName);
    return group.memberProjects
      .filter((project) => !project.archivedAt && live.has(project.environmentId))
      .map((project) => {
        const key = JSON.stringify([project.environmentId, project.id, project.workspaceRoot]);
        const owned = allThreads.filter((thread) => belongsTo(thread, project));
        const files = sources[key];
        const vcs = vcsByKey[key];
        const companyLabel = /^# (.+?) — /m.exec(files?.authority ?? "")?.[1] ?? groupName;
        const label = [companyLabel, project.environmentLabel].filter(Boolean).join(" · ");
        return {
          key,
          groupKey: group.projectKey,
          groupName: companyLabel,
          project,
          label,
          threads: owned,
          waits: owned.filter(waiting),
          files,
          vcs,
        };
      })
      .toSorted((a, b) => checkoutAge(a.vcs) - checkoutAge(b.vcs));
  });

  const liveEnvIds: EnvironmentId[] = [...new Set(allSpaces.map((s) => s.project.environmentId))];

  const allDecisions = mergeDecisions(allSpaces);
  const turnKey = (thread: Thread) =>
    `${thread.environmentId}:${thread.id}:${thread.latestRun?.completedAt ?? ""}`;
  const turns = findOpenTurns({
    spaces: allSpaces,
    standing: new Set([
      ...allSpaces.flatMap(
        (space) => parseRecordedLeadThread(space.files?.leadAgents)?.threadId ?? [],
      ),
      ...Object.values(tasksByEnv).flatMap((list) =>
        (list ?? []).flatMap((task) => (task.threadId as string | null) ?? []),
      ),
      ...allDecisions.flatMap((entry) =>
        isOpenDecision(entry.decision.state) && entry.thread ? (entry.thread.id as string) : [],
      ),
    ]),
    now,
  });
  const unread = turns.filter(({ thread }) => questions[turnKey(thread)] === undefined);
  const openTurns = turns.flatMap(({ space, thread }) => {
    const question = questions[turnKey(thread)];
    return question === undefined ? [] : [{ space, thread, question }];
  });

  const focused = Boolean(effectiveFocus);
  const mine = (row: { readonly groupKey: string }) => !focused || row.groupKey === effectiveFocus;
  const spaces = allSpaces.filter(mine);
  const decisions = allDecisions.filter(mine);
  const allPlans = mergeCompanyPlans(allSpaces);
  const named = namedStandstills(allPlans);
  // One queue feeds every count, so the switcher, the tab and the pages always agree.
  const queueFor = (spaces: Workspace[], decisions: typeof allDecisions) =>
    buildAttentionQueue({
      spaces,
      decisions,
      pending: mergePendingItems(spaces),
      tasksByEnv,
      offlineEnvs,
      openTurns: openTurns.filter((turn) => spaces.includes(turn.space)),
      snoozes,
      sentReceipts,
      named,
      now,
    });
  const globalQueue = queueFor(allSpaces, allDecisions);
  const queue = focused ? queueFor(spaces, decisions) : globalQueue;
  // Taken once per company, when every connected machine has been read: the order he works down.
  const read = allSpaces.length > 0 && allSpaces.every((space) => space.files !== undefined);
  const visit = visits[effectiveFocus];
  if (read && !visit && queue.items.length > 0) {
    setVisits((old) => ({ ...old, [effectiveFocus]: startVisit(queue.items) }));
  }
  // The button shows the same number once the board is closed.
  const questionItems = globalQueue.items.filter((item) => item.kind === "decision");
  const questionCount = questionItems.length;
  const stoppedCount = questionItems.filter((item) => item.stopped).length;
  // A question that could not be read is not one less.
  const counted = allSpaces.every(
    ({ files }) => files && !files.errors.some((path) => /^decisions\b/.test(path)),
  );
  const checkouts = JSON.stringify(
    allSpaces.map(({ groupKey, vcs = null, project: { environmentId, workspaceRoot } }) => ({
      groupKey,
      environmentId,
      workspaceRoot,
      vcs,
    })),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the button outside this page reads both
  useEffect(() => {
    if (!read) return;
    writeCheckouts(JSON.parse(checkouts));
    if (counted) useQuestionCount.setState({ count: questionCount, stopped: stoppedCount });
  }, [read, counted, checkouts, questionCount, stoppedCount]);
  const desk = visit ? { ...queue, items: keepOrder(queue.items, visit) } : queue;
  const plans = allPlans.filter(mine);
  // Company is about one company, so it only exists once one is picked.
  const current: View = view === "company" && !focused ? "overview" : view;
  const past =
    current === "overview" || current === "past"
      ? buildPast<Workspace>({
          spaces,
          decisions,
          outbound: mergeOutboundRows(spaces).map(({ space, row, thread }) => ({
            space,
            row,
            thread: thread as Thread | undefined,
          })),
          said,
        })
      : [];
  const tasks = Object.values(tasksByEnv).flatMap((list) => list ?? []);

  const views: readonly (readonly [View, string])[] = [
    ["overview", gt`Overview`],
    ["needs", gt`Needs you`],
    ["past", gt`Past`],
    ...(focused ? ([["company", gt`Company`]] as const) : []),
  ];

  const loading =
    !focusedGroupIsOffline &&
    ((probesPending && activeCompanyGroups.length === 0) ||
      (spaces.length > 0 && spaces.every((s) => s.files === undefined)));

  const companyButton = (key: string, name: string, count: number, offline = false) => (
    <Button
      key={key || "all"}
      size="sm"
      variant={effectiveFocus === key ? "secondary" : "ghost-muted"}
      aria-pressed={effectiveFocus === key}
      onClick={() => {
        setFocus(key);
        setSelected(null);
        pageRef.current?.scrollTo({ top: 0 });
      }}
    >
      {offline && <WifiOffIcon className="size-3.5 text-warning" />}
      {name}
      {count > 0 && <span className="text-xs tabular-nums text-muted-foreground">{count}</span>}
    </Button>
  );

  const viewNav = (className: string) => (
    <nav className={`flex gap-1 ${className}`} aria-label={gt`Board`}>
      {views.map(([id, label]) => (
        <Button
          key={id}
          size="sm"
          variant={current === id ? "secondary" : "ghost-muted"}
          aria-current={current === id ? "page" : undefined}
          onClick={() => show(id)}
        >
          {label}
          {id === "needs" && queue.items.length > 0 && (
            <span className="min-w-4.5 rounded-sm bg-primary px-1 text-center text-xs leading-4.5 tabular-nums text-primary-foreground">
              {queue.items.length}
            </span>
          )}
        </Button>
      ))}
    </nav>
  );

  return (
    <SidebarInset className="@container/board h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <div className="flex min-w-0 flex-1 items-center gap-1 [-webkit-app-region:no-drag]">
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Back`}
            onClick={() => {
              if (router.history.canGoBack()) router.history.back();
              else void navigate({ to: "/" });
            }}
          >
            <ArrowLeftIcon />
          </Button>
          <div
            className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
            role="group"
            aria-label={gt`Company`}
          >
            {activeCompanyGroups.length !== 1 && companyButton("", gt`All companies`, 0)}
            {activeCompanyGroups.map((group) =>
              companyButton(
                group.projectKey,
                allSpaces.find((s) => s.groupKey === group.projectKey)?.groupName ??
                  displayCompanyName(group.displayName),
                globalQueue.countsByGroup.get(group.projectKey) ?? 0,
              ),
            )}
            {focusedGroupIsOffline &&
              focusedGroup &&
              companyButton(
                focusedGroup.projectKey,
                displayCompanyName(focusedGroup.displayName),
                0,
                true,
              )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
          {viewNav("@max-4xl/board:hidden")}
          <Menu>
            <MenuTrigger
              render={
                <Button size="icon-sm" variant="ghost-muted" aria-label={gt`Board options`} />
              }
            >
              <MoreHorizontalIcon className="size-4" />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={handleRefresh}>
                <T>Read everything again now</T>
              </MenuItem>
              <MenuItem onClick={() => setShortcutsOpen(true)}>
                <T>Keyboard shortcuts</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        </div>
      </WorkspacePageHeader>

      {probeTargets.map(({ key, project }) => (
        <WorkspaceCoreProbe
          key={`probe:${key}:${refresh}`}
          project={project}
          report={(probe) => setProbes((old) => ({ ...old, [key]: probe }))}
        />
      ))}
      {allSpaces.map(({ key, groupKey, project }) => (
        <WorkspaceReader
          key={key}
          project={project}
          limit={limits[groupKey] ?? INITIAL_OPERATION_LIMIT}
          refresh={refresh}
          report={(files) => setSources((old) => ({ ...old, [key]: files }))}
        />
      ))}
      {allSpaces.map(({ key, project }) => (
        <WorkspaceVcsObserver
          key={`vcs:${key}`}
          project={project}
          report={(vcs) => setVcsByKey((old) => ({ ...old, [key]: vcs }))}
        />
      ))}
      {liveEnvIds.map((environmentId) => (
        <EnvironmentTasksObserver
          key={`tasks:${environmentId}`}
          environmentId={environmentId}
          report={(list) => setTasksByEnv((old) => ({ ...old, [environmentId]: list }))}
        />
      ))}

      {/* Only until its question is known. A run that ends later is a new one to read. */}
      {unread.map(({ thread }) => (
        <OpenTurnReader
          key={turnKey(thread)}
          thread={thread}
          report={(question) => setQuestions((old) => ({ ...old, [turnKey(thread)]: question }))}
        />
      ))}

      <FeedbackProvider
        companies={plans}
        focusedCompany={effectiveFocus}
        docked={current !== "needs" && !loading && !focusedGroupIsOffline}
        inputRef={dockRef}
        onSaid={() => setSaid(readSaid())}
      >
        <div
          ref={pageRef}
          className="@container scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto"
        >
          <div className="mx-auto max-w-6xl px-4 pt-5 pb-12 text-sm @2xl:px-8">
            {viewNav("mb-5 @4xl/board:hidden")}
            {focusedGroupIsOffline && focusedGroup ? (
              <div className="max-w-prose space-y-3">
                <h1 className="text-2xl font-semibold tracking-tight">
                  {gt`${{ company: displayCompanyName(focusedGroup.displayName) }} cannot be reached`}
                </h1>
                <p className="text-muted-foreground">
                  <T>
                    The machine it runs on is not connected, so nothing here would be current. It
                    comes back by itself when the machine does.
                  </T>
                </p>
                <Button variant="outline" onClick={() => setFocus("")}>
                  <T>See the other companies</T>
                </Button>
              </div>
            ) : loading ? (
              <p className="text-muted-foreground" role="status">
                <T>Reading your companies…</T>
              </p>
            ) : activeCompanyGroups.length === 0 ? (
              <p className="text-muted-foreground">
                <T>No company is connected right now.</T>
              </p>
            ) : current === "overview" ? (
              <Overview
                plans={plans}
                spaces={spaces}
                items={queue.items}
                away={Object.fromEntries([
                  ...decisions.flatMap(({ groupKey, decision, conflict }) =>
                    conflict || isOpenDecision(decision.state)
                      ? []
                      : [[`${groupKey}:${decision.id}`, "answered"] as const],
                  ),
                  ...queue.parked.map(
                    ({ entry, reason }) =>
                      [
                        `${entry.groupKey}:${entry.decision.id}`,
                        reason === "sent" ? "answered" : "hidden",
                      ] as const,
                  ),
                ])}
                past={past}
                focused={focused}
                now={now}
                lastVisit={lastVisit}
                onOpenItem={(key) => show("needs", key)}
                onOpenCompany={(groupKey) => {
                  setFocus(groupKey);
                  show("overview");
                }}
                onPast={() => show("past")}
              />
            ) : current === "needs" ? (
              <NeedsYou
                plans={plans}
                queue={desk}
                visit={visit}
                selected={selected}
                onSelect={setSelected}
                onShown={() => pageRef.current?.scrollTo({ top: 0 })}
                showCompany={!focused}
                tasksByEnv={tasksByEnv}
                offlineEnvs={offlineEnvs}
                now={now}
                answers={answers}
                onAnswer={(key, change) =>
                  setAnswers((old) => ({
                    ...old,
                    [key]: { ...(old[key] ?? EMPTY_ANSWER), ...change },
                  }))
                }
                onSnooze={({ groupKey, decision }) =>
                  setSnoozes(
                    setSnooze(groupKey, decision.id, decision.version, Date.now() + 24 * 3_600_000),
                  )
                }
                onAnswered={(entry, from, next) => {
                  const { groupKey, decision } = entry;
                  setSentReceipts(markDecisionSent(groupKey, decision.id, decision.version));
                  setSaid(readSaid());
                  setNow(Date.now());
                  const answered = desk.items.find((item) => item.key === from);
                  if (answered) {
                    setAnswers((old) => ({ ...old, [answerKey(answered)]: EMPTY_ANSWER }));
                  }
                  // On to the next one, unless he has already gone somewhere else.
                  setSelected((at) => (at === from ? next : at));
                }}
                onBringBack={({ groupKey, decision }, reason) =>
                  reason === "sent"
                    ? setSentReceipts(clearDecisionSent(groupKey, decision.id, decision.version))
                    : setSnoozes(clearSnooze(groupKey, decision.id, decision.version))
                }
              />
            ) : current === "past" ? (
              <Past
                days={past}
                plans={plans}
                decisions={decisions}
                spaces={spaces}
                showCompany={!focused}
                now={now}
                initialSearch={pastSearch}
                onMore={() =>
                  setLimits((old) => ({
                    ...old,
                    ...Object.fromEntries(
                      spaces.map(({ groupKey }) => [
                        groupKey,
                        (old[groupKey] ?? INITIAL_OPERATION_LIMIT) + 48,
                      ]),
                    ),
                  }))
                }
              />
            ) : (
              plans[0] && (
                <Company
                  key={plans[0].groupKey}
                  plan={plans[0]}
                  spaces={spaces}
                  tasks={tasks}
                  now={now}
                  onPast={(search) => show("past", null, search)}
                />
              )
            )}
          </div>
        </div>
      </FeedbackProvider>

      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              <T>Keyboard shortcuts</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              {(
                [
                  ["C", gt`Comment on the company`],
                  ["J  K", gt`Next and previous question`],
                  ["B", gt`Why: the reasoning behind the open question`],
                  ["Ctrl or ⌘ Enter", gt`Send what you wrote`],
                  ["G then O N P C", gt`Overview, Needs you, Past, Company`],
                  ["R", gt`Read everything again now`],
                ] as const
              ).map(([keys, what]) => (
                <div key={keys} className="contents">
                  <dt className="font-mono text-xs leading-5">{keys}</dt>
                  <dd className="text-muted-foreground">{what}</dd>
                </div>
              ))}
            </dl>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </SidebarInset>
  );
}
