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
import {
  AuthOrchestrationOperateScope,
  type ScheduledTask,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ArrowLeftIcon, CheckIcon, OctagonPauseIcon, StarIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ComponentProps } from "react";
import { ChildApproval } from "~/components/chat/ChildThreadApprovals";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { useThreadStatus } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { environmentThreadDetails, threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { questionCommand } from "./answers";
import { EMPTY_ANSWER, isStarted, type AnswerDraft } from "./board";
import type { Workspace } from "./Dashboard";
import { DecisionCard } from "./DecisionCard";
import { parseBoardMembers, plainDisplayText } from "./decisions";
import { useFeedback } from "./Feedback";
import { groupByNeed, ItemFacts, ItemMark, itemTitle, splitFirst, useNeedKinds } from "./needs";
import { asksElsewhere, ElsewhereLink } from "./Overview";
import { images, type Pending } from "./records";
import type { AttentionItem, CompanyPlanSummary, MergedDecisionEntry, Visit } from "./scope";
import {
  FounderMarkdown,
  muted,
  OpenThread,
  ThreadReply,
  ThreadReport,
  useDuration,
  useOneAtATime,
  Visual,
  type SendStatus,
  type Thread,
} from "./shared";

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
  const once = useOneAtATime();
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
  return (
    <section className="space-y-3">
      {request.questions.map((q) => {
        const draft = drafts[q.id];
        return (
          <div key={q.id} className="space-y-2">
            <h3 className="font-medium">{q.header}</h3>
            <FounderMarkdown text={q.question} cwd={cwd} environmentId={threadRef.environmentId} />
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
                        setStatus("idle");
                      }}
                    >
                      {option.label}
                    </Button>
                    {option.description !== option.label && (
                      <p className={muted}>{option.description}</p>
                    )}
                    {option.preview && (
                      <FounderMarkdown
                        text={option.preview}
                        cwd={cwd}
                        environmentId={threadRef.environmentId}
                      />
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
                onChange={(e) => {
                  setDrafts({
                    ...drafts,
                    [q.id]: setPendingUserInputCustomAnswer(q, draft, e.target.value),
                  });
                  setStatus("idle");
                }}
              />
            )}
          </div>
        );
      })}
      {request.responseCapability === "not_resumable" ? (
        <p className={muted}>
          <T>Open the conversation to answer this one.</T>
        </p>
      ) : (
        <Button
          size="sm"
          disabled={disabled || !questionCommand(threadRef, request, drafts)}
          onClick={() => once(() => submit(drafts))}
        >
          {status === "sent" ? gt`Sent` : gt`Send answer`}
        </Button>
      )}
      {status === "failed" && (
        <p role="alert" className="text-xs text-destructive-foreground">
          <T>Not confirmed. Check the conversation before you send again.</T>
        </p>
      )}
    </section>
  );
}

const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 wrap-anywhere";

type ReplyDraft = Pick<
  ComponentProps<typeof ThreadReply>,
  "draft" | "onDraft" | "status" | "onStatus"
>;

/** An agent that stopped mid-work and asks him something in its own conversation. */
function ThreadCard({
  thread,
  space,
  ...reply
}: {
  thread: Thread;
  space: Workspace;
} & ReplyDraft) {
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const live = useThreadStatus(ref) === "live";
  const inThread =
    thread.source.pendingRuntimeRequest?.userOnly ||
    (live && requests && !requests.approvals.length && !requests.userInputs.length);
  return (
    <article className={panel}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-snug tracking-tight">{thread.title}</h2>
          <p className={muted}>{space.groupName}</p>
        </div>
        <OpenThread thread={thread} />
      </header>
      {inThread ? (
        <p>
          <T>This one can only be finished in the conversation itself.</T>
        </p>
      ) : !live || !requests ? (
        <p className={muted}>
          <T>Loading the question…</T>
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
            requests.userInputs.some((request) =>
              request.questions.every((q) => q.allowCustomAnswer === false),
            )) && <ThreadReply thread={thread} {...reply} />}
        </>
      )}
    </article>
  );
}

