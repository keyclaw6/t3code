import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthFilesystemReadScope,
  type EnvironmentId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef } from "react";
import { create } from "zustand";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { vcsEnvironment } from "~/state/vcs";
import {
  extractCopySection,
  gitTextBlobId,
  parseCompanyStateInactive,
  parseDecisionFile,
  parseDecisionsLog,
  parseDepartmentState,
  parseMissionFile,
  parseNonGoals,
  type CheckoutVcsFacts,
  type CompanyCoreProbe,
  type DecisionLogEntry,
  type DepartmentSummary,
  type MissionEntry,
  type NonGoalEntry,
  type ParsedDecision,
} from "./decisions";
import { parseHappened, type HappenedLine } from "./board";
import {
  parseOperation,
  parseOutbound,
  parsePending,
  type Outbound,
  type Pending,
} from "./records";
import { readCheckouts, readSentReceipts, readSnoozes, type Checkout } from "./local";
import {
  decisionPage,
  findStandstill,
  isQuestionFile,
  namedStandstills,
  planOperationReads,
  waitingQuestions,
  type Project,
} from "./scope";

const HAPPENED = "board/happened.md";
const RULES = "board/rules.md";
const OUTBOUND = "board/outbound.jsonl";
const OPERATIONS = "state/operations";
const AUTHORITY = "AUTHORITY.md";
const PLAN = "lead/PLAN.md";
const LEAD_AGENTS = "lead/lead-AGENTS.md";
const NON_GOALS = "lead/NON-GOALS.md";
const MISSIONS = "lead/missions";
const GO_TO_MARKET = "lead/go-to-market.md";
const VISION = "VISION.md";
const DEPARTMENTS = "departments";
const DECISIONS = "decisions";
const PENDING = "board/pending";
/** Far above what a company keeps, so an old question never makes room for newer finished ones. */
const DECISION_LIMIT = 400;
const options = { refresh: true, reportFailure: false, reportDefect: false };

export interface ResolvedCopySection {
  readonly text: string | null;
  readonly blob: string | null;
  readonly error?: boolean | undefined;
}

export interface Files {
  readonly authority: string | null | undefined;
  readonly plan: string | null | undefined;
  readonly leadAgents: string | null | undefined;
  readonly vision: string | null | undefined;
  readonly goToMarket: string | null | undefined;
  readonly rules: string | null | undefined;
  readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
  readonly missions: readonly MissionEntry[];
  readonly departments: readonly DepartmentSummary[];
  readonly decisionLog: readonly DecisionLogEntry[];
  readonly happened: readonly HappenedLine[];
  readonly decisions: readonly ParsedDecision[];
  readonly decisionsTotal: number;
  readonly copySections: Readonly<Record<string, ResolvedCopySection>>;
  readonly pending: Pending[];
  readonly rows: Outbound[];
  readonly errors: string[];
  readonly operations: ReadonlySet<string>;
  readonly total: number;
  readonly shown: number;
}

type CachedOperation = { readonly row: Outbound } | { readonly error: true };

interface BaseSnapshot {
  readonly authority: string | null | undefined;
  readonly plan: string | null | undefined;
  readonly leadAgents: string | null | undefined;
  readonly vision: string | null | undefined;
  readonly goToMarket: string | null | undefined;
  readonly rules: string | null | undefined;
  readonly nonGoals: readonly NonGoalEntry[] | null | undefined;
  readonly missions: readonly MissionEntry[];
  readonly departments: readonly DepartmentSummary[];
  readonly decisionLog: readonly DecisionLogEntry[];
  readonly happened: readonly HappenedLine[];
  readonly decisions: readonly ParsedDecision[];
  readonly decisionsTotal: number;
  readonly copySections: Readonly<Record<string, ResolvedCopySection>>;
  readonly pending: Pending[];
  readonly outboundRows: Outbound[];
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

const QUESTION_FILE = /^[^.][^/\\]*\.md$/i;
const HOLDS_A_SECRET = /(?:credential|secret|password|token|key|auth[-_.]?code)/i;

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
        // A question about a key is still his to answer, and the file holds only the question.
        (dir === DECISIONS || !HOLDS_A_SECRET.test(name))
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

