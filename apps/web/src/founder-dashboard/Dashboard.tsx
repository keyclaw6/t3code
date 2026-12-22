import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScheduledTask } from "@t3tools/contracts";
import { useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  CompassIcon,
  HistoryIcon,
  InboxIcon,
  RadioIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import type { SidebarProjectGroupMember } from "~/sidebarProjectGrouping";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentIdentities } from "~/state/environments";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { isOpenDecision, type CheckoutVcsFacts } from "./decisions";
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
import type { Outbound } from "./records";
import {
  belongsTo,
  COMPANY,
  INITIAL_OPERATION_LIMIT,
  mergeCompanyPlans,
  mergeDecisions,
  mergeOutboundRows,
  mergePendingItems,
  selectThreads,
  sinceLastVisit,
  waiting,
} from "./scope";
import { muted, OpenThread, type Thread } from "./shared";
import {
  EnvironmentTasksObserver,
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

function Movement({
  storageKey,
  spaces,
  outboundRows,
}: {
  storageKey: string;
  spaces: Workspace[];
  outboundRows: readonly Outbound[];
}) {
  const [previous] = useState(() =>
    readLocalStorageValue(storageKey, null, Schema.NullOr(Schema.Number)),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep this visit's baseline fixed until the next open
  useEffect(() => {
    writeLocalStorageValue(storageKey, Date.now(), 0, Schema.Number);
  }, [storageKey]);
  const threads = spaces.flatMap((s) => s.threads);
  const movement = sinceLastVisit(previous, threads, outboundRows);
  const running = threads.filter(
    (thread) => thread.runtime?.status === "running" && !waiting(thread),
  );
  return (
    <section className="space-y-2 border-y py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="font-medium">
          <T>Since your last visit</T>
        </h2>
        <span className={muted}>
          {movement ? (
            <>
              <T>Threads completed</T> · {movement.completed}　<T>Outbound records updated</T> ·{" "}
              {movement.changed}
            </>
          ) : (
            <T>First visit</T>
          )}
        </span>
      </div>
      <div className="flex max-h-24 flex-wrap items-center gap-x-2 gap-y-1 overflow-y-auto text-xs">
        <RadioIcon className="size-3.5 text-muted-foreground" />
        <T>Running now</T> · {running.length}
        {running.map((thread) => (
          <OpenThread
            key={JSON.stringify([thread.environmentId, thread.id])}
            thread={thread}
            title={thread.title}
          />
        ))}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const gt = useGT();
  const router = useRouter();
  const navigate = useNavigate();
  const groups = useSidebarProjectGroups().filter((group) => !group.isScratch && !group.archived);
  const [focus, setFocus] = useLocalStorage(COMPANY, "", Schema.String);
  const [tab, setTab] = useState<"now" | "plan" | "history">("now");
  const [limit, setLimit] = useState(INITIAL_OPERATION_LIMIT);
  const [refresh, setRefresh] = useState(0);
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

  // Safe G+N / G+P / G+H tab navigation (disabled while typing)
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard chord listener for switching Now / Plan / History tabs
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
      const now = Date.now();
      if (key === "g") {
        gChordRef.current = now;
        return;
      }
      if (now - gChordRef.current < 800) {
        if (key === "n") {
          e.preventDefault();
          setTab("now");
        } else if (key === "p") {
          e.preventDefault();
          setTab("plan");
        } else if (key === "h") {
          e.preventDefault();
          setTab("history");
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
  const selected = groups.filter((group) => !focus || group.projectKey === focus);
  const projects = selected.flatMap((group) => group.memberProjects.filter((p) => !p.archivedAt));
  const offline = environments.filter(
    (env) =>
      !live.has(env.environmentId) &&
      (!focus || projects.some((project) => env.environmentId === project.environmentId)),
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
        const label = [
          /^# (.+?) — /m.exec(files?.authority ?? "")?.[1] ?? groupName,
          project.environmentLabel,
        ]
          .filter(Boolean)
          .join(" · ");
        return {
          key,
          groupKey: group.projectKey,
          groupName,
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

  const staleCheckouts = spaces.filter((s) => s.vcs && s.vcs.onDefault && s.vcs.behind > 0);
  const clickUpCompanies = companyPlans.filter((p) => p.usesClickUpDecisions);

  const storageKey = "founder.lastVisitedAt:" + focus;
  const tabs: readonly {
    readonly id: "now" | "plan" | "history";
    readonly label: string;
    readonly Icon: typeof InboxIcon;
  }[] = [
    { id: "now", label: gt`Now`, Icon: InboxIcon },
    { id: "plan", label: gt`Plan`, Icon: CompassIcon },
    { id: "history", label: gt`History`, Icon: HistoryIcon },
  ];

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
        <span className={muted}>
          <T>Unofficial build · v2</T>
        </span>
      </WorkspacePageHeader>
      <div className="@container scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-5 px-4 pt-4 pb-14 text-sm @2xl:px-8">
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

          {/* Company scope switcher & refresh */}
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto py-1">
              <Button
                size="sm"
                variant={!focus ? "outline" : "ghost-muted"}
                aria-pressed={!focus}
                onClick={() => setFocus("")}
              >
                <T>All Companies</T>
              </Button>
              {groups.map((group) => (
                <Button
                  key={group.projectKey}
                  size="sm"
                  variant={focus === group.projectKey ? "outline" : "ghost-muted"}
                  aria-pressed={focus === group.projectKey}
                  onClick={() => setFocus(group.projectKey)}
                >
                  {/^zynexbot$/i.test(group.displayName) ? "ZynexGroup" : group.displayName}
                </Button>
              ))}
            </div>
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={gt`Refresh`}
              onClick={handleRefresh}
            >
              <RefreshCwIcon />
            </Button>
          </div>

          {/* Honest health, provenance & coverage notices */}
          <div className="space-y-1 text-xs text-warning-foreground">
            {!!offline.length && (
              <p>
                <T>Not live</T> · {offline.map((env) => env.label).join(", ")}
              </p>
            )}
            {staleCheckouts.map((s) => (
              <p key={`stale:${s.key}`}>
                {s.label} · {s.vcs!.behind} <T>commits behind (based on last fetch)</T>
              </p>
            ))}
            {clickUpCompanies.map((p) => (
              <p key={`clickup:${p.groupKey}`} className={muted}>
                {p.companyName} ·{" "}
                <T>
                  Canonical decisions live in ClickUp. This view shows live T3 threads and workspace
                  files, not ClickUp tasks.
                </T>
              </p>
            ))}
            {!selected.length && (
              <p>
                <T>No matching project. Check your connections or select All Companies.</T>
              </p>
            )}
            {spaces.some((s) => s.files === undefined) && (
              <p className={muted}>
                <T>Reading workspaces…</T>
              </p>
            )}
            {spaces.map(
              ({ files, label, key }) =>
                (files === null || !!files?.errors.length) && (
                  <p key={key}>
                    {label} · <T>Unavailable or invalid</T> ·{" "}
                    {files?.errors.join(", ") ?? gt`Workspace files`}
                  </p>
                ),
            )}
            {spaces.some(({ files }) => files && files.decisionsShown < files.decisionsTotal) && (
              <p className={muted}>
                <T>Showing the newest 60 decision files per workspace.</T>
              </p>
            )}
            {spaces.some(({ files }) => files && files.shown < files.total) && (
              <p className={muted}>
                <T>Partial operation history. Load more in History.</T>
              </p>
            )}
          </div>

          {!!spaces.length && (
            <Movement
              key={storageKey}
              storageKey={storageKey}
              spaces={spaces}
              outboundRows={outboundEntries.map((entry) => entry.row)}
            />
          )}

          {/* 3-tab navigation: Now / Plan / History */}
          <nav className="flex flex-wrap gap-1">
            {tabs.map(({ id, label, Icon }) => (
              <Button
                key={id}
                size="sm"
                variant={tab === id ? "outline" : "ghost-muted"}
                aria-current={tab === id ? "page" : undefined}
                onClick={() => setTab(id)}
              >
                <Icon />
                {label}
                {id === "now" && nowCount > 0 && <Badge>{nowCount}</Badge>}
              </Button>
            ))}
          </nav>

          {tab === "now" ? (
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
            <div className="space-y-8">
              {companyPlans.map((plan) => (
                <Plan key={plan.groupKey} plan={plan} />
              ))}
            </div>
          ) : (
            <History
              spaces={spaces}
              decisions={mergedDecisions}
              outboundEntries={outboundEntries}
              tasksByEnv={tasksByEnv}
              more={() => setLimit(limit + 48)}
            />
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
