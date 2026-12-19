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
  type Outbound,
  type Pending,
} from "./records";
import { operationPage, type Project } from "./scope";

export const METRICS = "board/metrics.json";
export const OUTBOUND = "board/outbound.jsonl";
export const OPERATIONS = "state/operations";
export const HOLDS = "board/holds.json";
export const AUTHORITY = "AUTHORITY.md";
export const PLAN = "lead/PLAN.md";
const PENDING = "board/pending";
const options = { refresh: true, reportFailure: false, reportDefect: false };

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

async function loadFiles(
  project: Project,
  limit: number,
  known: ReadonlySet<string> | undefined,
  signal: AbortSignal,
) {
  const errors = new Set<string>();
  const pending: Pending[] = [];
  const rows: Outbound[] = [];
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
  if (outbound) rows.push(...outbound.rows);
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
  const [asks, operations] = await Promise.all([jsonPaths(PENDING), jsonPaths(OPERATIONS)]);
  const page = operationPage(operations, limit, known);
  const paths = [...asks, ...page];
  for (let i = 0; i < paths.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      paths.slice(i, i + 4).map(async (path) => {
        if (path.startsWith(PENDING + "/")) {
          const item = await file(path, parsePending);
          if (item) pending.push(item);
        } else {
          const row = await file(path, parseOperation);
          if (row) rows.push(row);
        }
      }),
    );
  }
  return {
    authority,
    plan,
    metrics,
    pending,
    rows,
    errors: [...errors],
    outboundMissing: outbound === null,
    operations: known ?? new Set(operations),
    total: operations.length,
    shown: page.length,
  };
}

export type Files = Awaited<ReturnType<typeof loadFiles>>;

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
  const publish = useEffectEvent(report);
  const { id, environmentId, workspaceRoot } = project;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read only mounted, visible workspaces, dropping obsolete RPC results
  useEffect(() => {
    if (!granted) {
      publish(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    async function update() {
      if (busy || document.hidden) return;
      busy = true;
      const data = await loadFiles(
        { id, environmentId, workspaceRoot },
        limit,
        known.current,
        signal,
      ).catch(() => null);
      busy = false;
      if (signal.aborted) return;
      if (data) known.current = data.operations;
      publish(data);
    }
    void update();
    const timer = setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [granted, id, environmentId, workspaceRoot, limit]);
  return null;
}
