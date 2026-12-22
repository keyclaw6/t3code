import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  AlertTriangleIcon,
  ClockIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  OctagonXIcon,
  SendIcon,
  TimerOffIcon,
  ZapIcon,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { newMessageId } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import type { Workspace } from "./Dashboard";
import {
  canDisableScheduledTask,
  evaluateLiveTimer,
  formatDecisionReply,
  formatStopTimerMessage,
  parseStrictInstant,
  type LiveTimerStatus,
  type SeenReceipt,
} from "./decisions";
import { readSavedActor, readSavedReplyThread, saveActor, saveReplyThread } from "./local";
import type { MergedDecisionEntry } from "./scope";
import {
  card,
  CommitDiffPreview,
  FounderMarkdown,
  muted,
  OpenThread,
  SpeechTextarea,
  Visual,
  type CommitDiffState,
  type Thread,
} from "./shared";

function formatRelativeAge(isoOrText: string | null, now: number): string | null {
  if (!isoOrText) return null;
  const ts = parseStrictInstant(isoOrText);
  const parsed = Number.isFinite(ts) ? ts : Date.parse(isoOrText);
  if (!Number.isFinite(parsed)) return isoOrText;
  const diffMin = Math.max(0, Math.round((now - parsed) / 60_000));
  if (diffMin < 60) return `${diffMin}m`;
  const hours = Math.round(diffMin / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function formatShortTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function TimerBadge({ timer }: { timer: LiveTimerStatus }) {
  if (timer.kind === "none") return null;
  switch (timer.kind) {
    case "eligible_armed":
      return (
        <Badge variant="info">
          <ClockIcon className="size-3" />
          <T>Eligible after</T> {formatShortTime(timer.publishAt)}
        </Badge>
      );
    case "requires_ok":
      return (
        <Badge variant="outline">
          <T>Requires your OK</T>
        </Badge>
      );
    case "paused":
      return (
        <Badge variant="warning">
          <TimerOffIcon className="size-3" />
          <T>Timer paused</T>
        </Badge>
      );
    case "running_or_queued":
      return (
        <Badge variant="warning">
          <ClockIcon className="size-3" />
          <T>Timer running</T>
        </Badge>
      );
    case "elapsed":
      return (
        <Badge variant="secondary">
          <T>Timer elapsed</T>
        </Badge>
      );
    case "host_offline":
      return (
        <Badge variant="error">
          <AlertTriangleIcon className="size-3" />
          <T>Not confirmed (host offline)</T> ({timer.host})
        </Badge>
      );
    case "missing_task":
      return (
        <Badge variant="warning">
          {timer.elapsed ? <T>Timer window passed</T> : <T>No live timer found</T>}
        </Badge>
      );
    case "mismatch":
      return (
        <Badge variant="error">
          <AlertTriangleIcon className="size-3" />
          <T>Timer mismatch</T>
        </Badge>
      );
  }
}

export function DecisionCard({
  entry,
  tasksByEnv,
  offlineEnvs,
  boardMembers,
  now,
  focused,
  forceDepth,
  sentAt,
  onSnooze,
  onMarkSent,
}: {
  entry: MergedDecisionEntry<Workspace>;
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  offlineEnvs: ReadonlyMap<string, string>;
  boardMembers: readonly string[];
  now: number;
  focused?: boolean | undefined;
  forceDepth?: 0 | 1 | 2 | undefined;
  sentAt?: number | undefined;
  onSnooze: () => void;
  onMarkSent: () => void;
}) {
  const gt = useGT();
  const { decision, space, members } = entry;
  const [rawOpen, setRawOpen] = useState(false);
  const [depth1Open, setDepth1Open] = useState(false);
  const [depth2Open, setDepth2Open] = useState(false);

  // Per-card reply state (prefill -> explicit Send; never blind 1-click dispatch!)
  const [selectedChoice, setSelectedChoice] = useState<string>("");
  const [replyText, setReplyText] = useState("");
  const [reasonText, setReasonText] = useState("");
  const [suggestNonGoal, setSuggestNonGoal] = useState(false);
  const [actor, setActor] = useState<string>(() => {
    if (boardMembers.length === 1) return boardMembers[0]!;
    if (boardMembers.length > 1) {
      const saved = readSavedActor(entry.groupKey);
      return boardMembers.includes(saved) ? saved : "";
    }
    return "";
  });
  const [sendStatus, setSendStatus] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const [stopStatus, setStopStatus] = useState<string | null>(null);
  const [stopBusy, setStopBusy] = useState(false);

  // Fetched image SHA-1 blob digests & pinned commit diff readiness
  const [imageDigests, setImageDigests] = useState<Record<string, string | null>>({});
  const [commitState, setCommitState] = useState<CommitDiffState>({
    ready: !decision.commit,
    truncated: false,
    failed: false,
  });

  const handleDigest = (path: string, blob: string | null) => {
    setImageDigests((prev) => (prev[path] === blob ? prev : { ...prev, [path]: blob }));
  };

  // Resolve target thread: bound origin thread, else picker from company's live threads
  const companyThreads: Thread[] = members.flatMap((m) => m.threads);
  const [pickedThreadKey, setPickedThreadKey] = useState<string>(() => {
    const saved = readSavedReplyThread(entry.groupKey);
    if (!saved) return "";
    const exists = companyThreads.some(
      (t) => t.environmentId === saved.environmentId && t.id === saved.threadId,
    );
    return exists ? JSON.stringify([saved.environmentId, saved.threadId]) : "";
  });
  const pickedThread = pickedThreadKey
    ? companyThreads.find((t) => JSON.stringify([t.environmentId, t.id]) === pickedThreadKey)
    : undefined;
  const targetThread = entry.thread ?? pickedThread;

  const canSend = useEnvironmentScope(
    targetThread?.environmentId ?? space.project.environmentId,
    AuthOrchestrationOperateScope,
  );
  const sendTurn = useOrchestrationCommand(threadEnvironment.startTurn);
  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "founder stop decision timer",
  });

  // Live timer status
  const taskEnvId = (decision.origin?.environmentId ??
    space.project.environmentId) as EnvironmentId;
  const envTasks = tasksByEnv[taskEnvId] ?? [];
  const linkedTask = decision.taskId ? envTasks.find((t) => t.id === decision.taskId) : undefined;
  const offlineHostLabel = offlineEnvs.get(taskEnvId) ?? null;
  const timer = evaluateLiveTimer(
    decision,
    entry.authority,
    linkedTask,
    offlineHostLabel ? { host: offlineHostLabel } : null,
    now,
  );

  // Copy section resolution & missing-copy guard
  const resolvedCopies = decision.copies.map((ref) => {
    const key = `${ref.path}#${ref.heading}`;
    const found = space.files?.copySections[key];
    return { ref, found };
  });
  const missingCopy = resolvedCopies.some((c) => !c.found || c.found.text === null);
  const commitBlocked = Boolean(
    decision.commit && (!commitState.ready || commitState.truncated || commitState.failed),
  );
  const canQuickPrefill =
    decision.quickReplyAllowed &&
    entry.conflict === null &&
    !decision.parseError &&
    !missingCopy &&
    !commitBlocked;

  // Deduplicated quick-prefill choices
  const namedChoices = [...new Set(decision.asks.flatMap((a) => a.replies))];
  const prefillChips = namedChoices.length > 0 ? namedChoices : [gt`OK`, gt`No`, gt`Revise`];
  const isRejection = /^(?:no|nej|reject|afvis|stop|drop|don't)/i.test(
    (selectedChoice || replyText).trim(),
  );

  const seenReceipts: SeenReceipt[] = [
    ...resolvedCopies.map(({ ref, found }) => ({
      label: `${ref.path}#${ref.heading}`,
      blob: found?.blob ?? null,
    })),
    ...decision.images.map((path) => ({
      label: path,
      blob: imageDigests[path] ?? null,
    })),
  ];

  const effectiveAnswer = replyText.trim() || selectedChoice.trim();
  const actorReady = boardMembers.length <= 1 || Boolean(actor);
  const sendDisabled =
    !targetThread ||
    !canSend ||
    !effectiveAnswer ||
    !actorReady ||
    sendStatus === "sending" ||
    Boolean(decision.parseError) ||
    entry.conflict !== null;

  async function submitReply() {
    if (sendDisabled || !targetThread) return;
    setSendStatus("sending");
    const message = formatDecisionReply({
      actor,
      company: entry.companyName,
      decision,
      answer: effectiveAnswer,
      reason: reasonText.trim() || undefined,
      suggestNonGoal: isRejection && suggestNonGoal,
      seen: seenReceipts,
    });
    const result = await sendTurn({
      environmentId: targetThread.environmentId,
      input: {
        threadId: targetThread.id,
        runtimeMode: targetThread.runtimeMode,
        interactionMode: targetThread.interactionMode,
        message: {
          role: "user",
          messageId: newMessageId(),
          text: message,
          attachments: [],
        },
        dispatchMode: targetThread.runtime?.activeRunId ? "steer" : "auto",
        createdAt: new Date().toISOString(),
      },
    });
    if (result._tag === "Success") {
      setSendStatus("sent");
      setReplyText("");
      setSelectedChoice("");
      setReasonText("");
      setSuggestNonGoal(false);
      onMarkSent();
    } else {
      setSendStatus("failed");
    }
  }

  async function handleStopTimer() {
    if (stopBusy) return;
    if (offlineHostLabel) {
      setStopStatus(gt`Not stopped: host is offline` + ` (${offlineHostLabel})`);
      return;
    }
    setStopBusy(true);
    setStopStatus(null);
    let taskDisabled = false;
    let disableAttempted = false;
    if (linkedTask && canDisableScheduledTask(decision, linkedTask)) {
      if (!readEnvironmentScope(taskEnvId, AuthOrchestrationOperateScope)) {
        setStopStatus(gt`Not stopped: read-only connection`);
        setStopBusy(false);
        return;
      }
      disableAttempted = true;
      const res = await setTaskEnabled({
        environmentId: taskEnvId,
        input: { id: linkedTask.id, enabled: false },
      });
      taskDisabled = res._tag === "Success";
    }
    let messageSent = false;
    if (targetThread && canSend) {
      const msgResult = await sendTurn({
        environmentId: targetThread.environmentId,
        input: {
          threadId: targetThread.id,
          runtimeMode: targetThread.runtimeMode,
          interactionMode: targetThread.interactionMode,
          message: {
            role: "user",
            messageId: newMessageId(),
            text: formatStopTimerMessage({
              actor,
              company: entry.companyName,
              decision,
            }),
            attachments: [],
          },
          dispatchMode: targetThread.runtime?.activeRunId ? "steer" : "auto",
          createdAt: new Date().toISOString(),
        },
      });
      messageSent = msgResult._tag === "Success";
    }
    setStopBusy(false);
    if (disableAttempted && !taskDisabled) {
      setStopStatus(
        messageSent
          ? gt`Could not pause timer, but stop message was sent to thread. Check immediately.`
          : gt`Not stopped: could not pause timer or notify thread.`,
      );
    } else if (taskDisabled && messageSent) {
      setStopStatus(gt`Timer paused and stop message sent to thread.`);
    } else if (taskDisabled) {
      setStopStatus(gt`Timer paused. Notify the owner thread manually.`);
    } else if (messageSent) {
      setStopStatus(gt`Stop message sent to thread. Check timer state.`);
    } else {
      setStopStatus(gt`Not stopped: no live timer or thread available.`);
    }
  }

  const showDepth1 = forceDepth === 1 || depth1Open;
  const showDepth2 = forceDepth === 2 || depth2Open;
  const age = formatRelativeAge(decision.readyAt, now);

  return (
    <article
      className={`${card} ${focused ? "ring-2 ring-ring" : ""}`}
      data-decision-id={decision.id}
    >
      {/* Layer 0 header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-foreground">{entry.companyName}</span>
          {age && <span className={muted}>· {age}</span>}
          {decision.urgent && (
            <Badge variant="destructive">
              <T>Urgent</T>
            </Badge>
          )}
          {decision.quick && (
            <Badge variant="secondary">
              <ZapIcon className="size-3" />
              <T>Quick</T>
            </Badge>
          )}
          {decision.kind === "errand" && (
            <Badge variant="warning">
              <T>Errand</T>
            </Badge>
          )}
          <TimerBadge timer={timer} />
          {sentAt !== undefined && (
            <Badge variant="success">
              <T>Sent · awaiting agent</T>
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          {entry.thread && <OpenThread thread={entry.thread} />}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setRawOpen(true)}
            aria-label={gt`Inspect raw source`}
          >
            <FileCodeIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Conflict or Parse Error hard stop */}
      {entry.conflict && (
        <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
          <p className="font-medium text-warning-foreground">
            <AlertTriangleIcon className="mr-1 inline size-3.5" />
            <T>Conflicting copies across checkouts. Quick reply disabled.</T>
          </p>
          <ul className="space-y-1 text-muted-foreground">
            {entry.conflict.map((c) => (
              <li key={c.env}>
                <strong>{c.env}</strong> · {c.decision.state} (v{c.decision.version}) ·{" "}
                {c.vcs ? (
                  <>
                    {c.vcs.refName ?? <T>detached</T>}
                    {c.vcs.dirty && (
                      <>
                        , <T>dirty</T>
                      </>
                    )}
                    {c.vcs.ahead > 0 ? `, +${c.vcs.ahead}` : ""}
                    {c.vcs.behind > 0 ? `, -${c.vcs.behind}` : ""}
                  </>
                ) : (
                  <T>VCS unknown</T>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {decision.parseError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive-foreground">
          <strong>
            <T>Unreadable decision file</T>:
          </strong>{" "}
          {decision.parseError}
        </div>
      )}

      {/* Layer 0 Title & Ask */}
      <div className="space-y-2">
        <h3 className="text-base font-semibold leading-snug">{decision.title}</h3>
        {decision.asks.map((ask) => (
          <div key={ask.key} className="space-y-1">
            {decision.asks.length > 1 && (
              <p className="text-xs font-medium text-muted-foreground">{ask.key}</p>
            )}
            <FounderMarkdown
              text={ask.text}
              cwd={space.project.workspaceRoot}
              environmentId={space.project.environmentId}
            />
          </div>
        ))}
      </div>

      {/* Visuals (fetched & SHA-1 blob-hashed internally; zero paths/hashes shown on screen) */}
      {decision.images.length > 0 && (
        <div className={`grid gap-3 ${decision.images.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {decision.images.map((path, idx) => (
            <Visual
              key={path}
              project={space.project}
              path={path}
              label={`${decision.title} ${idx + 1}`}
              onDigest={handleDigest}
            />
          ))}
        </div>
      )}

      {/* Exact Copy Blocks (clean formatted prose; blob hashes stay hidden in Seen receipts) */}
      {resolvedCopies.map(({ ref, found }, idx) => (
        <div
          key={`${ref.path}#${ref.heading}`}
          className="space-y-2 rounded-lg border border-border bg-muted/30 p-3.5"
        >
          {(resolvedCopies.length > 1 || !found?.text) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              {resolvedCopies.length > 1 && (
                <span className="font-medium">
                  <T>Draft</T> {idx + 1}
                </span>
              )}
              {!found?.text && (
                <Badge variant="error">
                  <T>Draft text unavailable</T>
                </Badge>
              )}
            </div>
          )}
          {found?.text ? (
            <div className="border-l-2 border-primary/40 pl-3">
              <FounderMarkdown
                text={found.text.trimEnd()}
                cwd={space.project.workspaceRoot}
                environmentId={space.project.environmentId}
              />
            </div>
          ) : (
            <p className="text-xs text-destructive-foreground">
              <T>Could not load the exact draft text. Inspect details before replying.</T>
            </p>
          )}
        </div>
      ))}

      {/* Pinned Commit Diff */}
      {decision.commit && (
        <CommitDiffPreview
          project={space.project}
          commitSha={decision.commit}
          onState={setCommitState}
        />
      )}

      {/* Preview URL */}
      {decision.preview && (
        <a
          href={decision.preview}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs underline"
        >
          <T>Open preview</T> ({decision.preview})
          <ExternalLinkIcon className="size-3" />
        </a>
      )}

      {/* Newer unsent replacement draft banner (never substituted for presented version!) */}
      {decision.draft && (
        <details className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
          <summary className="cursor-pointer font-medium text-warning-foreground">
            <T>Newer draft prepared (not sent yet)</T>
          </summary>
          {decision.draft.text ? (
            <div className="mt-2">
              <FounderMarkdown
                text={decision.draft.text}
                cwd={space.project.workspaceRoot}
                environmentId={space.project.environmentId}
              />
            </div>
          ) : (
            <p className="mt-2 text-muted-foreground">
              <T>Inspect details to view the prepared revision.</T>
            </p>
          )}
        </details>
      )}

      {/* Warnings / Doubt */}
      {(decision.doubt || decision.warnings.length > 0) && (
        <div className="rounded-lg border border-warning/30 bg-warning/5 p-2.5 text-xs text-warning-foreground">
          {decision.doubt && (
            <p>
              <T>Needs inspection</T>: {decision.doubt}
            </p>
          )}
          {decision.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}

      {/* Live Timer Stop Action (no Resume button!) */}
      {(timer.kind === "eligible_armed" ||
        timer.kind === "running_or_queued" ||
        timer.kind === "host_offline") && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/20 p-2.5">
          <Button
            size="sm"
            variant="destructive-outline"
            disabled={stopBusy}
            onClick={() => void handleStopTimer()}
          >
            <OctagonXIcon className="size-3.5" />
            <T>Stop timer</T>
          </Button>
          <span className={muted}>
            <T>Pauses the linked one-time schedule and notifies the thread.</T>
          </span>
          {stopStatus && (
            <p className="w-full text-xs font-medium" role="status">
              {stopStatus}
            </p>
          )}
        </div>
      )}

      {/* Action Row: Prefill -> Confirm (never 1-click blind dispatch) */}
      {!decision.parseError && entry.conflict === null && (
        <div className="space-y-2.5 border-t pt-3">
          {/* Unbound legacy thread picker */}
          {!entry.thread && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className={muted} htmlFor={`thread-${decision.id}`}>
                <T>Reply thread</T>
              </label>
              <select
                id={`thread-${decision.id}`}
                className="max-w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                value={pickedThreadKey}
                onChange={(e) => {
                  const val = e.target.value;
                  setPickedThreadKey(val);
                  const found = companyThreads.find(
                    (t) => JSON.stringify([t.environmentId, t.id]) === val,
                  );
                  saveReplyThread(
                    entry.groupKey,
                    found
                      ? {
                          environmentId: found.environmentId,
                          projectId: found.projectId,
                          threadId: found.id,
                        }
                      : null,
                  );
                }}
              >
                <option value="">{gt`Pick a live thread to reply to…`}</option>
                {companyThreads.map((t) => (
                  <option
                    key={JSON.stringify([t.environmentId, t.id])}
                    value={JSON.stringify([t.environmentId, t.id])}
                  >
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Prefill choice chips */}
          {canQuickPrefill ? (
            <div className="flex flex-wrap gap-1.5">
              {prefillChips.map((chip) => {
                const active = selectedChoice === chip && !replyText.trim();
                return (
                  <Button
                    key={chip}
                    size="sm-multiline"
                    variant={active ? "default" : "outline"}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedChoice(chip);
                      setReplyText(chip);
                      setSendStatus("idle");
                    }}
                  >
                    {chip}
                  </Button>
                );
              })}
            </div>
          ) : (
            <p className={muted}>
              <T>Quick-reply chips disabled for safety. Write an explicit reply below.</T>
            </p>
          )}

          {/* Multi-founder Acting As selector */}
          {boardMembers.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className={muted}>
                <T>Acting as</T>:
              </span>
              {boardMembers.map((member) => (
                <Button
                  key={member}
                  size="sm"
                  variant={actor === member ? "default" : "outline"}
                  aria-pressed={actor === member}
                  onClick={() => {
                    setActor(member);
                    saveActor(entry.groupKey, member);
                  }}
                >
                  {member}
                </Button>
              ))}
            </div>
          )}

          {/* Dictation-enabled Composer */}
          <SpeechTextarea
            environmentId={targetThread?.environmentId ?? space.project.environmentId}
            projectId={targetThread?.projectId ?? space.project.id}
            ownerKey={`decision-reply:${entry.groupKey}:${decision.id}`}
            label={gt`Reply to decision`}
            placeholder={gt`Write or dictate your reply…`}
            value={replyText}
            onChange={(next) => {
              setReplyText(next);
              setSendStatus("idle");
            }}
            disabled={sendStatus === "sending"}
          />

          {/* Optional 1-line reason + non-goal capture on No/rejection */}
          {isRejection && (
            <div className="space-y-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5 text-xs">
              <input
                type="text"
                className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
                placeholder={gt`Optional 1-line reason (captured in Hindsight memory)…`}
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={suggestNonGoal}
                  onChange={(e) => setSuggestNonGoal(e.target.checked)}
                />
                <span>
                  <T>Suggest adding this to Standing Non-Goals (lead/NON-GOALS.md)</T>
                </span>
              </label>
            </div>
          )}

          {/* Explicit Send + Overflow Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={sendDisabled} onClick={() => void submitReply()}>
                <SendIcon className="size-3.5" />
                {targetThread ? (
                  <>
                    <T>Send to</T> <span className="max-w-36 truncate">{targetThread.title}</span>
                  </>
                ) : (
                  <T>Send reply</T>
                )}
              </Button>
              <span className={muted} role="status">
                {!targetThread
                  ? gt`Pick a thread first`
                  : !actorReady
                    ? gt`Select who is answering`
                    : !canSend
                      ? gt`Read only`
                      : sendStatus === "sent"
                        ? gt`Sent to thread`
                        : sendStatus === "failed"
                          ? gt`Check the thread before retrying.`
                          : null}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Button size="sm" variant="ghost-muted" onClick={onSnooze}>
                <T>Snooze 24h</T>
              </Button>
              <Button
                size="sm"
                variant="ghost-muted"
                onClick={() => {
                  setSelectedChoice("Park / withdraw");
                  setReplyText(gt`Withdraw or park this request for now.`);
                  setSendStatus("idle");
                }}
              >
                <T>Park</T>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Depth 1: Why & tradeoffs */}
      <details
        open={showDepth1}
        onToggle={(e) => setDepth1Open(e.currentTarget.open)}
        className="border-t pt-2 text-xs"
      >
        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
          <T>Why & tradeoffs</T>
        </summary>
        <div className="mt-2 text-foreground">
          {decision.why ? (
            <FounderMarkdown
              text={decision.why}
              cwd={space.project.workspaceRoot}
              environmentId={space.project.environmentId}
            />
          ) : (
            <span className={muted}>
              <T>No additional rationale recorded.</T>
            </span>
          )}
        </div>
      </details>

      {/* Depth 2: Background & evidence */}
      <details
        open={showDepth2}
        onToggle={(e) => setDepth2Open(e.currentTarget.open)}
        className="border-t pt-2 text-xs"
      >
        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
          <T>Background & evidence</T>
        </summary>
        <div className="mt-2 space-y-2.5 leading-relaxed">
          {decision.evidence && (
            <FounderMarkdown
              text={decision.evidence}
              cwd={space.project.workspaceRoot}
              environmentId={space.project.environmentId}
            />
          )}
          {decision.legacy && decision.detail && (
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
              <FounderMarkdown
                text={decision.detail}
                cwd={space.project.workspaceRoot}
                environmentId={space.project.environmentId}
              />
            </div>
          )}
          <details className="pt-1 text-muted-foreground">
            <summary className="cursor-pointer">
              <T>Technical details</T>
            </summary>
            <div className="mt-1.5 space-y-1">
              <p>
                <code>{decision.path}</code>
                {decision.origin?.threadId && (
                  <>
                    {" "}
                    · <code>{decision.origin.threadId}</code>
                  </>
                )}
              </p>
              {(decision.lane ||
                decision.reversibility ||
                decision.publishAt ||
                decision.taskId) && (
                <p>
                  {[
                    decision.lane && `lane: ${decision.lane}`,
                    decision.reversibility && `reversibility: ${decision.reversibility}`,
                    decision.publishAt && `publishAt: ${decision.publishAt}`,
                    decision.taskId && `task: ${decision.taskId}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {seenReceipts.length > 0 && (
                <ul className="list-disc pl-4">
                  {seenReceipts.map((r) => (
                    <li key={r.label}>
                      <code>
                        {r.label}
                        {r.blob ? `@${r.blob.slice(0, 12)}` : " (unverified)"}
                      </code>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </div>
      </details>

      {/* Raw source inspection dialog */}
      <Dialog open={rawOpen} onOpenChange={setRawOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{decision.path}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <pre className="whitespace-pre-wrap text-xs leading-relaxed wrap-anywhere">
              {decision.raw}
            </pre>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </article>
  );
}
