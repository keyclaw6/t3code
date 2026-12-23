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
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  FileTextIcon,
  MoreHorizontalIcon,
  OctagonXIcon,
  SendIcon,
  TimerOffIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "~/components/ui/sheet";
import { newMessageId } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  choiceKind,
  errandSteps,
  choiceLabel,
  isRecommended,
  readAnswer,
  type AnswerDraft,
  type ChoiceKind,
} from "./board";
import type { Workspace } from "./Dashboard";
import { DecisionArtifactPreview, editableText, PLATFORM_NAME } from "./DecisionArtifact";
import {
  canDisableScheduledTask,
  detectLegacyArtifact,
  evaluateLiveTimer,
  formatDecisionReply,
  formatStopTimerMessage,
  plainDisplayText,
  type DecisionOrigin,
  type LiveTimerStatus,
  type SeenReceipt,
} from "./decisions";
import { ActingAs, Commentable, CommentButton, initialActor, QuoteNotes } from "./Feedback";
import { recordSaid, saveActor } from "./local";
import { ItemMark, useReasonLabel, waitingSince } from "./needs";
import { resolveReplyRoute, type AttentionItem, type MergedDecisionEntry } from "./scope";
import {
  CommitDiffPreview,
  FounderMarkdown,
  muted,
  SendState,
  SpeechTextarea,
  useDuration,
  useOpenThread,
  useOneAtATime,
  useSendToThread,
  type CommitDiffState,
  type Thread,
} from "./shared";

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

/** The full record behind a question: why, evidence, sources. One place, one click away. */
function BackgroundSheet({
  entry,
  receipts,
  onClose,
}: {
  entry: MergedDecisionEntry<Workspace>;
  receipts: readonly SeenReceipt[];
  onClose: () => void;
}) {
  const { decision, space } = entry;
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetPopup>
        <SheetHeader>
          <SheetTitle>
            <T>Background</T>
          </SheetTitle>
        </SheetHeader>
        {/* Focusable, so opening the sheet starts at the top and the arrow keys scroll it. */}
        <div
          tabIndex={0}
          className="space-y-6 overflow-y-auto p-5 text-sm outline-none wrap-anywhere"
        >
          {decision.why && (
            <FounderMarkdown
              text={decision.why}
              project={space.project}
              documentPath={decision.path}
            />
          )}
          {decision.evidence && (
            <FounderMarkdown
              text={decision.evidence}
              project={space.project}
              documentPath={decision.path}
            />
          )}
          <details open={!decision.why && !decision.evidence}>
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
              <T>The agents' full record</T>
            </summary>
            <div className="mt-3 text-xs">
              <FounderMarkdown
                text={decision.raw.replace(/```json decision[\s\S]*?```/, "")}
                project={space.project}
                documentPath={decision.path}
              />
              <p className={`${muted} mt-3`}>
                <code>{decision.path}</code>
              </p>
              {receipts.map((receipt) => (
                <p key={receipt.label} className={muted}>
                  <code>
                    {receipt.label}
                    {receipt.blob ? `@${receipt.blob.slice(0, 12)}` : ""}
                  </code>
                </p>
              ))}
            </div>
          </details>
        </div>
      </SheetPopup>
    </Sheet>
  );
}

