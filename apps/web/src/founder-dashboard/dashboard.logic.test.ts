import {
  EnvironmentId,
  ProjectId,
  RunId,
  RuntimeRequestId,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { questionCommand } from "./answers";
import {
  canDisableScheduledTask,
  evaluateLiveTimer,
  extractCopySection,
  formatDecisionReply,
  gitTextBlobId,
  isActiveCoreCompany,
  mergeDecisionCopies,
  parseBoardMembers,
  parseCompanyStateInactive,
  parseDecisionFile,
  parseDecisionsLog,
  parseDepartmentState,
  parseMissionFile,
  parseNonGoals,
  parseStrictInstant,
  parseTimedLanes,
} from "./decisions";
import {
  category,
  isAutonomous,
  parseAuthority,
  parseMetrics,
  parseOperation,
  parseOutbound,
  parsePending,
  parsePlan,
  requestHold,
} from "./records";
import {
  decisionPage,
  mergeCompanyOverviews,
  mergeDecisions,
  mergeOutboundRows,
  mergePendingItems,
  operationPage,
  originThread,
  planOperationReads,
  selectThreads,
  sinceLastVisit,
  waiting,
} from "./scope";

const at = "2026-12-19T10:00:00Z";
const row = { type: "website_change", ref: "launch", lane: "web", at, state: "proposed" };

describe("company files", () => {
  it("keeps nested exceptions and graduation conditions in both authority profiles", () => {
    for (const [plan, lane] of [
      ["business plan (ClickUp `abcd1234`)", "Illustrations"],
      ["lead/PLAN.md", "Organic posts"],
    ] as const) {
      const result = parseAuthority(
        [
          "## What matters here",
          plan,
          "## What you may decide",
          "- **You decide yourself:** internal work.",
          "- **The board decides:** contracts.",
          "- **Standing spending allowance:** unset.",
          "- **What goes out without approval:**",
          "  - **Website:** reviewed changes.",
          "",
          "  Exceptions need review. " +
            lane +
            " graduate only after one unchanged batch; ads stay manual.",
          "- **Reaching the board:** private route.",
        ].join("\n"),
      );
      expect(result.sections).toEqual([
        { title: "You decide yourself", body: "internal work." },
        { title: "The board decides", body: "contracts." },
        { title: "Standing spending allowance", body: "unset." },
        {
          title: "What goes out without approval",
          body: expect.stringContaining("Exceptions need review."),
        },
        {
          title: "Graduating",
          body: lane + " graduate only after one unchanged batch; ads stay manual.",
        },
      ]);
      expect(result.planUrl).toBe(
        plan.includes("ClickUp") ? "https://app.clickup.com/t/abcd1234" : undefined,
      );
    }
  });

  it("preserves the plan's actual order and names, without inventing time horizons", () => {
    const sections = parsePlan(
      "# Plan\n## Active bottlenecks\nOne\n## Priorities · board-set order\n1. Product\n## Active & waiting jobs\n- Held\n## Pivot log\nChanged fact",
    );
    expect(sections.map((part) => part.body)).toEqual([
      "One",
      "1. Product",
      "- Held",
      "Changed fact",
    ]);
    expect(sections[1]?.title).toBe("Priorities · board-set order");
  });

  it("accepts a source-bound decision without inventing question text", () => {
    const decision = {
      ref: "work-3",
      version: 2,
      status: "waiting for the board",
      material: "draft:3@2",
      choices: ["hold"],
      origin: { threadId: "original" },
    };
    expect(parsePending(JSON.stringify(decision))).toEqual(decision);
    expect(parsePending(JSON.stringify({ ...decision, status: "closed" }))).toBeNull();
  });

  it("keeps real zeroes separate from missing readings and incompatible units", () => {
    const readings = [
      { label: "Sites", value: 0 },
      { label: "Capacity", unit: "kWh", value: 88 },
    ];
    expect(parseMetrics(JSON.stringify({ metrics: readings }))).toEqual(readings);
    expect(() => parseMetrics('[{"label":"Sites","value":null}]')).toThrow();
  });

  it("pairs a definition with a reading only by ID within this file", () => {
    const def = { id: "count", label: "Orders", unit: "orders" };
    const other = { id: "energy", label: "Consumption", unit: "kWh" };
    const reading = { id: "count", value: 0 };
    const lines = [def, other, reading].map((r) => JSON.stringify(r)).join("\n");
    expect(parseMetrics(lines)).toEqual([{ ...def, ...reading }]);
    expect(() => parseMetrics(JSON.stringify([other, reading]))).toThrow();
    expect(() => parseMetrics(JSON.stringify([{ ...def, value: null }]))).toThrow();
    expect(() => parseMetrics(JSON.stringify([def, { ...reading, unit: "kWh" }]))).toThrow();
  });

  it("deduplicates revisions and flags bad lines without promoting ambiguous receipts", () => {
    const next = {
      ...row,
      state: "verified",
      receipt: "release:7",
      autonomous: true,
      assets: { before: "a.png", after: "b.png" },
    };
    const feed = parseOutbound([JSON.stringify(row), "{", JSON.stringify(next)].join("\n"));
    expect(feed).toEqual({ rows: [next], invalid: 1 });
    expect(isAutonomous(next)).toBe(true);
    const operation = parseOperation(
      JSON.stringify({
        id: "mail",
        status: "provider_accepted",
        target: "Gmail reply",
        updated_at: at,
        provider_result: "mail:1",
        history: [{ at, event: "attempting", note: null }],
        authorization_ref: "decision:12",
      }),
    );
    expect(operation).toMatchObject({
      state: "provider_accepted",
      receipt: "mail:1",
      operation: { authorization_ref: "decision:12" },
    });
    expect(category(operation)).toBe("email");
    expect(isAutonomous(operation)).toBe(false);
  });

  it("prioritizes new receipts over dated history without claiming filename order is chronology", () => {
    const prior = ["mail-20261218", "web-2026-12-19", "undated"];
    expect(operationPage([...prior, "fresh"], 2, new Set(prior))).toEqual([
      "fresh",
      "web-2026-12-19",
    ]);
  });

  it("preserves other holds, refuses destructive repairs and records a request only once", () => {
    const previous = { notes: "keep", holds: [{ lane: "mail", state: "requested", extra: 1 }] };
    const result = requestHold(JSON.stringify(previous), row, at);
    expect(JSON.parse(result!)).toEqual({
      ...previous,
      holds: [...previous.holds, { lane: "web", ref: "launch", state: "requested", at }],
    });
    expect(requestHold(result, row, at)).toBeNull();
    expect(() => requestHold('{"unrelated":true}', row, at)).toThrow();
  });
});

describe("live threads", () => {
  const a = EnvironmentId.make("a");
  const b = EnvironmentId.make("b");
  const projectId = ProjectId.make("project");
  const first = { environmentId: a, id: projectId, workspaceRoot: "/repo" };
  const second = { ...first, environmentId: b };
  const one = { id: "same", projectId, environmentId: a, archivedAt: null };
  const two = { ...one, environmentId: b };
  it("scopes duplicate IDs to their physical project and excludes stale or archived threads", () => {
    const threads = [one, two, { ...one, archivedAt: at }];
    const live = new Set([a, b]);
    expect(selectThreads(threads, [first, second], live)).toEqual([one, two]);
    expect(selectThreads(threads, [second], live)).toEqual([two]);
    expect(selectThreads(threads, [second], new Set([a]))).toEqual([]);
    const pending = parsePending(
      '{"ref":"ask","question":"Go?","origin":{"threadId":"same","environmentId":"b"}}',
    )!;
    expect(originThread(pending, first, threads)).toBeUndefined();
    expect(originThread(pending, second, threads)).toBe(two);
    expect(waiting({ hasPendingUserInput: true, hasPendingApprovals: false })).toBe(true);
  });

  it("answers the exact request with provider values or custom text, never an incomplete form", () => {
    const ref = { environmentId: b, threadId: ThreadId.make("thread") };
    const requestId = RuntimeRequestId.make("ask");
    const q = {
      id: "choice",
      header: "Review",
      question: "Go?",
      multiSelect: false,
      options: [{ label: "Proceed", value: "go", description: "Start" }],
    };
    const request = {
      requestId,
      createdAt: at,
      questions: [q],
      responseCapability: "live" as const,
      dismissible: false,
    };
    expect(questionCommand(ref, request, { choice: { selectedOptionValues: ["go"] } })).toEqual({
      environmentId: b,
      input: { threadId: ref.threadId, requestId, answers: { choice: "go" } },
    });
    expect(
      questionCommand(ref, request, { choice: { customAnswer: "Wait" } })?.input.answers,
    ).toEqual({ choice: "Wait" });
    expect(
      questionCommand(
        ref,
        { ...request, questions: [q, { ...q, id: "second" }] },
        { choice: { customAnswer: "Wait" } },
      ),
    ).toBeNull();
    expect(
      questionCommand(
        ref,
        { ...request, responseCapability: "not_resumable" },
        { choice: { customAnswer: "Wait" } },
      ),
    ).toBeNull();
  });

  it("counts completed threads and record changes strictly after the visit", () => {
    const run = {
      runId: RunId.make("r"),
      status: "completed" as const,
      requestedAt: null,
      startedAt: null,
      completedAt: at,
      assistantMessageId: null,
    };
    expect(sinceLastVisit(null, [], [])).toBeNull();
    expect(sinceLastVisit(Date.parse(at), [{ latestRun: run }], [{ at }])).toEqual({
      completed: 0,
      changed: 0,
    });
    expect(
      sinceLastVisit(
        Date.parse(at) - 1,
        [{ latestRun: run }, { latestRun: { ...run, status: "failed" } }],
        [{ at }],
      ),
    ).toEqual({ completed: 1, changed: 1 });
  });

  it("merges multi-machine copies of one company group without merging across companies", () => {
    const omarchy = {
      ...first,
      environmentLabel: "omarchy",
    };
    const asus = {
      ...second,
      environmentLabel: "asus",
    };
    const otherProject = {
      environmentId: a,
      id: ProjectId.make("other"),
      workspaceRoot: "/other",
      environmentLabel: "omarchy",
    };
    const ask = parsePending(
      '{"ref":"ask-1","version":2,"question":"Ship?","origin":{"threadId":"same","environmentId":"b"}}',
    )!;
    const opOld = parseOperation(
      JSON.stringify({
        id: "op-1",
        status: "attempting",
        target: "Gmail reply",
        updated_at: "2026-12-19T09:00:00Z",
      }),
    );
    const opNew = parseOperation(
      JSON.stringify({
        id: "op-1",
        status: "provider_accepted",
        target: "Gmail reply",
        updated_at: "2026-12-19T10:00:00Z",
        provider_result: "msg:9",
      }),
    );
    const syncedOutbound = { ...row, ref: "send-1", threadId: "same" };
    const spaces = [
      {
        groupKey: "repo:zynexbot",
        groupName: "ZynexGroup",
        project: omarchy,
        threads: [],
        files: {
          authority: "# ZynexGroup — Policy\n",
          plan: null,
          metrics: null,
          pending: [ask],
          rows: [opOld, syncedOutbound],
        },
      },
      {
        groupKey: "repo:zynexbot",
        groupName: "ZynexGroup",
        project: asus,
        threads: [two],
        files: {
          authority: "# ZynexGroup — Policy\n",
          plan: "## Horizon\nShip",
          metrics: [{ label: "Sites", value: 4, asOf: at }],
          pending: [ask],
          rows: [opNew, syncedOutbound],
        },
      },
      {
        groupKey: "repo:klarkladde",
        groupName: "Klarkladde",
        project: otherProject,
        threads: [],
        files: {
          authority: null,
          plan: null,
          metrics: null,
          pending: [ask],
          rows: [opNew],
        },
      },
    ];

    const pending = mergePendingItems(spaces);
    expect(pending).toHaveLength(2);
    expect(pending[0]).toMatchObject({
      space: { project: { environmentId: b } },
      item: ask,
      thread: two,
    });
    expect(pending[1]).toMatchObject({
      space: { groupKey: "repo:klarkladde" },
      thread: undefined,
    });

    const outbound = mergeOutboundRows(spaces);
    expect(outbound).toHaveLength(3);
    expect(
      outbound.find((e) => e.space.groupKey === "repo:zynexbot" && e.row.ref === "op-1"),
    ).toMatchObject({
      space: { project: { environmentId: b } },
      row: { state: "provider_accepted", receipt: "msg:9" },
    });
    expect(
      outbound.find((e) => e.space.groupKey === "repo:zynexbot" && e.row.ref === "send-1"),
    ).toMatchObject({
      space: { project: { environmentId: b } },
      thread: two,
    });

    const overviews = mergeCompanyOverviews(spaces);
    expect(overviews).toHaveLength(2);
    expect(overviews[0]).toEqual({
      groupKey: "repo:zynexbot",
      label: "ZynexGroup · omarchy, asus",
      authority: "# ZynexGroup — Policy\n",
      plan: "## Horizon\nShip",
      metrics: [{ label: "Sites", value: 4, asOf: at }],
    });
    expect(overviews[1]).toEqual({
      groupKey: "repo:klarkladde",
      label: "Klarkladde · omarchy",
      authority: null,
      plan: null,
      metrics: null,
    });
  });

  it("reads only newly paged files on Load more and only hot plus uncached files on refresh", () => {
    const initial = [
      "state/operations/mail-2026-12-19.json",
      "state/operations/mail-2026-12-18.json",
      "state/operations/mail-2026-12-17.json",
      "state/operations/mail-2026-12-16.json",
      "state/operations/mail-2026-12-15.json",
    ];
    const firstLoad = planOperationReads(initial, 2, undefined, new Set(), true, 2);
    expect(firstLoad.page).toEqual([
      "state/operations/mail-2026-12-19.json",
      "state/operations/mail-2026-12-18.json",
    ]);
    expect(firstLoad.toFetch).toEqual(firstLoad.page);

    const known = new Set(initial);
    const cached = new Set(firstLoad.page);
    const loadMore = planOperationReads(initial, 4, known, cached, false, 2);
    expect(loadMore.page).toEqual(initial.slice(0, 4));
    expect(loadMore.toFetch).toEqual([
      "state/operations/mail-2026-12-17.json",
      "state/operations/mail-2026-12-16.json",
    ]);

    for (const path of loadMore.toFetch) cached.add(path);
    const freshA = "state/operations/fresh-a.json";
    const freshB = "state/operations/fresh-b.json";
    const freshC = "state/operations/fresh-c.json";
    const timedRefresh = planOperationReads(
      [...initial, freshA, freshB, freshC],
      5,
      known,
      cached,
      true,
      2,
    );
    expect(timedRefresh.page).toEqual([
      freshC,
      freshB,
      freshA,
      "state/operations/mail-2026-12-19.json",
      "state/operations/mail-2026-12-18.json",
    ]);
    expect(timedRefresh.toFetch).toEqual([freshC, freshB, freshA]);

    for (const path of timedRefresh.toFetch) cached.add(path);
    const steadyRefresh = planOperationReads(
      [...initial, freshA, freshB, freshC],
      5,
      known,
      cached,
      true,
      2,
    );
    expect(steadyRefresh.toFetch).toEqual([freshC, freshB]);
  });
});

describe("v2 decisions, live timers, blob receipts & provenance merge", () => {
  const envAsus = EnvironmentId.make("asus");
  const envOmarchy = EnvironmentId.make("omarchy");
  const projId = ProjectId.make("klarkladde");

  function makeOnceTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
    return {
      id: ScheduledTaskId.make("task-post-1"),
      title: "Release LinkedIn post",
      prompt: "Verify and post",
      projectId: projId,
      threadId: ThreadId.make("thread-1"),
      schedule: { type: "once", runAt: "2026-12-24T10:00:00+01:00" },
      enabled: true,
      nextRunAt: "2026-12-24T10:00:00+01:00",
      lastRunAt: null,
      lastRunStatus: "never",
      lastRunInProgress: false,
      lastRunThreadId: null,
      lastRunError: null,
      createdAt: "2026-12-22T09:00:00+01:00",
      updatedAt: "2026-12-22T09:00:00+01:00",
      ...overrides,
    } as unknown as ScheduledTask;
  }

  it("parses v2 fenced json decision blocks cleanly and rejects duplicate keys and invalid dates", () => {
    const valid = parseDecisionFile(
      "decisions/2026-12-22-post-1.md",
      [
        "# Publish LinkedIn intro post",
        "",
        "```json decision",
        JSON.stringify({
          schema: 2,
          id: "2026-12-22-post-1",
          status: "waiting",
          presented: 2,
          quick: true,
          lane: "linkedin-posts",
          reversibility: "reversible",
          readyAt: "2026-12-22T09:00:00+01:00",
          reviewAvailableAt: "2026-12-22T09:30:00+01:00",
          publishAt: "2026-12-24T10:00:00+01:00",
          task: "task-post-1",
          commit: "0123456789abcdef0123456789abcdef01234567",
          origin: { environmentId: "asus", threadId: "thread-1" },
          copy: { path: "queue/post.md", heading: "Text (v2, DA)" },
          images: ["assets/card.png"],
          choices: ["OK", "No"],
        }),
        "```",
        "",
        "Publish the Danish launch card on Thursday morning?",
        "",
        "## Depth 1: Why",
        "Matches Q4 voice.",
        "",
        "## Depth 10: Unrelated appendix",
        "Must not collide with Depth 1.",
        "",
        "## Depth 2: Evidence",
        "Precedent: approved dark-slate layout on 18 Dec.",
      ].join("\n"),
    );

    expect(valid.parseError).toBeNull();
    expect(valid.state).toBe("waiting");
    expect(valid.version).toBe(2);
    expect(valid.quick).toBe(true);
    expect(valid.quickReplyAllowed).toBe(true);
    expect(valid.why).toBe("Matches Q4 voice.");
    expect(valid.evidence).toContain("Precedent");
    expect(valid.copies).toEqual([{ path: "queue/post.md", heading: "Text (v2, DA)" }]);
    expect(valid.images).toEqual(["assets/card.png"]);
    expect(valid.warnings).toEqual([]);

    const dupKeys = parseDecisionFile(
      "decisions/dup.md",
      '# Dup\n\n```json decision\n{"status":"waiting","status":"approved"}\n```\n',
    );
    expect(dupKeys.parseError).toMatch(/Duplicate JSON key/i);
    expect(dupKeys.quickReplyAllowed).toBe(false);

    expect(Number.isNaN(parseStrictInstant("2026-02-30T10:00:00Z"))).toBe(true);
    expect(Number.isNaN(parseStrictInstant("2026-12-22T10:00:00+00:60"))).toBe(true);
    expect(Number.isNaN(parseStrictInstant("2026-12-22T10:00:00"))).toBe(true);
    expect(Number.isFinite(parseStrictInstant("2026-12-22T10:00:00+01:00"))).toBe(true);
  });

  it("handles legacy Klarkladde presented-vs-prepared split without presenting unsent v3 as waiting", () => {
    const legacy = parseDecisionFile(
      "decisions/2026-12-03-linkedin-page.md",
      [
        "# LinkedIn page & first post",
        "",
        "- **Status:** Waiting for Kristian (version 2 shown on Messenger; version 3 prepared, unsent)",
        "- **Covers:** Page setup and first post",
        "",
        "## Brief history",
        "",
        "### Version 3 (prepared, unsent)",
        "**Short version:**",
        "> New unsent v3 copy with `assets/v3.png`.",
        "",
        "### Version 2 (shown to Kristian)",
        "**Short version:**",
        "> Old shown v2 ask with `assets/v2.png`.",
        "> **Svar:** »OK« eller »Nej«",
        "Sent: 15 Dec 2026",
      ].join("\n"),
    );

    expect(legacy.state).toBe("waiting");
    expect(legacy.version).toBe(2);
    expect(legacy.draft?.version).toBe(3);
    expect(legacy.asks[0]?.text).toContain("Old shown v2 ask");
    expect(legacy.images).toEqual(["assets/v2.png"]);
    expect(legacy.quickReplyAllowed).toBe(false);
  });

  it("classifies legacy human-only errands and prevents quick reply", () => {
    const errand = parseDecisionFile(
      "decisions/2026-12-10-billing.md",
      [
        "# Billing card setup",
        "- **Status:** Waiting — needs Kristian to confirm MitID in browser",
      ].join("\n"),
    );
    expect(errand.kind).toBe("errand");
    expect(errand.state).toBe("waiting");
    expect(errand.quickReplyAllowed).toBe(false);
  });

  it("extracts exact copy sections and computes deterministic Git SHA-1 blob IDs", async () => {
    const file = [
      "# Post queue",
      "",
      "## Text (v2, DA)",
      "> Line one",
      "> Line two",
      "",
      "## Text (v3, DA)",
      "Draft three",
    ].join("\n");
    const section = extractCopySection(file, "Text (v2, DA)");
    expect(section).toBe("Line one\nLine two\n");
    const blob = await gitTextBlobId(section!);
    expect(blob).toMatch(/^[0-9a-f]{40}$/);
    // Duplicate heading must return null so UI refuses quick reply
    expect(extractCopySection(`${file}\n## Text (v2, DA)\nDuplicate`, "Text (v2, DA)")).toBeNull();
    expect(extractCopySection(file, "Missing")).toBeNull();
  });

  it("parses timed lanes strictly outside code fences and rejects duplicate lanes", () => {
    const auth = [
      "# Company — Authority",
      "- **The board** here is Kristian Bilstrup and Søren Lund Pedersen.",
      "## Timed auto-approve lanes",
      "```markdown",
      "- `fake-example` | min 1h | reversible | Must be ignored inside fence",
      "```",
      "- `linkedin-posts` | min 24h | reversible | Organic LinkedIn posts",
      "- `dup-lane` | min 12h | reversible | First",
      "- `dup-lane` | min 48h | reversible | Conflicting duplicate",
    ].join("\n");

    const lanes = parseTimedLanes(auth);
    expect([...lanes.keys()]).toEqual(["linkedin-posts"]);
    expect(lanes.get("linkedin-posts")).toEqual({
      lane: "linkedin-posts",
      minHours: 24,
      maxReversibility: "reversible",
      covers: "Organic LinkedIn posts",
    });
    expect(parseBoardMembers(auth)).toEqual(["Kristian Bilstrup", "Søren Lund Pedersen"]);
  });

  it("evaluates live timers accurately and refuses to disable recurring or mismatched tasks", () => {
    const authority = [
      "## Timed auto-approve lanes",
      "- `linkedin-posts` | min 24h | reversible | Organic posts",
    ].join("\n");
    const decision = parseDecisionFile(
      "decisions/2026-12-22-post-1.md",
      [
        "# Post 1",
        "```json decision",
        JSON.stringify({
          schema: 2,
          status: "waiting",
          lane: "linkedin-posts",
          reversibility: "reversible",
          readyAt: "2026-12-22T09:00:00+01:00",
          reviewAvailableAt: "2026-12-22T09:30:00+01:00",
          publishAt: "2026-12-24T10:00:00+01:00",
          task: "task-post-1",
          origin: { environmentId: "asus", threadId: "thread-1" },
        }),
        "```",
        "Post?",
      ].join("\n"),
    );

    const now = Date.parse("2026-12-22T12:00:00+01:00");
    const task = makeOnceTask();

    // No timed lanes in AUTHORITY.md -> always Requires your OK
    expect(
      evaluateLiveTimer(decision, "# Authority\nNo timed lanes.", task, null, now),
    ).toMatchObject({ kind: "requires_ok", reason: "lane_not_authorized" });

    // Authorized lane + matching live once task -> eligible_armed
    expect(evaluateLiveTimer(decision, authority, task, null, now).kind).toBe("eligible_armed");
    expect(canDisableScheduledTask(decision, task)).toBe(true);

    // Offline host -> fail-closed host_offline
    expect(evaluateLiveTimer(decision, authority, undefined, { host: "asus" }, now)).toMatchObject({
      kind: "host_offline",
      host: "asus",
    });

    // Recurring cron task must NEVER be treated as eligible or stoppable
    const cronTask = makeOnceTask({
      schedule: { type: "cron", expression: "0 9 * * *", timezone: "Europe/Copenhagen" } as never,
    });
    expect(evaluateLiveTimer(decision, authority, cronTask, null, now).kind).toBe("mismatch");
    expect(canDisableScheduledTask(decision, cronTask)).toBe(false);

    // Wrong thread must NEVER be stoppable
    const wrongThread = makeOnceTask({ threadId: ThreadId.make("other-thread") });
    expect(evaluateLiveTimer(decision, authority, wrongThread, null, now).kind).toBe("mismatch");
    expect(canDisableScheduledTask(decision, wrongThread)).toBe(false);
  });

  it("merges multi-checkout decision copies by VCS provenance and surfaces real conflicts", () => {
    const cleanCurrent = {
      onDefault: true,
      dirty: false,
      ahead: 0,
      behind: 0,
      headSha: "aaa",
      refName: "main",
      hasUpstream: true,
    };
    const cleanBehind = { ...cleanCurrent, behind: 2, headSha: "bbb" };
    const dirtyAhead = { ...cleanCurrent, dirty: true, ahead: 1 };

    // Identical copies collapse cleanly
    const same = mergeDecisionCopies([
      { env: "asus", text: "v2", vcs: cleanCurrent, meta: "asus" },
      { env: "omarchy", text: "v2", vcs: cleanBehind, meta: "omarchy" },
    ]);
    expect(same).toMatchObject({ kind: "one", stale: [] });

    // Clean behind-default yields to clean current-default with explicit stale badge
    const stale = mergeDecisionCopies([
      { env: "asus", text: "v2", vcs: cleanCurrent, meta: "asus" },
      { env: "omarchy", text: "v1", vcs: cleanBehind, meta: "omarchy" },
    ]);
    expect(stale).toMatchObject({
      kind: "one",
      use: { env: "asus" },
      stale: [{ env: "omarchy", behind: 2 }],
    });

    // Dirty or ahead divergence MUST surface as conflict (never silently pick one!)
    const conflict = mergeDecisionCopies([
      { env: "asus", text: "v2", vcs: cleanCurrent, meta: "asus" },
      { env: "omarchy", text: "v1-edit", vcs: dirtyAhead, meta: "omarchy" },
    ]);
    expect(conflict.kind).toBe("conflict");

    // End-to-end mergeDecisions & decisionPage check
    expect(decisionPage(["decisions/2026-12-01-a.md", "decisions/2026-12-22-b.md"], 1)).toEqual([
      "decisions/2026-12-22-b.md",
    ]);

    const dNew = parseDecisionFile(
      "decisions/2026-12-22-x.md",
      '# X\n```json decision\n{"status":"waiting","version":2}\n```\nGo?',
    );
    const dOld = parseDecisionFile(
      "decisions/2026-12-22-x.md",
      '# X\n```json decision\n{"status":"waiting","version":1}\n```\nOld?',
    );
    const merged = mergeDecisions([
      {
        groupKey: "g",
        groupName: "Klarkladde",
        project: {
          id: projId,
          environmentId: envAsus,
          workspaceRoot: "/a",
          environmentLabel: "asus",
        },
        threads: [],
        vcs: cleanCurrent,
        files: { authority: "# Klarkladde — Authority", decisions: [dNew] },
      },
      {
        groupKey: "g",
        groupName: "Klarkladde",
        project: {
          id: projId,
          environmentId: envOmarchy,
          workspaceRoot: "/o",
          environmentLabel: "omarchy",
        },
        threads: [],
        vcs: cleanBehind,
        files: { authority: "# Klarkladde — Authority", decisions: [dOld] },
      },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.decision.version).toBe(2);
    expect(merged[0]!.stale).toEqual([{ env: "omarchy", behind: 2 }]);
    expect(merged[0]!.conflict).toBeNull();
  });

  it("formats attributed Hindsight-friendly replies with Seen receipts, non-goals, and missions", () => {
    const reply = formatDecisionReply({
      actor: "Kristian Bilstrup",
      company: "Klarkladde",
      decision: {
        id: "2026-12-22-post-1",
        title: "Launch card",
        version: 2,
        commit: "0123456789abcdef0123456789abcdef01234567",
      },
      answer: "No",
      reason: "Too flashy for Danish B2B",
      suggestNonGoal: true,
      seen: [
        { label: "queue/post.md#Text (v2, DA)", blob: "abcdef1234567890" },
        { label: "assets/card.png", blob: null },
      ],
    });
    expect(reply).toContain(
      'Kristian Bilstrup answered "Launch card" (Klarkladde · 2026-12-22-post-1, version 2): No',
    );
    expect(reply).toContain("Reason: Too flashy for Danish B2B");
    expect(reply).toContain("lead/NON-GOALS.md");
    expect(reply).toContain("Seen: queue/post.md#Text (v2, DA)@abcdef1234567890");
    expect(reply).toContain("Seen: assets/card.png (unverified)");

    const nonGoals = parseNonGoals(
      "# Standing Non-Goals\n\n## No stock AI gradients\n- **Said:** Keep visuals grounded.\n- **Decision:** 2026-12-22-post-1\n- **Review by:** 2027-03-01\n",
    );
    expect(nonGoals).toEqual([
      expect.objectContaining({
        title: "No stock AI gradients",
        said: "Keep visuals grounded.",
        decision: "2026-12-22-post-1",
        reviewBy: "2027-03-01",
      }),
    ]);

    const mission = parseMissionFile(
      "lead/missions/q1-growth.md",
      "# Q1 LinkedIn Growth\n- **Status:** active\n- **Owner:** marketing\n\n## Outcome\nFirst 50 qualified signups\n\n## Now\nTesting 3 post formats\n\n## Next\nPick winning angle\n",
    );
    expect(mission).toMatchObject({
      slug: "q1-growth",
      title: "Q1 LinkedIn Growth",
      status: "active",
      owner: "marketing",
      outcome: "First 50 qualified signups",
      now: "Testing 3 post formats",
      next: "Pick winning angle",
    });
  });

  it("filters active core companies accurately and parses department states & decision logs", async () => {
    // Active core companies pass
    expect(
      isActiveCoreCompany({
        hasCore: true,
        hasAuthority: true,
        hasLead: true,
        hasVision: false,
        hasRegistry: false,
        explicitlyInactive: false,
      }),
    ).toBe(true);
    expect(
      isActiveCoreCompany({
        hasCore: true,
        hasAuthority: false,
        hasLead: false,
        hasVision: true,
        hasRegistry: false,
        explicitlyInactive: false,
      }),
    ).toBe(true);

    // Non-core repos, personal router (registry.toml), and inactive companies are excluded
    expect(
      isActiveCoreCompany({
        hasCore: false,
        hasAuthority: false,
        hasLead: false,
        hasVision: true,
        hasRegistry: false,
        explicitlyInactive: false,
      }),
    ).toBe(false);
    expect(
      isActiveCoreCompany({
        hasCore: true,
        hasAuthority: false,
        hasLead: false,
        hasVision: false,
        hasRegistry: true,
        explicitlyInactive: false,
      }),
    ).toBe(false);
    expect(
      isActiveCoreCompany({
        hasCore: true,
        hasAuthority: true,
        hasLead: true,
        hasVision: false,
        hasRegistry: false,
        explicitlyInactive: parseCompanyStateInactive(
          JSON.stringify({ live_business_authority_activated: false }),
        ),
      }),
    ).toBe(false);

    // Department state parsing
    const dept = parseDepartmentState(
      "social-media",
      "# Social media: current state\n\n## Now\nRunning LinkedIn.\n\n## Next\nReview batch 2.\n",
      1,
      3,
    );
    expect(dept).toEqual({
      slug: "social-media",
      name: "Social media",
      inboxCount: 1,
      queueCount: 3,
      sections: [
        { title: "Now", body: "Running LinkedIn." },
        { title: "Next", body: "Review batch 2." },
      ],
    });

    // Decision log parsing: Markdown table (docs/DECISIONS.md) and dated sections (DECISIONS.md)
    const tableLog = parseDecisionsLog(
      [
        "# Decisions",
        "",
        "| Date | Decision | Detail |",
        "| --- | --- | --- |",
        "| 2026-12-20 | Ship landing page | Approved dark theme |",
        "| 2026-12-18 | Pick domain | Registered .com |",
      ].join("\n"),
    );
    expect(tableLog).toHaveLength(2);
    expect(tableLog[0]).toMatchObject({
      date: "2026-12-20",
      title: "Ship landing page",
      body: "Approved dark theme",
    });

    const sectionLog = parseDecisionsLog(
      [
        "# Decision log",
        "",
        "## 2026-12-01 — Brand voice",
        "Keep Danish copy calm.",
        "",
        "## 2026-12-19 — LinkedIn cadence",
        "Post twice a week.",
      ].join("\n"),
    );
    expect(sectionLog).toHaveLength(2);
    expect(sectionLog[0]).toMatchObject({
      date: "2026-12-19",
      title: "LinkedIn cadence",
      body: "Post twice a week.",
    });

    // Exact Git SHA-1 blob parity with core/tools/fixtures/decisions-fixtures.json
    const danishQuoted = extractCopySection(
      "# Queue\n\n## Text (v2, Danish)\n> Første linje med æøå.\n> Anden linje.\n\n## Notes\nIgnore\n",
      "Text (v2, Danish)",
    );
    expect(danishQuoted).toBe("Første linje med æøå.\nAnden linje.\n");
    expect(await gitTextBlobId(danishQuoted!)).toBe("5da27903c5f9f73c4502dd3f6de92da13819b920");

    const plainSection = extractCopySection(
      "# Queue\n\n## Draft\nHello world\nSecond line\n",
      "Draft",
    );
    expect(plainSection).toBe("Hello world\nSecond line\n");
    expect(await gitTextBlobId(plainSection!)).toBe("c58903bd79a395051755b3b0fe9c2a96199b17d9");
  });
});