/** A conversation whose agent has finished and waits for his reply: read it and answer here. */
function OpenTurnCard({
  thread,
  space,
  now,
  ...reply
}: {
  thread: Thread;
  space: Workspace;
  now: number;
} & ReplyDraft) {
  const gt = useGT();
  const duration = useDuration();
  const settle = useOrchestrationCommand(threadEnvironment.settle);
  const since = Date.parse(thread.latestRun?.completedAt ?? "");
  return (
    <article className={panel}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-snug tracking-tight">{thread.title}</h2>
          <p className={muted}>
            {space.groupName} · {gt`waited ${{ time: duration(now - since) }}`}
          </p>
        </div>
        <OpenThread thread={thread} title={gt`Open the conversation`} />
      </header>
      <div className="max-w-prose">
        <ThreadReport thread={thread} />
      </div>
      <div className="space-y-3 border-t border-border pt-4">
        <ThreadReply thread={thread} direct {...reply} />
        <button
          type="button"
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={() =>
            void settle({
              environmentId: thread.environmentId,
              input: { threadId: thread.id },
            })
          }
        >
          <T>Nothing more to say, close the conversation</T>
        </button>
      </div>
    </article>
  );
}

/** A request recorded in the older one-file-per-question format. */
function FileCard({
  item,
  space,
  thread,
  ...reply
}: {
  item: Pending;
  space: Workspace;
  thread: Thread | undefined;
} & ReplyDraft) {
  return (
    <article className={panel}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-snug tracking-tight">
            {item.question ?? item.title ?? item.material ?? item.work}
          </h2>
          <p className={muted}>{space.groupName}</p>
        </div>
        {thread && <OpenThread thread={thread} />}
      </header>
      {item.body && <FounderMarkdown text={item.body} project={space.project} />}
      {images(item).map((path) => (
        <Visual
          key={path}
          path={path}
          label={item.title ?? item.ref}
          project={space.project}
          natural
        />
      ))}
      {thread ? (
        <ThreadReply
          thread={thread}
          context={item.ref + (item.version ? " v" + item.version : "")}
          choices={item.choices}
          {...reply}
        />
      ) : (
        <p className={muted}>
          <T>The conversation that asked this is closed.</T>
        </p>
      )}
    </article>
  );
}

export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (/^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
  );
}

