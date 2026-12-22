import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScheduledTask } from "@t3tools/contracts";
import { useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { ArrowLeftIcon, HelpCircleIcon, RefreshCwIcon, WifiOffIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import type { SidebarProjectGroupMember } from "~/sidebarProjectGrouping";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentIdentities } from "~/state/environments";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { Authority } from "./Authority";
import { isActiveCoreCompany, type CheckoutVcsFacts, type CompanyCoreProbe } from "./decisions";
import { History } from "./History";
import {
  clearDecisionSent,
  clearSnooze,
  markDecisionSent,
  readSentReceipts,
  readSnoozes,
  setSnooze,
} from "./local";
import { Now } from "./Now";
import { Plan } from "./Plan";
import {
  belongsTo,
  buildAttentionQueue,
  COMPANY,
  INITIAL_OPERATION_LIMIT,
  mergeCompanyPlans,
  mergeDecisions,
  mergeOutboundRows,
  mergePendingItems,
  selectThreads,
  waiting,
} from "./scope";
import { muted, type Thread } from "./shared";
import { Teams } from "./Teams";
import {
  EnvironmentTasksObserver,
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

type FounderTab = "now" | "plan" | "teams" | "catalog" | "authority";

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
  const [tab, setTab] = useState<FounderTab>("now");
  const [limit, setLimit] = useState(INITIAL_OPERATION_LIMIT);
  const [refresh, setRefresh] = useState(0);
  const [probes, setProbes] = useState<Record<string, CompanyCoreProbe>>({});
  const [sources, setSources] = useState<Record<string, Files | null>>({});
  const [vcsByKey, setVcsByKey] = useState<Record<string, CheckoutVcsFacts | null>>({});
  const [tasksByEnv, setTasksByEnv] = useState<Record<string, readonly ScheduledTask[] | null>>({});
  const [snoozes, setSnoozes] = useState<Record<string, number>>(() => readSnoozes());
  const [sentReceipts, setSentReceipts] = useState<Record<string, number>>(() =>
    readSentReceipts(),
  );
  const [now, setNow] = useState(() => Date.now());
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const gChordRef = useRef<number>(0);

  const handleRefresh = () => {
    setRefresh((r) => r + 1);
    const ts = Date.now();
    setNow(ts);
    setSnoozes(readSnoozes(ts));
    setSentReceipts(readSentReceipts(ts));
  };

  // Safe G+N / G+P / G+T / G+C / G+H / G+A tab navigation + ? shortcuts help (disabled while typing)
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard chord listener for switching founder dashboard tabs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === "INPUT" ||
          e.target.tagName === "TEXTAREA" ||
          e.target.tagName === "SELECT" ||
          e.target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      const key = e.key.toLowerCase();
      const ts = Date.now();
      if (key === "g") {
        gChordRef.current = ts;
        return;
      }
      if (ts - gChordRef.current < 800) {
        if (key === "n") {
          e.preventDefault();
          setTab("now");
        } else if (key === "p") {
          e.preventDefault();
          setTab("plan");
        } else if (key === "t") {
          e.preventDefault();
          setTab("teams");
        } else if (key === "c" || key === "h") {
          e.preventDefault();
          setTab("catalog");
        } else if (key === "a") {
          e.preventDefault();
          setTab("authority");
        }
        gChordRef.current = 0;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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
      });
  });

  const liveEnvIds: EnvironmentId[] = [...new Set(allSpaces.map((s) => s.project.environmentId))];

  // Compute global switcher counts from the exact same Attention Queue selector
  const allDecisions = mergeDecisions(allSpaces);
  const allPending = mergePendingItems(allSpaces);
  const globalQueue = buildAttentionQueue({
    spaces: allSpaces,
    decisions: allDecisions,
    pending: allPending,
    tasksByEnv,
    offlineEnvs,
    snoozes,
    sentReceipts,
    now,
    singleCompany: false,
  });

  // Scoped selection for active view
  const singleCompany = Boolean(effectiveFocus);
  const spaces = effectiveFocus
    ? allSpaces.filter((s) => s.groupKey === effectiveFocus)
    : allSpaces;
  const mergedDecisions = effectiveFocus ? mergeDecisions(spaces) : allDecisions;
  const pendingItems = effectiveFocus ? mergePendingItems(spaces) : allPending;
  const outboundEntries = mergeOutboundRows(spaces);
  const companyPlans = mergeCompanyPlans(spaces);

  const scopedQueue = effectiveFocus
    ? buildAttentionQueue({
        spaces,
        decisions: mergedDecisions,
        pending: pendingItems,
        tasksByEnv,
        offlineEnvs,
        snoozes,
        sentReceipts,
        now,
        singleCompany: true,
      })
    : globalQueue;

  // 5 clean text-only tabs (badge ONLY on Now!)
  const tabs: readonly {
    readonly id: FounderTab;
    readonly label: string;
    readonly count?: number;
  }[] = [
    { id: "now", label: gt`Now`, count: scopedQueue.items.length },
    { id: "plan", label: gt`Plan` },
    { id: "teams", label: gt`Teams` },
    { id: "catalog", label: gt`Catalog` },
    { id: "authority", label: gt`Authority` },
  ];

  const isLoadingInitial =
    !focusedGroupIsOffline &&
    ((probesPending && activeCompanyGroups.length === 0) ||
      (spaces.length > 0 && spaces.every((s) => s.files === undefined)));

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <div className="flex items-center gap-2 [-webkit-app-region:no-drag]">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Back`}
            onClick={() => {
              if (router.history.canGoBack()) router.history.back();
              else void navigate({ to: "/" });
            }}
          >
            <ArrowLeftIcon />
          </Button>
          <h1 className="text-sm font-semibold">
            <T>Founder Dashboard</T>
          </h1>
        </div>
        <div className="flex items-center gap-1 [-webkit-app-region:no-drag]">
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Keyboard shortcuts`}
            onClick={() => setShortcutsOpen(true)}
          >
            <HelpCircleIcon className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Refresh`}
            onClick={handleRefresh}
          >
            <RefreshCwIcon className="size-4" />
          </Button>
        </div>
      </WorkspacePageHeader>

      <div className="@container scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-5 px-4 pt-4 pb-14 text-sm @2xl:px-8">
          {/* Lightweight core-company discovery probes */}
          {probeTargets.map(({ key, project }) => (
            <WorkspaceCoreProbe
              key={`probe:${key}:${refresh}`}
              project={project}
              report={(probe) => setProbes((old) => ({ ...old, [key]: probe }))}
            />
          ))}

          {/* Full workspace readers & live observers for all active core companies */}
          {allSpaces.map(({ key, project }) => (
            <WorkspaceReader
              key={JSON.stringify([key, refresh])}
              initial={sources[key]?.operations}
              project={project}
              limit={limit}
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
              report={(tasks) => setTasksByEnv((old) => ({ ...old, [environmentId]: tasks }))}
            />
          ))}

          {/* Company switcher + 5 text-only tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              <Button
                size="sm"
                variant={!effectiveFocus ? "outline" : "ghost-muted"}
                aria-pressed={!effectiveFocus}
                onClick={() => setFocus("")}
              >
                <T>All</T>
              </Button>
              {activeCompanyGroups.map((group) => {
                const space = allSpaces.find((s) => s.groupKey === group.projectKey);
                const name = space?.groupName ?? displayCompanyName(group.displayName);
                const count = globalQueue.countsByGroup.get(group.projectKey) ?? 0;
                return (
                  <Button
                    key={group.projectKey}
                    size="sm"
                    variant={effectiveFocus === group.projectKey ? "outline" : "ghost-muted"}
                    aria-pressed={effectiveFocus === group.projectKey}
                    onClick={() => setFocus(group.projectKey)}
                  >
                    <span>{name}</span>
                    {count > 0 && (
                      <span className="ml-1 text-2xs tabular-nums text-muted-foreground">
                        {count}
                      </span>
                    )}
                  </Button>
                );
              })}
              {focusedGroupIsOffline && focusedGroup && (
                <Button
                  size="sm"
                  variant="outline"
                  aria-pressed
                  onClick={() => setFocus(focusedGroup.projectKey)}
                >
                  <WifiOffIcon className="size-3.5 text-warning" />
                  <span>{displayCompanyName(focusedGroup.displayName)}</span>
                </Button>
              )}
            </div>

            <nav className="flex flex-wrap gap-1" aria-label={gt`Dashboard sections`}>
              {tabs.map(({ id, label, count }) => (
                <Button
                  key={id}
                  size="sm"
                  variant={tab === id ? "outline" : "ghost-muted"}
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => setTab(id)}
                >
                  <span>{label}</span>
                  {count !== undefined && count > 0 && <Badge>{count}</Badge>}
                </Button>
              ))}
            </nav>
          </div>

          {focusedGroupIsOffline && focusedGroup ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-surface p-5">
              <div className="space-y-1">
                <p className="font-semibold text-foreground">
                  {displayCompanyName(focusedGroup.displayName)} <T>is currently offline</T>
                </p>
                <p className={muted}>
                  <T>
                    Its host is disconnected, so live decisions and threads cannot be read right
                    now. Reconnect the host or switch to another company above.
                  </T>
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setFocus("")}>
                <T>View all connected companies</T>
              </Button>
            </div>
          ) : isLoadingInitial ? (
            <p className={muted}>
              <T>Loading companies…</T>
            </p>
          ) : activeCompanyGroups.length === 0 ? (
            <p className={muted}>
              <T>No active companies connected right now.</T>
            </p>
          ) : tab === "now" ? (
            <Now
              spaces={spaces}
              companyPlans={companyPlans}
              queue={scopedQueue}
              singleCompany={singleCompany}
              tasksByEnv={tasksByEnv}
              offlineEnvs={offlineEnvs}
              now={now}
              onSnooze={(groupKey, id, version) =>
                setSnoozes(setSnooze(groupKey, id, version, Date.now() + 24 * 3_600_000))
              }
              onUnsnooze={(groupKey, id, version) => setSnoozes(clearSnooze(groupKey, id, version))}
              onMarkSent={(groupKey, id, version) =>
                setSentReceipts(markDecisionSent(groupKey, id, version))
              }
              onClearSent={(groupKey, id, version) =>
                setSentReceipts(clearDecisionSent(groupKey, id, version))
              }
              onRefresh={handleRefresh}
            />
          ) : tab === "plan" ? (
            <div className="space-y-8">
              {companyPlans.map((plan) => (
                <Plan
                  key={plan.groupKey}
                  plan={plan}
                  waitingCount={globalQueue.countsByGroup.get(plan.groupKey) ?? 0}
                  compactDefault={!singleCompany && companyPlans.length > 1}
                  onJumpToNow={(groupKey) => {
                    setFocus(groupKey);
                    setTab("now");
                  }}
                />
              ))}
            </div>
          ) : tab === "teams" ? (
            <Teams
              spaces={spaces}
              companyPlans={companyPlans}
              tasksByEnv={tasksByEnv}
              singleCompany={singleCompany}
              now={now}
            />
          ) : tab === "catalog" ? (
            <History
              spaces={spaces}
              companyPlans={companyPlans}
              decisions={mergedDecisions}
              outboundEntries={outboundEntries}
              singleCompany={singleCompany}
              more={() => setLimit(limit + 48)}
            />
          ) : (
            <Authority companyPlans={companyPlans} />
          )}
        </div>
      </div>

      {/* Keyboard shortcuts help dialog (press ?) */}
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              <T>Keyboard shortcuts</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  <T>Next / previous item in Now</T>
                </dt>
                <dd className="font-mono font-medium">J / K</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  <T>Toggle Why & tradeoffs / Background</T>
                </dt>
                <dd className="font-mono font-medium">1 / 2</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  <T>Switch tabs (Now · Plan · Teams · Catalog · Authority)</T>
                </dt>
                <dd className="font-mono font-medium">G N · P · T · C · A</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  <T>Refresh workspace files</T>
                </dt>
                <dd className="font-mono font-medium">R</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  <T>Toggle this help</T>
                </dt>
                <dd className="font-mono font-medium">?</dd>
              </div>
            </dl>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </SidebarInset>
  );
}
