import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, SendIcon } from "lucide-react";
import { useState } from "react";
import { useAssetUrlState } from "~/assets/assetUrls";
import { Button } from "~/components/ui/button";
import { ExpandedImageDialog } from "~/components/chat/ExpandedImageDialog";
import { Textarea } from "~/components/ui/textarea";
import { resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { newMessageId } from "~/lib/utils";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import type { Project } from "./scope";

export type Thread = EnvironmentThreadShell;
export const card = "min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 wrap-anywhere";
export const muted = "text-xs leading-relaxed text-muted-foreground";

export function OpenThread({ thread, title }: { thread: Thread; title?: string }) {
  const navigate = useNavigate();
  const gt = useGT();
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => {
        const ref = scopeThreadRef(thread.environmentId, thread.id);
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(resolveThreadOpenRoute(ref, thread, false)),
        });
      }}
    >
      <span className="max-w-60 truncate">{title ?? gt`Open thread`}</span>
      <ArrowUpRightIcon />
    </Button>
  );
}

export function ThreadReply({
  thread,
  context,
  choices,
}: {
  thread: Thread;
  context?: string;
  choices?: readonly string[] | undefined;
}) {
  const gt = useGT();
  const canSend = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const send = useOrchestrationCommand(threadEnvironment.startTurn);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const disabled = !canSend || status === "sending";
  async function submit(message: string) {
    if (disabled || !message.trim()) return;
    setStatus("sending");
    const result = await send({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        message: {
          role: "user",
          messageId: newMessageId(),
          text: context ? context + "\n" + message.trim() : message.trim(),
          attachments: [],
        },
        dispatchMode: !context ? "queue" : thread.runtime?.activeRunId ? "steer" : "auto",
        createdAt: new Date().toISOString(),
      },
    });
    if (result._tag === "Success") setText("");
    setStatus(result._tag === "Success" ? "sent" : "failed");
  }
  const action = !context ? gt`Queue reply` : choices ? gt`Send reply` : gt`Send steering note`;
  return (
    <div className="space-y-2">
      {!context && (
        <p className={muted}>
          <T>A note is queued separately. It does not answer this request.</T>
        </p>
      )}
      {choices && (
        <div className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <Button
              key={choice}
              size="sm-multiline"
              variant="outline"
              disabled={disabled || status === "sent"}
              onClick={() => void submit(choice)}
            >
              {choice}
            </Button>
          ))}
        </div>
      )}
      <Textarea
        aria-label={action}
        rows={2}
        placeholder={choices ? gt`Or write a custom reply…` : gt`What should change?`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setStatus("idle");
        }}
        disabled={disabled}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={disabled || !text.trim()} onClick={() => void submit(text)}>
          <SendIcon />
          {action}
        </Button>
        <span className={muted} role="status">
          {!canSend
            ? gt`Read only`
            : status === "sent"
              ? gt`Sent to thread`
              : status === "failed"
                ? gt`Check the thread before retrying.`
                : null}
        </span>
      </div>
    </div>
  );
}

export function Visual({
  project,
  path,
  label,
}: {
  project: Project;
  path: string;
  label: string;
}) {
  const gt = useGT();
  const remote = /^https:\/\//i.test(path);
  const local =
    !/^(?:[./\\]|.*:)|(?:^|\/)\.\.(?:\/|$)|\\/u.test(path) &&
    /\.(?:png|jpe?g|gif|webp|avif)$/i.test(path);
  const asset = useAssetUrlState(
    project.environmentId,
    local
      ? {
          _tag: "draft-workspace-file",
          cwd: project.workspaceRoot,
          path: project.workspaceRoot + "/" + path,
        }
      : null,
  );
  const url = remote ? path : asset._tag === "Success" ? asset.url : null;
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <figure className="min-w-0 space-y-1">
      <figcaption className={muted}>{label}</figcaption>
      {url && failed !== url ? (
        <>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={gt`Zoom image`}
            className="block h-48 w-full cursor-zoom-in overflow-hidden"
          >
            <img
              src={url}
              alt={label}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="size-full rounded-lg bg-muted/50 object-contain"
              onError={() => setFailed(url)}
            />
          </button>
          {open && (
            <ExpandedImageDialog
              preview={{ images: [{ src: url, name: label }], index: 0 }}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      ) : (
        <p className={muted}>
          {local && asset._tag === "Loading" ? gt`Loading…` : gt`Preview unavailable`} · {path}
        </p>
      )}
    </figure>
  );
}
