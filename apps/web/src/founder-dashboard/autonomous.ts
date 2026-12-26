import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { isMovedThreadId } from "@t3tools/contracts";
import { waiting } from "./scope";

type Origin = Pick<
  EnvironmentThreadShell,
  "id" | "latestUserAuthoredMessageAt" | "opens" | "pinnedAt" | "settledOverride" | "unsettledAt"
> & { readonly source: Pick<EnvironmentThreadShell["source"], "createdBy"> };

/** His message to a settled thread reopens it, and the two are stamped moments apart. */
const REOPEN_SLACK_MS = 60_000;
/** He writes in a thread he has open, though he may have opened it hours before. */
const OPEN_SLACK_MS = 12 * 60 * 60_000;

/**
 * A thread the agents run between themselves, which he need not follow. His are the ones he started,
 * the ones he pinned (agents pin a session he asked for), and the ones he opened and wrote in. An
 * answer sent from the board opens nothing. When agents reopen a conversation he was done with, it
 * is theirs again until he writes.
 */
export function isAutonomous(thread: Origin): boolean {
  if (thread.source.createdBy === "user" || thread.pinnedAt != null) return false;
  const wroteAt = thread.latestUserAuthoredMessageAt;
  // An older server leaves this out. Better to show such a thread than to hide it.
  if (wroteAt === undefined) return false;
  if (wroteAt === null) return true;
  // Moving to another machine makes an agent the thread's creator and drops its opens.
  if (isMovedThreadId(thread.id)) return false;
  if (!thread.opens) return true;
  const wrote = Date.parse(wroteAt);
  return (
    thread.opens.openedAt < wrote - OPEN_SLACK_MS ||
    // "active" is his own click on un-settle. A message that reopens a thread clears it.
    (thread.settledOverride !== "active" &&
      thread.unsettledAt != null &&
      Date.parse(thread.unsettledAt) - wrote > REOPEN_SLACK_MS)
  );
}

/** Stopped until he answers: the only time an autonomous thread asks for his attention. */
export function stoppedForHim(
  thread: Pick<
    EnvironmentThreadShell,
    "hasPendingApprovals" | "hasPendingUserInput" | "pendingSubagentRequest"
  >,
): boolean {
  return waiting(thread) || thread.pendingSubagentRequest != null;
}

/**
 * Takes the agents' own threads out of the sidebar's sections. One he snoozed waits under Snoozed and
 * comes back to his list when it wakes, until he has looked at it.
 */
export function splitAutonomous<
  T extends Origin & Parameters<typeof stoppedForHim>[0] & Parameters<typeof threadWokeAt>[0],
  P extends object,
>(
  partition: P & {
    readonly activeThreads: readonly T[];
    readonly workingThreads: readonly T[];
    readonly settledThreads: readonly T[];
    readonly snoozeNow: string;
  },
) {
  const now = partition.snoozeNow;
  const theirs = (thread: T) => isAutonomous(thread) && threadWokeAt(thread, { now }) === null;
  const his = (thread: T) => !theirs(thread);
  const open = [...partition.workingThreads, ...partition.activeThreads].filter(theirs);
  return {
    ...partition,
    activeThreads: partition.activeThreads.filter(his),
    workingThreads: partition.workingThreads.filter(his),
    settledThreads: partition.settledThreads.filter((thread) => !isAutonomous(thread)),
    autonomousThreads: [
      ...open.filter(stoppedForHim),
      ...open.filter((thread) => !stoppedForHim(thread)),
    ],
    finishedAutonomousThreads: partition.settledThreads.filter(isAutonomous),
  };
}
