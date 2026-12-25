// @ts-nocheck -- a bench outside every tsconfig: it borrows the web app's packages at run time.
/* oxlint-disable */
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
import { useEffect, useState, type ReactNode } from "react";
import { ENV, fixture, groups, shells } from "./fixture";

type Any = any;

const get = (path: string, params: Record<string, string>) =>
  Atom.make(
    Effect.tryPromise(async () => {
      const response = await fetch(`${path}?${new URLSearchParams(params)}`);
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    }),
  );

// ~/hooks/useSidebarProjectGroups
export const useSidebarProjectGroups = () => groups;
// ~/state/entities
export const useQuietThreadShells = () => shells;
export const useThreadStatus = () => "live";
// ~/state/environments
export const useEnvironmentIdentities = () => [{ environmentId: ENV, label: "ASUS" }];
// ~/state/shell
export const liveShellEnvironmentIdsAtom = Atom.make(new Set([ENV]));
// ~/state/projects
export const projectEnvironment = {
  readFile: ({ input }: Any) =>
    get("/file", { cwd: input.cwd, path: input.relativePath, missing: "1" }),
  listEntries: ({ input }: Any) => get("/list", { cwd: input.cwd, path: input.directoryPath }),
};
export const environmentProjects = { projectsAtom: Atom.make([]) };
// ~/state/session
export const useEnvironmentScope = () => true;
export const readEnvironmentScope = () => true;
// ~/state/server, vcs, review
export const serverEnvironment = {
  scheduledTasksLive: () => ({ mock: "tasks" }),
  setScheduledTaskEnabled: { label: "setScheduledTaskEnabled" },
};
export const vcsEnvironment = { status: ({ input }: Any) => ({ mock: "vcs", ...input }) };
export const reviewEnvironment = { diffPreview: ({ input }: Any) => ({ mock: "diff", ...input }) };
// ~/state/query
export function useEnvironmentQuery(query: Any) {
  const [vcs, setVcs] = useState<Any>(null);
  const cwd = query?.mock === "vcs" ? query.cwd : null;
  useEffect(() => {
    if (cwd)
      void fetch(`/vcs?cwd=${encodeURIComponent(cwd)}`).then(async (r) => setVcs(await r.json()));
  }, [cwd]);
  if (query?.mock === "tasks")
    return { data: { tasks: fixture.tasks }, isPending: false, isSuccess: true };
  return { data: vcs, isPending: false, isSuccess: Boolean(vcs), error: null };
}
// ~/state/threads
const empty = Atom.make({ approvals: [], userInputs: [] });
export const environmentThreadDetails = {
  pendingRequestsAtom: () => empty,
  threadAtom: Atom.family(({ threadId }: Any) => {
    const text = fixture.results[threadId];
    const run = fixture.threads.find((t) => t.thread_id === threadId || t.id === threadId)?.run;
    return Atom.make({
      projection: {
        runs: run ? [run] : [],
        messages: text ? [{ id: "m", role: "assistant", text }] : [],
      },
    });
  }),
};
export const threadEnvironment = {
  startTurn: { label: "startTurn" },
  settle: { label: "settle" },
  respondToUserInput: { label: "respondToUserInput" },
};
export const environmentThreadShells = { quietThreadShellsAtom: Atom.make([]) };
// ~/state/use-orchestration-command and use-atom-command: record, never send.
export const useOrchestrationCommand = (command: Any) => async (payload: unknown) => {
  window.sent.push({ command: command.label, payload });
  await new Promise((resolve) => setTimeout(resolve, 250));
  return location.search.includes("fail") ? { _tag: "Failure" } : { _tag: "Success", value: {} };
};
export const useAtomCommand = useOrchestrationCommand;
// ~/assets/assetUrls
export function useAssetUrlState(_env: unknown, resource: Any) {
  if (!resource) return { _tag: "Idle" };
  const query = new URLSearchParams({ cwd: resource.cwd, path: resource.path });
  return { _tag: "Success", url: `/asset?${query}` };
}
// ~/speech/useTextFieldSpeech
export const useTextFieldSpeech = () => ({});
export const TextFieldDictationCover = ({ children }: { children: ReactNode }) => children;
export const TextFieldSpeechControls = () => (
  <button
    type="button"
    aria-label="Dictate"
    className="inline-flex size-7 shrink-0 items-center justify-center text-muted-foreground"
  >
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4" />
    </svg>
  </button>
);
// ~/components/ui/sidebar
export const useSidebarMobile = () => ({ isMobile: false, setOpenMobile: () => {} });

export const SidebarInset = ({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) => (
  <main className={`relative flex w-full flex-1 flex-col bg-background ${className}`}>
    {children}
  </main>
);
// ~/components/chat/ChildThreadApprovals
export const ChildApproval = () => <p>Approval request</p>;
// ~/lib/sideChatPane
export const resolveThreadOpenRoute = (ref: unknown) => ref;
