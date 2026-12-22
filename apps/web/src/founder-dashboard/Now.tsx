import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isPendingUserInputOptionSelected,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  seedUserInputDraftAnswers,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { waitsOnlyOnUserAction } from "@t3tools/client-runtime/state/thread-status";
import {
  AuthOrchestrationOperateScope,
  type ScheduledTask,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";
import ChatMarkdown from "~/components/ChatMarkdown";
import { ChildApproval } from "~/components/chat/ChildThreadApprovals";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { useThreadStatus } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { environmentThreadDetails, threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { questionCommand } from "./answers";
import type { Workspace } from "./Dashboard";
import { DecisionCard } from "./DecisionCard";
import { isOpenDecision, parseBoardMembers } from "./decisions";
import { cardVersionKey } from "./local";
import { images, type Pending } from "./records";
import type { MergedDecisionEntry } from "./scope";
import { card, muted, OpenThread, ThreadReply, Visual, type Thread } from "./shared";

function Question({
  request,
  threadRef,
  cwd,
}: {
  request: ThreadPendingUserInput;
  threadRef: ScopedThreadRef;
  cwd: string;
}) {
  const gt = useGT();
  const canSend = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput);
  const [drafts, setDrafts] = useState<Record<string, PendingUserInputDraftAnswer>>(() =>
    seedUserInputDraftAnswers(request.questions, {}),
  );
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const disabled =
    !canSend ||
    request.responseCapability === "not_resumable" ||
    status === "sending" ||
    status === "sent";
  async function submit(next: typeof drafts) {
    const command = questionCommand(threadRef, request, next);
    if (!command || disabled) return;
    setStatus("sending");
    const result = await respond(command);
    setStatus(result._tag === "Success" ? "sent" : "failed");
  }
  const singleChoice = request.questions.length === 1 && !request.questions[0]?.multiSelect;
  return (
    <section className="space-y-3">
      {request.questions.map((q) => {
        const draft = drafts[q.id];
        return (
          <div key={q.id} className="space-y-2">
            <h3 className="font-medium">{q.header}</h3>
            <ChatMarkdown text={q.question} cwd={cwd} threadRef={threadRef} lineBreaks />
            <div className="flex flex-wrap gap-2">
              {q.options.map((option) => {
                const value = option.value ?? option.label;
                const selected = isPendingUserInputOptionSelected(q, draft, value);
                return (
                  <div key={value} className="min-w-0 max-w-full space-y-1">
                    <Button
                      size="multiline"
                      variant={selected ? "default" : "outline"}
                      aria-pressed={selected}
                      disabled={disabled}
                      onClick={() => {
                        const next = {
                          ...drafts,
                          [q.id]: togglePendingUserInputOptionSelection(q, draft, value),
                        };
                        setDrafts(next);
                        if (singleChoice) void submit(next);
                      }}
                    >
                      {option.label}
                    </Button>
                    {option.description !== option.label && (
                      <p className={muted}>{option.description}</p>
                    )}
                    {option.preview && (
                      <ChatMarkdown text={option.preview} cwd={cwd} threadRef={threadRef} />
                    )}
                  </div>
                );
              })}
            </div>
            {q.allowCustomAnswer !== false && (
              <Textarea
                aria-label={q.header}
                disabled={disabled}
                rows={1}
                value={draft?.customAnswer ?? ""}
                placeholder={gt`Or write a custom reply…`}
                onChange={(e) =>
                  setDrafts({
                    ...drafts,
                    [q.id]: setPendingUserInputCustomAnswer(q, draft, e.target.value),
                  })
                }
              />
            )}
          </div>
        );
      })}
      {request.responseCapability === "not_resumable" ? (
        <p className={muted}>
          <T>Open the thread to resume this request.</T>
        </p>
      ) : singleChoice && request.questions[0]?.allowCustomAnswer === false ? null : (
        <Button
          size="sm"
          disabled={disabled || !questionCommand(threadRef, request, drafts)}
          onClick={() => void submit(drafts)}
        >
          {status === "sent" ? gt`Sent to thread` : gt`Send reply`}
        </Button>
      )}
      {status === "failed" && (
        <p role="alert">
          <T>Check the thread before retrying.</T>
        </p>
      )}
    </section>
  );
}

function ThreadCard({
  thread,
  space,
  linkedDecisionId,
}: {
  thread: Thread;
  space: Workspace;
  linkedDecisionId?: string | undefined;
}) {
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const live = useThreadStatus(ref) === "live";
  return (
    <article className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className={muted}>{space.label}</p>
            {linkedDecisionId && (
              <Badge variant="outline">
                <T>Linked</T> · {linkedDecisionId}
              </Badge>
            )}
          </div>
          <h3 className="font-semibold">{thread.title}</h3>
        </div>
        <OpenThread thread={thread} />
      </div>
      {thread.source.pendingRuntimeRequest?.userOnly ? (
        <p className={muted}>
          <T>Continue this request in the thread.</T>
        </p>
      ) : !live || !requests ? (
        <p className={muted}>
          <T>Waiting for live thread details…</T>
        </p>
      ) : (
        <>
          {requests.approvals.map((approval) => (
            <ChildApproval
              key={approval.requestId}
              entry={{ thread: ref, title: thread.title, approval }}
            />
          ))}
          {requests.userInputs.map((request) => (
            <Question
              key={request.requestId}
              request={request}
              threadRef={ref}
              cwd={thread.worktreePath ?? space.project.workspaceRoot}
            />
          ))}
          {(requests.approvals.length > 0 ||
            requests.userInputs.some(
              (request) =>
                request.questions.length > 0 &&
                request.questions.every((q) => q.allowCustomAnswer === false),
            )) && <ThreadReply thread={thread} />}
          {!requests.approvals.length && !requests.userInputs.length && (
            <p className={muted}>
              <T>Continue this request in the thread.</T>
            </p>
          )}
        </>
      )}
    </article>
  );
}

interface PendingEntry {
  readonly item: Pending;
  readonly space: Workspace;
  readonly thread: Thread | undefined;
}

function FileCard({ item, space, thread }: PendingEntry) {
  const gt = useGT();
  return (
    <article className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={muted}>
          {space.label} · {item.ref}
        </span>
        {thread && <OpenThread thread={thread} />}
      </div>
      {(item.urgent || item.deadline) && (
        <Badge variant="destructive">{item.deadline ?? gt`Urgent`}</Badge>
      )}
      <h3 className="font-semibold">{item.question ?? item.title ?? item.material ?? item.work}</h3>
      {item.body && <p className="whitespace-pre-wrap">{item.body}</p>}
      {images(item).map((path) => (
        <Visual key={path} path={path} label={item.title ?? item.ref} project={space.project} />
      ))}
      {thread ? (
        <ThreadReply
          thread={thread}
          context={item.ref + (item.version ? " v" + item.version : "")}
          choices={item.choices ?? []}
        />
      ) : (
        <p className={muted}>
          <T>No matching live thread in this workspace.</T>
        </p>
      )}
    </article>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function Now({
  spaces,
  decisions,
  pending,
  tasksByEnv,
  offlineEnvs,
  now,
  snoozes,
  sentReceipts,
  onSnooze,
  onUnsnooze,
  onMarkSent,
  onClearSent,
  onRefresh,
}: {
  spaces: Workspace[];
  decisions: readonly MergedDecisionEntry<Workspace>[];
  pending: readonly PendingEntry[];
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  offlineEnvs: ReadonlyMap<string, string>;
  now: number;
  snoozes: Readonly<Record<string, number>>;
  sentReceipts: Readonly<Record<string, number>>;
  onSnooze: (groupKey: string, id: string, version: number) => void;
  onUnsnooze: (groupKey: string, id: string, version: number) => void;
  onMarkSent: (groupKey: string, id: string, version: number) => void;
  onClearSent: (groupKey: string, id: string, version: number) => void;
  onRefresh: () => void;
}) {
  const [focusIdx, setFocusIdx] = useState<number>(-1);
  const [forcedDepth, setForcedDepth] = useState<0 | 1 | 2>(0);

  const openDecisions = decisions.filter((d) => isOpenDecision(d.decision.state));
  const preparedDecisions = openDecisions.filter((d) => d.decision.state === "prepared");
  const waitingDecisions = openDecisions.filter((d) => d.decision.state !== "prepared");

  const activeDecisions: MergedDecisionEntry<Workspace>[] = [];
  const activeErrandDecisions: MergedDecisionEntry<Workspace>[] = [];
  const parkedLocal: {
    readonly entry: MergedDecisionEntry<Workspace>;
    readonly reason: "snoozed" | "sent";
    readonly timestamp: number;
  }[] = [];

  for (const entry of waitingDecisions) {
    const k = cardVersionKey(entry.groupKey, entry.decision.id, entry.decision.version);
    const snoozeUntil = snoozes[k];
    const sentAt = sentReceipts[k];
    if (snoozeUntil !== undefined) {
      parkedLocal.push({ entry, reason: "snoozed", timestamp: snoozeUntil });
    } else if (sentAt !== undefined) {
      parkedLocal.push({ entry, reason: "sent", timestamp: sentAt });
    } else if (entry.decision.kind === "errand") {
      activeErrandDecisions.push(entry);
    } else {
      activeDecisions.push(entry);
    }
  }

  activeDecisions.sort(
    (a, b) =>
      Number(Boolean(b.decision.urgent || b.conflict || b.decision.parseError)) -
        Number(Boolean(a.decision.urgent || a.conflict || a.decision.parseError)) ||
      Number(b.decision.quick) - Number(a.decision.quick) ||
      b.decision.id.localeCompare(a.decision.id),
  );

  // Map bound threads so live ThreadCards show a clear link when also represented by a decision file.
  const boundDecisionByThread = new Map<string, string>();
  for (const entry of openDecisions) {
    if (entry.thread) {
      boundDecisionByThread.set(
        JSON.stringify([entry.thread.environmentId, entry.thread.id]),
        entry.decision.id,
      );
    }
  }

  const live = spaces.flatMap((space) => space.waits.map((thread) => ({ space, thread })));
  const errandPending = pending.filter(({ item }) => item.kind === "errand");
  const decisionPending = pending
    .filter(({ item }) => item.kind !== "errand")
    .toSorted(
      (a, b) =>
        Number(Boolean(b.item.deadline || b.item.urgent)) -
        Number(Boolean(a.item.deadline || a.item.urgent)),
    );
  const errandThreads = live.filter(({ thread }) => waitsOnlyOnUserAction(thread));
  const decisionThreads = live.filter(({ thread }) => !waitsOnlyOnUserAction(thread));

  const totalActive =
    activeDecisions.length +
    decisionPending.length +
    decisionThreads.length +
    activeErrandDecisions.length +
    errandPending.length +
    errandThreads.length;

  const allClean =
    spaces.length > 0 &&
    offlineEnvs.size === 0 &&
    spaces.every(
      (s) =>
        s.files != null &&
        !s.files.errors.some(
          (path) => path.startsWith("decisions") || path.startsWith("board/pending"),
        ),
    );

  // Safe navigation-only keyboard shortcuts (J/K move, 1/2 toggle Depth 1/2, R refresh, Esc clear).
  // ZERO approve/send shortcuts by design.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard navigation listener for card focus and depth disclosure
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "j" || e.key === "J") {
        if (!activeDecisions.length) return;
        e.preventDefault();
        setForcedDepth(0);
        setFocusIdx((i) => Math.min(activeDecisions.length - 1, i + 1));
      } else if (e.key === "k" || e.key === "K") {
        if (!activeDecisions.length) return;
        e.preventDefault();
        setForcedDepth(0);
        setFocusIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "1" && focusIdx >= 0) {
        e.preventDefault();
        setForcedDepth((d) => (d === 1 ? 0 : 1));
      } else if (e.key === "2" && focusIdx >= 0) {
        e.preventDefault();
        setForcedDepth((d) => (d === 2 ? 0 : 2));
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        onRefresh();
      } else if (e.key === "Escape") {
        setFocusIdx(-1);
        setForcedDepth(0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDecisions.length, focusIdx, onRefresh]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">
          <T>Waiting on you</T>
        </h2>
        <span className={muted}>
          <T>Keys: J/K select · 1/2 depth · R refresh</T>
        </span>
      </div>

      {totalActive === 0 && allClean && (
        <div className={`${card} text-center py-8`}>
          <p className="font-medium">
            <T>Nothing waiting on you right now.</T>
          </p>
          <p className={muted}>
            <T>All connected workspaces are live and clear.</T>
          </p>
        </div>
      )}

      {/* Primary Decision Queue */}
      {(activeDecisions.length > 0 || decisionPending.length > 0 || decisionThreads.length > 0) && (
        <section className="space-y-3">
          <div className="grid items-start gap-4 @3xl:grid-cols-2">
            {activeDecisions.map((entry, idx) => (
              <DecisionCard
                key={JSON.stringify([entry.groupKey, entry.decision.id])}
                entry={entry}
                tasksByEnv={tasksByEnv}
                offlineEnvs={offlineEnvs}
                boardMembers={parseBoardMembers(entry.authority)}
                now={now}
                focused={idx === focusIdx}
                forceDepth={idx === focusIdx ? forcedDepth : 0}
                onSnooze={() => onSnooze(entry.groupKey, entry.decision.id, entry.decision.version)}
                onMarkSent={() =>
                  onMarkSent(entry.groupKey, entry.decision.id, entry.decision.version)
                }
              />
            ))}
            {decisionPending.map((entry) => (
              <FileCard
                key={JSON.stringify([
                  entry.space.groupKey,
                  entry.item.ref,
                  entry.item.version ?? null,
                ])}
                {...entry}
              />
            ))}
            {decisionThreads.map((entry) => (
              <ThreadCard
                key={JSON.stringify([entry.space.key, entry.thread.id])}
                {...entry}
                linkedDecisionId={boundDecisionByThread.get(
                  JSON.stringify([entry.thread.environmentId, entry.thread.id]),
                )}
              />
            ))}
          </div>
        </section>
      )}

      {/* Human-Only Errands */}
      {(activeErrandDecisions.length > 0 ||
        errandPending.length > 0 ||
        errandThreads.length > 0) && (
        <section className="space-y-3">
          <h3 className="font-semibold">
            <T>Human-Only Errands</T>
          </h3>
          <div className="grid items-start gap-4 @3xl:grid-cols-2">
            {activeErrandDecisions.map((entry) => (
              <DecisionCard
                key={JSON.stringify([entry.groupKey, entry.decision.id])}
                entry={entry}
                tasksByEnv={tasksByEnv}
                offlineEnvs={offlineEnvs}
                boardMembers={parseBoardMembers(entry.authority)}
                now={now}
                onSnooze={() => onSnooze(entry.groupKey, entry.decision.id, entry.decision.version)}
                onMarkSent={() =>
                  onMarkSent(entry.groupKey, entry.decision.id, entry.decision.version)
                }
              />
            ))}
            {errandPending.map((entry) => (
              <FileCard
                key={JSON.stringify([
                  entry.space.groupKey,
                  entry.item.ref,
                  entry.item.version ?? null,
                ])}
                {...entry}
              />
            ))}
            {errandThreads.map((entry) => (
              <ThreadCard
                key={JSON.stringify([entry.space.key, entry.thread.id])}
                {...entry}
                linkedDecisionId={boundDecisionByThread.get(
                  JSON.stringify([entry.thread.environmentId, entry.thread.id]),
                )}
              />
            ))}
          </div>
        </section>
      )}

      {/* Held back / Prepared drafts (never mixed into the live waiting queue) */}
      {preparedDecisions.length > 0 && (
        <details className="rounded-xl border border-border bg-card/60 p-4">
          <summary className="cursor-pointer font-medium">
            <T>Held back / Prepared</T> ({preparedDecisions.length})
          </summary>
          <p className={`${muted} mt-1`}>
            <T>Prepared by agents but not yet sent to the board.</T>
          </p>
          <div className="mt-3 grid items-start gap-4 @3xl:grid-cols-2">
            {preparedDecisions.map((entry) => (
              <DecisionCard
                key={JSON.stringify([entry.groupKey, entry.decision.id])}
                entry={entry}
                tasksByEnv={tasksByEnv}
                offlineEnvs={offlineEnvs}
                boardMembers={parseBoardMembers(entry.authority)}
                now={now}
                onSnooze={() => onSnooze(entry.groupKey, entry.decision.id, entry.decision.version)}
                onMarkSent={() =>
                  onMarkSent(entry.groupKey, entry.decision.id, entry.decision.version)
                }
              />
            ))}
          </div>
        </details>
      )}

      {/* Snoozed & Sent awaiting agent */}
      {parkedLocal.length > 0 && (
        <details className="rounded-xl border border-border bg-card/60 p-4">
          <summary className="cursor-pointer font-medium">
            <T>Snoozed & Sent awaiting agent</T> ({parkedLocal.length})
          </summary>
          <div className="mt-3 space-y-2">
            {parkedLocal.map(({ entry, reason, timestamp }) => (
              <div
                key={JSON.stringify([entry.groupKey, entry.decision.id])}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {entry.companyName} · {entry.decision.title}
                  </p>
                  <p className={muted}>
                    {reason === "sent" ? (
                      <>
                        <T>Sent</T> · {new Date(timestamp).toLocaleString()}
                      </>
                    ) : (
                      <>
                        <T>Snoozed until</T> · {new Date(timestamp).toLocaleString()}
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {entry.thread && <OpenThread thread={entry.thread} />}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      reason === "sent"
                        ? onClearSent(entry.groupKey, entry.decision.id, entry.decision.version)
                        : onUnsnooze(entry.groupKey, entry.decision.id, entry.decision.version)
                    }
                  >
                    {reason === "sent" ? <T>Bring back</T> : <T>Unsnooze</T>}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
