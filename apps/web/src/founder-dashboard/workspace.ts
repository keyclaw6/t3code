import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthFilesystemReadScope,
  type EnvironmentId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef } from "react";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { vcsEnvironment } from "~/state/vcs";
import {
  extractCopySection,
  gitTextBlobId,
  isOpenDecision,
  parseDecisionFile,
  parseMissionFile,
  parseNonGoals,
  type CheckoutVcsFacts,
  type MissionEntry,
  type NonGoalEntry,
  type ParsedDecision,
} from "./decisions";
import {
  parseMetrics,
  parseOperation,
  parseOutbound,
  parsePending,
  type Metric,
  type Outbound,
  type Pending,
} from "./records";
import { decisionPage, planOperationReads, type Project } from "./scope";

export const METRICS = "board/metrics.json";
export const OUTBOUND = "board/outbound.jsonl";
export const OPERATIONS = "state/operations";
export const AUTHORITY = "AUTHORITY.md";
export const PLAN = "lead/PLAN.md";
export const NON_GOALS = "lead/NON-GOALS.md";
export const MISSIONS = "lead/missions";
const DECISIONS = "decisions";
const PENDING = "board/pending";
const DECISION_LIMIT = 60;
const options = { refresh: true, reportFailure: false, reportDefect: false };

export interface ResolvedCopySection {
  readonly text: string | null;
  readonly blob: string | null;
  readonly error?: boolean | undefined;
}

export interface Files {
  readonly authority: string | null | undefined;
  readonly plan: string | null | undefined;
  readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
  readonly missions: readonly MissionEntry[];
  readonly metrics: Metric[] | null | undefined;
  readonly decisions: readonly ParsedDecision[];
  readonly decisionsTotal: number;
  readonly decisionsShown: number;
  readonly copySections: Readonly<Record<string, ResolvedCopySection>>;
  readonly pending: Pending[];
  readonly rows: Outbound[];
  readonly errors: string[];
  readonly outboundMissing: boolean;
  readonly operations: ReadonlySet<string>;
  readonly total: number;
  readonly shown: number;
}

type CachedOperation = { readonly row: Outbound } | { readonly error: true };

interface BaseSnapshot {
  readonly authority: string | null | undefined;
  readonly plan: string | null | undefined;
  readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
  readonly missions: readonly MissionEntry[];
  readonly metrics: Metric[] | null | undefined;
  readonly decisions: readonly ParsedDecision[];
  readonly decisionsTotal: number;
  readonly decisionsShown: number;
  readonly copySections: Readonly<Record<string, ResolvedCopySection>>;
  readonly pending: Pending[];
  readonly outboundRows: Outbound[];
  readonly outboundMissing: boolean;
  readonly baseErrors: readonly string[];
  readonly allOperations: readonly string[];
}

async function read(project: Project, relativePath: string) {
  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.readFile({
      environmentId: project.environmentId,
      input: { cwd: project.workspaceRoot, relativePath, allowMissing: true },
    }),
    options,
  );
  if (result._tag === "Failure") throw squashAtomCommandFailure(result);
  if (result.value.truncated || result.value.readOnly) throw new Error(relativePath);
  return result.value.exists === false ? null : result.value.contents;
}

async function list(project: Project, directoryPath: string) {
  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.listEntries({
      environmentId: project.environmentId,
      input: { cwd: project.workspaceRoot, directoryPath },
    }),
    options,
  );
  if (result._tag === "Failure") throw squashAtomCommandFailure(result);
  if (result.value.truncated) throw new Error(directoryPath);
  return result.value.entries;
}

async function listMatchingPaths(
  project: Project,
  dir: string,
  pattern: RegExp,
  errors: Set<string>,
): Promise<string[]> {
  try {
    return (await list(project, dir)).flatMap(({ path, kind }) => {
      if (kind !== "file" || !path.startsWith(dir + "/")) return [];
      const name = path.slice(dir.length + 1);
      return pattern.test(name) &&
        !/(?:credential|secret|password|token|key|auth[-_.]?code)/i.test(name)
        ? [path]
        : [];
    });
  } catch {
    // Stock listEntries does not distinguish an absent optional directory from a failed read.
    const parts = dir.split("/");
    const parent = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
    const entries = await list(project, parent).catch(() => null);
    if (
      entries
        ? entries.some((entry) => entry.path === dir)
        : parent
          ? (await list(project, "").catch(() => null))?.some(
              (entry) => entry.path === parts[0],
            ) !== false
          : true
    ) {
      errors.add(dir);
    }
    return [];
  }
}

