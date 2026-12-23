import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  buildPast,
  choiceLabel,
  choiceKind,
  dayOffset,
  EMPTY_ANSWER,
  errandSteps,
  findVisual,
  firstProse,
  formatFeedback,
  isRecommended,
  lastQuestion,
  numbersBesidesGoals,
  parseBlockers,
  parseHappened,
  planDate,
  readAnswer,
  ruleItems,
  sharesSubject,
  shorten,
} from "./board";
import { parseDecisionFile } from "./decisions";
import { buildAttentionQueue, findOpenTurns } from "./scope";

describe("the board's own reading", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");

  it("reads plain result lines and ignores everything else in the file", () => {
    const lines = parseHappened(
      [
        "# What happened",
        "Format: `- date time | who | what | link`",
        "- 2026-12-23 11:11 | Marketing | Guide 18 is live. | https://klarkladde.dk/guider/",
        "- 2026-12-21 | Lead | Five test companies are free until 2027.",
        "- 2026-13-40 11:11 | Lead | Not a date.",
        "- a loose thought | with | pipes",
      ].join("\n"),
    );
    expect(lines.map(({ by, what, link }) => [by, what, link])).toEqual([
      ["Marketing", "Guide 18 is live.", "https://klarkladde.dk/guider/"],
      ["Lead", "Five test companies are free until 2027.", null],
    ]);
  });

  it("says whose move a bottleneck is, and leaves an unfamiliar section to be shown as written", () => {
    const blockers = parseBlockers(
      [
        "1. **The next version waits:** releasing 0.1.69 is",
        "   paused. *Unblocks:* your go-ahead.",
        "2. **Nobody outside has tried it:** no tester yet. *Unblocks:* more guides.",
      ].join("\n"),
    );
    expect(blockers).toEqual([
      {
        title: "The next version waits",
        detail: "Releasing 0.1.69 is paused.",
        unblocks: "Your go-ahead.",
        owner: "you",
      },
      {
        title: "Nobody outside has tried it",
        detail: "No tester yet.",
        unblocks: "More guides.",
        owner: "agents",
      },
    ]);
    expect(parseBlockers("1. **Page:** no logo. Unblocks: your yes.")).toMatchObject([
      { title: "Page", detail: "No logo.", unblocks: "Your yes.", owner: "you" },
    ]);
    expect(
      parseBlockers("1. **Permit:** It unblocks the work. *Unblocks:* your signature."),
    ).toMatchObject([{ detail: "It unblocks the work.", owner: "you" }]);
    expect(parseBlockers("Cash is short.")).toBeNull();
    expect(parseBlockers("1. No bold lead here.")).toBeNull();
  });

  it("places plan dates in the nearest year and counts whole days", () => {
    expect(new Date(planDate("5 Jan", now)!).getFullYear()).toBe(2027);
    expect(new Date(planDate("29 Dec", now)!).getFullYear()).toBe(2026);
    for (const other of ["soon", "20 decisions", "3 marketing texts", "2027 jan", "2026-13-45"]) {
      expect(planDate(other, now)).toBeNull();
    }
    expect(dayOffset(planDate("24 Dec", now)!, now)).toBe(1);
  });

  it("never cuts a sentence mid-word and skips notices when it says what a company is", () => {
    expect(shorten("One two three four", 12)).toBe("One two…");
    expect(shorten("First sentence. Second sentence goes on", 24)).toBe("First sentence.");
    expect(
      firstProse("> **OWNER-LOCKED.** Do not edit.\n\nBuild a free book machine.\n\nMore."),
    ).toBe("Build a free book machine.");
  });

  it("drops a key number that a goal already shows", () => {
    const numbers = findVisual(
      "```visual kpi\nWebsite guides | 14 guides\nCustomers | 0\n```",
      "kpi",
    );
    const goals = findVisual(
      "```visual bars\nPublished guides | 14 | 20\nPilots | 0 | 1\n```",
      "bars",
    );
    expect(numbersBesidesGoals(numbers, goals).map((row) => row.label)).toEqual(["Customers"]);
  });

  it("turns an errand's trail into steps", () => {
    expect(
      errandSteps("The name is free: **Facebook → Settings → `klarkladde` → Save**.")?.steps,
    ).toEqual(["Facebook", "Settings", "Klarkladde", "Save"]);
    expect(errandSteps("Sign the letter.")).toBeNull();
  });

  it("keeps his rules and drops working instructions for agents", () => {
    expect(
      ruleItems(
        "every spend beyond the allowance below: a payment, a plan; and changing this file (decision 61). Bring it with the `board-brief` skill.",
      ),
    ).toEqual([
      {
        title: "Every spend beyond the allowance",
        detail: "Every spend beyond the allowance: a payment, a plan",
      },
      { title: "Changing this file", detail: "" },
    ]);
  });

  it("keeps an exception with its rule, and reads plain bullets too", () => {
    expect(
      ruleItems("Emails (to customers; never to the press); and payments").map((r) => r.title),
    ).toEqual(["Emails", "Payments"]);
    expect(ruleItems("Only these:\n- Guides\n- Fixes").map((r) => r.title)).toEqual([
      "Guides",
      "Fixes",
    ]);
  });

  it("reads a numbered or negated choice for what it says", () => {
    expect(
      ["1: Ja", "2: Ret tekst", "3: Nej", "Do not approve", "Ikke godkend"].map(choiceKind),
    ).toEqual(["yes", "edit", "no", "no", "no"]);
  });

  it("finds the question an agent ended on", () => {
    expect(lastQuestion("It works. **Should I open it to everyone?** I recommend yes.")).toBe(
      "Should I open it to everyone?",
    );
    expect(lastQuestion("Done and closed.")).toBeNull();
    expect(lastQuestion("Ready.\n\n## May I publish it today?")).toBe("May I publish it today?");
    expect(lastQuestion("## Release\nShould I release 0.1.69 now?\n- Yes\n- No")).toBe(
      "Should I release 0.1.69 now?",
    );
    expect(lastQuestion("Two ways:\n1. Wait?\n2. **Go on?**")).toBe("Go on?");
    expect(lastQuestion("> Er den klar?\n\nYes, it is live.")).toBeNull();
  });

  it("counts only a clear yes as an unchanged approval", () => {
    expect(
      ["Opslag ja", "Godkendt", "Ret tekst", "Drop", "Vent", "Behold v2"].map(choiceKind),
    ).toEqual(["yes", "yes", "edit", "no", "other", "other"]);
  });

  describe("his answer", () => {
    const original = "Husk at bogføre til tiden.";
    const note = { id: "1", groupKey: "k", about: "", quote: "til tiden", text: "For stift." };
    const read = (draft: Partial<typeof EMPTY_ANSWER>) =>
      readAnswer(
        { ...EMPTY_ANSWER, ...draft },
        draft.choice ? choiceKind(draft.choice) : null,
        original,
      );

    it("is unchanged only as a bare yes", () => {
      expect(read({ choice: "Opslag ja" })).toMatchObject({
        text: "Opslag ja",
        outcome: "unchanged",
      });
      expect(read({ choice: "Opslag ja", comment: "Men kortere." }).outcome).toBe("edited");
      expect(read({ choice: "Vent" }).outcome).toBeUndefined();
    });

    it("never approves in the same breath as a no or a wait, whatever he wrote before", () => {
      const rewrite = { editedText: "Husk at bogføre.", showAgain: true };
      for (const choice of ["Drop", "Vent"]) {
        const answer = read({ ...rewrite, choice, comment: "Ikke relevant." });
        expect(answer.text).toBe(`${choice}\nIkke relevant.`);
        expect(answer).toMatchObject({ rewriting: false, hasRewrite: false, again: false });
      }
      expect(read({ ...rewrite, choice: "Drop" }).outcome).toBe("rejected");
      // Changing his mind back brings the rewrite with it.
      expect(read({ ...rewrite, choice: "Ret tekst" }).text).toContain("Husk at bogføre.");
    });

    it("sends his own wording as the approved text, or asks to see it again", () => {
      const rewrite = { choice: "Ret tekst", editedText: "Husk at bogføre." };
      expect(read(rewrite)).toMatchObject({ outcome: "edited", hasRewrite: true });
      expect(read(rewrite).text).toMatch(/^Approved with my wording\. Use exactly this text:/);
      expect(read({ ...rewrite, showAgain: true }).text).not.toContain("Approved");
      expect(read({ choice: "Ret tekst", editedText: original })).toMatchObject({
        hasRewrite: false,
        needsWords: true,
      });
    });

    it("keeps the wish to see it again when he describes the change instead of making it", () => {
      const again = { choice: "Ret tekst", editedText: original, showAgain: true };
      expect(read({ ...again, comment: "Halvt så langt." }).text).toBe(
        "Ret tekst\nHalvt så langt.\nShow me the new version before it goes out.",
      );
      expect(read({ ...again, notes: [note] }).text).toContain("Show me the new version");
      expect(read(again).needsWords).toBe(true);
    });

    it("never approves an emptied text, and says one thing when he wants to see it again", () => {
      const emptied = read({ choice: "Godkendt", editedText: "  " });
      expect(emptied.hasRewrite).toBe(false);
      expect(emptied.text).not.toContain("my wording");
      expect(emptied.needsWords).toBe(true);
      // Undone, the text is as it was: a plain yes, whatever he ticked before.
      const undone = read({ choice: "Godkendt", editedText: original, showAgain: true });
      expect([undone.text, undone.again]).toEqual(["Godkendt", false]);
      const again = read({ choice: "Godkendt", editedText: "Ny tekst", showAgain: true });
      expect(again.text).not.toContain("Godkendt");
      expect(again.text).toContain("show me the finished version before it goes out");
    });

    it("sends remarks on quoted words without a yes", () => {
      expect(read({ notes: [note] })).toMatchObject({
        text: "On “til tiden”: For stift.",
        outcome: undefined,
        onlyRemarks: true,
      });
    });
  });

  it("matches an obstacle to the questions it is about, not to the company's name", () => {
    const blocker = {
      title: "Facebook and LinkedIn are standing still",
      detail: "Klarkladde has no posts yet.",
    };
    const about = (question: string) => sharesSubject(blocker, question, "Klarkladde");
    expect(about("LinkedIn-siden: må vi oprette den?")).toBe(true);
    expect(about("Næste opslag facebook")).toBe(true);
    expect(about("Du får ikke mail, når Klarkladdes hukommelse er nede")).toBe(false);
  });

  it("writes one self-contained message per company for his comments", () => {
    const message = formatFeedback({
      actor: "Kristian Bilstrup",
      company: "Klarkladde",
      notes: [{ id: "1", groupKey: "k", about: "Goals", quote: "0 / 1", text: "Make it 3." }],
      fallback: true,
    });
    expect(message).toMatch(/^Board feedback from Kristian Bilstrup \(Klarkladde\)/);
    expect(message).toContain("On Goals:\n> 0 / 1\nMake it 3.");
    expect(message).toContain("pass it to the lead");
  });

  it("marks the choice the agents recommend, from its own words or its table row", () => {
    const table = "Way | Drawback\n1. Two-step login (anbefalet) | None\n2. Our server | Upkeep";
    expect(isRecommended("1: Two-step login", table)).toBe(true);
    expect(isRecommended("2: Our server", table)).toBe(false);
    expect(isRecommended("Yes (recommended)", "")).toBe(true);
    expect(choiceLabel("1: Ja, send (anbefalet)")).toBe("1: Ja, send");
  });
});

