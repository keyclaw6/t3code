import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  besidesPictures,
  buildPast,
  bunch,
  choiceLabel,
  choiceKind,
  dayOffset,
  EMPTY_ANSWER,
  errandSteps,
  findPictures,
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
  readBatch,
  shorten,
  type PastEntry,
  type PieceDraft,
} from "./board";
import { parseBefore, parseDecisionFile, parseVisualFence } from "./decisions";
import { readDrafts, writeDrafts } from "./local";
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

  it("keeps what a plan section says beside its figures and drawings", () => {
    const pulse = [
      "```visual kpi",
      "Customers | 0",
      "```",
      "Most of it went\nin November.",
      "",
      "```visual trend",
      "Day | Kroner",
      "1 Nov | 10",
      "2 Nov | 4",
      "```",
      "",
      "No revenue is booked.",
    ].join("\n");
    expect(besidesPictures(pulse)).toBe("No revenue is booked.");
    expect(besidesPictures(null)).toBe("");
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
        question: null,
      },
      {
        title: "Nobody outside has tried it",
        detail: "No tester yet.",
        unblocks: "More guides.",
        owner: "agents",
        question: null,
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
    const owners = parseBlockers(
      "1. **The grid is full:** wait. *Unblocks (others):* the next round.\n" +
        "2. **Opening waits:** you chose to. *Unblocks (on hold):* your word.\n" +
        "3. **Terms:** open. *Unblocks:* your answer to [the lawyers](../decisions/2026-12-20-brief.md).",
    );
    expect(owners?.map(({ owner, question }) => [owner, question])).toEqual([
      ["others", null],
      ["hold", null],
      ["you", "2026-12-20-brief"],
    ]);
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
    ).toEqual(["Facebook", "Settings", "klarkladde", "Save"]);
    expect(errandSteps("Sign the letter.")).toBeNull();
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
    expect(
      [
        "Send (recommended)",
        "Send as written",
        "Publish both",
        "Send it without the attachments",
      ].map(choiceKind),
    ).toEqual(["yes", "yes", "yes", "other"]);
    expect(["Do not send", "Send den ikke", "Send ikke"].map(choiceKind)).toEqual(
      Array(3).fill("no"),
    );
  });

  describe("his answer", () => {
    const original = "Husk at bogføre til tiden.";
    const wrote = (body: string) => ({ pieces: { main: { body } } });
    const note = { id: "1", groupKey: "k", about: "", quote: "til tiden", text: "For stift." };
    const read = (draft: Partial<typeof EMPTY_ANSWER>) =>
      readAnswer({ ...EMPTY_ANSWER, ...draft }, draft.choice ? choiceKind(draft.choice) : null, {
        headers: [],
        body: original,
      });

    it("is unchanged only as a bare yes", () => {
      expect(read({ choice: "Opslag ja" })).toMatchObject({
        text: "Opslag ja",
        outcome: "unchanged",
      });
      expect(read({ choice: "Opslag ja", comment: "Men kortere." }).outcome).toBe("edited");
      expect(read({ choice: "Vent" }).outcome).toBeUndefined();
    });

    it("never approves in the same breath as a no, whatever he wrote before", () => {
      const rewrite = { ...wrote("Husk at bogføre."), showAgain: true };
      const answer = read({ ...rewrite, choice: "Drop", comment: "Ikke relevant." });
      expect(answer.text).toBe("Drop\nIkke relevant.");
      expect(answer).toMatchObject({ rewriting: false, hasRewrite: false, again: false });
      expect(answer.outcome).toBe("rejected");
      // Changing his mind back brings the rewrite with it.
      expect(read({ ...rewrite, choice: "Ret tekst" }).text).toContain("Husk at bogføre.");
    });

    it("sends another choice and his changes together, and approves neither", () => {
      const both = read({ choice: "1: Tag bilagene ud (anbefalet)", ...wrote("Husk at bogføre.") });
      expect(both.text).toBe(
        "Tag bilagene ud\nUse my changes to the text as well:\n\nHusk at bogføre.\n",
      );
      expect(both).toMatchObject({ hasRewrite: true, needsWords: false, outcome: undefined });
      expect(read({ choice: "Vent", ...wrote("Ny"), showAgain: true }).text).toContain(
        "as well, and show me the finished version before it goes out:",
      );
    });

    it("can see it again after a yes with a comment, and then it is no yes yet", () => {
      const yes = { choice: "Godkendt", comment: "Uden udråbstegn." };
      expect(read(yes)).toMatchObject({ canAskAgain: true, text: "Godkendt\nUden udråbstegn." });
      // The rest of what the choice says is kept, and marked as not approved.
      expect(read({ ...yes, choice: "Ja, og ret skabelonen", showAgain: true }).text).toBe(
        [
          "Not approved yet. My choice is “Ja, og ret skabelonen”, once I have seen the new version.",
          "Uden udråbstegn.",
          "Show me the new version before it goes out.",
        ].join("\n"),
      );
      expect(read({ choice: "Godkendt" }).canAskAgain).toBe(false);
    });

    it("sends his own wording as the approved text, or asks to see it again", () => {
      const rewrite = { choice: "Ret tekst", ...wrote("Husk at bogføre.") };
      expect(read(rewrite)).toMatchObject({ outcome: "edited", hasRewrite: true });
      expect(read(rewrite).text).toMatch(/^Approved with my wording\. Use exactly this text:/);
      expect(read({ ...rewrite, showAgain: true }).text).not.toContain("Approved");
      expect(read({ choice: "Ret tekst", ...wrote(original) })).toMatchObject({
        hasRewrite: false,
        needsWords: true,
      });
    });

    it("keeps the wish to see it again when he describes the change instead of making it", () => {
      const again = { choice: "Ret tekst", ...wrote(original), showAgain: true };
      expect(read({ ...again, comment: "Halvt så langt." }).text).toBe(
        "Ret tekst\nHalvt så langt.\nShow me the new version before it goes out.",
      );
      expect(read({ ...again, notes: [note] }).text).toContain("Show me the new version");
      expect(read(again).needsWords).toBe(true);
    });

    it("never approves an emptied text, and says one thing when he wants to see it again", () => {
      const emptied = read({ choice: "Godkendt", ...wrote("  ") });
      expect(emptied.hasRewrite).toBe(false);
      expect(emptied.text).not.toContain("my wording");
      expect(emptied.needsWords).toBe(true);
      // Undone, the text is as it was: a plain yes, whatever he ticked before.
      const undone = read({ choice: "Godkendt", ...wrote(original), showAgain: true });
      expect([undone.text, undone.again]).toEqual(["Godkendt", false]);
      const again = read({ choice: "Godkendt", ...wrote("Ny tekst"), showAgain: true });
      expect(again.text).toMatch(/^Not approved yet\./);
      expect(again.text).toContain("show me the finished version before it goes out");
    });

    it("takes a rewrite alone as his approval, and names the text a remark is about", () => {
      expect(read(wrote("Husk at bogføre."))).toMatchObject({
        hasRewrite: true,
        outcome: "edited",
        needsWords: false,
      });
      expect(read({ notes: [{ ...note, about: "The Hub" }] }).text).toBe(
        "On “til tiden” (The Hub): For stift.",
      );
    });

    it("sends the whole mail when a field is changed, without the ones he emptied", () => {
      const mail = {
        headers: [
          { key: "To", value: "dennis@clemenslaw.dk" },
          { key: "Cc", value: "Morten" },
          { key: "Subject", value: "Brief" },
        ],
        body: "Hej Dennis",
      };
      const headers = { Cc: "", Subject: "Advokatbrief" };
      const answer = readAnswer({ ...EMPTY_ANSWER, pieces: { main: { headers } } }, null, mail);
      expect(answer.text).toContain(
        "Use exactly this text:\n\nTo: dennis@clemenslaw.dk\nSubject: Advokatbrief\n\nHej Dennis",
      );
      expect(answer.text).not.toContain("Morten");
      // A change in the text alone still carries the whole mail, and a mail needs a recipient.
      const read = (main: PieceDraft) =>
        readAnswer({ ...EMPTY_ANSWER, pieces: { main } }, null, mail);
      expect(read({ body: "Kære Dennis" }).text).toContain("Subject: Brief\n\nKære Dennis");
      expect(read({ headers: { To: "" } })).toMatchObject({
        hasRewrite: false,
        emptied: true,
        needsWords: true,
      });
    });

    it("sends remarks on quoted words without a yes", () => {
      expect(read({ notes: [note] })).toMatchObject({
        text: "On “til tiden”: For stift.",
        outcome: undefined,
        onlyRemarks: true,
      });
    });
  });

  it("draws a plan's pictures under the sentence above each, and refuses one with a row that is off", () => {
    const plan = [
      "Four cabinets run.",
      "",
      "```visual units",
      "Place | Runs | Possible | Waits for",
      "Brædstrup | 4 | 0 | others: Energinet",
      "EcoPark | 0 | 3 | you: the mail",
      "```",
      "",
      "```visual kpi",
      "Customers | 1",
      "```",
      "",
      "Fewer click.",
      "",
      "```visual trend",
      "Day | Shown | Clicks",
      "30 Dec | 32 | 0",
      "2 Jan | 317 | 2",
      "```",
    ].join("\n");
    const drawn = findPictures(plan);
    expect(drawn.map(({ says, picture }) => [says, picture.kind])).toEqual([
      ["Four cabinets run.", "units"],
      ["Fewer click.", "trend"],
    ]);
    expect(drawn[0]!.picture).toMatchObject({
      states: ["Runs", "Possible"],
      rows: [
        { label: "Brædstrup", counts: [4, 0], mover: "others", waits: "Energinet" },
        { label: "EcoPark", counts: [0, 3], mover: "you" },
      ],
    });
    const parse = (kind: string, ...lines: string[]) => parseVisualFence(kind, lines.join("\n"));
    expect(parse("units", "Place | Runs | Waits for", "A | four | you: x")).toBeNull();
    expect(parse("trend", "Day | Shown", "1 Dec | 1,530", "2 Dec | 2")).toBeNull();
    expect(parse("funnel", "Shown | 1530", "Clicked | 2 | 1 in 765")).toMatchObject({
      rows: [{ value: 1530 }, { value: 2, note: "1 in 765" }],
    });
    expect(parse("budget", "In the bank | 1970 | kr.", "VAT | 2316")).toMatchObject({
      unit: "kr.",
      have: { value: 1970 },
      rows: [{ value: 2316 }],
    });
  });

  it("reads a picture beside a result's link, or instead of it", () => {
    const [both, only] = parseHappened(
      "- 2026-12-24 09:00 | Website | Live. | https://a.dk/x ![The page](media/x.webp)\n" +
        "- 2026-12-24 08:00 | Website | Ready. | ![The page](media/y.webp)",
    );
    expect(both).toMatchObject({ link: "https://a.dk/x", image: "board/media/x.webp" });
    expect(only).toMatchObject({ link: null, image: "board/media/y.webp" });
  });

  it("folds a day's series from one team behind its newest, and leaves the rest alone", () => {
    const line = (note: string, title: string, kind: "result" | "out" = "result") =>
      ({ key: title, kind, groupKey: "k", note, title }) as unknown as PastEntry<never, never>;
    const day = [
      line("Marketing", "Film 3"),
      line("Website", "New front page"),
      line("Marketing", "Film 2"),
      line("Marketing", "A mail", "out"),
      line("Marketing", "Film 1"),
    ];
    expect(bunch(day, 1).map(({ entry, more }) => [entry.title, more.length])).toEqual([
      ["Film 3", 2],
      ["New front page", 0],
      ["A mail", 0],
    ]);
  });

  describe("his answer to a whole campaign", () => {
    const text = (body: string) => ({ headers: [], body });
    const posts = ["note-1", "note-2", "demo"].map((key) => ({
      key,
      original: text(`Opslag ${key}`),
      choices: [],
    }));

    it("covers every piece with one yes, and says so line by line", () => {
      const answer = readBatch(EMPTY_ANSWER, posts, "yes");
      expect(answer.text).toBe(
        "Yes to 3.\n- note-1: yes, unchanged\n- note-2: yes, unchanged\n- demo: yes, unchanged",
      );
      expect(answer).toMatchObject({ outcome: "unchanged", incomplete: false });
      const friday = readBatch({ ...EMPTY_ANSWER, comment: "Flyt dem til fredag." }, posts, "yes");
      expect(friday.text).not.toContain("unchanged");
      expect(friday.text).toContain("- demo: yes, with my comment below\nFlyt dem til fredag.");
    });

    it("lets each piece have its own answer, and a yes to all cover the others", () => {
      const pieces = {
        "note-1": { yes: true },
        "note-2": { body: "Mit opslag" },
        demo: { out: true, words: "For teknisk" },
      };
      const answer = readBatch({ ...EMPTY_ANSWER, pieces }, posts, null);
      expect(answer.counts).toMatchObject({ yes: 1, edited: 1, no: 1, open: 0 });
      expect(answer.text).toContain("Yes to 1, 1 with my wording, no to 1.");
      expect(answer.text).toContain(
        "- note-2: yes, with my wording. Use exactly this text:\n\nMit opslag",
      );
      expect(answer.text).toContain("- demo: no. “For teknisk”");
      expect(answer.outcome).toBe("edited");
      // What he has not come to yet can wait, and is never taken for a yes or a no.
      const some = readBatch({ ...EMPTY_ANSWER, pieces: { demo: { yes: true } } }, posts, null);
      expect(some).toMatchObject({ incomplete: false, outcome: undefined });
      expect(some.text).toBe(
        "Yes to 1, 2 not answered yet.\n- note-1: not answered yet\n- note-2: not answered yet\n- demo: yes, unchanged",
      );
      // A no to all is about the ones without an answer of their own.
      const others = readBatch({ ...EMPTY_ANSWER, pieces }, posts, "no");
      expect(others.states).toEqual(["yes", "edited", "no"]);
      const rest = readBatch({ ...EMPTY_ANSWER, pieces: { demo: { yes: true } } }, posts, "no");
      expect(rest.text).toMatch(/^Yes to 1, no to 2\./);
      expect(rest.outcome).toBe("edited");
    });

    it("sends a piece he comments on back to him, unless he says yes to it as well", () => {
      const note = {
        id: "1",
        groupKey: "k",
        about: "Demo",
        piece: "demo",
        quote: "To",
        text: "På dansk.",
      };
      const said = { "note-1": { words: "Et andet billede." } };
      const back = readBatch({ ...EMPTY_ANSWER, notes: [note], pieces: said }, posts, "yes");
      expect(back.states).toEqual(["back", "yes", "back"]);
      expect(back.returns).toEqual([true, false, true]);
      expect(back.text).toMatch(/^Yes to 1, 2 to change\./);
      expect(back.text).toContain(
        "- note-1: change it as I say here, and show it to me again before it goes out. “Et andet billede.”",
      );
      expect(back.outcome).toBeUndefined();
      const pieces = { "note-1": { ...said["note-1"], yes: true }, demo: { yes: true } };
      const done = readBatch({ ...EMPTY_ANSWER, notes: [note], pieces }, posts, "yes");
      expect(done.text).toContain("- demo: yes, with this comment. On “To”: På dansk.");
      expect(done).toMatchObject({
        outcome: "edited",
        summary: "Yes to 1, yes to 2 with a comment.",
      });
      // His own wording and a wish besides: he sees it once more, until he says yes to that too.
      const both = { "note-2": { body: "Mit opslag", words: "Find et billede." } };
      const shown = readBatch({ ...EMPTY_ANSWER, pieces: both }, posts, "yes");
      expect(shown.text).toContain("- note-2: use my wording below, and show me the finished");
      expect(shown.outcome).toBeUndefined();
      expect(
        readBatch(
          { ...EMPTY_ANSWER, pieces: { "note-2": { ...both["note-2"], yes: true } } },
          posts,
          "yes",
        ).text,
      ).toContain("- note-2: yes, with my wording. Use exactly this text. “Find et billede.”:");
    });

    it("lets nothing out before he has seen it, when that is what he asked for", () => {
      const noted = { "note-1": { yes: true, words: "Brug blå." } };
      const own = { "note-2": { body: "Mit opslag", yes: true } };
      const wish = { comment: "Ret datoerne.", showAgain: true };
      const held = readBatch(
        { ...EMPTY_ANSWER, ...wish, pieces: { ...noted, ...own } },
        posts,
        "yes",
      );
      expect(held.text).not.toMatch(/: yes/);
      expect(held.returns).toEqual([true, true, true]);
      expect(held.outcome).toBeUndefined();
      // The same when every piece has a comment of its own.
      const each = Object.fromEntries(posts.map(({ key }) => [key, { yes: true, words: "Blå." }]));
      const all = readBatch({ ...EMPTY_ANSWER, ...wish, pieces: each }, posts, null);
      expect(all).toMatchObject({ canAskAgain: true, states: ["back", "back", "back"] });
      // Without that wish his yes stands, and each line points to the comment on all of them.
      const free = readBatch(
        { ...EMPTY_ANSWER, comment: "Ret datoerne.", pieces: { ...noted, ...own } },
        posts,
        "yes",
      );
      expect(free.text).toContain(
        "- note-1: yes, with this comment and the one below. “Brug blå.”",
      );
      expect(free.text).toContain(
        "- note-2: yes, with my wording and my comment below. Use this text:",
      );
      // A text he only edited is no yes to what his comment changes in it.
      const edited = readBatch(
        { ...EMPTY_ANSWER, comment: "Ret datoerne.", pieces: { "note-2": { body: "Mit opslag" } } },
        posts,
        "no",
      );
      expect(edited.text).toContain("- note-2: use my wording below, and show me the finished");
      expect(edited.outcome).toBeUndefined();
    });

    it("keeps every part of an answer he has not sent, also when the app closes", () => {
      const pieces: Record<string, Required<PieceDraft>> = {
        "note-1": {
          body: "Mit opslag",
          headers: { Subject: "Hej" },
          yes: true,
          out: false,
          choice: "Ja",
          words: "Brug blå.",
        },
      };
      writeDrafts({ q: { ...EMPTY_ANSWER, pieces } });
      expect(readDrafts().q?.pieces).toEqual(pieces);
      writeDrafts({});
    });

    it("never says yes to an emptied text", () => {
      const pieces = { "note-1": { body: " ", yes: true }, "note-2": { body: "Mit opslag" } };
      const yes = readBatch({ ...EMPTY_ANSWER, pieces }, posts, "yes");
      expect(yes.states).toEqual(["empty", "edited", "yes"]);
      expect(yes.incomplete).toBe(true);
    });

    it("reads a yes or no to all as the answer to the only piece left", () => {
      const last = [posts[2]!, { key: "later", original: null, choices: ["Ja", "Nej"] }];
      const pieces = { demo: { words: "Et andet billede." }, later: { choice: "Ja" } };
      expect(readBatch({ ...EMPTY_ANSWER, pieces }, last, null).states).toEqual(["back", "picked"]);
      expect(readBatch({ ...EMPTY_ANSWER, pieces }, last, "yes").text).toBe(
        "Yes to 1 with a comment, 1 answered.\n- demo: yes, with this comment. “Et andet billede.”\n- later: Ja",
      );
      expect(readBatch({ ...EMPTY_ANSWER, pieces }, last, "no").text).toContain(
        "- demo: no. “Et andet billede.”",
      );
    });

    it("holds every piece for a comment on all of them, and lets no answer to all speak for a choice", () => {
      const general = {
        comment: "Ret priserne.",
        showAgain: true,
        pieces: { demo: { out: true } },
      };
      const held = readBatch({ ...EMPTY_ANSWER, ...general }, posts, "yes");
      expect(held.text).toBe(
        [
          "2 to change, no to 1.",
          "- note-1: no yes yet. Change it as my comment below says, and show it to me again",
          "- note-2: no yes yet. Change it as my comment below says, and show it to me again",
          "- demo: no",
          "Ret priserne.",
          "Show me what this changes before it goes out.",
        ].join("\n"),
      );
      expect(held.outcome).toBeUndefined();
      expect(held.summary).toContain("Show me again first.");
      const all = [...posts, { key: "later", original: null, choices: ["Ja (anbefalet)", "Nej"] }];
      const pieces = { later: { choice: "Ja (anbefalet)" }, demo: { out: true } };
      const no = readBatch({ ...EMPTY_ANSWER, pieces, comment: "Vent." }, all, "no");
      expect(no.text).toMatch(/^No to all 3, 1 answered\.[\s\S]*- later: Ja\nVent\.$/);
      expect(no.outcome).toBe("rejected");
      // Saying no to every one of them is a no, however he got there.
      const gone = Object.fromEntries(posts.map(({ key }) => [key, { out: true }]));
      expect(readBatch({ ...EMPTY_ANSWER, pieces: gone }, posts, null).outcome).toBe("rejected");
    });

    it("answers small choices one by one, or in his own words", () => {
      const buys = ["google", "stol"].map((key) => ({
        key,
        original: null,
        choices: ["Privat", "Firma"],
      }));
      const one = readBatch(
        { ...EMPTY_ANSWER, pieces: { google: { choice: "Privat" } } },
        buys,
        null,
      );
      expect(one).toMatchObject({ incomplete: false, outcome: undefined });
      expect(one.text).toContain("- google: Privat\n- stol: not answered yet");
      // An option the agents have since taken away is no longer his answer.
      const gone = { google: { choice: "Begge" }, stol: { choice: "Firma" } };
      expect(readBatch({ ...EMPTY_ANSWER, pieces: gone }, buys, null)).toMatchObject({
        counts: { picked: 1, open: 1 },
      });
      const words = readBatch({ ...EMPTY_ANSWER, comment: "Alle er private." }, buys, null);
      expect(words).toMatchObject({ text: "Alle er private.", incomplete: false });
    });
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

  it("drops the number of a choice, and never an amount or a date he chooses", () => {
    expect(
      ["1: Tag bilagene ud (anbefalet)", "2. Vent", "1 mio. euro, op til 5", "5. januar"].map(
        choiceLabel,
      ),
    ).toEqual(["Tag bilagene ud", "Vent", "1 mio. euro, op til 5", "5. januar"]);
  });

  it("marks the choice the agents recommend, from its own words or its table row", () => {
    const table = "Way | Drawback\n1. Two-step login (anbefalet) | None\n2. Our server | Upkeep";
    expect(isRecommended("1: Two-step login", table)).toBe(true);
    expect(isRecommended("2: Our server", table)).toBe(false);
    expect(isRecommended("Yes (recommended)", "")).toBe(true);
    expect(choiceLabel("1: Ja, send (anbefalet)")).toBe("Ja, send");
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

  it("shows what came before a mail, for the whole question or for one piece of it", () => {
    const body = [
      "He asked for a price.",
      "",
      "### 2026-12-10 | Us: Kristian Bilstrup",
      "",
      "> It is 420,000 kr.",
      ">",
      "> ## Not a heading of ours",
      "",
      "### 11 December, Thomas",
      "",
      "> Dropped, since the board cannot place it.",
      "",
      "### 2026-02-30 | Thomas",
      "",
      "> No such day.",
      "",
      "### 2026-12-10 | Thomas",
      "",
      ">\t",
      "",
      "### 2026-12-11 | Thomas Brink, Varde",
      "",
      "> Can you call me?",
    ].join("\n");
    expect(parseBefore(body)).toEqual({
      summary: "He asked for a price.",
      messages: [
        {
          day: "2026-12-10",
          who: "Kristian Bilstrup",
          ours: true,
          text: "It is 420,000 kr.\n\n## Not a heading of ours",
        },
        { day: "2026-12-11", who: "Thomas Brink, Varde", ours: false, text: "Can you call me?" },
      ],
    });
    const { before, why } = parseDecisionFile(
      "decisions/q.md",
      `# Q\n\n\`\`\`json decision\n{"schema":2,"status":"waiting"}\n\`\`\`\n\nShort.\n\n## Before this\n\n${body}\n\n## Before this: anna\n\nFirst contact.\n\n## Why\n\nBecause.`,
    );
    expect([Object.keys(before), before.anna?.summary, why]).toEqual([
      ["main", "anna"],
      "First contact.",
      "Because.",
    ]);
  });

  it("says when the timer released something he had not answered", () => {
    const home = space([]);
    const [day] = buildPast<Space>({
      spaces: [home],
      decisions: [
        decision(home, "first-posts", {
          status: "approved",
          autoApproved: { version: 2, at: "2027-01-01T18:17:00Z", by: "lead", lane: "social" },
        }),
      ],
      outbound: [],
      said: [],
    });
    expect(day?.entries.map(({ kind, outcome }) => [kind, outcome])).toEqual([["released", null]]);
  });

  it("brings a decision back on the day its result was looked at", () => {
    const home = space([]);
    const expected = { what: "50 visitors", by: "2026-12-21" };
    const turnedOut = { at: "2026-12-21", result: "worse", text: "12 visitors." };
    const days = buildPast<Space>({
      spaces: [home],
      decisions: [
        decision(home, "calendar", { status: "decided", expected, turnedOut }),
        decision(home, "guide", { status: "decided", expected }),
        // A campaign is looked at on its day, also while a piece of it still waits for him.
        decision(home, "campaign", { status: "waiting for the board", expected, turnedOut }),
      ],
      outbound: [],
      said: [],
    });
    expect(
      days
        .flatMap((day) => day.entries)
        .map((e) => [e.kind, e.title, e.note, dayOffset(e.at, now)]),
    ).toEqual([
      ["checked", "calendar", "12 visitors.", -2],
      ["checked", "campaign", "12 visitors.", -2],
    ]);
  });

  it("shows only what is known to have gone out, and what came of an answer", () => {
    const home = space(
      [],
      "- 2026-12-23 11:11 | Marketing | The post is on Facebook. | https://fb.com/1 decisions/first-post.md",
    );
    const review = {
      version: 1,
      outcome: "unchanged",
      by: "Kristian Bilstrup",
      at: "2026-12-22T12:00:00Z",
    };
    const sent = (id: string, target: string, status: string) => ({
      space: home,
      thread: undefined,
      row: {
        type: "operation",
        ref: id,
        at: "2026-12-23T08:00:00Z",
        lane: "",
        state: status,
        operation: { id, target, status, updated_at: "2026-12-23T08:00:00Z" },
      },
    });
    const entries = buildPast<Space>({
      spaces: [home],
      decisions: [decision(home, "first-post", { status: "decided", reviews: [review] })],
      outbound: [
        sent("maybe", "GMAIL_SEND_EMAIL via gmail", "uncertain"),
        sent("mail", "GMAIL_SEND_EMAIL via gmail", "verified"),
        sent("post", "LINKEDIN_CREATE_LINKED_IN_POST via linkedin", "verified"),
        sent("gone", "LINKEDIN_DELETE_POST via linkedin", "verified"),
        sent("file", "Rename Drive file to Channel_Website-and-GTM_SUPERSEDED", "verified"),
        {
          space: home,
          thread: undefined,
          row: {
            type: "email",
            ref: "legacy",
            at: "2026-12-23T07:00:00Z",
            lane: "",
            state: "sent",
          },
        },
      ],
      said: [],
    }).flatMap((day) => day.entries);
    expect(
      entries.filter(({ kind }) => kind === "out").map(({ row, mail }) => [row?.ref, mail]),
    ).toEqual([
      ["mail", true],
      ["post", false],
      ["legacy", true],
    ]);
    const answer = entries.find(({ kind }) => kind === "decided");
    expect(answer?.cameOf?.map(({ what }) => what)).toEqual(["The post is on Facebook."]);

    // The pieces of a campaign are one answer, so a result never lands under the one he refused.
    const campaign = buildPast<Space>({
      spaces: [home],
      decisions: [
        decision(home, "first-post", {
          status: "decided",
          reviews: [
            { ...review, item: "linkedin", outcome: "rejected", words: "Not LinkedIn" },
            { ...review, item: "facebook" },
          ],
        }),
      ],
      outbound: [],
      said: [],
    })
      .flatMap((day) => day.entries)
      .filter(({ kind }) => kind === "decided");
    expect(campaign.map(({ outcome, note, cameOf }) => [outcome, note, cameOf?.length])).toEqual([
      ["answered", "Not LinkedIn", 1],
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
