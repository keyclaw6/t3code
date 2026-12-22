import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowUpRightIcon,
  CheckIcon,
  ClockIcon,
  FileCodeIcon,
  MoreHorizontalIcon,
  OctagonXIcon,
  SendIcon,
  TimerOffIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { newMessageId } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import type { Workspace } from "./Dashboard";
import { DecisionArtifactPreview } from "./DecisionArtifact";
import {
  canDisableScheduledTask,
  detectLegacyArtifact,
  evaluateLiveTimer,
  formatDecisionReply,
  formatStopTimerMessage,
  parseStrictInstant,
  plainDisplayText,
  type DecisionOrigin,
  type LiveTimerStatus,
  type ReviewOutcome,
  type SeenReceipt,
} from "./decisions";
import { readSavedActor, readSavedReplyThread, saveActor, saveReplyThread } from "./local";
import {
  isEligibleReplyThread,
  resolveDecisionRoute,
  type AttentionReason,
  type MergedDecisionEntry,
} from "./scope";
import {
  CommitDiffPreview,
  FounderMarkdown,
  muted,
  OpenThread,
  SpeechTextarea,
  useOpenThread,
  type CommitDiffState,
  type Thread,
} from "./shared";

export function formatRelativeAge(
  isoOrText: string | null,
  now: number,
): { readonly text: string; readonly stale: boolean } | null {
  if (!isoOrText) return null;
  const ts = parseStrictInstant(isoOrText);
  const parsed = Number.isFinite(ts) ? ts : Date.parse(isoOrText);
  if (!Number.isFinite(parsed)) return { text: isoOrText, stale: false };
  const diffMin = Math.max(0, Math.round((now - parsed) / 60_000));
  if (diffMin < 60) return { text: `${diffMin}m`, stale: false };
  const hours = Math.round(diffMin / 60);
  if (hours < 48) return { text: `${hours}h`, stale: false };
  const days = Math.round(hours / 24);
  return { text: `${days}d`, stale: days > 7 };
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
          <T>Auto-sends after</T> {formatShortTime(timer.publishAt)}
        </Badge>
      );
    case "requires_ok":
      return null;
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
          <T>Host offline</T> ({timer.host})
        </Badge>
      );
    case "missing_task":
      return (
        <Badge variant="warning">
          {timer.elapsed ? <T>Timer passed</T> : <T>No live timer</T>}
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

export function formatAttentionReason(
  reason: AttentionReason | null | undefined,
  gt: ReturnType<typeof useGT>,
): string | null {
  if (!reason) return null;
  switch (reason.kind) {
    case "conflict":
      return gt`Version conflict`;
    case "repair":
      return gt`Needs repair`;
    case "overdue":
      return gt`Overdue`;
    case "due_today":
      return gt`Due today`;
    case "due_tomorrow":
      return gt`Due tomorrow`;
    case "due_date":
      return gt`Due ${{ date: reason.date }}`;
    case "blocks":
      return gt`Blocks: ${{ target: reason.target }}`;
    case "deadline":
      return reason.text;
    case "waiting_on_you":
      return gt`Waiting on you`;
    case "agent_stopped":
      return gt`Agent stopped`;
  }
}

export function DecisionCard({
  entry,
  recordedLead,
  reason,
  tasksByEnv,
  offlineEnvs,
  boardMembers,
  now,
  forceDepth,
  sentAt,
  isPreparedOnly = false,
  onSnooze,
  onMarkSent,
}: {
  entry: MergedDecisionEntry<Workspace>;
  recordedLead: DecisionOrigin | null;
  reason?: AttentionReason | null | undefined;
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  offlineEnvs: ReadonlyMap<string, string>;
  boardMembers: readonly string[];
  now: number;
  forceDepth?: 0 | 1 | 2 | undefined;
  sentAt?: number | undefined;
  isPreparedOnly?: boolean | undefined;
  onSnooze: () => void;
  onMarkSent: () => void;
}) {
  const gt = useGT();
  const openThread = useOpenThread();
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const { decision, space, members } = entry;

  const [rawOpen, setRawOpen] = useState(false);
  const [depth1Open, setDepth1Open] = useState(false);
  const [depth2Open, setDepth2Open] = useState(false);

  // Explicit reply composer state (prefill -> explicit Send; NEVER send when textarea is empty!)
  const [replyText, setReplyText] = useState("");
  const [prefillAnchor, setPrefillAnchor] = useState<{
    readonly text: string;
    readonly mode: "approve" | "edit" | "reject";
  } | null>(null);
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
  const [lastSentThread, setLastSentThread] = useState<Thread | null>(null);
  const [stopStatus, setStopStatus] = useState<string | null>(null);
  const [stopBusy, setStopBusy] = useState(false);

  // Per-card one-off thread override + composing pin (prevents live-list shifts from redirecting a typed reply)
  const [oneOffOverride, setOneOffOverride] = useState<{
    readonly environmentId: string;
    readonly threadId: string;
  } | null>(null);
  const [pinnedThreadRef, setPinnedThreadRef] = useState<{
    readonly environmentId: string;
    readonly threadId: string;
  } | null>(null);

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

  // Resolve silent reply destination via 5-step priority order
  const eligibleThreads: Thread[] = members
    .flatMap((m) => m.threads)
    .filter(isEligibleReplyThread)
    .toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));

  const [savedCompanyOverride, setSavedCompanyOverride] = useState(() =>
    readSavedReplyThread(entry.groupKey),
  );
  const route = resolveDecisionRoute({
    origin: decision.origin,
    members,
    recordedLead,
    oneOffOverride: oneOffOverride ?? pinnedThreadRef,
    savedOverride: savedCompanyOverride,
  });
  const targetThread = route.thread;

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

  // Resolve exact copy sections & detect artifact truthfully
  const resolvedCopies = decision.copies.map((ref) => {
    const key = `${ref.path}#${ref.heading}`;
    const found = space.files?.copySections[key];
    return { ref, found };
  });
  const missingCopy = resolvedCopies.some((c) => !c.found || c.found.text === null);
  const commitBlocked = Boolean(
    decision.commit && (!commitState.ready || commitState.truncated || commitState.failed),
  );
  const hasSupersededDraft = decision.draft !== null;
  const canQuickPrefill =
    decision.quickReplyAllowed &&
    entry.conflict === null &&
    !decision.parseError &&
    !missingCopy &&
    !commitBlocked;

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

  // Visible composer text is the ONLY sendable answer (fixes v2.1 empty-composer fallback bug)
  const effectiveAnswer = replyText.trim();
  const isRejection = /^(?:no|nej|reject|afvis|stop|drop|don't|withdraw|park)/i.test(
    effectiveAnswer,
  );

  let derivedOutcome: ReviewOutcome | undefined;
  if (effectiveAnswer) {
    if (isRejection || prefillAnchor?.mode === "reject") {
      derivedOutcome = "rejected";
    } else if (prefillAnchor?.mode === "edit") {
      derivedOutcome = "edited";
    } else if (prefillAnchor?.mode === "approve") {
      derivedOutcome = effectiveAnswer === prefillAnchor.text ? "unchanged" : "edited";
    }
  }

  const actorReady = boardMembers.length <= 1 || Boolean(actor);
  const sendDisabled =
    !targetThread ||
    !canSend ||
    !effectiveAnswer ||
    !actorReady ||
    sendStatus === "sending" ||
    Boolean(decision.parseError) ||
    entry.conflict !== null;

  function applyPrefill(text: string, mode: "approve" | "edit" | "reject", focusEnd = false) {
    if (targetThread && !oneOffOverride && !pinnedThreadRef) {
      setPinnedThreadRef({ environmentId: targetThread.environmentId, threadId: targetThread.id });
    }
    setReplyText(text);
    setPrefillAnchor({ text: text.trim(), mode });
    setSendStatus("idle");
    if (focusEnd) {
      requestAnimationFrame(() => {
        const el = composerRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    }
  }

  function handleComposerChange(next: string) {
    if (next.trim() && targetThread && !oneOffOverride && !pinnedThreadRef) {
      setPinnedThreadRef({ environmentId: targetThread.environmentId, threadId: targetThread.id });
    }
    if (!next.trim()) {
      setPrefillAnchor(null);
      setPinnedThreadRef(null);
    }
    setReplyText(next);
    setSendStatus("idle");
  }

  async function submitReply() {
    if (sendDisabled || !targetThread) return;
    setSendStatus("sending");
    const destination = targetThread;
    const isFallbackQueue = route.source === "fallback";
    const message = formatDecisionReply({
      actor,
      company: entry.companyName,
      decision,
      answer: effectiveAnswer,
      outcome: derivedOutcome,
      reason: reasonText.trim() || undefined,
      suggestNonGoal: isRejection && suggestNonGoal,
      seen: seenReceipts,
      fallbackNote: isFallbackQueue ? "If this isn't yours, pass it to the lead." : undefined,
    });
    const result = await sendTurn({
      environmentId: destination.environmentId,
      input: {
        threadId: destination.id,
        runtimeMode: destination.runtimeMode,
        interactionMode: destination.interactionMode,
        message: {
          role: "user",
          messageId: newMessageId(),
          text: message,
          attachments: [],
        },
        dispatchMode: isFallbackQueue
          ? "queue"
          : destination.runtime?.activeRunId
            ? "steer"
            : "auto",
        createdAt: new Date().toISOString(),
      },
    });
    if (result._tag === "Success") {
      setSendStatus("sent");
      setLastSentThread(destination);
      setReplyText("");
      setPrefillAnchor(null);
      setPinnedThreadRef(null);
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
          dispatchMode:
            route.source === "fallback"
              ? "queue"
              : targetThread.runtime?.activeRunId
                ? "steer"
                : "auto",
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

  // Determine artifact preview(s): support per-ask items cleanly as well as single-item decisions.
  const hasPerAskArtifacts =
    decision.asks.length > 1 &&
    decision.asks.some(
      (a) => a.artifact !== undefined || a.copy !== undefined || (a.images?.length ?? 0) > 0,
    );
  const allCopyTexts = resolvedCopies
    .map((c) => c.found?.text)
    .filter((t): t is string => Boolean(t));
  const topArtifact = detectLegacyArtifact(decision, entry.companyName, allCopyTexts);
  const reasonLabel = formatAttentionReason(reason, gt);
  const reasonUrgent =
    reason?.kind === "conflict" ||
    reason?.kind === "repair" ||
    reason?.kind === "overdue" ||
    reason?.kind === "due_today";

  // Deduplicated named reply choices (if explicit in decision)
  const namedChoices = [...new Set(decision.asks.flatMap((a) => a.replies))];

  return (
    <article
      className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-5 sm:p-6 wrap-anywhere"
      data-decision-id={decision.id}
    >
      {/* Quiet meta header + overflow menu */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-foreground">{entry.companyName}</span>
          {age && (
            <span className={age.stale ? "font-medium text-warning" : "text-muted-foreground"}>
              · {age.text}
            </span>
          )}
          {isPreparedOnly && (
            <Badge variant="outline">
              <T>Prepared · not sent yet</T>
            </Badge>
          )}
          {!isPreparedOnly && timer.kind !== "none" && timer.kind !== "requires_ok" ? (
            <TimerBadge timer={timer} />
          ) : reasonLabel && reason?.kind !== "blocks" ? (
            <Badge
              variant={
                entry.conflict || decision.parseError || reasonUrgent
                  ? "destructive"
                  : decision.kind === "errand"
                    ? "warning"
                    : "secondary"
              }
            >
              {reasonLabel}
            </Badge>
          ) : null}
          {sentAt !== undefined && (
            <Badge variant="success">
              <T>Sent · awaiting agent</T>
            </Badge>
          )}
        </div>

        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`More options`}
                data-decision-overflow
              />
            }
          >
            <MoreHorizontalIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup align="end">
            {eligibleThreads.length > 0 && (
              <MenuSub>
                <MenuSubTrigger>
                  <T>Reply to a different thread…</T>
                </MenuSubTrigger>
                <MenuSubPopup>
                  {(oneOffOverride || savedCompanyOverride) && (
                    <>
                      <MenuItem
                        onClick={() => {
                          setOneOffOverride(null);
                          setPinnedThreadRef(null);
                          if (savedCompanyOverride) {
                            saveReplyThread(entry.groupKey, null);
                            setSavedCompanyOverride(null);
                          }
                        }}
                      >
                        <T>Use default destination</T>
                      </MenuItem>
                      {oneOffOverride && targetThread && (
                        <MenuItem
                          onClick={() => {
                            const next = {
                              environmentId: targetThread.environmentId,
                              projectId: targetThread.projectId,
                              threadId: targetThread.id,
                            };
                            saveReplyThread(entry.groupKey, next);
                            setSavedCompanyOverride(next);
                            setOneOffOverride(null);
                            setPinnedThreadRef(null);
                          }}
                        >
                          <T>Set as company default</T>
                        </MenuItem>
                      )}
                      <MenuSeparator />
                    </>
                  )}
                  {eligibleThreads.slice(0, 15).map((t) => {
                    const selected =
                      targetThread?.environmentId === t.environmentId && targetThread?.id === t.id;
                    return (
                      <MenuItem
                        key={JSON.stringify([t.environmentId, t.id])}
                        onClick={() => {
                          setOneOffOverride({ environmentId: t.environmentId, threadId: t.id });
                          setPinnedThreadRef(null);
                        }}
                      >
                        {selected ? (
                          <CheckIcon className="size-3.5 text-primary" />
                        ) : (
                          <span className="size-3.5 shrink-0" />
                        )}
                        <span className="max-w-56 truncate">{t.title}</span>
                      </MenuItem>
                    );
                  })}
                </MenuSubPopup>
              </MenuSub>
            )}
            {targetThread && (
              <MenuItem onClick={() => openThread(targetThread)}>
                <ArrowUpRightIcon className="size-3.5" />
                <T>Open conversation</T>
              </MenuItem>
            )}
            {!isPreparedOnly && (
              <MenuItem onClick={onSnooze}>
                <ClockIcon className="size-3.5" />
                <T>Snooze 24h</T>
              </MenuItem>
            )}
            {!isPreparedOnly && (
              <MenuItem
                onClick={() =>
                  applyPrefill(gt`Withdraw or park this request for now.`, "reject", true)
                }
              >
                <OctagonXIcon className="size-3.5" />
                <T>Withdraw / park</T>
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem onClick={() => setRawOpen(true)}>
              <FileCodeIcon className="size-3.5" />
              <T>Inspect raw source</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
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

      {/* Question Headline & concise context */}
      <div className="space-y-2">
        <h3 className="text-lg font-semibold leading-snug tracking-tight text-foreground">
          {plainDisplayText(decision.title)}
        </h3>
        {!hasPerAskArtifacts &&
          decision.asks.map((ask) => {
            if (ask.text.trim() === decision.title.trim()) return null;
            return (
              <div key={ask.key} className="space-y-1 text-muted-foreground">
                {decision.asks.length > 1 && (
                  <p className="text-xs font-medium text-foreground/80">{ask.key}</p>
                )}
                <FounderMarkdown
                  text={ask.text}
                  project={space.project}
                  documentPath={decision.path}
                  onDigest={handleDigest}
                />
              </div>
            );
          })}
        {decision.blocks && (
          <p className={muted}>
            <span className="font-medium text-foreground/75">
              <T>Unblocks</T>:
            </span>{" "}
            {plainDisplayText(decision.blocks)}
          </p>
        )}
        {decision.ifNoAnswer && (
          <p className={muted}>
            <span className="font-medium text-foreground/75">
              <T>If unanswered</T>:
            </span>{" "}
            {plainDisplayText(decision.ifNoAnswer)}
          </p>
        )}
      </div>

      {/* ARTIFACT PREVIEW FIRST — platform-authentic post/page/email/web or honest neutral */}
      {hasPerAskArtifacts ? (
        <div className="space-y-5">
          {decision.asks.map((ask) => {
            const askCopyRefs = ask.copy ? [ask.copy] : [];
            const askImages = ask.images ?? [];
            const askCopies = askCopyRefs.map((ref) => ({
              ref,
              found: space.files?.copySections[`${ref.path}#${ref.heading}`],
            }));
            const askCopyTexts = askCopies
              .map((c) => c.found?.text)
              .filter((t): t is string => Boolean(t));
            const askArtifact =
              ask.artifact ??
              detectLegacyArtifact(
                {
                  artifact: null,
                  title: `${decision.title} ${ask.key}`,
                  copies: askCopyRefs,
                  images: askImages,
                  raw: decision.raw,
                },
                entry.companyName,
                askCopyTexts,
              );
            const askMissing = askCopies.some((c) => !c.found || c.found.text === null);
            return (
              <div
                key={ask.key}
                className="space-y-3 border-t border-border/70 pt-5 first:border-t-0 first:pt-0"
              >
                {ask.text ? (
                  <h4 className="text-sm font-semibold leading-snug text-foreground">
                    {plainDisplayText(ask.text)}
                  </h4>
                ) : (
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {ask.key}
                  </p>
                )}
                {(askArtifact || askCopies.length > 0 || askImages.length > 0) && (
                  <DecisionArtifactPreview
                    artifact={askArtifact}
                    companyName={entry.companyName}
                    project={space.project}
                    copyText={askCopies[0]?.found?.text ?? null}
                    copyUnavailable={askMissing}
                    images={askImages}
                    previewUrl={decision.preview}
                    onDigest={handleDigest}
                  />
                )}
              </div>
            );
          })}
          {(() => {
            const shownCopyKeys = new Set(
              decision.asks
                .map((ask) => (ask.copy ? `${ask.copy.path}#${ask.copy.heading}` : null))
                .filter((k): k is string => Boolean(k)),
            );
            const shownImages = new Set(decision.asks.flatMap((ask) => ask.images ?? []));
            const extraCopies = resolvedCopies.filter(
              ({ ref }) => !shownCopyKeys.has(`${ref.path}#${ref.heading}`),
            );
            const extraImages = decision.images.filter((p) => !shownImages.has(p));
            if (extraCopies.length === 0 && extraImages.length === 0) return null;
            return (
              <div className="space-y-3 rounded-lg border border-border/70 bg-muted/15 p-3.5">
                {extraCopies.length > 0 ? (
                  extraCopies.map(({ ref, found }, idx) => (
                    <DecisionArtifactPreview
                      key={`${ref.path}#${ref.heading}`}
                      artifact={topArtifact}
                      companyName={entry.companyName}
                      project={space.project}
                      copyText={found?.text ?? null}
                      copyUnavailable={!found || found.text === null}
                      images={idx === 0 ? extraImages : []}
                      previewUrl={null}
                      onDigest={handleDigest}
                    />
                  ))
                ) : (
                  <DecisionArtifactPreview
                    artifact={topArtifact}
                    companyName={entry.companyName}
                    project={space.project}
                    copyText={null}
                    images={extraImages}
                    previewUrl={null}
                    onDigest={handleDigest}
                  />
                )}
              </div>
            );
          })()}
        </div>
      ) : resolvedCopies.length > 1 ? (
        <div className="space-y-4">
          {resolvedCopies.map(({ ref, found }, idx) => (
            <DecisionArtifactPreview
              key={`${ref.path}#${ref.heading}`}
              artifact={topArtifact}
              companyName={entry.companyName}
              project={space.project}
              copyText={found?.text ?? null}
              copyUnavailable={!found || found.text === null}
              images={idx === 0 ? decision.images : []}
              previewUrl={idx === 0 ? decision.preview : null}
              draftLabel={`${gt`Draft`} ${idx + 1}`}
              onDigest={handleDigest}
            />
          ))}
        </div>
      ) : topArtifact ||
        resolvedCopies.length > 0 ||
        decision.images.length > 0 ||
        decision.preview ? (
        <DecisionArtifactPreview
          artifact={topArtifact}
          companyName={entry.companyName}
          project={space.project}
          copyText={resolvedCopies[0]?.found?.text ?? null}
          copyUnavailable={missingCopy}
          images={decision.images}
          previewUrl={decision.preview}
          onDigest={handleDigest}
        />
      ) : null}

      {/* Pinned Commit Diff */}
      {decision.commit && (
        <CommitDiffPreview
          project={space.project}
          commitSha={decision.commit}
          onState={setCommitState}
        />
      )}

      {/* Honest newer unsent draft banner — NEVER replaces the presented version */}
      {decision.draft && (
        <div
          className={`space-y-2.5 rounded-lg border p-3.5 text-xs ${
            isPreparedOnly ? "border-border bg-muted/25" : "border-warning/40 bg-warning-surface"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={`font-medium ${
                isPreparedOnly ? "text-foreground/85" : "text-warning-foreground"
              }`}
            >
              {!isPreparedOnly && (
                <AlertTriangleIcon className="mr-1.5 inline size-3.5 text-warning" />
              )}
              {isPreparedOnly ? (
                <T>Staged in Prepared</T>
              ) : (
                <T>Newer draft prepared (not sent yet)</T>
              )}
              {decision.draft.version ? ` · v${decision.draft.version}` : ""}
            </p>
            {!isPreparedOnly && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  applyPrefill(
                    gt`Send me the newer prepared version for review before I decide.`,
                    "edit",
                    true,
                  )
                }
              >
                <T>Send me the new version</T>
              </Button>
            )}
          </div>
          <p className="text-muted-foreground">
            {isPreparedOnly ? (
              <T>
                Held back until the lead presents it for review. Approval controls activate once it
                moves to Now.
              </T>
            ) : (
              <T>
                You are looking at the sent version above. Approve is disabled while a newer
                prepared version exists so you do not approve outdated work by accident.
              </T>
            )}
          </p>
          {decision.draft.text && (
            <details className="pt-1">
              <summary className="cursor-pointer font-medium text-foreground/85">
                <T>Preview prepared draft (not sent yet)</T>
              </summary>
              <div className="mt-2 rounded-md border border-border/60 bg-background/70 p-3">
                <FounderMarkdown
                  text={decision.draft.text}
                  project={space.project}
                  documentPath={decision.path}
                />
              </div>
            </details>
          )}
        </div>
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
            <T>Pauses the one-time schedule and notifies the owning thread.</T>
          </span>
          {stopStatus && (
            <p className="w-full text-xs font-medium" role="status">
              {stopStatus}
            </p>
          )}
        </div>
      )}

      {/* Depth 1: Why & tradeoffs */}
      {(decision.why || forceDepth === 1) && (
        <details
          open={showDepth1}
          onToggle={(e) => setDepth1Open(e.currentTarget.open)}
          className="border-t border-border/70 pt-3 text-xs"
        >
          <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
            <T>Why & tradeoffs</T>
          </summary>
          <div className="mt-2.5 text-foreground">
            {decision.why ? (
              <FounderMarkdown
                text={decision.why}
                project={space.project}
                documentPath={decision.path}
              />
            ) : (
              <span className={muted}>
                <T>No additional rationale recorded.</T>
              </span>
            )}
          </div>
        </details>
      )}

      {/* Depth 2: Background & evidence */}
      <details
        open={showDepth2}
        onToggle={(e) => setDepth2Open(e.currentTarget.open)}
        className="border-t border-border/70 pt-3 text-xs"
      >
        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
          <T>Background & evidence</T>
        </summary>
        <div className="mt-2.5 space-y-2.5 leading-relaxed">
          {decision.evidence && (
            <FounderMarkdown
              text={decision.evidence}
              project={space.project}
              documentPath={decision.path}
            />
          )}
          {decision.legacy && decision.detail && (
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
              <FounderMarkdown
                text={decision.detail}
                project={space.project}
                documentPath={decision.path}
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

      {/* Sticky Clean Reply Bar (Prefill -> explicit Send; NEVER blind 1-click dispatch) */}
      {!decision.parseError && entry.conflict === null && !isPreparedOnly && (
        <div className="sticky bottom-0 z-10 -mx-5 -mb-5 space-y-3 rounded-b-xl border-t border-foreground/20 bg-card/95 px-5 py-4 backdrop-blur-sm sm:-mx-6 sm:-mb-6 sm:px-6">
          {canQuickPrefill ? (
            <div className="flex flex-wrap gap-1.5">
              {decision.kind === "errand" ? (
                <>
                  <Button
                    size="sm"
                    variant={
                      prefillAnchor?.mode === "approve" && effectiveAnswer === prefillAnchor.text
                        ? "default"
                        : "outline"
                    }
                    disabled={hasSupersededDraft}
                    onClick={() => applyPrefill(gt`Done`, "approve")}
                  >
                    <T>Done</T>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => applyPrefill(gt`Note: `, "edit", true)}
                  >
                    <T>Add note…</T>
                  </Button>
                </>
              ) : namedChoices.length > 0 ? (
                <>
                  {namedChoices.map((choice) => {
                    const isNeg = /^(?:no|nej|reject|afvis|stop|drop)\b/i.test(choice);
                    const isEdit = /^(?:ret|ændr|edit|change|revise|juster)\b/i.test(choice);
                    const active =
                      effectiveAnswer === choice ||
                      (isEdit &&
                        prefillAnchor?.mode === "edit" &&
                        prefillAnchor.text.startsWith(choice));
                    return (
                      <Button
                        key={choice}
                        size="sm-multiline"
                        variant={active ? "default" : "outline"}
                        aria-pressed={active}
                        disabled={!isNeg && !isEdit && hasSupersededDraft}
                        onClick={() =>
                          isEdit
                            ? applyPrefill(`${choice}: `, "edit", true)
                            : applyPrefill(choice, isNeg ? "reject" : "approve")
                        }
                      >
                        {choice}
                      </Button>
                    );
                  })}
                  {!namedChoices.some((c) =>
                    /^(?:ret|ændr|edit|change|revise|juster)\b/i.test(c),
                  ) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => applyPrefill(gt`Change: `, "edit", true)}
                    >
                      <T>Change…</T>
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant={
                      prefillAnchor?.mode === "approve" && effectiveAnswer === prefillAnchor.text
                        ? "default"
                        : "outline"
                    }
                    disabled={hasSupersededDraft}
                    onClick={() => applyPrefill(gt`Approved`, "approve")}
                  >
                    <T>Approve</T>
                  </Button>
                  <Button
                    size="sm"
                    variant={prefillAnchor?.mode === "edit" ? "default" : "outline"}
                    onClick={() => applyPrefill(gt`Change: `, "edit", true)}
                  >
                    <T>Change…</T>
                  </Button>
                  <Button
                    size="sm"
                    variant={prefillAnchor?.mode === "reject" ? "default" : "outline"}
                    onClick={() => applyPrefill(gt`No`, "reject")}
                  >
                    <T>No</T>
                  </Button>
                </>
              )}
            </div>
          ) : (
            <p className={muted}>
              <T>Quick-reply chips disabled for safety. Write an explicit reply below.</T>
            </p>
          )}

          {/* Multi-founder Acting As selector (only shown when >1 board member) */}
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
            textareaRef={composerRef}
            environmentId={targetThread?.environmentId ?? space.project.environmentId}
            projectId={targetThread?.projectId ?? space.project.id}
            ownerKey={`decision-reply:${entry.groupKey}:${decision.id}`}
            label={gt`Reply to decision`}
            placeholder={gt`Write or dictate your reply…`}
            value={replyText}
            onChange={handleComposerChange}
            disabled={sendStatus === "sending"}
          />

          {/* Optional 1-line reason + non-goal capture on rejection */}
          {isRejection && (
            <div className="space-y-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5 text-xs">
              <input
                type="text"
                className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
                placeholder={gt`Optional 1-line reason (captured in memory)…`}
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
                  <T>Suggest adding this to Standing Non-Goals</T>
                </span>
              </label>
            </div>
          )}

          {/* Clean Send button + quiet status (no loud Reply thread picker, no thread title on button) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button size="sm" disabled={sendDisabled} onClick={() => void submitReply()}>
                <SendIcon className="size-3.5" />
                <T>Send</T>
              </Button>
              <span className={muted} role="status">
                {!targetThread ? (
                  <T>No active thread found for this company. Pick one from ⋯</T>
                ) : !actorReady ? (
                  <T>Select who is answering</T>
                ) : !canSend ? (
                  <T>Read only</T>
                ) : sendStatus === "sent" && lastSentThread ? (
                  <span className="inline-flex items-center gap-1">
                    <T>Sent to</T>{" "}
                    <OpenThread thread={lastSentThread} title={lastSentThread.title} inline />
                  </span>
                ) : sendStatus === "failed" ? (
                  <T>Check the thread before retrying.</T>
                ) : oneOffOverride && targetThread ? (
                  <span className="inline-flex items-center gap-1.5">
                    <T>Replying to</T>: <strong>{targetThread.title}</strong>
                    <button
                      type="button"
                      className="underline hover:text-foreground"
                      onClick={() => {
                        setOneOffOverride(null);
                        setPinnedThreadRef(null);
                      }}
                    >
                      <T>Reset</T>
                    </button>
                  </span>
                ) : route.source === "fallback" && targetThread ? (
                  <span>
                    <T>Queues note to</T> {targetThread.title}
                  </span>
                ) : null}
              </span>
            </div>
          </div>
        </div>
      )}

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