/** The list scrolls on its own, so the one he is at follows him down it. */
function keepInView(row: HTMLButtonElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

/** A decision's draft belongs to the version he was shown. */
export function answerKey(item: AttentionItem<Workspace>): string {
  if (item.kind === "decision") return `${item.key}:v${item.entry.decision.version}`;
  // The same conversation may ask something else next time. His words answer the turn he read.
  return item.kind === "thread"
    ? `${item.key}:${item.thread.latestRun?.completedAt ?? ""}`
    : item.key;
}

export interface NeedsQueue {
  readonly items: readonly AttentionItem<Workspace>[];
  readonly prepared: readonly MergedDecisionEntry<Workspace>[];
  readonly broken: readonly MergedDecisionEntry<Workspace>[];
  readonly parked: readonly {
    readonly entry: MergedDecisionEntry<Workspace>;
    readonly reason: "snoozed" | "sent";
    readonly timestamp: number;
  }[];
}

/** The desk: what waits for him on the left, one item with everything it takes on the right. */
export function NeedsYou({
  plans,
  queue,
  visit,
  selected,
  onSelect,
  onShown,
  showCompany,
  tasksByEnv,
  offlineEnvs,
  now,
  answers,
  onAnswer,
  onSnooze,
  onAnswered,
  onBringBack,
}: {
  plans: readonly CompanyPlanSummary<Workspace>[];
  queue: NeedsQueue;
  /** The list as he found it, to say how far he has come. */
  visit: Visit | undefined;
  selected: string | null;
  onSelect: (key: string | null) => void;
  onShown: () => void;
  showCompany: boolean;
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  offlineEnvs: ReadonlyMap<string, string>;
  now: number;
  answers: Readonly<Record<string, AnswerDraft>>;
  onAnswer: (key: string, change: Partial<AnswerDraft>) => void;
  onSnooze: (entry: MergedDecisionEntry<Workspace>) => void;
  /** `next` is where to go on, if he is still looking at the one he answered. */
  onAnswered: (entry: MergedDecisionEntry<Workspace>, from: string, next: string | null) => void;
  onBringBack: (entry: MergedDecisionEntry<Workspace>, reason: "snoozed" | "sent") => void;
}) {
  const gt = useGT();
  const kinds = useNeedKinds();
  const duration = useDuration();
  const { comment } = useFeedback();
  const [why, setWhy] = useState(false);
  const [reading, setReading] = useState<string | null>(null);

  const { items } = queue;
  const waiting = new Set(items.map((item) => item.key));
  const done = visit?.keys.filter((key) => !waiting.has(key)).length ?? 0;
  // Coming back without picking one, he goes on with an answer he began, else with the first.
  const at = items.findIndex((item) => item.key === selected);
  const index =
    at >= 0
      ? at
      : Math.max(
          0,
          items.findIndex((item) => isStarted(answers[answerKey(item)])),
        );
  const active = items[index];
  const held = queue.prepared.find((entry) => `${entry.groupKey}:${entry.decision.id}` === reading);
  const planOf = new Map(plans.map((plan) => [plan.groupKey, plan] as const));
  const elsewhere = asksElsewhere(plans);
  // A question he cannot see must never look like no question.
  const unreadable = plans.flatMap((plan) =>
    [
      ...new Set(
        plan.members.flatMap((member) =>
          (member.files?.errors ?? []).filter((path) =>
            /^(?:decisions|board\/pending)\b/.test(path),
          ),
        ),
      ),
    ].map((path) => ({ path, groupKey: plan.groupKey })),
  );

  function move(step: 1 | -1) {
    const next = items[index + step];
    if (!next) return;
    setWhy(false);
    setReading(null);
    onSelect(next.key);
  }

  // Every question opens at its beginning, or he could approve a text without seeing its top.
  const shown = held ? reading : (active?.key ?? null);
  const start = useEffectEvent(onShown);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scroll position is DOM state outside React
  useEffect(() => {
    if (shown) start();
  }, [shown]);

  // Moving and reading only: no key ever answers or sends for him.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
    const key = event.key.toLowerCase();
    if (key === "j" || key === "k") {
      event.preventDefault();
      move(key === "j" ? 1 : -1);
    } else if (key === "b" && active?.kind === "decision") {
      event.preventDefault();
      setWhy((open) => !open);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard navigation for the queue
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // Until he picks one, the page shows the first. Once he writes, a new arrival must not replace it.
  const stayHere = () => {
    if (active && selected !== active.key) onSelect(active.key);
  };
  const textDraft = (key: string) => ({
    draft: answers[key]?.comment ?? "",
    // Typing after a confirmed send starts afresh. A warning stays until the next send.
    onDraft: (comment: string) => {
      onAnswer(key, {
        comment,
        ...(comment && answers[key]?.status === "sent" ? { status: "idle" as const } : {}),
      });
      if (comment) stayHere();
    },
    status: answers[key]?.status ?? "idle",
    onStatus: (status: SendStatus) => onAnswer(key, { status }),
  });
  const shared = (entry: MergedDecisionEntry<Workspace>, key: string) => ({
    entry,
    recordedLead: planOf.get(entry.groupKey)?.recordedLead ?? null,
    tasksByEnv,
    offlineEnvs,
    boardMembers: parseBoardMembers(entry.authority),
    now,
    whyOpen: why,
    onWhy: setWhy,
    draft: answers[key] ?? EMPTY_ANSWER,
    onDraft: (change: Partial<AnswerDraft>) => {
      onAnswer(key, change);
      // A status arrives when a send ends, and he may be somewhere else by then.
      if (!change.status) stayHere();
    },
  });

  const open = selected !== null || held !== undefined;
  const { stopped, stoppedLeads, first, rest } = splitFirst(items);
  const row = (item: AttentionItem<Workspace>) => {
    const current = !held && active?.key === item.key;
    return (
      <button
        key={item.key}
        ref={current ? keepInView : undefined}
        type="button"
        aria-current={current ? "true" : undefined}
        onClick={() => {
          setWhy(false);
          setReading(null);
          onSelect(item.key);
        }}
        className={`flex w-full items-start gap-2.5 rounded-lg border-l-2 px-2.5 py-2 text-left ${
          current
            ? "@4xl:border-primary @4xl:bg-foreground/10"
            : "border-transparent hover:bg-foreground/5"
        }`}
      >
        <ItemMark item={item} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 leading-snug">{itemTitle(item)}</span>
          <ItemFacts item={item} showCompany={showCompany} now={now}>
            {isStarted(answers[answerKey(item)]) && (
              <span className="text-foreground">
                {" "}
                · <T>answer not sent</T>
              </span>
            )}
          </ItemFacts>
        </span>
      </button>
    );
  };
  const standstills = stopped.length > 0 && (
    <section aria-label={gt`You are the blocker`} className="space-y-1">
      <h2 className="flex items-center gap-2 pb-0.5 font-semibold">
        <OctagonPauseIcon className="size-4 text-warning" aria-hidden />
        <T>You are the blocker</T>
        <span className="font-normal tabular-nums text-muted-foreground">{stopped.length}</span>
      </h2>
      {stopped.map(row)}
    </section>
  );
  const startHere = first.length > 0 && (
    <section aria-label={gt`Start here`} className="space-y-1">
      <h2 className="flex items-center gap-2 pb-0.5 font-semibold">
        <StarIcon className="size-4 text-primary" aria-hidden />
        {stoppedLeads ? <T>Then these</T> : <T>Start here</T>}
      </h2>
      {first.map(row)}
    </section>
  );
  return (
    <div className="grid items-start gap-6 @4xl:grid-cols-[16.5rem_minmax(0,1fr)]">
      <nav
        aria-label={gt`Waiting for you`}
        className={`min-w-0 space-y-5 @4xl:sticky @4xl:top-0 @4xl:max-h-[calc(100dvh-5.5rem)] @4xl:overflow-y-auto @4xl:overscroll-contain ${open ? "@max-4xl:hidden" : ""}`}
      >
        {done > 0 && (
          <div className="space-y-1.5 pr-2">
            <p className="text-xs text-muted-foreground">
              {gt`${{ done }} of ${{ total: done + items.length }} done`}
            </p>
            <div className="h-1 overflow-hidden rounded-full bg-foreground/15">
              <div
                className="h-full rounded-full bg-success"
                style={{ width: `${(done / (done + items.length)) * 100}%` }}
              />
            </div>
          </div>
        )}
        {items.length === 0 && (
          <div className="space-y-1 py-2">
            <p className="text-lg font-semibold">
              {elsewhere.length > 0 ? <T>Nothing waits for you here</T> : <T>Nothing needs you</T>}
            </p>
          </div>
        )}
        {stoppedLeads && standstills}
        {startHere}
        {!stoppedLeads && standstills}
        {groupByNeed(rest).map((group) => {
          const { label, Icon, tint } = kinds[group.need];
          return (
            <section key={group.need} aria-label={label} className="space-y-1">
              <h2 className="flex items-center gap-2 pb-0.5 font-semibold">
                <Icon className={`size-4 ${tint}`} aria-hidden />
                {label}
                <span className="font-normal tabular-nums text-muted-foreground">
                  {group.items.length}
                </span>
              </h2>
              {group.items.map(row)}
            </section>
          );
        })}

        {queue.parked.length > 0 && (
          <section aria-label={gt`Answered and hidden`} className="space-y-1">
            <h2 className="flex items-center gap-2 pb-0.5 font-semibold text-muted-foreground">
              <CheckIcon className="size-4 text-success" aria-hidden />
              <T>Off your desk</T>
            </h2>
            {queue.parked.map(({ entry, reason, timestamp }) => (
              <div
                key={`${entry.groupKey}:${entry.decision.id}`}
                className="flex items-start justify-between gap-2 px-2.5 py-1.5"
              >
                <span className="min-w-0 text-muted-foreground">
                  <span className="line-clamp-2 leading-snug">
                    {plainDisplayText(entry.decision.title)}
                  </span>
                  <span className="text-xs">
                    {reason === "sent"
                      ? gt`Answered ${{ time: duration(now - timestamp) }} ago`
                      : gt`Back in ${{ time: duration(timestamp - now) }}`}
                  </span>
                </span>
                <Button size="xs" variant="ghost-muted" onClick={() => onBringBack(entry, reason)}>
                  <T>Bring back</T>
                </Button>
              </div>
            ))}
          </section>
        )}

        {(queue.prepared.length > 0 ||
          queue.broken.length > 0 ||
          unreadable.length > 0 ||
          elsewhere.length > 0) && (
          <div className="space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
            {queue.prepared.length > 0 && (
              <details>
                <summary className="cursor-pointer hover:text-foreground">
                  {queue.prepared.length === 1
                    ? gt`1 more is on its way`
                    : gt`${{ n: queue.prepared.length }} more are on their way`}
                </summary>
                <ul className="mt-1.5 space-y-0.5">
                  {queue.prepared.map((entry) => (
                    <li key={`${entry.groupKey}:${entry.decision.id}`}>
                      <button
                        type="button"
                        className="w-full py-1 text-left leading-snug hover:text-foreground"
                        onClick={() => setReading(`${entry.groupKey}:${entry.decision.id}`)}
                      >
                        {plainDisplayText(entry.decision.title)}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {[
              ...queue.broken.map(({ groupKey, decision, conflict }) => ({
                groupKey,
                path: decision.path,
                ask: conflict
                  ? gt`This question differs between two machines. Bring them back in line.`
                  : gt`The board cannot read this file. Repair it.`,
              })),
              ...unreadable.map((file) => ({
                ...file,
                ask: gt`The board cannot read this file. Repair it.`,
              })),
            ].map(({ groupKey, path, ask }) => (
              <p key={`${groupKey}:${path}`}>
                <T>One question could not be read:</T> {path.replace(/^.*\/|\.\w+$/g, "")}.{" "}
                <button
                  type="button"
                  className="underline underline-offset-2 hover:text-foreground"
                  onClick={() => comment({ about: path, groupKey, text: ask })}
                >
                  <T>Ask the agents to repair it</T>
                </button>
              </p>
            ))}
            {elsewhere.map((entry) => (
              <p key={entry.plan.groupKey}>
                <ElsewhereLink {...entry} />
              </p>
            ))}
          </div>
        )}
      </nav>

      <div className={`min-w-0 space-y-3 ${open ? "" : "@max-4xl:hidden"}`}>
        <Button
          size="sm"
          variant="ghost"
          className="@4xl:hidden"
          onClick={() => {
            setReading(null);
            onSelect(null);
          }}
        >
          <ArrowLeftIcon />
          <T>All requests</T>
        </Button>
        {held ? (
          <DecisionCard
            key={`held:${held.decision.id}`}
            {...shared(held, `held:${held.decision.id}`)}
          />
        ) : active?.kind === "decision" ? (
          <DecisionCard
            key={active.key}
            {...shared(active.entry, answerKey(active))}
            item={active}
            position={{ index, total: items.length, onMove: move }}
            onSnooze={() => onSnooze(active.entry)}
            onAnswered={() =>
              onAnswered(
                active.entry,
                active.key,
                // On down the list, then back to whatever he passed over.
                (items[index + 1] ?? items.find((item) => item.key !== active.key))?.key ?? null,
              )
            }
          />
        ) : active?.kind === "pending" ? (
          <FileCard
            key={active.key}
            item={active.item}
            space={active.space}
            thread={active.thread}
            {...textDraft(active.key)}
          />
        ) : active?.kind === "thread" && active.question !== null ? (
          <OpenTurnCard
            key={active.key}
            thread={active.thread}
            space={active.space}
            now={now}
            {...textDraft(active.key)}
          />
        ) : active?.kind === "thread" ? (
          <ThreadCard
            key={active.key}
            thread={active.thread}
            space={active.space}
            {...textDraft(active.key)}
          />
        ) : null}
      </div>
    </div>
  );
}
