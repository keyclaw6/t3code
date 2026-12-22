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
import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import { useEffect, useState } from "react";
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
import { DecisionCard, formatAttentionReason, formatRelativeAge } from "./DecisionCard";
import { parseBoardMembers, plainDisplayText } from "./decisions";
import { images, parseAuthority, type Pending } from "./records";
import type {
  AttentionItem,
  AttentionTier,
  CompanyPlanSummary,
  MergedDecisionEntry,
} from "./scope";
import {
  card,
  FounderMarkdown,
  muted,
  OpenThread,
  ThreadReply,
  Visual,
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
          <T>Open the thread to resume this request.</T>
        </p>
      ) : (
        <Button
          size="sm"
          disabled={disabled || !questionCommand(threadRef, request, drafts)}
          onClick={() => void submit(drafts)}
        >
          {status === "sent" ? gt`Sent to thread` : gt`Send reply`}
        </Button>
      )}
      {status === "failed" && (
        <p role="alert" className="text-xs text-destructive-foreground">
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
    <article className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium text-foreground">{space.groupName}</span>
            {linkedDecisionId && (
              <Badge variant="outline">
                <T>Linked</T> · {linkedDecisionId}
              </Badge>
            )}
          </div>
          <h3 className="text-lg font-semibold leading-snug">{thread.title}</h3>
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

function FileCard({
  item,
  space,
  thread,
}: {
  item: Pending;
  space: Workspace;
  thread: Thread | undefined;
}) {
  const gt = useGT();
  return (
    <article className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">{space.groupName}</span>
        {thread && <OpenThread thread={thread} />}
      </div>
      {(item.urgent || item.deadline) && (
        <Badge variant="destructive">{item.deadline ?? gt`Urgent`}</Badge>
      )}
      <h3 className="text-lg font-semibold leading-snug">
        {item.question ?? item.title ?? item.material ?? item.work}
      </h3>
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

function queueItemTitle(item: AttentionItem<Workspace>): string {
  if (item.kind === "decision") return item.entry.decision.title;
  if (item.kind === "pending") {
    return (
      item.item.question ?? item.item.title ?? item.item.material ?? item.item.work ?? item.item.ref
    );
  }
  return item.thread.title;
}

function queueItemReadyAt(item: AttentionItem<Workspace>): string | null {
  if (item.kind === "decision") return item.entry.decision.readyAt;
  if (item.kind === "thread") return item.thread.pendingUserInputAt ?? item.thread.updatedAt;
  return null;
}

export function Now({
  spaces,
  companyPlans,
  queue,
  singleCompany,
  tasksByEnv,
  offlineEnvs,
  now,
  onSnooze,
  onUnsnooze,
  onMarkSent,
  onClearSent,
  onRefresh,
}: {
  spaces: Workspace[];
  companyPlans: readonly CompanyPlanSummary<Workspace>[];
  queue: {
    readonly items: readonly AttentionItem<Workspace>[];
    readonly prepared: readonly MergedDecisionEntry<Workspace>[];
    readonly parked: readonly {
      readonly entry: MergedDecisionEntry<Workspace>;
      readonly reason: "snoozed" | "sent";
      readonly timestamp: number;
    }[];
  };
  singleCompany: boolean;
  tasksByEnv: Readonly<Record<string, readonly ScheduledTask[] | null>>;
  offlineEnvs: ReadonlyMap<string, string>;
  now: number;
  onSnooze: (groupKey: string, id: string, version: number) => void;
  onUnsnooze: (groupKey: string, id: string, version: number) => void;
  onMarkSent: (groupKey: string, id: string, version: number) => void;
  onClearSent: (groupKey: string, id: string, version: number) => void;
  onRefresh: () => void;
}) {
  const gt = useGT();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [forcedDepth, setForcedDepth] = useState<0 | 1 | 2>(0);

  const items = queue.items;
  const activeItem = items.find((item) => item.key === selectedKey) ?? items[0] ?? null;
  const activeIdx = activeItem ? items.findIndex((i) => i.key === activeItem.key) : -1;

  const recordedLeadByGroup = new Map(
    companyPlans.map((p) => [p.groupKey, p.recordedLead] as const),
  );

  // Detect ClickUp-backed companies (e.g. ZynexGroup) so we link truthfully and never claim "Nothing waiting" blindly.
  const externalTrackerCompanies = companyPlans
    .map((p) => ({
      companyName: p.companyName,
      planUrl: parseAuthority(p.authority ?? "").planUrl,
      hasGitDecisions: (p.primarySpace?.files?.decisionsTotal ?? 0) > 0,
    }))
    .filter((c) => Boolean(c.planUrl) && !c.hasGitDecisions);

  // Safe navigation-only keyboard shortcuts (J/K move, 1/2 toggle Depth 1/2, R refresh, Esc back).
  // ZERO approve/send shortcuts by design.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard navigation listener for master-detail queue selection
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "j" || e.key === "J") {
        if (!items.length) return;
        e.preventDefault();
        setForcedDepth(0);
        const nextIdx = Math.min(items.length - 1, activeIdx < 0 ? 0 : activeIdx + 1);
        const next = items[nextIdx];
        if (next) setSelectedKey(next.key);
      } else if (e.key === "k" || e.key === "K") {
        if (!items.length) return;
        e.preventDefault();
        setForcedDepth(0);
        const prevIdx = Math.max(0, activeIdx <= 0 ? 0 : activeIdx - 1);
        const prev = items[prevIdx];
        if (prev) setSelectedKey(prev.key);
      } else if (e.key === "1" && activeItem?.kind === "decision") {
        e.preventDefault();
        setForcedDepth((d) => (d === 1 ? 0 : 1));
      } else if (e.key === "2" && activeItem?.kind === "decision") {
        e.preventDefault();
        setForcedDepth((d) => (d === 2 ? 0 : 2));
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        onRefresh();
      } else if (e.key === "Escape") {
        setMobileOpen(false);
        setForcedDepth(0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [items, activeIdx, activeItem, onRefresh]);

  const tierDefinitions: readonly { readonly id: AttentionTier; readonly label: string }[] = [
    { id: "act_now", label: gt`Act now` },
    { id: "decide", label: gt`Decide` },
    { id: "review_drafts", label: gt`Review drafts` },
    { id: "only_you", label: gt`Only you can do` },
  ];

  const allLoaded = spaces.some((s) => s.files != null);

  return (
    <div className="space-y-6">
      {/* Main Attention Desk (Master-detail on desktop, drill-in on narrow) */}
      {items.length > 0 ? (
        <div className="grid items-start gap-5 @4xl:grid-cols-[320px_minmax(0,1fr)]">
          {/* Left Ranked Queue */}
          <aside
            className={`min-w-0 space-y-4 @4xl:sticky @4xl:top-4 @4xl:max-h-[calc(100dvh-9rem)] @4xl:overflow-y-auto @4xl:pr-1 ${
              mobileOpen ? "hidden @4xl:block" : "block"
            }`}
            aria-label={gt`Decision queue`}
          >
            {tierDefinitions.map(({ id, label }) => {
              const tierItems = items.filter((item) => item.tier === id);
              if (tierItems.length === 0) return null;
              return (
                <section key={id} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>{label}</span>
                    <span className="tabular-nums">{tierItems.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {tierItems.map((item) => {
                      const isSelected = activeItem?.key === item.key;
                      const age = formatRelativeAge(queueItemReadyAt(item), now);
                      const reasonLabel = !item.reason
                        ? null
                        : item.reason.kind === "blocks"
                          ? item.reason.target
                          : formatAttentionReason(item.reason, gt);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            setSelectedKey(item.key);
                            setMobileOpen(true);
                            setForcedDepth(0);
                          }}
                          aria-current={isSelected ? "true" : undefined}
                          className={`relative block w-full overflow-hidden rounded-xl border p-3 text-left transition-colors ${
                            isSelected
                              ? "border-border/70 bg-card/70 hover:border-border hover:bg-card @4xl:border-muted-foreground/65 @4xl:bg-accent/90"
                              : "border-border/70 bg-card/70 hover:border-border hover:bg-card"
                          }`}
                        >
                          {isSelected && (
                            <span
                              aria-hidden
                              className="hidden @4xl:block absolute inset-y-2 left-0 w-[3px] rounded-r bg-foreground"
                            />
                          )}
                          <div className="flex items-start justify-between gap-2">
                            <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
                              {plainDisplayText(queueItemTitle(item))}
                            </p>
                            {age && (
                              <span
                                className={`mt-0.5 shrink-0 text-2xs tabular-nums ${
                                  age.stale ? "font-medium text-warning" : "text-muted-foreground"
                                }`}
                              >
                                {age.text}
                              </span>
                            )}
                          </div>
                          {(!singleCompany || reasonLabel) && (
                            <p className="mt-1.5 line-clamp-2 text-2xs leading-relaxed text-muted-foreground">
                              {!singleCompany && (
                                <span className="font-medium text-foreground/80">
                                  {item.companyName}
                                  {reasonLabel ? " · " : ""}
                                </span>
                              )}
                              {reasonLabel}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </aside>

          {/* Right Open Decision / Thread Detail Pane */}
          <div className={`min-w-0 space-y-3 ${mobileOpen ? "block" : "hidden @4xl:block"}`}>
            <div className="@4xl:hidden">
              <Button size="sm" variant="ghost" onClick={() => setMobileOpen(false)}>
                <ArrowLeftIcon className="size-3.5" />
                <T>Back to queue</T>
              </Button>
            </div>
            {activeItem && activeItem.kind === "decision" && (
              <DecisionCard
                key={activeItem.key}
                entry={activeItem.entry}
                recordedLead={recordedLeadByGroup.get(activeItem.groupKey) ?? null}
                reason={activeItem.reason}
                tasksByEnv={tasksByEnv}
                offlineEnvs={offlineEnvs}
                boardMembers={parseBoardMembers(activeItem.entry.authority)}
                now={now}
                forceDepth={forcedDepth}
                onSnooze={() => {
                  onSnooze(
                    activeItem.entry.groupKey,
                    activeItem.entry.decision.id,
                    activeItem.entry.decision.version,
                  );
                  setMobileOpen(false);
                }}
                onMarkSent={() => {
                  onMarkSent(
                    activeItem.entry.groupKey,
                    activeItem.entry.decision.id,
                    activeItem.entry.decision.version,
                  );
                  setMobileOpen(false);
                }}
              />
            )}
            {activeItem && activeItem.kind === "pending" && (
              <FileCard
                key={activeItem.key}
                item={activeItem.item}
                space={activeItem.space}
                thread={activeItem.thread}
              />
            )}
            {activeItem && activeItem.kind === "thread" && (
              <ThreadCard
                key={activeItem.key}
                thread={activeItem.thread}
                space={activeItem.space}
                linkedDecisionId={activeItem.linkedDecisionId}
              />
            )}
          </div>
        </div>
      ) : allLoaded ? (
        <div className={`${card} py-10 text-center`}>
          {externalTrackerCompanies.length > 0 ? (
            <>
              <p className="font-medium">
                <T>No repo decisions waiting right now.</T>
              </p>
              <p className={muted}>
                {externalTrackerCompanies.map((c) => c.companyName).join(", ")}{" "}
                <T>tracks board decisions in ClickUp. Check there for open approvals.</T>
              </p>
            </>
          ) : (
            <>
              <p className="font-medium">
                <T>Nothing waiting on you right now.</T>
              </p>
              <p className={muted}>
                <T>Your teams have everything they need for now.</T>
              </p>
            </>
          )}
        </div>
      ) : null}

      {/* Truthful external tracker disclosure (e.g. ZynexGroup ClickUp decisions) */}
      {externalTrackerCompanies.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-xs">
          <span className="text-muted-foreground">
            {externalTrackerCompanies.map((c) => c.companyName).join(", ")}{" "}
            <T>keeps its board decisions in ClickUp (not mirrored in Git).</T>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {externalTrackerCompanies.map((c) =>
              c.planUrl ? (
                <a
                  key={c.companyName}
                  href={c.planUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
                >
                  <T>Open</T> {c.companyName} ClickUp
                  <ExternalLinkIcon className="size-3" />
                </a>
              ) : null,
            )}
          </div>
        </div>
      )}

      {/* Quiet collapsed footers: Prepared (not sent yet) & Snoozed/Sent */}
      <div className="space-y-3">
        {queue.prepared.length > 0 && (
          <details className="rounded-xl border border-border/70 bg-card/50 px-4 py-3">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
              <T>Prepared (not sent yet)</T> ({queue.prepared.length})
            </summary>
            <p className={`${muted} mt-1.5`}>
              <T>Staged by agents and held back until they are ready to ask you.</T>
            </p>
            <div className="mt-3 grid items-start gap-4 @3xl:grid-cols-2">
              {queue.prepared.map((entry) => (
                <DecisionCard
                  key={JSON.stringify([entry.groupKey, entry.decision.id])}
                  entry={entry}
                  recordedLead={recordedLeadByGroup.get(entry.groupKey) ?? null}
                  tasksByEnv={tasksByEnv}
                  offlineEnvs={offlineEnvs}
                  boardMembers={parseBoardMembers(entry.authority)}
                  now={now}
                  isPreparedOnly
                  onSnooze={() =>
                    onSnooze(entry.groupKey, entry.decision.id, entry.decision.version)
                  }
                  onMarkSent={() =>
                    onMarkSent(entry.groupKey, entry.decision.id, entry.decision.version)
                  }
                />
              ))}
            </div>
          </details>
        )}

        {queue.parked.length > 0 && (
          <details className="rounded-xl border border-border/70 bg-card/50 px-4 py-3">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
              <T>Snoozed & Sent awaiting agent</T> ({queue.parked.length})
            </summary>
            <div className="mt-3 space-y-2">
              {queue.parked.map(({ entry, reason, timestamp }) => (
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
    </div>
  );
}