describe("whose turn it is, and what happened", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  const environmentId = EnvironmentId.make("asus");
  const projectId = ProjectId.make("klarkladde");
  const thread = (id: string, extra: Record<string, unknown> = {}) =>
    ({
      id: ThreadId.make(id),
      environmentId,
      projectId,
      title: id,
      archivedAt: null,
      deletedAt: null,
      settledOverride: null,
      pinnedAt: null,
      snoozedUntil: null,
      latestUserAuthoredMessageAt: "2026-12-23T09:00:00Z",
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
      delegatedFrom: null,
      handoff: null,
      runtime: { status: "completed", activeRunId: null },
      latestRun: { status: "completed", completedAt: "2026-12-23T10:00:00Z" },
      pendingBackgroundTasks: [],
      source: { pendingRuntimeRequest: null },
      updatedAt: "2026-12-23T10:00:00Z",
      ...extra,
    }) as unknown as EnvironmentThreadShell;
  const space = (threads: readonly EnvironmentThreadShell[], happened = "") => ({
    key: "k",
    groupKey: "k",
    groupName: "Klarkladde",
    project: { id: projectId, environmentId, workspaceRoot: "/k" },
    threads,
    waits: [],
    files: { happened: parseHappened(happened) },
  });
  type Space = ReturnType<typeof space>;
  const decision = (home: Space, id: string, meta: Record<string, unknown>) => ({
    groupKey: "k",
    companyName: "Klarkladde",
    space: home,
    members: [home],
    decision: parseDecisionFile(
      `decisions/${id}.md`,
      `# ${id}\n\`\`\`json decision\n${JSON.stringify({ schema: 2, status: "waiting", ...meta })}\n\`\`\`\nText.`,
    ),
    thread: undefined,
    authority: "# Klarkladde — Priorities\n\n- **The board** here is Kristian Bilstrup (`k@k.dk`).",
    stale: [],
    conflict: null,
  });
  const queue = (home: Space, decisions: ReturnType<typeof decision>[] = []) =>
    buildAttentionQueue({
      spaces: [home],
      decisions,
      pending: [],
      tasksByEnv: {},
      offlineEnvs: new Map(),
      openTurns: home.threads.map((open) => ({ space: home, thread: open, question: "Ja?" })),
      snoozes: {},
      sentReceipts: {},
      now,
    });

  it("finds conversations left open with him, not settled, standing, working or helper ones", () => {
    const home = space([
      thread("asks"),
      thread("settled", { settledOverride: "settled" }),
      thread("snoozed", { snoozedUntil: "9999-12-31T23:59:59Z" }),
      thread("pinned", { pinnedAt: "2026-12-01T00:00:00Z" }),
      thread("lead"),
      thread("scheduled"),
      thread("never-his", { latestUserAuthoredMessageAt: null }),
      thread("working", { runtime: { status: "running", activeRunId: "run" } }),
      thread("helper", {
        lineage: { parentThreadId: "asks", relationshipToParent: "subagent", rootThreadId: "asks" },
      }),
    ]);
    const open = findOpenTurns({ spaces: [home], standing: new Set(["lead", "scheduled"]), now });
    expect(open.map((turn) => turn.thread.id)).toEqual(["asks"]);
  });

  it("puts decisions before an open conversation, and the one that frees most work first", () => {
    const home = space([thread("asks")]);
    const post = { artifact: { type: "email" }, readyAt: "2026-12-10T09:00:00Z" };
    const { items } = queue(home, [
      decision(home, "older", { ...post, readyAt: "2026-12-01T09:00:00Z", lane: "mail" }),
      decision(home, "frees-more", { ...post, lane: "posts" }),
      decision(home, "held", { status: "prepared", lane: "posts" }),
      decision(home, "newer-exists", { presented: 1, prepared: 2, images: ["a.png"] }),
    ]);
    expect(
      items.map((item) =>
        item.kind === "decision"
          ? `${item.need}:${item.entry.decision.id}:${item.holdsBack}`
          : item.need,
      ),
    ).toEqual(["approve:frees-more:1", "approve:older:0", "answer", "answer:newer-exists:0"]);
  });

  it("tells the past in plain lines, keeps his words, and only counts bare runs", () => {
    const home = space(
      [thread("marketing – klarkladde.dk")],
      "- 2026-12-23 11:11 | Marketing | Guide 18 is live.",
    );
    const review = {
      version: 1,
      outcome: "edited",
      by: "Kristian Bilstrup",
      at: "2026-12-22T12:00:00Z",
      words: "Fjern det med demo",
    };
    const days = buildPast<Space>({
      spaces: [home],
      decisions: [decision(home, "covers", { status: "decided", reviews: [review] })],
      outbound: [
        {
          space: home,
          thread: undefined,
          row: {
            type: "operation",
            ref: "upload-20261223",
            at: "2026-12-23T08:00:00Z",
            lane: "",
            state: "verified",
            operation: {
              id: "upload",
              target: "GOOGLEDRIVE_UPLOAD_FILE via googledrive",
              status: "verified",
              updated_at: "2026-12-23T08:00:00Z",
            },
          },
        },
      ],
      said: [],
    });
    expect(
      days.map((day) => [
        day.entries.filter((entry) => !entry.counted).map((entry) => [entry.kind, entry.note]),
        day.quiet,
      ]),
    ).toEqual([
      [[["result", "Marketing"]], { file: 1, run: 1 }],
      [[["decided", "Fjern det med demo"]], {}],
    ]);
  });

  it("counts an open conversation only when its agent ended on a question", () => {
    const home = space([]);
    const turn = (question: string | null) => ({ space: home, thread: thread("asks"), question });
    const items = (question: string | null) =>
      buildAttentionQueue({
        spaces: [home],
        decisions: [],
        pending: [],
        tasksByEnv: {},
        offlineEnvs: new Map(),
        openTurns: [turn(question)],
        snoozes: {},
        sentReceipts: {},
        now,
      }).items;
    expect(items(null)).toEqual([]);
    expect(items("Should I open it?")).toMatchObject([
      { need: "answer", question: "Should I open it?" },
    ]);
  });
});
