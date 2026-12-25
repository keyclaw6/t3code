import {
  EnvironmentId,
  ProjectId,
  RuntimeRequestId,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { questionCommand } from "./answers";
import {
  canDisableScheduledTask,
  computeLaneStreaks,
  detectLegacyArtifact,
  summarizeLegacyDecider,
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
  parseHeaderedCopy,
  parseMissionFile,
  parseNonGoals,
  parseRecordedLeadThread,
  parseStrictInstant,
  parseThreeHorizonPlan,
  parseTimedLanes,
  parseVisualFence,
  reflowCopyText,
} from "./decisions";
import { cardVersionKey } from "./local";
import { parseAuthority, parseOperation, parseOutbound, parsePending, parsePlan } from "./records";
import {
  buildAttentionQueue,
  isQuestionFile,
  keepOrder,
  startVisit,
  decisionPage,
  mergeCompanyOverviews,
  mergeDecisions,
  mergeOutboundRows,
  namedStandstills,
  mergePendingItems,
  operationPage,
  originThread,
  planOperationReads,
  resolveReplyRoute,
  selectActiveJobs,
  selectThreads,
  waiting,
  waitingQuestions,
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
  });

  it("prioritizes new receipts over dated history without claiming filename order is chronology", () => {
    const prior = ["mail-20261218", "web-2026-12-19", "undated"];
    expect(operationPage([...prior, "fresh"], 2, new Set(prior))).toEqual([
      "fresh",
      "web-2026-12-19",
    ]);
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
    });
    expect(overviews[1]).toEqual({
      groupKey: "repo:klarkladde",
      label: "Klarkladde · omarchy",
      authority: null,
      plan: null,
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
    expect(same).toMatchObject({ kind: "one" });

    // Clean behind-default yields to clean current-default
    const behind = mergeDecisionCopies([
      { env: "asus", text: "v2", vcs: cleanCurrent, meta: "asus" },
      { env: "omarchy", text: "v1", vcs: cleanBehind, meta: "omarchy" },
    ]);
    expect(behind).toMatchObject({
      kind: "one",
      use: { env: "asus" },
    });

    // Loose files, or both machines behind, never hide a question: the newest shared version speaks.
    const loose = mergeDecisionCopies([
      { env: "asus", text: "v1", vcs: { ...cleanBehind, dirty: true, behind: 6 }, meta: "asus" },
      { env: "omarchy", text: "v2", vcs: { ...cleanBehind, dirty: true }, meta: "omarchy" },
    ]);
    expect(loose).toMatchObject({ kind: "one", use: { env: "omarchy" } });

    // What only one machine has cannot be put in order, so it is a conflict, never a silent pick.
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
    );
    expect(dept).toEqual({
      slug: "social-media",
      name: "Social media",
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

    // A reply with the earlier mail quoted under it is one text. All of it is what he approves.
    const reply = "To: pia@example.dk\nSubject: Re: Net\n\nHej Pia\n\n> Hvornår kan I?\n";
    expect(extractCopySection(`# Q\n\n## Mail\n${reply}`, "Mail")).toBe(reply);

    const plainSection = extractCopySection(
      "# Queue\n\n## Draft\nHello world\nSecond line\n",
      "Draft",
    );
    expect(plainSection).toBe("Hello world\nSecond line\n");
    expect(await gitTextBlobId(plainSection!)).toBe("c58903bd79a395051755b3b0fe9c2a96199b17d9");
  });

  it("parses declarative visual fences safely and rejects percentages or malformed rows", () => {
    // The same words as `core/tools/test_board.py`, so what the check lets through is drawn.
    for (const [kind, body, fits] of [
      ["units", "Place | Runs | Waits for\nA | 2.0 | you: sign", false],
      ["funnel", "Shown | \uff12\nClicked | 1", false],
      ["trend", "Day | Shown | Clicks\n1 Dec | 0 | 0\n2 Dec | 0 | 0", true],
      ["trend", "Day | Shown | Clicks\n1 Dec | 1 | 2.0\n2 Dec | 2 | 0", false],
    ] as const) {
      expect([kind, body, parseVisualFence(kind, body) !== null]).toEqual([kind, body, fits]);
    }
    // A picture in the text and the same one in the list are one picture.
    const pictured = parseDecisionFile(
      "decisions/2026-12-24-call.md",
      `# Call?\n\`\`\`json decision\n${JSON.stringify({ schema: 2, status: "waiting", images: ["decisions/media/chart.webp"] })}\n\`\`\`\n![Chart](media/chart.webp)`,
    );
    expect(pictured.images).toEqual(["decisions/media/chart.webp"]);
    const kpi = parseVisualFence(
      "kpi",
      "Active pilots | 3 | +1 this week\nConversion \\| net | 12% | measured",
    );
    expect(kpi).toEqual({
      kind: "kpi",
      rows: [
        { label: "Active pilots", value: "3", note: "+1 this week" },
        { label: "Conversion | net", value: "12%", note: "measured" },
      ],
    });

    const barsRatio = parseVisualFence("bars", "Pilot seats | 3 | 10 | filled\nDrafts | 2/5");
    expect(barsRatio).toMatchObject({
      kind: "bars",
      mode: "ratio",
      rows: [
        { label: "Pilot seats", value: 3, max: 10, display: "3/10 filled" },
        { label: "Drafts", value: 2, max: 5, display: "2/5" },
      ],
    });

    const barsCount = parseVisualFence("bars", "Facebook | 14 | posts\nLinkedIn | 7 | posts");
    expect(barsCount).toMatchObject({
      kind: "bars",
      mode: "count",
      rows: [
        { label: "Facebook", value: 14, max: 14 },
        { label: "LinkedIn", value: 7, max: 14 },
      ],
    });

    // Reject bare percentages and mixed ratio+count
    expect(parseVisualFence("bars", "Progress | 82%")).toBeNull();
    expect(parseVisualFence("bars", "A | 3/10\nB | 5")).toBeNull();

    const timeline = parseVisualFence(
      "timeline",
      "done | Dec 18 | Landing page live\nnow | Dec 22 | Page setup approval\nblocked | Dec 24 | Paid ads",
    );
    expect(timeline).toEqual({
      kind: "timeline",
      rows: [
        { status: "done", date: "Dec 18", event: "Landing page live" },
        { status: "now", date: "Dec 22", event: "Page setup approval" },
        { status: "blocked", date: "Dec 24", event: "Paid ads" },
      ],
    });
    expect(parseVisualFence("timeline", "bogus | Dec 22 | Bad status")).toBeNull();

    const compare = parseVisualFence(
      "compare",
      "Factor | Option A (Recommended) | Option B\nCost | 0 kr | 500 kr",
    );
    expect(compare).toEqual({
      kind: "compare",
      headers: ["Factor", "Option A (Recommended)", "Option B"],
      rows: [["Cost", "0 kr", "500 kr"]],
    });
    expect(parseVisualFence("compare", "A | B\nonly-one-cell")).toBeNull();
    expect(parseVisualFence("unknown", "A | B")).toBeNull();
  });

  it("reflows soft-wrapped copy, parses headered email/page copy, and detects legacy artifacts truthfully", () => {
    const reflowed = reflowCopyText(
      "Første linje\nder fortsætter her.\n\nAndet afsnit\nmed blødt linjeskift.\n- Punkt 1\n- Punkt 2",
    );
    expect(reflowed).toBe(
      "Første linje der fortsætter her.\n\nAndet afsnit med blødt linjeskift.\n- Punkt 1\n- Punkt 2",
    );

    const email = parseHeaderedCopy(
      "From: kb@zynexgroup.com\nTo: host@example.dk\nSubject: Nettilmelding\n\nHej Peter,\nVi er klar.",
    );
    expect(email.headers).toEqual([
      { key: "From", value: "kb@zynexgroup.com" },
      { key: "To", value: "host@example.dk" },
      { key: "Subject", value: "Nettilmelding" },
    ]);
    expect(email.body).toBe("Hej Peter,\nVi er klar.");

    // Truthful legacy detection
    expect(
      detectLegacyArtifact(
        {
          artifact: null,
          title: "First Facebook post",
          copies: [{ path: "departments/social-media/queue/post-1.md", heading: "Text" }],
          images: [],
          raw: "Same text for LinkedIn later.",
        },
        "Klarkladde",
        ["Hej alle"],
      ),
    ).toEqual({
      type: "post",
      platforms: ["facebook", "linkedin"],
      publisher: "Klarkladde",
    });

    // Never invents a platform when uncertain
    expect(
      detectLegacyArtifact(
        {
          artifact: null,
          title: "Choose accounting vendor",
          copies: [],
          images: [],
          raw: "Compare vendors.",
        },
        "Klarkladde",
        [],
      ),
    ).toBeNull();
  });

  it("parses v2.2 decision artifact, reviews, planning fields, and folds artifact images into receipts", () => {
    const doc = parseDecisionFile(
      "decisions/2026-12-22-cover.md",
      [
        "# Godkend forsidebillede til Facebook og LinkedIn?",
        "```json decision",
        JSON.stringify({
          schema: 2,
          status: "waiting",
          version: 2,
          lane: "social-pages",
          dueBy: "2026-12-24T12:00:00+01:00",
          blocks: "LinkedIn Page launch",
          ifNoAnswer: "Page stays unpublished",
          priority: 1,
          artifact: {
            type: "page",
            platform: "facebook",
            publisher: "Klarkladde",
            cover: "design/fb-cover.png",
            logo: "design/logo.png",
          },
          reviews: [
            {
              version: 1,
              by: "Kristian Bilstrup",
              at: "2026-12-19T14:00:00+01:00",
              outcome: "edited",
              said: "Fjern tekst-overlap i venstre side",
              seen: ["design/fb-cover-v1.png@1111111111111111111111111111111111111111"],
            },
          ],
        }),
        "```",
        "",
        "Opdateret forside uden tekst-overlap.",
      ].join("\n"),
    );

    expect(doc.parseError).toBeNull();
    expect(doc.dueBy).toBe("2026-12-24T12:00:00+01:00");
    expect(doc.blocks).toBe("LinkedIn Page launch");
    expect(doc.ifNoAnswer).toBe("Page stays unpublished");
    expect(doc.priority).toBe(1);
    expect(doc.artifact).toMatchObject({ type: "page", platform: "facebook" });
    expect(doc.images).toEqual(["design/fb-cover.png", "design/logo.png"]);
    expect(doc.reviews).toHaveLength(1);
    expect(doc.reviews[0]?.outcome).toBe("edited");

    const replyWithOutcome = formatDecisionReply({
      actor: "Kristian Bilstrup",
      company: "Klarkladde",
      decision: doc,
      answer: "Approved",
      outcome: "unchanged",
      fallbackNote: "If this isn't yours, pass it to the lead.",
    });
    expect(replyWithOutcome).toContain("Outcome: unchanged");
    expect(replyWithOutcome).toContain("If this isn't yours, pass it to the lead.");
  });

  it("finds where a reply goes without asking him, and says when it is a guess", () => {
    const mkThread = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
      id: ThreadId.make(id),
      environmentId: envAsus,
      projectId: projId,
      title,
      archivedAt: null,
      deletedAt: null,
      settledOverride: null,
      pinnedAt: null,
      updatedAt: "2026-12-22T10:00:00Z",
      lineage: {
        parentThreadId: null,
        relationshipToParent: null,
        rootThreadId: ThreadId.make(id),
      },
      delegatedFrom: null,
      handoff: null,
      ...extra,
    });

    const tLead = mkThread("t-lead", "Klarkladde CEO", { updatedAt: "2026-12-22T09:00:00Z" });
    const tOrigin = mkThread("t-origin", "Social batch 2", { updatedAt: "2026-12-22T08:00:00Z" });
    const tOverride = mkThread("t-override", "Custom thread", {
      updatedAt: "2026-12-22T07:00:00Z",
    });
    const tSubagent = mkThread("t-sub", "Screen 03", {
      lineage: {
        parentThreadId: tOrigin.id,
        relationshipToParent: "subagent" as const,
        rootThreadId: tOrigin.id,
      },
      updatedAt: "2026-12-22T12:00:00Z",
    });
    const tSettled = mkThread("t-settled", "Done thread", {
      settledOverride: "settled" as const,
      updatedAt: "2026-12-22T13:00:00Z",
    });
    const member = {
      project: { id: projId, environmentId: envAsus, workspaceRoot: "/klarkladde" },
      threads: [tLead, tOrigin, tOverride, tSubagent, tSettled],
    };

    expect(
      parseRecordedLeadThread("# Klarkladde Lead\n- **Lead thread:** `asus/t-lead`\n"),
    ).toEqual({ environmentId: "asus", threadId: "t-lead" });

    const lead = { environmentId: envAsus, threadId: tLead.id };
    const origin = { environmentId: envAsus, threadId: tOrigin.id };
    const members = [member];

    // The conversation he started writing to, then where the question came from, then the lead.
    expect(
      resolveReplyRoute({
        origin,
        members,
        recordedLead: lead,
        held: { environmentId: envAsus, threadId: tOverride.id, guessed: false },
      }),
    ).toEqual({ thread: tOverride, guessed: false });
    expect(resolveReplyRoute({ origin, members, recordedLead: lead, held: null })).toEqual({
      thread: tOrigin,
      guessed: false,
    });
    expect(resolveReplyRoute({ origin: null, members, recordedLead: lead, held: null })).toEqual({
      thread: tLead,
      guessed: false,
    });

    // A title never makes a thread the lead (FORK.md): without a recorded one it is a guess.
    const only = (threads: (typeof member)["threads"]) => [{ project: member.project, threads }];
    expect(
      resolveReplyRoute({ origin: null, members: only([tLead]), recordedLead: null, held: null }),
    ).toEqual({ thread: tLead, guessed: true });

    // Newest open before newest finished, and never a helper.
    const tOther = mkThread("t-other", "Website fixes", { updatedAt: "2026-12-22T11:00:00Z" });
    const guess = (threads: (typeof member)["threads"]) =>
      resolveReplyRoute({ origin: null, members: only(threads), recordedLead: null, held: null });
    expect(guess([tSubagent, tSettled, tOther])?.thread).toBe(tOther);
    expect(guess([tSubagent, tSettled])?.thread).toBe(tSettled);
    expect(guess([tSubagent])).toBeNull();

    // A guess he started writing to is still a guess, and a finished conversation still answers.
    const held = { environmentId: envAsus, threadId: tOther.id, guessed: true };
    expect(
      resolveReplyRoute({ origin: null, members: only([tOther]), recordedLead: null, held }),
    ).toEqual({ thread: tOther, guessed: true });
    expect(
      resolveReplyRoute({
        origin: { environmentId: envAsus, threadId: tSettled.id },
        members: only([tSettled, tOther]),
        recordedLead: null,
        held: null,
      }),
    ).toEqual({ thread: tSettled, guessed: false });
  });

  it("rolls up active subagents and multi-level delegated children onto top-level jobs in Teams", () => {
    const mkShell = (id: string, title: string, overrides: Record<string, unknown> = {}) =>
      ({
        id: ThreadId.make(id),
        environmentId: envAsus,
        projectId: projId,
        title,
        archivedAt: null,
        deletedAt: null,
        settledOverride: null,
        handoff: null,
        lineage: {
          parentThreadId: null,
          relationshipToParent: null,
          rootThreadId: ThreadId.make(id),
        },
        delegatedFrom: null,
        runtime: { status: "idle", activityStartedAt: null },
        latestRun: null,
        source: { pendingRuntimeRequest: null },
        runningSubagentCount: 0,
        updatedAt: "2026-12-22T12:00:00Z",
        ...overrides,
      }) as never;

    const parentWorking = mkShell("p-1", "Klarkladde CEO", {
      runtime: { status: "running", activityStartedAt: "2026-12-22T11:50:00Z" },
      runningSubagentCount: 2,
    });
    const parentDelegated = mkShell("p-2", "Add Dineo Bookkeeping System", {
      runtime: { status: "idle", activityStartedAt: null },
      latestRun: { status: "completed", startedAt: "2026-12-22T11:00:00Z" },
    });
    const childSubagent1 = mkShell("c-1", "Screen 03", {
      lineage: {
        parentThreadId: ThreadId.make("p-1"),
        relationshipToParent: "subagent",
        rootThreadId: ThreadId.make("p-1"),
      },
      runtime: { status: "running", activityStartedAt: "2026-12-22T11:55:00Z" },
    });
    const childDelegated = mkShell("c-2", "Screen 04", {
      delegatedFrom: { environmentId: envAsus, threadId: ThreadId.make("p-2") },
      runtime: { status: "running", activityStartedAt: "2026-12-22T11:56:00Z" },
    });
    const grandChild = mkShell("c-3", "Screen 05", {
      lineage: {
        parentThreadId: ThreadId.make("c-2"),
        relationshipToParent: "subagent",
        rootThreadId: ThreadId.make("c-2"),
      },
      runtime: { status: "running", activityStartedAt: "2026-12-22T11:57:00Z" },
    });
    const orphanHelper = mkShell("c-orphan", "Screen 99", {
      lineage: {
        parentThreadId: ThreadId.make("missing-parent"),
        relationshipToParent: "subagent",
        rootThreadId: ThreadId.make("missing-parent"),
      },
      runtime: { status: "running", activityStartedAt: "2026-12-22T11:58:00Z" },
    });
    const idleRoot = mkShell("p-idle", "Finished chat");

    const summary = selectActiveJobs([
      {
        groupKey: "g-k",
        groupName: "Klarkladde",
        threads: [
          parentWorking,
          parentDelegated,
          childSubagent1,
          childDelegated,
          grandChild,
          orphanHelper,
          idleRoot,
        ],
      },
    ]);

    expect(summary).toHaveLength(2);
    // Direct working job comes first, deduplicating runningSubagentCount=2 against 1 visible child -> 2 (not 3!)
    expect(summary[0]).toMatchObject({
      mode: "working",
      subagentCount: 2,
      thread: { title: "Klarkladde CEO" },
    });
    // Delegated parent rolls up both child & grandchild -> 2 sub-agents
    expect(summary[1]).toMatchObject({
      mode: "delegated",
      subagentCount: 2,
      thread: { title: "Add Dineo Bookkeeping System" },
    });
  });

  it("groups the queue by the attention an item takes, what matters most first, broken files apart", () => {
    const now = Date.parse("2026-12-22T12:00:00Z");
    const mkEntry = (
      id: string,
      json: Record<string, unknown>,
      groupKey = "g-k",
      companyName = "Klarkladde",
    ) => {
      const decision = parseDecisionFile(
        `decisions/${id}.md`,
        `# ${id}\n\`\`\`json decision\n${JSON.stringify({ schema: 2, status: "waiting", ...json })}\n\`\`\`\nQuestion?`,
      );
      return {
        groupKey,
        companyName,
        decision,
        space: {
          key: groupKey,
          groupKey,
          groupName: companyName,
          project: { id: projId, environmentId: envAsus, workspaceRoot: "/x" },
          threads: [],
          waits: [],
        },
        members: [],
        thread: undefined,
        authority: "",
        conflict: null,
      };
    };

    const dueSoon = mkEntry("d-due", {
      dueBy: "2026-12-23T12:00:00Z",
      readyAt: "2026-12-22T10:00:00Z",
    });
    const bareUrgent = mkEntry("d-bare-urgent", {
      urgent: true,
      artifact: { type: "post", platforms: ["facebook"] },
      readyAt: "2026-12-22T09:00:00Z",
    });
    const blockerP2 = mkEntry("d-block-p2", {
      blocks: "Launch",
      priority: 2,
      readyAt: "2026-12-20T09:00:00Z",
    });
    const blockerP1 = mkEntry("d-block-p1", {
      blocks: "Billing",
      priority: 1,
      readyAt: "2026-12-22T08:00:00Z",
    });
    const errand = mkEntry("d-errand", { kind: "errand", readyAt: "2026-12-19T08:00:00Z" });
    const prepared = mkEntry("d-prepared", { status: "prepared" });
    const conflicted = { ...mkEntry("d-conflict", {}), conflict: [] };
    // One machine has closed it and another still asks.
    const halfClosed = {
      ...mkEntry("d-half", { status: "decided" }),
      conflict: [{ env: "asus", space: prepared.space, decision: dueSoon.decision, vcs: null }],
    };

    const queueSingle = buildAttentionQueue({
      spaces: [],
      decisions: [
        bareUrgent,
        errand,
        blockerP2,
        blockerP1,
        dueSoon,
        prepared,
        conflicted,
        halfClosed,
      ],
      pending: [],
      tasksByEnv: {},
      offlineEnvs: new Map(),
      openTurns: [],
      snoozes: {},
      sentReceipts: {},
      now,
    });

    // An agent calling its own post urgent changes nothing; only a real date does.
    expect(queueSingle.prepared).toHaveLength(1);
    expect(queueSingle.broken.map((entry) => entry.decision.id)).toEqual(["d-conflict", "d-half"]);
    // The button counts from the files alone, and the newest copy of a question speaks.
    const copy = (held: { groupKey: string; decision: typeof dueSoon.decision }, behind = 0) => ({
      ...held,
      vcs: {
        onDefault: true,
        dirty: false,
        ahead: 0,
        behind,
        headSha: "a",
        refName: "main",
        hasUpstream: true,
      },
    });
    const answered = {
      groupKey: "g-k",
      decision: mkEntry("d-due", { status: "decided" }).decision,
    };
    const inFiles = [
      ...[halfClosed, dueSoon, dueSoon, prepared, errand, blockerP1].map((held) => copy(held)),
      copy(answered, 3),
    ];
    const hidden = { [cardVersionKey("g-k", "d-errand", 1)]: now };
    expect(waitingQuestions(inFiles, hidden, {}).map((held) => held.question)).toEqual([
      "g-k:d-due",
      "g-k:d-block-p1",
    ]);
    // Two copies nobody can put in order are for the agents to repair, not for him to answer.
    expect(waitingQuestions([copy(dueSoon), copy(answered)], {}, {})).toEqual([]);
    expect(["decisions/README.md", "decisions/2026-12-24-keynote.md"].map(isQuestionFile)).toEqual([
      false,
      true,
    ]);
    expect(
      queueSingle.items.map(
        (i) => `${i.need}:${i.kind === "decision" ? i.entry.decision.id : i.key}`,
      ),
    ).toEqual([
      "decide:d-due",
      "decide:d-block-p1",
      "decide:d-block-p2",
      "do:d-errand",
      "approve:d-bare-urgent",
    ]);

    // In a long list the few that matter most come first, whatever kind of attention they take.
    const vat = mkEntry("d-vat", { kind: "errand", dueBy: "2026-12-28T11:00:00Z" });
    const meeting = mkEntry("d-meeting", { dueBy: "2027-01-06T08:00:00Z", priority: 2 });
    const long = buildAttentionQueue({
      spaces: [],
      decisions: [bareUrgent, errand, meeting, blockerP2, blockerP1, vat, mkEntry("d-plain", {})],
      pending: [],
      tasksByEnv: {},
      offlineEnvs: new Map(),
      openTurns: [],
      snoozes: {},
      sentReceipts: {},
      now,
    }).items.map((i) => ({
      id: i.kind === "decision" ? i.entry.decision.id : i.key,
      first: i.first,
      reason: i.reason?.kind,
    }));
    expect(long.filter((i) => i.first)).toEqual([
      { id: "d-vat", first: true, reason: "due_date" },
      { id: "d-block-p1", first: true, reason: undefined },
      { id: "d-meeting", first: true, reason: "due_date" },
    ]);
    expect(long.slice(3).map((i) => i.id)).toEqual([
      "d-block-p2",
      "d-plain",
      "d-bare-urgent",
      "d-errand",
    ]);

    // Side by side with other companies, the plan still decides before age.
    const queueAll = buildAttentionQueue({
      spaces: [],
      decisions: [blockerP2, blockerP1],
      pending: [],
      tasksByEnv: {},
      offlineEnvs: new Map(),
      openTurns: [],
      snoozes: {},
      sentReceipts: {},
      now,
    });
    expect(queueAll.items.map((i) => (i.kind === "decision" ? i.entry.decision.id : ""))).toEqual([
      "d-block-p1",
      "d-block-p2",
    ]);

    // What stands still because of him comes before everything: told after three days where the plan
    // names it, after two weeks where only the question says so, and never while agents have the move.
    const still = (id: string, readyAt: string, more: Record<string, unknown> = {}) =>
      mkEntry(id, { blocks: `Work behind ${id}`, readyAt, ...more });
    const plan = [
      "## Bottlenecks",
      "1. **Posts stand still:** all is ready. *Unblocks:* your answer to [them](../decisions/s-plan.md).",
      "2. **Too soon to say:** asked now. *Unblocks:* your answer to [it](../decisions/s-new.md).",
      "3. **The grid is full:** wait. *Unblocks (others):* a round, see [it](../decisions/s-others.md).",
    ].join("\n");
    const named = namedStandstills([{ groupKey: "g-k", plan }]);
    const queueOf = (decisions: ReturnType<typeof mkEntry>[], at = now) =>
      buildAttentionQueue({
        spaces: [],
        decisions,
        pending: [],
        tasksByEnv: {},
        offlineEnvs: new Map(),
        openTurns: [],
        snoozes: {},
        sentReceipts: {},
        named,
        now: at,
      }).items.flatMap((i) => (i.kind === "decision" ? [i] : []));
    const ids = (items: ReturnType<typeof queueOf>) => items.map((i) => i.entry.decision.id);
    const waits = [
      vat,
      bareUrgent,
      still("s-old", "2026-12-01T08:00:00Z"),
      still("s-pieces", "2026-12-05T08:00:00Z", {
        items: ["a", "b"].map((k) => ({ key: k, text: k, copy: "queue/q.md", heading: k })),
      }),
      still("s-plan", "2026-12-18T08:00:00Z"),
      still("s-new", "2026-12-22T08:00:00Z"),
      still("s-others", "2026-12-18T08:00:00Z"),
      still("s-draft", "2026-12-01T08:00:00Z", { presented: 1, prepared: 2 }),
      still("s-timer", "2026-12-01T08:00:00Z", { publishAt: "2026-12-23T08:00:00Z" }),
      still("s-nothing", "2026-12-01T08:00:00Z", { blocks: undefined }),
    ];
    const blocked = queueOf(waits);
    expect(blocked.filter((i) => i.stopped).map((i) => [i.entry.decision.id, i.stopped])).toEqual([
      ["s-plan", { title: "Posts stand still", days: 4, named: true }],
      ["s-pieces", { title: "Work behind s-pieces", days: 17, named: false }],
      ["s-old", { title: "Work behind s-old", days: 21, named: false }],
    ]);
    expect(ids(blocked).slice(0, 4)).toEqual(["s-plan", "s-pieces", "s-old", "d-vat"]);
    // The day before a deadline, the deadline goes first, in a short list too.
    const eve = Date.parse("2026-12-27T09:00:00Z");
    expect(ids(queueOf(waits, eve))[0]).toBe("d-vat");
    const few = queueOf([bareUrgent, waits[2]!, vat], eve);
    expect(few.map((i) => [i.entry.decision.id, i.first])).toEqual([
      ["d-vat", true],
      ["s-old", false],
      ["d-bare-urgent", false],
    ]);
    // Opening the list changes nothing about its order.
    for (const list of [blocked, few, queueOf(waits, eve)]) {
      expect(ids(keepOrder(list.toReversed(), startVisit(list)))).toEqual(ids(list));
    }

    // Counted from what he has not answered. `test_board.py` in the core holds the same cases.
    const pieces = ["a", "b"].map((key) => ({ key, text: key }));
    const answer = (day: string, item?: string, version = 1) => ({
      version,
      ...(item ? { item } : {}),
      outcome: "edited",
      by: "Kristian Bilstrup",
      at: `${day}T12:00:00Z`,
    });
    const daysOf = (more: Record<string, unknown>) =>
      queueOf(
        [still("s-days", "2026-12-01T12:00:00Z", more)],
        Date.parse("2026-12-31T12:00:00Z"),
      )[0]!.stopped?.days ?? null;
    expect(daysOf({})).toBe(30);
    expect(daysOf({ presented: 3 })).toBe(30);
    expect(daysOf({ since: "2026-12-11" })).toBe(20);
    expect(daysOf({ presented: 2, reviews: [answer("2026-12-09")] })).toBe(22);
    const slow = { presented: 2, since: "2026-12-14", reviews: [answer("2026-12-09")] };
    expect(daysOf(slow)).toBe(17);
    expect(daysOf({ reviews: [answer("2026-12-09")] })).toBeNull();
    expect(daysOf({ presented: 2, reviews: [answer("2026-12-09", "main")] })).toBe(22);
    expect(daysOf({ presented: 2, reviews: [answer("2026-11-28")] })).toBe(30);
    const some = [answer("2026-12-09", "b")];
    expect(daysOf({ presented: 2, items: pieces, reviews: some })).toBe(30);
    const both = [answer("2026-12-09", "a"), answer("2026-12-11", "b")];
    expect(daysOf({ presented: 2, items: pieces, reviews: both })).toBe(22);
    expect(daysOf({ items: pieces, reviews: some })).toBe(30);
    expect(daysOf({ presented: 2, items: pieces, reviews: [answer("2026-12-10")] })).toBe(21);
    const added = pieces.map((piece) => ({ ...piece, since: "2026-12-12" }));
    expect(daysOf({ presented: 2, items: added, reviews: [answer("2026-12-09", "old")] })).toBe(19);

    // The card says "waited …" from the same moment, long before anything stands still.
    const roche = still("s-roche", "2026-12-19T12:00:00Z", {
      presented: 2,
      reviews: [answer("2026-12-25")],
    });
    expect(queueOf([roche])[0]!.readyMs).toBe(Date.parse("2026-12-25T12:00:00Z"));

    // While he works down it, the list stays as he found it. Only what he answered is gone.
    const listed = (
      key: string,
      need: "decide" | "approve" | "do",
      first = false,
      urgent = false,
    ) => ({
      key,
      need,
      first,
      urgent,
    });
    const found = [
      listed("vat", "do", true, true),
      listed("letter", "approve", true),
      listed("call", "do", true),
      listed("meeting", "decide"),
      listed("posts", "approve"),
      listed("texts", "approve"),
    ];
    const arrived = [
      listed("meeting", "decide", true),
      listed("letter", "approve", true),
      listed("call", "do", true),
      listed("new", "decide"),
      listed("due", "decide", true, true),
      listed("texts", "approve"),
      listed("posts", "approve"),
    ];
    expect(keepOrder(arrived, startVisit(found)).map((i) => [i.key, i.first])).toEqual([
      ["letter", true],
      ["call", true],
      ["due", true],
      ["meeting", false],
      ["new", false],
      ["posts", false],
      ["texts", false],
    ]);

    // What he hid or answered comes back when its time is up, also while the board stays open.
    const key = cardVersionKey("g-k", "d-errand", errand.decision.version);
    const later = (at: number) =>
      buildAttentionQueue({
        spaces: [],
        decisions: [errand],
        pending: [],
        tasksByEnv: {},
        offlineEnvs: new Map(),
        openTurns: [],
        snoozes: { [key]: now + 60_000 },
        sentReceipts: {},
        now: at,
      }).items.length;
    expect([later(now), later(now + 120_000)]).toEqual([0, 1]);
  });

  it("parses 3-horizon plans and computes truthful unchanged-approval streaks with batch dedupe", () => {
    const plan = parseThreeHorizonPlan(
      [
        "# Klarkladde — Plan",
        "Updated 2026-12-22",
        "",
        "## Pulse",
        "All systems running.",
        "",
        "## Bottlenecks",
        "- Waiting on Page setup",
        "",
        "## Overall Direction",
        "Become Denmark's clearest bookkeeping assistant.",
        "",
        "## 2-Month Plan",
        "Ship first 10 paid customers.",
        "",
        "## 2-Week Plan",
        "Launch Facebook & LinkedIn pages.",
      ].join("\n"),
    );
    expect(plan.isThreeHorizon).toBe(true);
    expect(plan.updated).toBe("2026-12-22");
    expect(plan.pulse).toContain("All systems");
    expect(plan.bottlenecks).toContain("Page setup");
    expect(plan.direction).toContain("bookkeeping assistant");
    expect(plan.twoMonth).toContain("10 paid");
    expect(plan.twoWeek).toContain("Facebook & LinkedIn");

    const streaks = computeLaneStreaks([
      // Batch with one unchanged + one edited -> whole batch counts as edited (breaks older streak!)
      {
        groupKey: "g-k",
        companyName: "Klarkladde",
        boardMembers: ["Kristian Bilstrup"],
        capped: false,
        decision: {
          id: "dec-1",
          lane: "fb-posts",
          batch: "b1",
          reviews: [
            {
              version: 1,
              by: "Kristian Bilstrup",
              at: "2026-12-18T10:00:00Z",
              outcome: "unchanged",
              words: "OK",
              seen: [],
            },
          ],
        },
      },
      {
        groupKey: "g-k",
        companyName: "Klarkladde",
        boardMembers: ["Kristian Bilstrup"],
        capped: false,
        decision: {
          id: "dec-2",
          lane: "fb-posts",
          batch: "b1",
          reviews: [
            {
              version: 1,
              by: "Kristian Bilstrup",
              at: "2026-12-18T10:01:00Z",
              outcome: "edited",
              words: "Shorten hook",
              seen: [],
            },
          ],
        },
      },
      // Two newer unchanged approvals after the edited batch -> streak = 2
      {
        groupKey: "g-k",
        companyName: "Klarkladde",
        boardMembers: ["Kristian Bilstrup"],
        capped: true,
        decision: {
          id: "dec-3",
          lane: "fb-posts",
          batch: null,
          reviews: [
            {
              version: 1,
              by: "Kristian Bilstrup",
              at: "2026-12-19T10:00:00Z",
              outcome: "unchanged",
              words: "OK",
              seen: [],
            },
          ],
        },
      },
      {
        groupKey: "g-k",
        companyName: "Klarkladde",
        boardMembers: ["Kristian Bilstrup"],
        capped: false,
        decision: {
          id: "dec-4",
          lane: "fb-posts",
          batch: null,
          reviews: [
            {
              version: 1,
              by: "Kristian Bilstrup",
              at: "2026-12-20T10:00:00Z",
              outcome: "unchanged",
              words: "OK",
              seen: [],
            },
            // Non-board entry must be ignored
            {
              version: 2,
              by: "Lead Agent",
              at: "2026-12-21T10:00:00Z",
              outcome: "rejected",
              words: "Auto",
              seen: [],
            },
          ],
        },
      },
    ]);

    expect(streaks).toHaveLength(1);
    expect(streaks[0]).toMatchObject({
      lane: "fb-posts",
      reviewer: "Kristian Bilstrup",
      consecutiveUnchanged: 2,
      totalReviews: 3,
      atLeast: false, // stopped at edited batch, not cap!
    });

    // Open decisions and partial sub-item answers must NEVER count toward a delegation streak!
    const falseStreaks = computeLaneStreaks([
      {
        groupKey: "g-k",
        companyName: "Klarkladde",
        boardMembers: ["Kristian Bilstrup"],
        capped: false,
        decision: {
          id: "open-1",
          state: "waiting",
          lane: "social-profile",
          batch: null,
          reviews: [
            {
              version: 1,
              item: "admin-route",
              by: "Kristian Bilstrup",
              at: "2026-12-08T15:04:34Z",
              outcome: "unchanged",
              words: "brug min personlige konto",
              seen: [],
            },
          ],
        },
      },
      {
        groupKey: "g-k",
        companyName: "Klarkladde",
        boardMembers: ["Kristian Bilstrup"],
        capped: false,
        decision: {
          id: "closed-partial",
          state: "decided",
          lane: "social-profile",
          batch: null,
          reviews: [
            {
              version: 1,
              item: "admin-route",
              by: "Kristian Bilstrup",
              at: "2026-12-09T10:00:00Z",
              outcome: "unchanged",
              words: "option 1",
              seen: [],
            },
          ],
        },
      },
    ]);
    expect(falseStreaks).toEqual([]);

    expect(
      summarizeLegacyDecider("Lead, 19 Dec & 21 Dec 2026, exercising narrow lane", [
        "Kristian Bilstrup",
      ]),
    ).toEqual({ label: "Lead", isBoard: false, isAgent: true });
    expect(
      summarizeLegacyDecider("Kristian, 7 Dec 2026 in his website session", ["Kristian Bilstrup"]),
    ).toEqual({ label: "Kristian Bilstrup", isBoard: true, isAgent: false });
  });

  it("preserves historical review items across versions, warns on >8 images or mixed copy+items, and rejects underscore counts", () => {
    const hist = parseDecisionFile(
      "decisions/2026-12-22-hist.md",
      `# Updated items
\`\`\`json decision
{
  "schema": 2,
  "id": "2026-12-22-hist",
  "status": "waiting",
  "presented": 2,
  "items": [{"key": "new-item", "copy": "queue/new.md", "heading": "Text (v2, Danish)"}],
  "reviews": [{"version": 1, "item": "old-item", "outcome": "rejected", "by": "Kristian Bilstrup", "at": "2026-12-21T10:00:00Z"}]
}
\`\`\`
Ready?`,
    );
    expect(hist.warnings).toEqual([]);
    expect(hist.reviews).toHaveLength(1);
    expect(hist.reviews[0]?.item).toBe("old-item");
    // The parts carry their own text, and what stands before them is still shown.
    expect(hist.intro).toBe("Ready?");

    const nineImgs = parseDecisionFile(
      "decisions/2026-12-22-nine.md",
      `# Too many images
\`\`\`json decision
{
  "schema": 2,
  "status": "waiting",
  "copy": {"path": "queue/p.md", "heading": "H"},
  "images": ["a/1.png", "a/2.png", "a/3.png", "a/4.png", "a/5.png", "a/6.png", "a/7.png", "a/8.png"],
  "artifact": {"type": "post", "platforms": ["facebook"], "logo": "a/logo.png"}
}
\`\`\`
Check?`,
    );
    expect(nineImgs.quickReplyAllowed).toBe(false);
    expect(nineImgs.warnings.some((w) => w.includes("maximum 8"))).toBe(true);

    const mixed = parseDecisionFile(
      "decisions/2026-12-22-mixed.md",
      `# Mixed copy
\`\`\`json decision
{
  "schema": 2,
  "status": "waiting",
  "copy": {"path": "queue/a.md", "heading": "H"},
  "items": [{"key": "i1", "copy": "queue/b.md", "heading": "H"}]
}
\`\`\`
Check?`,
    );
    expect(mixed.quickReplyAllowed).toBe(false);
    expect(mixed.warnings.some((w) => w.includes("Do not combine root copy"))).toBe(true);

    expect(parseVisualFence("bars", "Seats | 1_000")).toBeNull();
    const email = parseHeaderedCopy(
      "To: a@b.dk\nBcc: hidden@b.dk\nReply-To: r@b.dk\nAttachments: offer.pdf\nSubject: Hi\n\nBody",
    );
    expect(email.headers.map((h) => h.key)).toEqual([
      "To",
      "Bcc",
      "Reply-To",
      "Attachments",
      "Subject",
    ]);
  });
});