export function DecisionCard({
  entry,
  item,
  recordedLead,
  tasksByEnv,
  offlineEnvs,
  boardMembers,
  now,
  draft,
  onDraft,
  position,
  backgroundOpen,
  onBackground,
  onSnooze,
  onAnswered,
}: {
  entry: MergedDecisionEntry<Workspace>;
  /** Absent for a draft the agents are still holding back: it can be read, not answered. */
  item?: Extract<AttentionItem<Workspace>, { kind: "decision" }> | undefined;
  recordedLead: DecisionOrigin | null;
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  offlineEnvs: ReadonlyMap<string, string>;
  boardMembers: readonly string[];
  now: number;
  draft: AnswerDraft;
  onDraft: (change: Partial<AnswerDraft>) => void;
  position?:
    | {
        readonly index: number;
        readonly total: number;
        readonly onMove: (step: 1 | -1) => void;
      }
    | undefined;
  backgroundOpen: boolean;
  onBackground: (open: boolean) => void;
  onSnooze?: (() => void) | undefined;
  onAnswered?: (() => void) | undefined;
}) {
  const gt = useGT();
  const openThread = useOpenThread();
  const duration = useDuration();
  const reasonLabel = useReasonLabel();
  const send = useSendToThread();
  const once = useOneAtATime();
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const { decision, space, members } = entry;
  const answerable = item !== undefined;

  const [generalOpen, setGeneralOpen] = useState(false);
  const [actor, setActor] = useState(() => initialActor(entry.groupKey, boardMembers));
  const [stopStatus, setStopStatus] = useState<string | null>(null);
  const [stopBusy, setStopBusy] = useState(false);
  const [imageDigests, setImageDigests] = useState<Record<string, string | null>>({});
  const [commitState, setCommitState] = useState<CommitDiffState>({
    ready: !decision.commit,
    truncated: false,
    failed: false,
  });
  const handleDigest = (path: string, blob: string | null) => {
    setImageDigests((prev) => (prev[path] === blob ? prev : { ...prev, [path]: blob }));
  };

  const route = resolveReplyRoute<Thread>({
    origin: decision.origin,
    members,
    recordedLead,
    held: draft.thread,
  });
  const targetThread = route?.thread;
  const canSend = useEnvironmentScope(
    targetThread?.environmentId ?? space.project.environmentId,
    AuthOrchestrationOperateScope,
  );
  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "founder stop decision timer",
  });

  const taskEnvId = (decision.origin?.environmentId ??
    space.project.environmentId) as EnvironmentId;
  const linkedTask = decision.taskId
    ? (tasksByEnv[taskEnvId] ?? []).find((t) => t.id === decision.taskId)
    : undefined;
  const offlineHostLabel = offlineEnvs.get(taskEnvId) ?? null;
  const timer = evaluateLiveTimer(
    decision,
    entry.authority,
    linkedTask,
    offlineHostLabel ? { host: offlineHostLabel } : null,
    now,
  );

  const copies = decision.copies.map((ref) => ({
    ref,
    found: space.files?.copySections[`${ref.path}#${ref.heading}`],
  }));
  const missingCopy = copies.some((c) => !c.found || c.found.text === null);
  const commitBlocked = Boolean(
    decision.commit && (!commitState.ready || commitState.truncated || commitState.failed),
  );
  const receipts: SeenReceipt[] = [
    ...copies.map(({ ref, found }) => ({
      label: `${ref.path}#${ref.heading}`,
      blob: found?.blob ?? null,
    })),
    ...decision.images.map((path) => ({ label: path, blob: imageDigests[path] ?? null })),
  ];
  const artifact = detectLegacyArtifact(
    decision,
    entry.companyName,
    copies.flatMap((c) => (c.found?.text ? [c.found.text] : [])),
  );
  const perAsk =
    decision.asks.length > 1 &&
    decision.asks.some((ask) => ask.artifact || ask.copy || (ask.images?.length ?? 0) > 0);
  const hasMaterial =
    perAsk ||
    artifact !== null ||
    copies.length > 0 ||
    decision.images.length > 0 ||
    decision.preview !== null ||
    decision.commit !== null;
  // One text shown once is the only case where "my version" is unambiguous.
  const editable =
    !perAsk && copies.length === 1 && copies[0]!.found?.text && artifact?.type !== "web"
      ? editableText(artifact, copies[0]!.found.text)
      : "";
  const summary =
    decision.intro ||
    decision.asks
      .map((ask) => ask.text.trim())
      .filter((text) => text && text !== decision.title.trim())
      .join("\n\n");
  const errand = decision.kind === "errand" ? errandSteps(summary) : null;

  // A newer unsent version, missing text or an unreadable commit all mean: do not say yes blindly.
  const yesBlocked = decision.draft !== null || missingCopy || commitBlocked;
  const original = editable && !yesBlocked ? editable : null;
  const named = [...new Set(decision.asks.flatMap((ask) => ask.replies))];
  const outdated = decision.draft !== null;
  const choices = outdated
    ? [gt`Show me the newest version`]
    : named.length
      ? named
      : decision.kind === "errand"
        ? [gt`Done`]
        : [gt`Approve`, gt`Change`, gt`No`];
  const kindOf = (option: string): ChoiceKind => {
    if (outdated) return "other";
    if (named.length) return choiceKind(option);
    if (decision.kind === "errand") return "other";
    return (["yes", "edit", "no"] as const)[choices.indexOf(option)] ?? "other";
  };
  // Without the text in front of him, only a no, a change or his own words make sense.
  const blocked = (option: string) =>
    yesBlocked &&
    !outdated &&
    (kindOf(option) === "yes" || (kindOf(option) === "other" && missingCopy));
  // The question may have changed under a choice he already made. Then it is no longer his answer.
  const choice = choices.includes(draft.choice) && !blocked(draft.choice) ? draft.choice : "";
  const chosen = choice ? kindOf(choice) : null;
  const answer = readAnswer(
    { ...draft, choice, editedText: original === null ? null : draft.editedText },
    chosen,
    original,
  );
  const sending = draft.status === "sending";
  const actorReady = boardMembers.length <= 1 || Boolean(actor);
  const sendDisabled =
    !targetThread || !canSend || !answer.text || answer.needsWords || !actorReady || sending;

  function write(change: Partial<AnswerDraft>) {
    onDraft({
      ...change,
      ...(targetThread && !draft.thread
        ? {
            thread: {
              environmentId: targetThread.environmentId,
              threadId: targetThread.id,
              guessed: route?.guessed ?? false,
            },
          }
        : {}),
    });
  }

  function choose(option: string) {
    const next = choice === option ? "" : option;
    const kind = next ? kindOf(next) : null;
    if (kind === "edit" && original !== null) {
      write({ choice: next, editedText: draft.editedText ?? original });
      return;
    }
    // An untouched copy of the text is not a rewrite worth keeping.
    write({
      choice: next,
      ...(draft.editedText?.trim() === original?.trim() ? { editedText: null } : {}),
    });
    if (kind === "edit" || kind === "no") composerRef.current?.focus();
  }

  async function submit() {
    if (sendDisabled || !route) return;
    onDraft({ status: "sending" });
    const ok = await send(
      route.thread,
      formatDecisionReply({
        actor,
        company: entry.companyName,
        decision,
        answer: answer.text,
        outcome: answer.outcome,
        suggestNonGoal: chosen === "no" && draft.never,
        seen: receipts,
        fallbackNote: route.guessed ? "If this isn't yours, pass it to the lead." : undefined,
      }),
      { queue: route.guessed },
    );
    if (!ok) {
      onDraft({ status: "failed" });
      return;
    }
    recordSaid({
      groupKey: entry.groupKey,
      about: plainDisplayText(decision.title),
      text: answer.text,
      environmentId: route.thread.environmentId,
      threadId: route.thread.id,
      decisionId: decision.id,
    });
    onAnswered?.();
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
    if (route && canSend) {
      messageSent = await send(
        route.thread,
        formatStopTimerMessage({ actor, company: entry.companyName, decision }),
        { queue: route.guessed },
      );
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

  const since = item ? waitingSince(item) : null;
  const due = item ? reasonLabel(item.reason) : null;
  const edit =
    answer.rewriting && original !== null
      ? {
          value: draft.editedText ?? "",
          onChange: (editedText: string) => write({ editedText }),
          disabled: sending,
        }
      : undefined;

  const changed = edit !== undefined && edit.value.trim() !== original?.trim();

  return (
    <article
      className="@container min-w-0 rounded-xl border border-border bg-card wrap-anywhere"
      data-decision-id={decision.id}
    >
      <header className="flex items-start gap-3 px-5 pt-4 pb-4">
        {item && (
          <div className="pt-0.5">
            <ItemMark item={item} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-snug tracking-tight text-balance">
            {plainDisplayText(decision.title)}
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {due && <span className="font-medium text-warning">{due} ·</span>}
            <span>{entry.companyName}</span>
            {since !== null && <span>· {gt`waited ${{ time: duration(now - since) }}`}</span>}
            {!answerable && (
              <span>
                · <T>not asked yet</T>
              </span>
            )}
            {timer.kind !== "none" && timer.kind !== "requires_ok" && <TimerBadge timer={timer} />}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {!answerable && (
            <CommentButton
              about={plainDisplayText(decision.title)}
              groupKey={entry.groupKey}
              text={gt`Ask me about this one now.`}
            >
              <T>Ask me now</T>
            </CommentButton>
          )}
          {position && position.total > 1 && (
            <>
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Previous`}
                disabled={position.index === 0}
                onClick={() => position.onMove(-1)}
              >
                <ChevronLeftIcon />
              </Button>
              <span className="text-xs tabular-nums text-muted-foreground">
                {position.index + 1}/{position.total}
              </span>
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Next`}
                disabled={position.index === position.total - 1}
                onClick={() => position.onMove(1)}
              >
                <ChevronRightIcon />
              </Button>
            </>
          )}
          <Menu>
            <MenuTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={gt`More options`}
                  data-decision-overflow
                />
              }
            >
              <MoreHorizontalIcon className="size-4" />
            </MenuTrigger>
            <MenuPopup align="end">
              {onSnooze && (
                <MenuItem onClick={onSnooze}>
                  <ClockIcon className="size-3.5" />
                  <T>Hide until tomorrow</T>
                </MenuItem>
              )}
              {targetThread && (
                <MenuItem onClick={() => openThread(targetThread)}>
                  <ArrowUpRightIcon className="size-3.5" />
                  <T>Open the conversation</T>
                </MenuItem>
              )}
            </MenuPopup>
          </Menu>
        </div>
      </header>

      <Commentable
        className="grid gap-x-6 gap-y-5 px-5 pb-5 @2xl:grid-cols-[minmax(0,1fr)_17rem]"
        disabled={!answerable || sending}
        onQuote={({ quote }) => {
          write({
            notes: [
              ...draft.notes,
              { id: newMessageId(), groupKey: entry.groupKey, about: "", quote, text: "" },
            ],
          });
        }}
      >
        <div className={`min-w-0 space-y-5 ${answerable ? "" : "@2xl:col-span-2"}`}>
          {!hasMaterial && !errand && (
            <>
              {summary && (
                <div className="max-w-prose text-base leading-relaxed">
                  <FounderMarkdown
                    text={summary}
                    project={space.project}
                    documentPath={decision.path}
                    onDigest={handleDigest}
                  />
                </div>
              )}
              {answerable && !outdated && /godkend|approve/i.test(decision.title) && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-warning pl-3">
                  <p className="min-w-0 flex-1">
                    <T>What you are asked to approve is not attached here.</T>
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      write({
                        choice: "",
                        comment: gt`Show me the exact text here on the board before I answer.`,
                      });
                      composerRef.current?.focus();
                    }}
                  >
                    <T>Ask to see it</T>
                  </Button>
                </div>
              )}
            </>
          )}

          {errand && (
            <div className="max-w-prose space-y-4">
              {errand.before && <p>{plainDisplayText(errand.before)}</p>}
              <ol className="space-y-2.5">
                {errand.steps.map((step, index) => (
                  <li key={step} className="flex items-center gap-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-xs font-semibold tabular-nums">
                      {index + 1}
                    </span>
                    <span className="text-base">{step}</span>
                  </li>
                ))}
              </ol>
              {errand.after && <p>{plainDisplayText(errand.after)}</p>}
            </div>
          )}

          {outdated && answerable && (
            <p className="border-l-2 border-warning pl-3">
              <T>
                The agents have written a newer version than the one they asked you about. Ask to
                see it, and it comes back here ready to answer.
              </T>
            </p>
          )}

          {perAsk ? (
            decision.asks.map((ask) => {
              const found = ask.copy
                ? space.files?.copySections[`${ask.copy.path}#${ask.copy.heading}`]
                : undefined;
              return (
                <section key={ask.key} className="space-y-3">
                  <h3 className="font-semibold leading-snug">
                    {plainDisplayText(ask.text || ask.key)}
                  </h3>
                  <DecisionArtifactPreview
                    artifact={
                      ask.artifact ??
                      detectLegacyArtifact(
                        {
                          artifact: null,
                          title: `${decision.title} ${ask.key}`,
                          copies: ask.copy ? [ask.copy] : [],
                          images: ask.images ?? [],
                          raw: decision.raw,
                        },
                        entry.companyName,
                        found?.text ? [found.text] : [],
                      )
                    }
                    companyName={entry.companyName}
                    project={space.project}
                    copyText={found?.text ?? null}
                    copyUnavailable={Boolean(ask.copy) && !found?.text}
                    images={ask.images ?? []}
                    previewUrl={null}
                    onDigest={handleDigest}
                  />
                </section>
              );
            })
          ) : copies.length > 1 ? (
            copies.map(({ ref, found }, index) => (
              <DecisionArtifactPreview
                key={`${ref.path}#${ref.heading}`}
                artifact={artifact}
                companyName={entry.companyName}
                project={space.project}
                copyText={found?.text ?? null}
                copyUnavailable={!found?.text}
                images={index === 0 ? decision.images : []}
                previewUrl={index === 0 ? decision.preview : null}
                onDigest={handleDigest}
              />
            ))
          ) : hasMaterial &&
            (artifact || copies.length || decision.images.length || decision.preview) ? (
            <DecisionArtifactPreview
              artifact={artifact}
              companyName={entry.companyName}
              project={space.project}
              copyText={copies[0]?.found?.text ?? null}
              copyUnavailable={missingCopy}
              images={decision.images}
              previewUrl={decision.preview}
              edit={edit}
              onDigest={handleDigest}
            />
          ) : null}

          {decision.commit && (
            <CommitDiffPreview
              project={space.project}
              commitSha={decision.commit}
              onState={setCommitState}
            />
          )}

          {(timer.kind === "eligible_armed" ||
            timer.kind === "running_or_queued" ||
            timer.kind === "host_offline") && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                variant="destructive-outline"
                disabled={stopBusy}
                onClick={() => void handleStopTimer()}
              >
                <OctagonXIcon className="size-3.5" />
                <T>Stop the timer</T>
              </Button>
              <span className={muted} role="status">
                {stopStatus ?? <T>Goes out by itself unless you stop it.</T>}
              </span>
            </div>
          )}
        </div>

        {answerable && (
          <div className="contents @2xl:sticky @2xl:top-4 @2xl:block @2xl:space-y-6 @2xl:self-start">
            <form
              aria-label={gt`Your answer`}
              className="order-last -mx-5 -mb-5 border-t border-border bg-card px-5 py-4 @max-2xl:sticky @max-2xl:bottom-0 @2xl:m-0 @2xl:border-0 @2xl:p-0"
              onSubmit={(event) => {
                event.preventDefault();
                once(submit);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  once(submit);
                }
              }}
            >
              <fieldset disabled={sending} className="min-w-0 space-y-2.5">
                {artifact?.type === "post" && !outdated && (
                  <p>
                    <span className="text-muted-foreground">
                      <T>Your yes covers</T>
                    </span>{" "}
                    {artifact.platforms.map((p) => PLATFORM_NAME[p]).join(gt` and `)}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 @2xl:flex-col">
                  {choices.map((option) => {
                    const selected = choice === option;
                    return (
                      <Button
                        key={option}
                        size="multiline"
                        variant={selected ? "default" : "outline"}
                        aria-pressed={selected}
                        disabled={blocked(option)}
                        className="@2xl:w-full @2xl:justify-start"
                        onClick={() => choose(option)}
                      >
                        <span className="min-w-0 flex-1 text-left">
                          {choiceLabel(option)}
                          {isRecommended(option, summary) && (
                            <span className="block text-xs font-normal text-success">
                              <T>Recommended</T>
                            </span>
                          )}
                        </span>
                        {selected && <CheckIcon />}
                      </Button>
                    );
                  })}
                </div>

                {(answer.canAskAgain || changed) && (
                  <div className="space-y-1.5 text-xs">
                    {edit && (
                      <p className="text-muted-foreground">
                        <T>Rewrite the text in the preview, or write below what should change.</T>
                      </p>
                    )}
                    {answer.canAskAgain && (
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={draft.showAgain}
                          onChange={(event) => write({ showAgain: event.target.checked })}
                        />
                        <T>Show me again before it goes out</T>
                      </label>
                    )}
                    {changed && (
                      <button
                        type="button"
                        className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                        onClick={() => write({ editedText: original })}
                      >
                        <T>Undo my changes to the text</T>
                      </button>
                    )}
                  </div>
                )}

                <QuoteNotes
                  notes={draft.notes}
                  space={space}
                  onChange={(id, text) =>
                    write({
                      notes: draft.notes.map((note) => (note.id === id ? { ...note, text } : note)),
                    })
                  }
                  onRemove={(id) => write({ notes: draft.notes.filter((note) => note.id !== id) })}
                />

                {draft.notes.length > 0 && !draft.comment && !generalOpen ? (
                  <Button size="xs" variant="ghost-muted" onClick={() => setGeneralOpen(true)}>
                    <T>Add a general comment</T>
                  </Button>
                ) : (
                  <SpeechTextarea
                    textareaRef={composerRef}
                    environmentId={targetThread?.environmentId ?? space.project.environmentId}
                    projectId={targetThread?.projectId ?? space.project.id}
                    ownerKey={`decision-reply:${entry.groupKey}:${decision.id}`}
                    label={gt`Your answer in your own words`}
                    placeholder={
                      chosen === "no"
                        ? gt`Why not? It teaches the agents.`
                        : chosen === "edit"
                          ? gt`What should change?`
                          : choice
                            ? gt`Add a comment (optional)`
                            : gt`Or answer in your own words`
                    }
                    rows={1}
                    value={draft.comment}
                    onChange={(comment) => write({ comment })}
                    disabled={sending}
                  />
                )}

                {chosen === "no" && (
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={draft.never}
                      onChange={(event) => write({ never: event.target.checked })}
                    />
                    <T>Don't suggest this kind of thing again</T>
                  </label>
                )}

                <ActingAs
                  members={boardMembers}
                  value={actor}
                  onChange={(member) => {
                    setActor(member);
                    saveActor(entry.groupKey, member);
                  }}
                />

                <Button
                  type="submit"
                  className="w-full"
                  variant={sendDisabled ? "outline" : "default"}
                  disabled={sendDisabled}
                >
                  <SendIcon />
                  <span className="truncate">
                    {answer.again && !answer.needsWords
                      ? gt`Send changes, then show me again`
                      : answer.hasRewrite
                        ? gt`Send my version`
                        : answer.onlyRemarks
                          ? gt`Send comments, no yes yet`
                          : choice && !answer.needsWords
                            ? gt`Send “${{ choice: choiceLabel(choice) }}”`
                            : gt`Send`}
                  </span>
                </Button>
                {!targetThread ? (
                  <p className={muted}>
                    <T>This company has no conversation to send it to yet.</T>
                  </p>
                ) : (
                  <SendState status={canSend ? draft.status : "readonly"} />
                )}
              </fieldset>
            </form>

            <div className="space-y-3">
              {item.holdsBack > 0 && (
                <p>
                  {item.holdsBack === 1
                    ? gt`1 finished piece of the same kind waits behind this one.`
                    : gt`${{ n: item.holdsBack }} finished pieces of the same kind wait behind this one.`}
                </p>
              )}
              {hasMaterial && summary && !errand && (
                <FounderMarkdown
                  text={summary}
                  project={space.project}
                  documentPath={decision.path}
                  className="text-xs text-muted-foreground"
                />
              )}
              {decision.blocks && (
                <p>
                  <span className="text-muted-foreground">
                    <T>Unlocks:</T>
                  </span>{" "}
                  {plainDisplayText(decision.blocks)}
                </p>
              )}
              {decision.ifNoAnswer && (
                <p>
                  <span className="text-muted-foreground">
                    <T>If you wait:</T>
                  </span>{" "}
                  {plainDisplayText(decision.ifNoAnswer)}
                </p>
              )}
              {decision.doubt && (
                <p>
                  <span className="font-medium text-warning">
                    <T>The agent is unsure:</T>
                  </span>{" "}
                  {decision.doubt}
                </p>
              )}
              <Button size="xs" variant="ghost-muted" onClick={() => onBackground(true)}>
                <FileTextIcon />
                <T>Background</T>
              </Button>
            </div>
          </div>
        )}
      </Commentable>

      {backgroundOpen && (
        <BackgroundSheet entry={entry} receipts={receipts} onClose={() => onBackground(false)} />
      )}
    </article>
  );
}
