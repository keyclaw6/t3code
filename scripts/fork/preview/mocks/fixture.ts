// @ts-nocheck -- a bench outside every tsconfig: it borrows the web app's packages at run time.
/* oxlint-disable */
// Live company files come from disk through the dev server; thread lists come from the snapshot
// `fixture.py` wrote. Nothing here can reach a real agent: sends are recorded on `window`.
interface RawRun {
  id: string;
  status: string;
  requestedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
}
interface RawThread {
  id: string;
  projectId: string;
  title: string;
  run: RawRun | null;
  request: { kind: string; created_at: string } | null;
  [key: string]: unknown;
}
export interface Fixture {
  projects: { project_id: string; title: string; workspace_root: string }[];
  threads: RawThread[];
  results: Record<string, string>;
  tasks: { projectId: string }[];
}

export const ENV = "preview-env";
export let fixture: Fixture = { projects: [], threads: [], results: {}, tasks: [] };
export let shells: unknown[] = [];
export let groups: unknown[] = [];

declare global {
  interface Window {
    sent: unknown[];
  }
}
window.sent = [];

const OPEN = new Set(["preparing", "queued", "starting", "running", "waiting"]);

export async function loadFixture() {
  fixture = await (await fetch("/fixture")).json();
  // `?open=<title>` shows a conversation as finished and waiting for his reply.
  const waiting = new URLSearchParams(location.search).get("open");
  for (const t of fixture.threads) {
    if (t.title !== waiting || !t.run) continue;
    t["settledOverride"] = null;
    t.run = { ...t.run, status: "completed", completedAt: t.run.completedAt ?? t.run.requestedAt };
  }
  shells = fixture.threads.map((t) => {
    const open = t.run && OPEN.has(t.run.status) ? t.run : null;
    return {
      ...t,
      environmentId: ENV,
      latestRun: t.run && { ...t.run, runId: t.run.id, assistantMessageId: null },
      runtime: t.run && {
        status: t.run.status,
        activeRunId: open?.id ?? null,
        activityStartedAt: open?.startedAt ?? null,
        providerInstanceId: "preview",
        providerName: null,
        lastError: null,
        updatedAt: t["updatedAt"],
      },
      hasPendingApprovals: t.request?.kind === "approval",
      hasPendingUserInput: t.request?.kind === "user_input",
      pendingUserInputAt: t.request?.created_at ?? null,
      pendingBackgroundTasks: [],
      delegatedFrom: t["delegatedFrom"] ?? null,
      handoff: t["handoff"] ?? null,
      source: { pendingRuntimeRequest: null },
    };
  });
  groups = fixture.projects.map((p) => ({
    projectKey: p.project_id,
    displayName: p.title,
    archived: false,
    isScratch: false,
    memberProjects: [
      {
        id: p.project_id,
        environmentId: ENV,
        workspaceRoot: p.workspace_root,
        title: p.title,
        archivedAt: null,
        environmentLabel: "ASUS",
        physicalProjectKey: p.project_id,
      },
    ],
  }));
}