  const [
    authority,
    plan,
    leadAgents,
    vision,
    goToMarket,
    rules,
    nonGoals,
    happened,
    outbound,
    rootDecisions,
    docsDecisions,
  ] = await Promise.all([
    file(AUTHORITY, (s) => s),
    file(PLAN, (s) => s),
    file(LEAD_AGENTS, (s) => s),
    file(VISION, (s) => s),
    file(GO_TO_MARKET, (s) => s),
    file(RULES, (s) => s),
    file(NON_GOALS, parseNonGoals),
    file(HAPPENED, parseHappened),
    file(OUTBOUND, parseOutbound),
    file("DECISIONS.md", (s) => parseDecisionsLog(s, 12)),
    file("docs/DECISIONS.md", (s) => parseDecisionsLog(s, 12)),
  ]);
  if (outbound) outboundRows.push(...outbound.rows);
  if (outbound?.invalid) errors.add(OUTBOUND);
  const decisionLog = rootDecisions?.length ? rootDecisions : (docsDecisions ?? []);

  signal.throwIfAborted();
  const jsonRe = /^[\w-][\w.-]*\.json$/i;
  const mdRe = QUESTION_FILE;
  const [asks, allOperations, allDecisions, missionPaths, deptEntries] = await Promise.all([
    listMatchingPaths(project, PENDING, jsonRe, errors),
    listMatchingPaths(project, OPERATIONS, jsonRe, errors),
    listMatchingPaths(project, DECISIONS, mdRe, errors),
    listMatchingPaths(project, MISSIONS, mdRe, errors),
    list(project, DEPARTMENTS).catch(() => []),
  ]);

  const departments: DepartmentSummary[] = [];
  const deptSlugs = deptEntries
    .filter((entry) => entry.kind === "directory" && entry.path.startsWith(DEPARTMENTS + "/"))
    .map((entry) => entry.path.slice(DEPARTMENTS.length + 1))
    .filter((slug) => !slug.includes("/") && !slug.startsWith("."))
    .toSorted();

  for (let i = 0; i < deptSlugs.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      deptSlugs.slice(i, i + 4).map(async (slug) => {
        const stateContents = await read(project, `${DEPARTMENTS}/${slug}/STATE.md`).catch(
          () => null,
        );
        if (!stateContents) return;
        departments.push(parseDepartmentState(slug, stateContents));
      }),
    );
  }
  departments.sort((a, b) => a.name.localeCompare(b.name));

  const questions = allDecisions.filter(isQuestionFile);
  const decisionPaths = decisionPage(questions, DECISION_LIMIT);
  const decisionsTotal = questions.length;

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

  // Resolve referenced copy files once per unique file path for both open and catalog decisions.
  const copyByFile = new Map<string, Set<string>>();
  for (const decision of decisions) {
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
    leadAgents,
    vision,
    goToMarket,
    rules,
    nonGoals,
    missions,
    departments,
    decisionLog,
    happened: happened ?? [],
    decisions,
    decisionsTotal,
    copySections,
    pending,
    outboundRows,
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
    leadAgents: base.leadAgents,
    vision: base.vision,
    goToMarket: base.goToMarket,
    rules: base.rules,
    nonGoals: base.nonGoals,
    missions: base.missions,
    departments: base.departments,
    decisionLog: base.decisionLog,
    happened: base.happened,
    decisions: base.decisions,
    decisionsTotal: base.decisionsTotal,
    copySections: base.copySections,
    pending: base.pending,
    rows,
    errors: [...errors],
    operations: known ?? new Set(base.allOperations),
    total: base.allOperations.length,
    shown: page.length,
  };
}

/** Questions waiting in the companies' files, for the board's button while the board is closed. */
export const useQuestionCount = create<{
  readonly count: number;
  /** How many of them something stands still for. */
  readonly stopped: number;
}>(() => ({ count: 0, stopped: 0 }));

