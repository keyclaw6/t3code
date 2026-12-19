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
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";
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
import { images, type Pending } from "./records";
import { card, muted, OpenThread, ThreadReply, Visual, type Thread } from "./shared";
import type { Workspace } from "./Dashboard";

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

function ThreadCard({ thread, space }: { thread: Thread; space: Workspace }) {
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const live = useThreadStatus(ref) === "live";
  return (
    <article className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className={muted}>{space.label}</p>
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

export function Approvals({
  spaces,
  pending,
}: {
  spaces: Workspace[];
  pending: readonly PendingEntry[];
}) {
  const live = spaces.flatMap((space) => space.waits.map((thread) => ({ space, thread })));
  const errands = [
    ...pending.filter(({ item }) => item.kind === "errand"),
    ...live.filter(({ thread }) => waitsOnlyOnUserAction(thread)),
  ];
  const decisions = [
    ...pending
      .filter(({ item }) => item.kind !== "errand")
      .sort(
        (a, b) =>
          Number(!!(b.item.deadline || b.item.urgent)) -
          Number(!!(a.item.deadline || a.item.urgent)),
      ),
    ...live.filter(({ thread }) => !waitsOnlyOnUserAction(thread)),
  ];
  return (
    <>
      <h2 className="text-xl font-semibold tracking-tight">
        <T>Waiting on you</T>
      </h2>
      {!decisions.length &&
        !errands.length &&
        spaces.length > 0 &&
        spaces.every(
          (s) => s.files && !s.files.errors.some((path) => path.startsWith("board/pending")),
        ) && (
          <div className={card}>
            <T>No open requests in the connected workspaces.</T>
          </div>
        )}
      {Object.entries({ decisions, errands }).map(
        ([kind, rows]) =>
          rows.length > 0 && (
            <section key={kind} className="space-y-3">
              {kind === "errands" && (
                <h3 className="font-semibold">
                  <T>Human-Only Errands</T>
                </h3>
              )}
              <div className="grid items-start gap-4 @3xl:grid-cols-2">
                {rows.map((entry) =>
                  "item" in entry ? (
                    <FileCard
                      key={JSON.stringify([
                        entry.space.groupKey,
                        entry.item.ref,
                        entry.item.version ?? null,
                      ])}
                      {...entry}
                    />
                  ) : (
                    <ThreadCard
                      key={JSON.stringify([entry.space.key, entry.thread.id])}
                      {...entry}
                    />
                  ),
                )}
              </div>
            </section>
          ),
      )}
    </>
  );
}
