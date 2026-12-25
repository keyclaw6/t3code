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
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  FileTextIcon,
  MoreHorizontalIcon,
  OctagonXIcon,
  PencilIcon,
  SendIcon,
  TimerOffIcon,
  Undo2Icon,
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
import { BatchPieces, BatchTiles, editorId, readPieces, startEditing } from "./Batch";
import { WhatCameBefore } from "./Before";
import {
  choiceKind,
  errandSteps,
  choiceLabel,
  isRecommended,
  MAIN_PIECE,
  readAnswer,
  readBatch,
  whole,
  type AnswerDraft,
  type ChoiceKind,
  type PieceDraft,
} from "./board";
import { Changes, SinceLast } from "./Changes";
import type { Workspace } from "./Dashboard";
import { DecisionArtifactPreview, originalText, PLATFORM_NAME } from "./DecisionArtifact";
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
import { readSeenTexts, recordSaid, recordSeenTexts, saveActor } from "./local";
import { ItemMark, StillDays, useReasonLabel, waitingSince } from "./needs";
import { expectedDay } from "./Past";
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

/** What the agents keep for themselves: sources, numbers and the whole record. Never the reason. */
function NotesSheet({
  entry,
  receipts,
  onClose,
}: {
  entry: MergedDecisionEntry<Workspace>;
  receipts: readonly SeenReceipt[];
  onClose: () => void;
}) {
  const { decision, space } = entry;
  const evidence = decision.legacy ? "" : decision.evidence.trim();
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetPopup>
        <SheetHeader>
          <SheetTitle>
            <T>The agents' notes</T>
          </SheetTitle>
        </SheetHeader>
        {/* Focusable, so opening the sheet starts at the top and the arrow keys scroll it. */}
        <div
          tabIndex={0}
          className="space-y-3 overflow-y-auto p-5 text-xs outline-none wrap-anywhere"
        >
          {evidence && (
            <FounderMarkdown text={evidence} project={space.project} documentPath={decision.path} />
          )}
          <details open={!evidence} className={evidence ? "border-t border-border pt-3" : ""}>
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
              <T>The whole file</T>
            </summary>
            <div className="mt-3 space-y-3">
              <FounderMarkdown
                text={decision.raw.replace(/```json decision[\s\S]*?```/, "")}
                project={space.project}
                documentPath={decision.path}
              />
              <p className={muted}>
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

/** The reason in one line. The rest of the reasoning opens under it, beside what it is about. */
function Why({
  text,
  open,
  onOpen,
  space,
  documentPath,
}: {
  text: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  space: Workspace;
  documentPath: string;
}) {
  const [first = "", ...rest] = text.trim().split(/\n\s*\n/);
  const more = rest.join("\n\n");
  return (
    <section
      data-why
      data-about="Why"
      className="max-w-prose rounded-lg bg-foreground/5 px-3.5 py-2.5"
    >
      {/* The line is plain text, so he can mark it and say what he thinks of it. */}
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 leading-relaxed">
          <span className="font-semibold">
            <T>Why:</T>
          </span>{" "}
          {plainDisplayText(first)}
        </p>
        {more && (
          <Button
            size="xs"
            variant="ghost-muted"
            aria-expanded={open}
            onClick={() => onOpen(!open)}
            className="shrink-0"
          >
            {open ? <T>Less</T> : <T>More</T>}
            <ChevronDownIcon className={open ? "rotate-180" : ""} />
          </Button>
        )}
      </div>
      {more && open && (
        <FounderMarkdown
          text={more}
          project={space.project}
          documentPath={documentPath}
          className="mt-2"
        />
      )}
    </section>
  );
}

/** His one yes or no to every piece of a campaign. */
const YES_TO_ALL = "Yes to all";
const NO_TO_ALL = "No to all";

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
  whyOpen,
  onWhy,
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
  whyOpen: boolean;
  onWhy: (open: boolean) => void;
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
  const [notesOpen, setNotesOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [seenTexts] = useState(() => readSeenTexts(entry.groupKey, decision.id));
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
  const batch =
    // Also when one piece is left: the others were answered, and it still has its own text and choices.
    decision.intro !== undefined
      ? readPieces(decision, entry.companyName, space.files?.copySections ?? {})
      : null;
  const hasMaterial =
    batch !== null ||
    artifact !== null ||
    copies.length > 0 ||
    decision.images.length > 0 ||
    decision.preview !== null ||
    decision.commit !== null;
  const summary =
    decision.intro ||
    decision.asks
      .map((ask) => ask.text.trim())
      .filter((text) => text && text !== decision.title.trim())
      .join("\n\n");
  const errand = decision.kind === "errand" ? errandSteps(summary) : null;

  // A newer unsent version, missing text or an unreadable commit all mean: do not say yes blindly.
  const outdated = decision.draft !== null;
  const unread = batch
    ? batch.some((piece) => piece.missing && !draft.pieces[piece.key]?.out)
    : missingCopy;
  const yesBlocked = outdated || unread || commitBlocked;
  // One text shown once is the only case where "my version" is unambiguous.
  const only = !batch && !yesBlocked && copies.length === 1 ? copies[0]!.found?.text : null;
  const original = only && artifact?.type !== "web" ? originalText(artifact, only) : null;
  const named = [...new Set(decision.asks.flatMap((ask) => ask.replies))];
  // Pieces that are only small choices are answered one by one. A yes to all would say nothing.
  const approvable = batch?.some((piece) => !piece.choices.length) ?? false;
  const choices = outdated
    ? [gt`Show me the newest version`]
    : batch
      ? approvable
        ? [YES_TO_ALL, NO_TO_ALL]
        : []
      : named.length
        ? // He changes a text where it stands, so a button for it would only be in the way.
          named.filter((option) => original === null || choiceKind(option) !== "edit")
        : decision.kind === "errand"
          ? [gt`Done`]
          : original === null
            ? [gt`Approve`, gt`Change`, gt`No`]
            : [gt`Approve`, gt`No`];
  const kindOf = (option: string): ChoiceKind => {
    if (outdated) return "other";
    if (batch) return option === YES_TO_ALL ? "yes" : "no";
    if (named.length) return choiceKind(option);
    if (decision.kind === "errand") return "other";
    return option === choices[0] ? "yes" : option === choices.at(-1) ? "no" : "edit";
  };
  // Without the text in front of him, only a no, a change or his own words make sense.
  const blocked = (option: string) =>
    yesBlocked &&
    !outdated &&
    (kindOf(option) === "yes" || (kindOf(option) === "other" && missingCopy));
  // The question may have changed under a choice he already made. Then it is no longer his answer.
  const choice = choices.includes(draft.choice) && !blocked(draft.choice) ? draft.choice : "";
  const chosen = choice ? kindOf(choice) : null;
  const answer = readAnswer({ ...draft, choice }, chosen, original);
  // What a yes or no to all is about: the finished pieces that have no answer of their own.
  const texts = batch?.filter((piece) => !piece.choices.length).length ?? 0;
  const rest = batch
    ? readBatch({ ...draft, choice: "" }, batch, null).states.filter(
        (state, index) => state === "open" && !batch[index]!.choices.length,
      ).length
    : 0;
  const all = (chosen === "yes" || chosen === "no") && (rest > 0 || texts === 1) ? chosen : null;
  /** A no to a campaign counts only while it still covers something. */
  const refusing = batch ? all === "no" : chosen === "no";
  const total = batch && !outdated ? readBatch({ ...draft, choice }, batch, all) : null;
  const reply = total ?? answer;
  const needsWords = total ? total.incomplete : answer.needsWords;
  // Changes he made that a no leaves behind.
  const kept =
    !batch && !answer.rewriting && readAnswer({ ...draft, choice: "" }, null, original).hasRewrite;
  const sending = draft.status === "sending";
  const actorReady = boardMembers.length <= 1 || Boolean(actor);
  const sendDisabled =
    !targetThread || !canSend || !reply.text || needsWords || !actorReady || sending;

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
    write({ choice: next });
    if (kind === "edit" || (kind === "no" && !batch)) composerRef.current?.focus();
  }

  const changePiece = (key: string, change: Partial<PieceDraft>) =>
    write({
      // Typing in the text says he is past a no. A no to a campaign is about the other pieces.
      ...(chosen === "no" && !batch ? { choice: "" } : {}),
      pieces: { ...draft.pieces, [key]: { ...draft.pieces[key], ...change } },
    });

  async function submit() {
    if (sendDisabled || !route) return;
    onDraft({ status: "sending" });
    const ok = await send(
      route.thread,
      formatDecisionReply({
        actor,
        company: entry.companyName,
        decision,
        answer: reply.text,
        outcome: reply.outcome,
        suggestNonGoal: refusing && draft.never,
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
      text: total?.summary ?? answer.text,
      environmentId: route.thread.environmentId,
      threadId: route.thread.id,
      decisionId: decision.id,
    });
    // As he left them, so the next version can say what is new in it.
    recordSeenTexts(
      entry.groupKey,
      decision.id,
      (batch ?? [{ key: MAIN_PIECE, original }]).flatMap((piece) => {
        const text = piece.original && whole(piece.original, draft.pieces[piece.key]);
        return text ? [[piece.key, text] as const] : [];
      }),
    );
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
  const stopped = item?.stopped ?? null;
  const due = item ? reasonLabel(item.reason) : null;
  const showPiece = (key: string) =>
    document
      .getElementById(`piece:${decision.id}:${key}`)
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  const mainEditor = editorId(decision.id, MAIN_PIECE);
  const edit =
    original !== null && answerable
      ? {
          id: mainEditor,
          piece: draft.pieces[MAIN_PIECE],
          onChange: (change: Partial<PieceDraft>) => changePiece(MAIN_PIECE, change),
          disabled: sending,
        }
      : undefined;
  const comments = draft.notes.filter((note) => note.text.trim()).length;
  const sendLabel = () => {
    if (total) {
      const { yes, noted, back, edited, no, picked, open } = total.counts;
      const one = texts === 1;
      const said = [
        yes > 0 && (one ? gt`yes` : gt`${{ n: yes }} yes`),
        noted > 0 && gt`${{ n: noted }} yes with a comment`,
        back > 0 && gt`${{ n: back }} to change`,
        edited > 0 && gt`${{ n: edited }} with my wording`,
        picked > 0 && gt`${{ n: picked }} answered`,
        no > 0 && (one ? gt`no` : no === texts ? gt`no to all` : gt`${{ n: no }} no`),
        draft.comment.trim() && !total.again && gt`your comment`,
      ].filter(Boolean);
      if (total.again) said.push(gt`then show me again`);
      if (said.length && open > 0) said.push(gt`${{ n: open }} left for later`);
      return said.length ? gt`Send: ${{ what: said.join(", ") }}` : gt`Send`;
    }
    if (chosen === "other" && answer.hasRewrite && !answer.needsWords) {
      return gt`Send “${{ choice: choiceLabel(choice) }}” with my changes`;
    }
    if (answer.again && !answer.needsWords) return gt`Send changes, then show me again`;
    if (answer.hasRewrite) return gt`Send with my wording`;
    if (answer.onlyRemarks) return gt`Send comments, no yes yet`;
    if (!choice || answer.needsWords) return gt`Send`;
    const label = choiceLabel(choice);
    return comments === 0
      ? gt`Send “${{ choice: label }}”`
      : comments === 1
        ? gt`Send “${{ choice: label }}” and 1 comment`
        : gt`Send “${{ choice: label }}” and ${{ n: comments }} comments`;
  };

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
            {since !== null && !stopped && (
              <span>· {gt`waited ${{ time: duration(now - since) }}`}</span>
            )}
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

      {stopped && (
        <div className="mx-5 mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-l-2 border-warning bg-warning/6 px-3 py-2">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">
              <T>You are the blocker:</T>
            </span>{" "}
            {stopped.title}
          </p>
          <span className="@max-2xl:hidden">
            <StillDays days={stopped.days} />
          </span>
          <span className="font-semibold tabular-nums">{gt`${{ n: stopped.days }} days`}</span>
        </div>
      )}

      <Commentable
        className="grid gap-x-6 gap-y-5 px-5 pb-5 @2xl:grid-cols-[minmax(0,1fr)_17rem]"
        disabled={!answerable || sending}
        onQuote={({ quote, about }) => {
          write({
            notes: [
              ...draft.notes,
              {
                id: newMessageId(),
                groupKey: entry.groupKey,
                about,
                piece: batch?.find((piece) => piece.title === about)?.key,
                quote,
                text: "",
              },
            ],
          });
        }}
      >
        <div className={`min-w-0 space-y-5 ${answerable ? "" : "@2xl:col-span-2"}`}>
          {!errand && summary && (
            <div className={`max-w-prose leading-relaxed ${hasMaterial ? "" : "text-base"}`}>
              <FounderMarkdown
                text={summary}
                project={space.project}
                documentPath={decision.path}
                onDigest={handleDigest}
              />
            </div>
          )}
          {decision.doubt && (
            <p className="max-w-prose">
              <span className="font-medium text-warning">
                <T>The agent is unsure:</T>
              </span>{" "}
              {decision.doubt}
            </p>
          )}
          {!decision.legacy && decision.why && (
            <Why
              text={decision.why}
              open={whyOpen}
              onOpen={onWhy}
              space={space}
              documentPath={decision.path}
            />
          )}
          {!batch && decision.before.main && (
            <WhatCameBefore
              before={decision.before.main}
              space={space}
              documentPath={decision.path}
              now={now}
            />
          )}
          {!hasMaterial &&
            decision.kind !== "errand" &&
            answerable &&
            !outdated &&
            /godkend|approve/i.test(decision.title) && (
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

          {batch ? (
            <>
              {texts > 2 && (
                <BatchTiles
                  pieces={batch}
                  states={total?.states ?? []}
                  space={space}
                  onOpen={showPiece}
                />
              )}
              <BatchPieces
                decisionId={decision.id}
                pieces={batch}
                states={total?.states ?? []}
                again={total?.returns ?? []}
                drafts={draft.pieces}
                before={decision.before}
                documentPath={decision.path}
                now={now}
                seen={seenTexts}
                companyName={entry.companyName}
                space={space}
                disabled={sending || !answerable || outdated}
                onPiece={changePiece}
                onDigest={handleDigest}
              />
            </>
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
            <div className="space-y-1.5">
              {edit && (
                <div className="flex min-h-7 items-center justify-between gap-2 text-xs text-muted-foreground">
                  {answer.hasRewrite || answer.emptied || kept ? (
                    <>
                      <span className="flex items-center gap-1.5 text-foreground">
                        <PencilIcon className="size-3.5 text-success" aria-hidden />
                        {answer.emptied ? (
                          <T>Something is empty that cannot be</T>
                        ) : (
                          <T>Changed by you</T>
                        )}
                      </span>
                      <span className="flex gap-1">
                        {!answer.emptied && (
                          <Button
                            size="xs"
                            variant="ghost-muted"
                            aria-expanded={changesOpen}
                            onClick={() => setChangesOpen(!changesOpen)}
                          >
                            {changesOpen ? <T>Hide what I changed</T> : <T>Show what I changed</T>}
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          disabled={sending}
                          onClick={() => write({ pieces: {} })}
                        >
                          <Undo2Icon />
                          <T>Undo my changes</T>
                        </Button>
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        <T>Click in the text to change it.</T>
                      </span>
                      <Button
                        size="xs"
                        variant="ghost-muted"
                        disabled={sending}
                        onClick={() =>
                          startEditing(mainEditor, original!.body, (body) =>
                            changePiece(MAIN_PIECE, { body }),
                          )
                        }
                      >
                        <PencilIcon />
                        <T>Edit</T>
                      </Button>
                    </>
                  )}
                </div>
              )}
              {original && !answer.hasRewrite && (
                <SinceLast before={seenTexts[MAIN_PIECE]} after={whole(original, undefined)} />
              )}
              {changesOpen && original && whole(original, draft.pieces[MAIN_PIECE]) && (
                <Changes
                  before={whole(original, undefined)!}
                  after={whole(original, draft.pieces[MAIN_PIECE])!}
                />
              )}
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
            </div>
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
              className="order-last -mx-5 -mb-5 border-t border-border bg-card px-5 py-4 @max-2xl:sticky @max-2xl:bottom-0 @2xl:mx-0 @2xl:mb-6 @2xl:border-0 @2xl:p-0"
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
                {choices.length > 0 && (
                  <div className="flex flex-wrap gap-2 @2xl:flex-col">
                    {choices.map((option) => {
                      // Every piece has its own answer, so there is nothing left to say yes or no to.
                      if (batch && rest === 0 && texts > 1) return null;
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
                            {batch && option === YES_TO_ALL
                              ? texts === 1
                                ? gt`Yes`
                                : rest === texts
                                  ? gt`Yes to all ${{ n: texts }}`
                                  : gt`Yes to the other ${{ n: rest }}`
                              : batch && option === NO_TO_ALL
                                ? texts === 1
                                  ? gt`No`
                                  : rest === texts
                                    ? gt`No to all`
                                    : gt`No to the other ${{ n: rest }}`
                                : choiceLabel(option)}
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
                )}

                {(total ?? answer).canAskAgain && (
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={draft.showAgain}
                      onChange={(event) => write({ showAgain: event.target.checked })}
                    />
                    <T>Show me again before it goes out</T>
                  </label>
                )}
                {kept && (
                  <p className="text-xs text-warning">
                    <T>Your changes to the text do not go with this answer.</T>
                  </p>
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

                {refusing && (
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
                  size="multiline"
                  className="w-full justify-center"
                  variant={sendDisabled ? "outline" : "default"}
                  disabled={sendDisabled}
                >
                  <SendIcon />
                  <span className="min-w-0 text-balance">{sendLabel()}</span>
                </Button>
                {!targetThread ? (
                  <p className={muted}>
                    <T>This company has no conversation to send it to yet.</T>
                  </p>
                ) : draft.status === "failed" &&
                  draft.thread &&
                  draft.thread.threadId !== targetThread.id ? (
                  <p className="text-xs leading-relaxed text-warning" role="status">
                    {gt`Not confirmed, and the conversation it went to is gone. Sending again goes to “${{ thread: targetThread.title }}”.`}
                  </p>
                ) : (
                  <SendState status={canSend ? draft.status : "readonly"} thread={targetThread} />
                )}
                {route?.guessed && targetThread && draft.status === "idle" && (
                  <p className={muted}>
                    {gt`Goes to “${{ thread: targetThread.title }}”, which passes it on.`}
                  </p>
                )}
                {answer.emptied && !total && (
                  <p className="text-xs text-warning">
                    <T>Write what should go out, or undo.</T>
                  </p>
                )}
                {total?.incomplete && (
                  <button
                    type="button"
                    className="text-left text-xs text-warning underline underline-offset-2"
                    onClick={() => showPiece(batch![total.states.indexOf("empty")]!.key)}
                  >
                    <T>One text is empty. Write what should go out, or undo.</T>
                  </button>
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
              {decision.expected && (
                <p>
                  <span className="text-muted-foreground">
                    <T>What we expect:</T>
                  </span>{" "}
                  {plainDisplayText(decision.expected.what)}
                  {decision.expected.by && (
                    <span className="text-muted-foreground">
                      {" "}
                      {gt`(by ${{ day: expectedDay(decision.expected.by) }})`}
                    </span>
                  )}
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
              <Button size="xs" variant="ghost-muted" onClick={() => setNotesOpen(true)}>
                <FileTextIcon />
                <T>The agents' notes</T>
              </Button>
            </div>
          </div>
        )}
      </Commentable>

      {notesOpen && (
        <NotesSheet entry={entry} receipts={receipts} onClose={() => setNotesOpen(false)} />
      )}
    </article>
  );
}