async function countQuestions(checkouts: readonly Checkout[]) {
  const found: Parameters<typeof waitingQuestions>[0][number][] = [];
  // A company's checkouts are kept with the one to believe first in front.
  const plans = new Map<string, string>();
  for (const { groupKey, vcs, ...checkout } of checkouts) {
    const project = checkout as unknown as Project;
    const plan = plans.has(groupKey) ? null : await read(project, PLAN).catch(() => null);
    if (plan) plans.set(groupKey, plan);
    const errors = new Set<string>();
    const paths = await listMatchingPaths(project, DECISIONS, QUESTION_FILE, errors);
    // What could not be read is not an empty desk.
    if (errors.size) throw new Error(DECISIONS);
    for (const path of decisionPage(paths.filter(isQuestionFile), DECISION_LIMIT)) {
      const contents = await read(project, path);
      if (contents !== null) {
        found.push({ groupKey, vcs, decision: parseDecisionFile(path, contents) });
      }
    }
  }
  const named = namedStandstills([...plans].map(([groupKey, plan]) => ({ groupKey, plan })));
  const waits = waitingQuestions(found, readSnoozes(), readSentReceipts());
  return {
    count: waits.length,
    stopped: waits.filter(({ question, decision }) =>
      findStandstill(decision, named.get(question), Date.now()),
    ).length,
  };
}

/** Keeps the count current every few minutes, so a new question shows before he opens the board. */
export function QuestionWatch() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the companies' files are external state
  useEffect(() => {
    let stopped = false;
    const run = () => {
      const checkouts = readCheckouts().filter(({ environmentId }) =>
        readEnvironmentScope(environmentId as EnvironmentId, AuthFilesystemReadScope),
      );
      if (document.hidden || !checkouts.length) return;
      countQuestions(checkouts).then(
        (counts) => {
          if (!stopped) useQuestionCount.setState(counts);
        },
        // A machine that does not answer leaves the last count standing.
        () => {},
      );
    };
    run();
    const timer = setInterval(run, 5 * 60_000);
    document.addEventListener("visibilitychange", run);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, []);
  return null;
}

export function WorkspaceReader({
  project,
  limit,
  refresh,
  report,
}: {
  project: Project;
  limit: number;
  /** Counts the times he asked to read everything again. */
  refresh: number;
  report: (files: Files | null) => void;
}) {
  const granted = useEnvironmentScope(project.environmentId, AuthFilesystemReadScope);
  const known = useRef<ReadonlySet<string> | undefined>(undefined);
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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- he asked to read the files again now
  useEffect(() => {
    if (refresh) triggerRef.current?.("refresh");
  }, [refresh]);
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

async function probeRaw(
  project: Project,
  relativePath: string,
): Promise<{ readonly exists: boolean; readonly contents: string | null }> {
  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.readFile({
      environmentId: project.environmentId,
      input: { cwd: project.workspaceRoot, relativePath, allowMissing: true },
    }),
    options,
  );
  if (result._tag === "Failure") return { exists: false, contents: null };
  if (result.value.exists === false) return { exists: false, contents: null };
  return { exists: true, contents: result.value.contents };
}

export function WorkspaceCoreProbe({
  project,
  report,
}: {
  project: Project;
  report: (probe: CompanyCoreProbe) => void;
}) {
  const granted = useEnvironmentScope(project.environmentId, AuthFilesystemReadScope);
  const publish = useEffectEvent(report);
  const { id, environmentId, workspaceRoot } = project;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lightweight core-carrying and active-company probe before full workspace reads
  useEffect(() => {
    if (!granted) {
      // Nothing can be read here, so it is not a company he can see; waiting would never end.
      publish({
        hasCore: false,
        hasAuthority: false,
        hasLead: false,
        hasVision: false,
        hasRegistry: false,
        explicitlyInactive: false,
      });
      return;
    }
    let cancelled = false;
    const target = { id, environmentId, workspaceRoot };
    void Promise.all([
      probeRaw(target, "core/always-on.md"),
      probeRaw(target, AUTHORITY),
      probeRaw(target, "lead/lead-AGENTS.md"),
      probeRaw(target, VISION),
      probeRaw(target, "registry.toml"),
      probeRaw(target, "state/company-state.json"),
      probeRaw(target, "board/board.json"),
    ]).then(([coreFile, authFile, leadFile, visionFile, regFile, companyState, boardConfig]) => {
      if (cancelled) return;
      publish({
        hasCore: coreFile.exists,
        hasAuthority: authFile.exists,
        hasLead: leadFile.exists,
        hasVision: visionFile.exists,
        hasRegistry: regFile.exists,
        explicitlyInactive:
          parseCompanyStateInactive(companyState.contents) ||
          parseCompanyStateInactive(boardConfig.contents),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [granted, id, environmentId, workspaceRoot]);
  return null;
}
