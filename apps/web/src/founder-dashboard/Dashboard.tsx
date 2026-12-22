import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScheduledTask } from "@t3tools/contracts";
import { useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ActivityIcon,
  ArrowLeftIcon,
  CompassIcon,
  InboxIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import type { SidebarProjectGroupMember } from "~/sidebarProjectGrouping";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentIdentities } from "~/state/environments";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { Authority } from "./Authority";
import {
  isActiveCoreCompany,
  isOpenDecision,
  type CheckoutVcsFacts,
  type CompanyCoreProbe,
} from "./decisions";
import { History } from "./History";
import {
  cardVersionKey,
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

type FounderTab = "now" | "plan" | "teams" | "authority" | "activity";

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
  const gChordRef = useRef<number>(0);

  const handleRefresh = () => {
    setRefresh((r) => r + 1);
    const ts = Date.now();
    setNow(ts);
    setSnoozes(readSnoozes(ts));
    setSentReceipts(readSentReceipts(ts));
  };

  // Safe G+N / G+P / G+T / G+A / G+H tab navigation (disabled while typing)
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
        } else if (key === "a") {
          e.preventDefault();
          setTab("authority");
        } else if (key === "h") {
          e.preventDefault();
          setTab("activity");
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

  // Show ONLY active companies carrying agent-company-core in the switcher and All Companies.
  const activeCompanyGroups = allGroups.filter((group) =>
    group.memberProjects.some((project) => {
      if (project.archivedAt || !live.has(project.environmentId)) return false;
      const key = JSON.stringify([project.environmentId, project.id, project.workspaceRoot]);
      const probe = probes[key];
      return Boolean(probe && isActiveCoreCompany(probe));
    }),
  );

  const probesPending = probeTargets.some((t) => probes[t.key] === undefined);
  const effectiveFocus =
    focus && activeCompanyGroups.some((g) => g.projectKey === focus) ? focus : "";
  const selected = activeCompanyGroups.filter(
    (group) => !effectiveFocus || group.projectKey === effectiveFocus,
  );
  const projects = selected.flatMap((group) => group.memberProjects.filter((p) => !p.archivedAt));
  const offline = environments.filter(
    (env) =>
      !live.has(env.environmentId) &&
      (!effectiveFocus || projects.some((project) => env.environmentId === project.environmentId)),
  );
  const offlineEnvs = new Map<string, string>(offline.map((env) => [env.environmentId, env.label]));
  const threads = selectThreads(shells, projects, live);

  const spaces: Workspace[] = selected.flatMap((group) => {
    const groupName = /^zynexbot$/i.test(group.displayName) ? "ZynexGroup" : group.displayName;
    return group.memberProjects
      .filter((project) => !project.archivedAt && live.has(project.environmentId))
      .map((project) => {
        const key = JSON.stringify([project.environmentId, project.id, project.workspaceRoot]);
        const owned = threads.filter((thread) => belongsTo(thread, project));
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

  const liveEnvIds: EnvironmentId[] = [...new Set(spaces.map((s) => s.project.environmentId))];

  const mergedDecisions = mergeDecisions(spaces);
  const pendingItems = mergePendingItems(spaces);
  const outboundEntries = mergeOutboundRows(spaces);
  const companyPlans = mergeCompanyPlans(spaces);

  const openWaitingDecisions = mergedDecisions.filter((d) => {
    if (!isOpenDecision(d.decision.state) || d.decision.state === "prepared") return false;
    const k = cardVersionKey(d.groupKey, d.decision.id, d.decision.version);
    return snoozes[k] === undefined && sentReceipts[k] === undefined;
  });

  const nowCount =
    openWaitingDecisions.length +
    pendingItems.length +
    spaces.reduce((sum, space) => sum + space.waits.length, 0);

  const runningCount = spaces
    .flatMap((s) => s.threads)
    .filter((thread) => thread.runtime?.status === "running" && !waiting(thread)).length;

  const tabs: readonly {
    readonly id: FounderTab;
    readonly label: string;
    readonly Icon: typeof InboxIcon;
    readonly count?: number;
  }[] = [
    { id: "now", label: gt`Now`, Icon: InboxIcon, count: nowCount },
    { id: "plan", label: gt`Plan`, Icon: CompassIcon },
    { id: "teams", label: gt`Teams`, Icon: UsersIcon, count: runningCount },
    { id: "authority", label: gt`Authority`, Icon: ShieldCheckIcon },
    { id: "activity", label: gt`Activity`, Icon: ActivityIcon },
  ];

  const isLoadingInitial =
    (probesPending && activeCompanyGroups.length === 0) ||
    (spaces.length > 0 && spaces.every((s) => s.files === undefined));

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
        <div className="[-webkit-app-region:no-drag]">
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Refresh`}
            onClick={handleRefresh}
          >
            <RefreshCwIcon />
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

          {/* Full workspace readers & live observers only for active core companies */}
          {spaces.map(({ key, project }) => (
            <WorkspaceReader
              key={JSON.stringify([key, refresh])}
              initial={sources[key]?.operations}
              project={project}
              limit={limit}
              report={(files) => setSources((old) => ({ ...old, [key]: files }))}
            />
          ))}
          {spaces.map(({ key, project }) => (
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

          {/* Active companies switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
            <div className="flex min-w-0 flex-wrap gap-1">
              <Button
                size="sm"
                variant={!effectiveFocus ? "outline" : "ghost-muted"}
                aria-pressed={!effectiveFocus}
                onClick={() => setFocus("")}
              >
                <T>All Companies</T>
              </Button>
              {activeCompanyGroups.map((group) => (
                <Button
                  key={group.projectKey}
                  size="sm"
                  variant={effectiveFocus === group.projectKey ? "outline" : "ghost-muted"}
                  aria-pressed={effectiveFocus === group.projectKey}
                  onClick={() => setFocus(group.projectKey)}
                >
                  {/^zynexbot$/i.test(group.displayName) ? "ZynexGroup" : group.displayName}
                </Button>
              ))}
            </div>

            {/* 5-tab founder navigation */}
            <nav className="flex flex-wrap gap-1">
              {tabs.map(({ id, label, Icon, count }) => (
                <Button
                  key={id}
                  size="sm"
                  variant={tab === id ? "secondary" : "ghost-muted"}
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => setTab(id)}
                >
                  <Icon />
                  {label}
                  {count !== undefined && count > 0 && <Badge>{count}</Badge>}
                </Button>
              ))}
            </nav>
          </div>

          {isLoadingInitial ? (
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
              decisions={mergedDecisions}
              pending={pendingItems}
              tasksByEnv={tasksByEnv}
              offlineEnvs={offlineEnvs}
              now={now}
              snoozes={snoozes}
              sentReceipts={sentReceipts}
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
            <div className="space-y-10">
              {companyPlans.map((plan) => (
                <Plan key={plan.groupKey} plan={plan} />
              ))}
            </div>
          ) : tab === "teams" ? (
            <Teams spaces={spaces} companyPlans={companyPlans} tasksByEnv={tasksByEnv} />
          ) : tab === "authority" ? (
            <Authority companyPlans={companyPlans} />
          ) : (
            <History
              spaces={spaces}
              companyPlans={companyPlans}
              decisions={mergedDecisions}
              outboundEntries={outboundEntries}
              more={() => setLimit(limit + 48)}
            />
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
