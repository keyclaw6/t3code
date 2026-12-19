import { useAtomValue } from "@effect/atom-react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  ChartNoAxesCombinedIcon,
  InboxIcon,
  RadioIcon,
  RefreshCwIcon,
  SendIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import {
  readLocalStorageValue,
  writeLocalStorageValue,
  useLocalStorage,
} from "~/hooks/useLocalStorage";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import type { SidebarProjectGroupMember } from "~/sidebarProjectGrouping";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentIdentities } from "~/state/environments";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { Approvals } from "./Approvals";
import { OutboundFeed } from "./Outbound";
import { Overview } from "./Overview";
import type { Outbound } from "./records";
import {
  belongsTo,
  COMPANY,
  INITIAL_OPERATION_LIMIT,
  mergeCompanyOverviews,
  mergeOutboundRows,
  mergePendingItems,
  selectThreads,
  sinceLastVisit,
  waiting,
} from "./scope";
import { muted, OpenThread, type Thread } from "./shared";
import { WorkspaceReader, type Files } from "./workspace";

export interface Workspace {
  key: string;
  groupKey: string;
  groupName: string;
  project: SidebarProjectGroupMember;
  label: string;
  threads: Thread[];
  waits: Thread[];
  files: Files | null | undefined;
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
  const [tab, setTab] = useState("approvals");
  const [limit, setLimit] = useState(INITIAL_OPERATION_LIMIT);
  const [refresh, setRefresh] = useState(0);
  const [sources, setSources] = useState<Record<string, Files | null>>({});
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
  const threads = selectThreads(shells, projects, live);
  const spaces: Workspace[] = selected.flatMap((group) => {
    const groupName = /^zynexbot$/i.test(group.displayName) ? "ZynexGroup" : group.displayName;
    return group.memberProjects
      .filter((project) => !project.archivedAt && live.has(project.environmentId))
      .map((project) => {
        const key = JSON.stringify([project.environmentId, project.id, project.workspaceRoot]);
        const owned = threads.filter((thread) => belongsTo(thread, project));
        const files = sources[key];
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
        };
      });
  });
  const pendingItems = mergePendingItems(spaces);
  const outboundEntries = mergeOutboundRows(spaces);
  const overviews = mergeCompanyOverviews(spaces);
  const waits = spaces.reduce((sum, space) => sum + space.waits.length, 0) + pendingItems.length;
  const storageKey = "founder.lastVisitedAt:" + focus;
  const tabs = [
    { id: "approvals", label: gt`Approvals`, Icon: InboxIcon },
    { id: "outbound", label: gt`Outbound & Visuals`, Icon: SendIcon },
    { id: "overview", label: gt`Overview`, Icon: ChartNoAxesCombinedIcon },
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
          <T>Unofficial build</T>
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
              onClick={() => setRefresh(refresh + 1)}
            >
              <RefreshCwIcon />
            </Button>
          </div>
          <div className="space-y-1 text-xs text-warning-foreground">
            {!!offline.length && (
              <p>
                <T>Not live</T> · {offline.map((env) => env.label).join(", ")}
              </p>
            )}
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
            {spaces.some(({ files }) => files && files.shown < files.total) && (
              <p className={muted}>
                <T>Partial operation history. Load more in Outbound & Visuals.</T>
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
                {id === "approvals" && waits > 0 && <Badge>{waits}</Badge>}
              </Button>
            ))}
          </nav>
          {tab === "approvals" ? (
            <Approvals spaces={spaces} pending={pendingItems} />
          ) : tab === "outbound" ? (
            <OutboundFeed
              spaces={spaces}
              entries={outboundEntries}
              more={() => setLimit(limit + 48)}
            />
          ) : (
            overviews.map((overview) => <Overview key={overview.groupKey} overview={overview} />)
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
