import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { isAutonomous, splitAutonomous } from "./autonomous";

const openedAt = (at: string) => ({ openedAt: Date.parse(at), score: 1, picks: [] });
const opens = openedAt("2026-12-26T09:00:00Z");

type Given = { by?: "user" | "agent" } & {
  [K in keyof EnvironmentThreadShell]?: EnvironmentThreadShell[K] | undefined;
};

function thread(id: string, given: Given) {
  const { by = "agent", ...rest } = given;
  return {
    id,
    latestUserAuthoredMessageAt: null,
    opens: null,
    pinnedAt: null,
    settledOverride: null,
    unsettledAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    source: { createdBy: by },
    ...rest,
  } as unknown as EnvironmentThreadShell;
}

describe("the agents' own threads", () => {
  it.each<[string, Given, boolean]>([
    ["he started it", { by: "user" }, false],
    ["agents run it and he never wrote", {}, true],
    [
      "he had looked at it days before he answered it from the board",
      {
        opens: openedAt("2026-12-23T09:00:00Z"),
        latestUserAuthoredMessageAt: "2026-12-26T10:00:00Z",
      },
      true,
    ],
    ["he only looked at it", { opens }, true],
    [
      "he opened it and wrote",
      { opens, latestUserAuthoredMessageAt: "2026-12-26T10:00:00Z" },
      false,
    ],
    [
      "he answered it from the board",
      { latestUserAuthoredMessageAt: "2026-12-26T10:00:00Z" },
      true,
    ],
    ["it was started for him, so it is pinned", { pinnedAt: "2026-12-26T10:00:00Z" }, false],
    [
      "his message reopened it",
      {
        opens,
        latestUserAuthoredMessageAt: "2026-12-26T10:00:00.000Z",
        unsettledAt: "2026-12-26T10:00:01.500Z",
      },
      false,
    ],
    [
      "agents reopened it after he was done",
      {
        opens,
        latestUserAuthoredMessageAt: "2026-12-22T11:16:47Z",
        unsettledAt: "2026-12-26T02:00:01Z",
      },
      true,
    ],
    [
      "he un-settled it himself",
      {
        opens,
        latestUserAuthoredMessageAt: "2026-12-26T10:00:00Z",
        settledOverride: "active",
        unsettledAt: "2026-12-26T11:00:00Z",
      },
      false,
    ],
    [
      "he moved it to another machine",
      {
        id: ThreadId.make("thread:import:1"),
        latestUserAuthoredMessageAt: "2026-12-26T10:00:00Z",
      },
      false,
    ],
    ["the server is too old to say", { latestUserAuthoredMessageAt: undefined }, false],
  ])("%s", (_, given, expected) => {
    expect(isAutonomous(thread("t", given))).toBe(expected);
  });

  it("takes them out of his sections, what has stopped for him first", () => {
    const split = splitAutonomous({
      activeThreads: [
        thread("his", { by: "user" }),
        thread("idle", {}),
        thread("asks", { hasPendingUserInput: true }),
        thread("he-snoozed-it", {
          snoozedAt: "2026-12-26T08:00:00Z",
          snoozedUntil: "2026-12-26T10:00:00Z",
        }),
      ],
      workingThreads: [thread("his-running", { by: "user" }), thread("running", {})],
      settledThreads: [thread("his-done", { by: "user" }), thread("done", {})],
      snoozeNow: "2026-12-26T10:05:00Z",
    });
    const ids = (threads: readonly EnvironmentThreadShell[]) => threads.map(({ id }) => id);
    expect(ids(split.activeThreads)).toEqual(["his", "he-snoozed-it"]);
    expect(ids(split.workingThreads)).toEqual(["his-running"]);
    expect(ids(split.settledThreads)).toEqual(["his-done"]);
    expect(ids(split.autonomousThreads)).toEqual(["asks", "running", "idle"]);
    expect(ids(split.finishedAutonomousThreads)).toEqual(["done"]);
  });
});
