import { EnvironmentId, ProjectId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { questionCommand } from "./answers";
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
  mergeCompanyOverviews,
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
