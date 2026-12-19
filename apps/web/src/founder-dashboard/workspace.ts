import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AuthFilesystemReadScope } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef } from "react";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import {
  parseMetrics,
  parseOperation,
  parseOutbound,
  parsePending,
  type Metric,
  type Outbound,
  type Pending,
} from "./records";
import { operationPage, selectOperationsToRead, type Project } from "./scope";

export const INITIAL_OPERATION_LIMIT = 24;
export const METRICS = "board/metrics.json";
export const OUTBOUND = "board/outbound.jsonl";
export const OPERATIONS = "state/operations";
export const HOLDS = "board/holds.json";
export const AUTHORITY = "AUTHORITY.md";
export const PLAN = "lead/PLAN.md";
const PENDING = "board/pending";
const EMPTY_SET: ReadonlySet<string> = new Set();
const options = { refresh: true, reportFailure: false, reportDefect: false };

export interface Files {
  readonly authority: string | null | undefined;
  readonly plan: string | null | undefined;
  readonly metrics: Metric[] | null | undefined;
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
  readonly metrics: Metric[] | null | undefined;
  readonly pending: Pending[];
  readonly outboundRows: Outbound[];
  readonly outboundMissing: boolean;
  readonly baseErrors: readonly string[];
  readonly allOperations: readonly string[];
}

export async function read(project: Project, relativePath: string) {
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

async function loadBase(project: Project, signal: AbortSignal): Promise<BaseSnapshot> {
  const errors = new Set<string>();
  const pending: Pending[] = [];
  const outboundRows: Outbound[] = [];
  async function file<T>(path: string, parse: (contents: string) => T) {
    try {
      const contents = await read(project, path);
      return contents === null ? null : parse(contents);
    } catch {
      errors.add(path);
      return undefined;
    }
  }

  const [authority, plan, metrics, outbound] = await Promise.all([
    file(AUTHORITY, (s) => s),
    file(PLAN, (s) => s),
    file(METRICS, parseMetrics),
    file(OUTBOUND, parseOutbound),
  ]);
  if (outbound) outboundRows.push(...outbound.rows);
  if (outbound?.invalid) errors.add(OUTBOUND);
  async function jsonPaths(dir: string) {
    try {
      return (await list(project, dir)).flatMap(({ path, kind }) => {
        if (kind !== "file" || !path.startsWith(dir + "/")) return [];
        const name = path.slice(dir.length + 1);
        return /^[\w-][\w.-]*\.json$/i.test(name) &&
          !/(?:credential|secret|password|token|key|auth[-_.]?code)/i.test(name)
          ? [path]
          : [];
      });
    } catch {
      // Stock listEntries does not distinguish an absent optional directory from a failed read.
      const parent = dir.split("/")[0]!;
      const entries = await list(project, parent).catch(() => null);
      if (
        entries
          ? entries.some((entry) => entry.path === dir)
          : (await list(project, "").catch(() => null))?.some((entry) => entry.path === parent) !==
            false
      )
        errors.add(dir);
      return [];
    }
  }
  signal.throwIfAborted();
  const [asks, allOperations] = await Promise.all([jsonPaths(PENDING), jsonPaths(OPERATIONS)]);
  for (let i = 0; i < asks.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      asks.slice(i, i + 4).map(async (path) => {
        const item = await file(path, parsePending);
        if (item) pending.push(item);
      }),
    );
  }
  return {
    authority,
    plan,
    metrics,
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
    metrics: base.metrics,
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
        if (mode === "refresh" || base === null) {
          const nextBase = await loadBase({ id, environmentId, workspaceRoot }, signal);
          base = nextBase;
          const livePaths = new Set(nextBase.allOperations);
          for (const key of opCache.keys()) {
            if (!livePaths.has(key)) opCache.delete(key);
          }
          const currentKnown = known.current;
          const page = operationPage(nextBase.allOperations, limitRef.current, currentKnown);
          const hot = new Set(
            operationPage(nextBase.allOperations, INITIAL_OPERATION_LIMIT, currentKnown),
          );
          const toFetch = selectOperationsToRead(page, hot, new Set(opCache.keys()), true);
          const transientErrors = await readOperationBatch(
            { id, environmentId, workspaceRoot },
            toFetch,
            opCache,
            signal,
          );
          if (!signal.aborted) {
            const data = assembleFiles(nextBase, page, opCache, transientErrors, currentKnown);
            known.current = data.operations;
            publish(data);
          }
        } else {
          const currentBase = base;
          const page = operationPage(currentBase.allOperations, limitRef.current, known.current);
          const toFetch = selectOperationsToRead(page, EMPTY_SET, new Set(opCache.keys()), false);
          const transientErrors = await readOperationBatch(
            { id, environmentId, workspaceRoot },
            toFetch,
            opCache,
            signal,
          );
          if (!signal.aborted) {
            const data = assembleFiles(currentBase, page, opCache, transientErrors, known.current);
            publish(data);
          }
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
