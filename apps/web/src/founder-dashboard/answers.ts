import {
  buildPendingUserInputAnswers,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@t3tools/contracts";

export function questionCommand(
  ref: ScopedThreadRef,
  request: ThreadPendingUserInput,
  drafts: Record<string, PendingUserInputDraftAnswer>,
) {
  if (request.responseCapability === "not_resumable" || !request.questions.length) return null;
  const answers = buildPendingUserInputAnswers(request.questions, drafts);
  return answers === null
    ? null
    : {
        environmentId: ref.environmentId,
        input: { threadId: ref.threadId, requestId: request.requestId, answers },
      };
}