async function loadBase(project: Project, signal: AbortSignal): Promise<BaseSnapshot> {
  const errors = new Set<string>();
  const pending: Pending[] = [];
  const outboundRows: Outbound[] = [];
  const decisions: ParsedDecision[] = [];
  const missions: MissionEntry[] = [];
  const copySections: Record<string, ResolvedCopySection> = {};

  async function file<T>(path: string, parse: (contents: string) => T) {
    try {
      const contents = await read(project, path);
      return contents === null ? null : parse(contents);
    } catch {
      errors.add(path);
      return undefined;
    }
  }

  const [authority, plan, nonGoals, metrics, outbound] = await Promise.all([
    file(AUTHORITY, (s) => s),
    file(PLAN, (s) => s),
    file(NON_GOALS, parseNonGoals),
    file(METRICS, parseMetrics),
    file(OUTBOUND, parseOutbound),
  ]);
  if (outbound) outboundRows.push(...outbound.rows);
  if (outbound?.invalid) errors.add(OUTBOUND);

  signal.throwIfAborted();
  const jsonRe = /^[\w-][\w.-]*\.json$/i;
  const mdRe = /^[\w-][\w.-]*\.md$/i;
  const [asks, allOperations, allDecisions, missionPaths] = await Promise.all([
    listMatchingPaths(project, PENDING, jsonRe, errors),
    listMatchingPaths(project, OPERATIONS, jsonRe, errors),
    listMatchingPaths(project, DECISIONS, mdRe, errors),
    listMatchingPaths(project, MISSIONS, mdRe, errors),
  ]);

  const decisionPaths = decisionPage(
    allDecisions.filter((p) => {
      const name = p.slice(DECISIONS.length + 1);
      return !/^(?:README|template|example)/i.test(name);
    }),
    DECISION_LIMIT,
  );
  const decisionsTotal = allDecisions.filter((p) => {
    const name = p.slice(DECISIONS.length + 1);
    return !/^(?:README|template|example)/i.test(name);
  }).length;

  for (let i = 0; i < asks.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      asks.slice(i, i + 4).map(async (path) => {
        const item = await file(path, parsePending);
        if (item) pending.push(item);
      }),
    );
  }

  for (let i = 0; i < decisionPaths.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      decisionPaths.slice(i, i + 4).map(async (path) => {
        const item = await file(path, (s) => parseDecisionFile(path, s));
        if (item) decisions.push(item);
      }),
    );
  }

  for (let i = 0; i < missionPaths.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      missionPaths.slice(i, i + 4).map(async (path) => {
        const name = path.slice(MISSIONS.length + 1);
        if (/^README/i.test(name)) return;
        const item = await file(path, (s) => parseMissionFile(path, s));
        if (item) missions.push(item);
      }),
    );
  }

  // Resolve referenced copy files for open decisions once per unique file path.
  const copyByFile = new Map<string, Set<string>>();
  for (const decision of decisions) {
    if (!isOpenDecision(decision.state)) continue;
    for (const ref of decision.copies) {
      let set = copyByFile.get(ref.path);
      if (!set) {
        set = new Set();
        copyByFile.set(ref.path, set);
      }
      set.add(ref.heading);
    }
  }
  const copyFilePaths = [...copyByFile.keys()];
  for (let i = 0; i < copyFilePaths.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      copyFilePaths.slice(i, i + 4).map(async (copyPath) => {
        const headings = copyByFile.get(copyPath);
        if (!headings) return;
        let contents: string | null;
        try {
          contents = await read(project, copyPath);
        } catch {
          for (const heading of headings) {
            copySections[`${copyPath}#${heading}`] = { text: null, blob: null, error: true };
          }
          return;
        }
        for (const heading of headings) {
          const text = contents === null ? null : extractCopySection(contents, heading);
          const blob = text !== null ? await gitTextBlobId(text) : null;
          copySections[`${copyPath}#${heading}`] = { text, blob };
        }
      }),
    );
  }

  return {
    authority,
    plan,
    nonGoals,
    missions,
    metrics,
    decisions,
    decisionsTotal,
    decisionsShown: decisionPaths.length,
    copySections,
    pending,
    outboundRows,
    outboundMissing: outbound === null,
    baseErrors: [...errors],
    allOperations,
  };
}

async function readOperationBatch(
  project: Project,
  paths: readonly string[],
  opCache: Map<string, CachedOperation>,
  signal: AbortSignal,
) {
  const transientErrors = new Set<string>();
  for (let i = 0; i < paths.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      paths.slice(i, i + 4).map(async (path) => {
        let contents: string | null;
        try {
          contents = await read(project, path);
        } catch {
          transientErrors.add(path);
          return;
        }
        if (contents === null) {
          opCache.delete(path);
          return;
        }
        try {
          opCache.set(path, { row: parseOperation(contents) });
        } catch {
          opCache.set(path, { error: true });
        }
      }),
    );
  }
  return transientErrors;
}

function assembleFiles(
  base: BaseSnapshot,
  page: readonly string[],
  opCache: ReadonlyMap<string, CachedOperation>,
  transientErrors: ReadonlySet<string>,
  known: ReadonlySet<string> | undefined,
): Files {
  const rows = [...base.outboundRows];
  const errors = new Set(base.baseErrors);
  for (const path of page) {
    if (transientErrors.has(path)) {
      errors.add(path);
      continue;
    }
    const cached = opCache.get(path);
    if (!cached) continue;
    if ("error" in cached) errors.add(path);
    else rows.push(cached.row);
  }
  return {
    authority: base.authority,
    plan: base.plan,
    nonGoals: base.nonGoals,
    missions: base.missions,
    metrics: base.metrics,
    decisions: base.decisions,
    decisionsTotal: base.decisionsTotal,
    decisionsShown: base.decisionsShown,
    copySections: base.copySections,
    pending: base.pending,
    rows,
    errors: [...errors],
    outboundMissing: base.outboundMissing,
    operations: known ?? new Set(base.allOperations),
    total: base.allOperations.length,
    shown: page.length,
  };
}

