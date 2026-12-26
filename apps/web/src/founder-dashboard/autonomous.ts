import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { waiting } from "./scope";

type Origin = Pick<
  EnvironmentThreadShell,
  "latestUserAuthoredMessageAt" | "opens" | "pinnedAt" | "unsettledAt"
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
  if (wroteAt === null || !thread.opens) return true;
  const wrote = Date.parse(wroteAt);
  return (
    thread.opens.openedAt < wrote - OPEN_SLACK_MS ||
    (thread.unsettledAt != null && Date.parse(thread.unsettledAt) - wrote > REOPEN_SLACK_MS)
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

/** Takes the agents' own threads out of the sidebar's sections. Snoozed ones keep their wake time there. */
export function splitAutonomous<
  T extends Origin & Parameters<typeof stoppedForHim>[0],
  P extends object,
>(
  partition: P & {
    readonly activeThreads: readonly T[];
    readonly workingThreads: readonly T[];
    readonly settledThreads: readonly T[];
  },
) {
  const his = (thread: T) => !isAutonomous(thread);
  const open = [...partition.workingThreads, ...partition.activeThreads].filter(isAutonomous);
  return {
    ...partition,
    activeThreads: partition.activeThreads.filter(his),
    workingThreads: partition.workingThreads.filter(his),
    settledThreads: partition.settledThreads.filter(his),
    autonomousThreads: [
      ...open.filter(stoppedForHim),
      ...open.filter((thread) => !stoppedForHim(thread)),
    ],
    finishedAutonomousThreads: partition.settledThreads.filter(isAutonomous),
  };
}