export function WorkspaceReader({
  project,
  limit,
  initial,
  report,
}: {
  project: Project;
  limit: number;
  initial: ReadonlySet<string> | undefined;
  report: (files: Files | null) => void;
}) {
  const granted = useEnvironmentScope(project.environmentId, AuthFilesystemReadScope);
  const known = useRef(initial);
  const limitRef = useRef(limit);
  const triggerRef = useRef<((mode: "refresh" | "more") => void) | null>(null);
  const publish = useEffectEvent(report);
  const { id, environmentId, workspaceRoot } = project;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read only mounted, visible workspaces, caching older operation pages across refreshes and pagination
  useEffect(() => {
    if (!granted) {
      triggerRef.current = null;
      publish(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const opCache = new Map<string, CachedOperation>();
    let base: BaseSnapshot | null = null;
    let busy = false;
    let pendingMode: "none" | "more" | "refresh" = "none";
    async function run(mode: "refresh" | "more") {
      if (document.hidden) return;
      if (busy) {
        if (pendingMode !== "refresh") pendingMode = mode;
        return;
      }
      busy = true;
      try {
        const isRefresh = mode === "refresh" || base === null;
        let currentBase = base;
        if (isRefresh || currentBase === null) {
          currentBase = await loadBase({ id, environmentId, workspaceRoot }, signal);
          base = currentBase;
          const livePaths = new Set(currentBase.allOperations);
          for (const key of opCache.keys()) {
            if (!livePaths.has(key)) opCache.delete(key);
          }
        }
        const currentKnown = known.current;
        const { page, toFetch } = planOperationReads(
          currentBase.allOperations,
          limitRef.current,
          currentKnown,
          new Set(opCache.keys()),
          isRefresh,
        );
        const transientErrors = await readOperationBatch(
          { id, environmentId, workspaceRoot },
          toFetch,
          opCache,
          signal,
        );
        if (!signal.aborted) {
          const data = assembleFiles(currentBase, page, opCache, transientErrors, currentKnown);
          if (isRefresh) known.current = data.operations;
          publish(data);
        }
      } catch {
        if (!signal.aborted) publish(null);
      }
      busy = false;
      if (!signal.aborted && pendingMode !== "none") {
        const next = pendingMode;
        pendingMode = "none";
        void run(next);
      }
    }
    triggerRef.current = (mode) => {
      void run(mode);
    };
    void run("refresh");
    const timer = setInterval(() => void run("refresh"), 60_000);
    const onVisibility = () => {
      if (!document.hidden) void run("refresh");
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      triggerRef.current = null;
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [granted, id, environmentId, workspaceRoot]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch only the newly added operation page when limit grows
  useEffect(() => {
    const grew = limit > limitRef.current;
    limitRef.current = limit;
    if (grew) triggerRef.current?.("more");
  }, [limit]);
  return null;
}

export function WorkspaceVcsObserver({
  project,
  report,
}: {
  project: Project;
  report: (vcs: CheckoutVcsFacts | null) => void;
}) {
  const publish = useEffectEvent(report);
  const query = useEnvironmentQuery(
    vcsEnvironment.status({
      environmentId: project.environmentId,
      input: {
        cwd: project.workspaceRoot,
        includeRemote: true,
        omitWorkingTreeFiles: true,
      },
    }),
  );
  const data = query.data;
  const isRepo = data?.isRepo ?? false;
  const onDefault = data?.isDefaultRef ?? false;
  const dirty = data?.hasWorkingTreeChanges ?? false;
  const ahead = data?.aheadCount ?? 0;
  const behind = data?.behindCount ?? 0;
  const headSha = data?.headSha ?? null;
  const refName = data?.refName ?? null;
  const hasUpstream = data?.hasUpstream ?? false;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lift passive VCS provenance facts from each mounted checkout atom to parent merge state
  useEffect(() => {
    if (!data || !isRepo) {
      publish(null);
      return;
    }
    publish({ onDefault, dirty, ahead, behind, headSha, refName, hasUpstream });
  }, [data, isRepo, onDefault, dirty, ahead, behind, headSha, refName, hasUpstream]);
  return null;
}

export function EnvironmentTasksObserver({
  environmentId,
  report,
}: {
  environmentId: EnvironmentId;
  report: (tasks: readonly ScheduledTask[] | null) => void;
}) {
  const publish = useEffectEvent(report);
  const query = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const tasks = query.data?.tasks ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lift live scheduled task stream per environment to dashboard timer evaluation
  useEffect(() => {
    publish(tasks);
  }, [tasks]);
  return null;
}
