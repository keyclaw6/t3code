import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProjectId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, GitCommitHorizontalIcon, SendIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAssetUrlState } from "~/assets/assetUrls";
import { ExpandedImageDialog } from "~/components/chat/ExpandedImageDialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { newMessageId } from "~/lib/utils";
import {
  TextFieldDictationCover,
  TextFieldSpeechControls,
  useTextFieldSpeech,
} from "~/speech/useTextFieldSpeech";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { gitBlobId } from "./decisions";
import type { Project } from "./scope";

export { FounderMarkdown } from "./FounderMarkdown";

export type Thread = EnvironmentThreadShell;
export const card = "min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 wrap-anywhere";
export const muted = "text-xs leading-relaxed text-muted-foreground";

export function useOpenThread() {
  const navigate = useNavigate();
  return (thread: Thread) => {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(resolveThreadOpenRoute(ref, thread, false)),
    });
  };
}

export function OpenThread({
  thread,
  title,
  inline = false,
}: {
  thread: Thread;
  title?: string;
  inline?: boolean | undefined;
}) {
  const openThread = useOpenThread();
  const gt = useGT();
  if (inline) {
    return (
      <button
        type="button"
        onClick={() => openThread(thread)}
        className="inline-flex max-w-full items-center gap-1 font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
      >
        <span className="truncate">{title ?? thread.title}</span>
        <ArrowUpRightIcon className="size-3 shrink-0 text-muted-foreground" />
      </button>
    );
  }
  return (
    <Button size="sm" variant="ghost" onClick={() => openThread(thread)}>
      <span className="max-w-60 truncate">{title ?? gt`Open thread`}</span>
      <ArrowUpRightIcon />
    </Button>
  );
}

export function SpeechTextarea({
  environmentId,
  projectId,
  ownerKey,
  label,
  value,
  onChange,
  placeholder,
  disabled,
  rows = 2,
  textareaRef: externalRef,
}: {
  environmentId: EnvironmentId;
  projectId?: ProjectId | null | undefined;
  ownerKey: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  disabled?: boolean | undefined;
  rows?: number | undefined;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null> | undefined;
}) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = externalRef ?? internalRef;
  const speech = useTextFieldSpeech({
    environmentId,
    projectId,
    ownerKey,
    label,
    text: value,
    textareaRef,
    onTextChange: onChange,
    disabled,
  });
  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <TextFieldDictationCover speech={speech}>
            <div className="rounded-lg border border-muted-foreground/65 bg-background/90 transition-colors focus-within:border-foreground focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/30">
              <Textarea
                ref={textareaRef}
                aria-label={label}
                rows={rows}
                unstyled
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled}
              />
            </div>
          </TextFieldDictationCover>
        </div>
        <TextFieldSpeechControls speech={speech} disabled={Boolean(disabled)} />
      </div>
    </div>
  );
}

export function ThreadReply({
  thread,
  context,
  choices,
  initialText,
}: {
  thread: Thread;
  context?: string;
  choices?: readonly string[] | undefined;
  initialText?: string | undefined;
}) {
  const gt = useGT();
  const canSend = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const send = useOrchestrationCommand(threadEnvironment.startTurn);
  const [text, setText] = useState(initialText ?? "");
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
  const action = !context ? gt`Queue reply` : choices ? gt`Send reply` : gt`Send`;
  return (
    <div className="space-y-2">
      {!context && (
        <p className={muted}>
          <T>A note is queued separately. It does not answer this request.</T>
        </p>
      )}
      {choices && choices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <Button
              key={choice}
              size="sm-multiline"
              variant={text.trim() === choice ? "default" : "outline"}
              disabled={disabled || status === "sent"}
              onClick={() => {
                setText(choice);
                setStatus("idle");
              }}
            >
              {choice}
            </Button>
          ))}
        </div>
      )}
      <SpeechTextarea
        environmentId={thread.environmentId}
        projectId={thread.projectId}
        ownerKey={`founder-reply:${thread.environmentId}:${thread.id}:${context ?? "note"}`}
        label={action}
        placeholder={choices ? gt`Or write a custom reply…` : gt`Write a note…`}
        value={text}
        onChange={(next) => {
          setText(next);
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

async function fetchHashedImage(
  rawUrl: string,
  signal: AbortSignal,
): Promise<{ readonly objectUrl: string; readonly blobId: string | null } | null> {
  try {
    const res = await fetch(rawUrl, { signal });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const digest = await gitBlobId(bytes);
    if (signal.aborted) return null;
    const mime = res.headers.get("content-type") || "image/png";
    return { objectUrl: URL.createObjectURL(new Blob([bytes], { type: mime })), blobId: digest };
  } catch {
    return null;
  }
}

export function Visual({
  project,
  path,
  label,
  caption,
  natural = false,
  compact = false,
  frameless = false,
  onDigest,
}: {
  project: Project;
  path: string;
  label: string;
  caption?: string | undefined;
  natural?: boolean | undefined;
  compact?: boolean | undefined;
  frameless?: boolean | undefined;
  onDigest?: ((path: string, blob: string | null) => void) | undefined;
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
  const rawUrl = remote ? path : asset._tag === "Success" ? asset.url : null;
  const [fetched, setFetched] = useState<{
    readonly forUrl: string;
    readonly objectUrl: string | null;
    readonly blobId: string | null;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const reportDigest = useEffectEvent((digest: string | null) => {
    onDigest?.(path, digest);
  });

  // Fetch local signed asset bytes once so rendered pixels and hidden Git blob SHA receipts are identical bytes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches and hashes exact local workspace image bytes into a stable blob URL
  useEffect(() => {
    if (!rawUrl) return;
    if (!local) {
      if (remote) reportDigest(null);
      return;
    }
    const controller = new AbortController();
    let createdUrl: string | null = null;
    void fetchHashedImage(rawUrl, controller.signal).then((result) => {
      if (controller.signal.aborted) {
        if (result?.objectUrl) URL.revokeObjectURL(result.objectUrl);
        return;
      }
      createdUrl = result?.objectUrl ?? null;
      setFetched({
        forUrl: rawUrl,
        objectUrl: result?.objectUrl ?? null,
        blobId: result?.blobId ?? null,
      });
      reportDigest(result?.blobId ?? null);
    });
    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [rawUrl, local, remote]);

  const activeFetch = fetched && rawUrl && fetched.forUrl === rawUrl ? fetched : null;
  const displayUrl = activeFetch?.objectUrl ?? rawUrl;

  if (compact) {
    return (
      <>
        {displayUrl && failed !== displayUrl ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={gt`Zoom image`}
            className="block size-full cursor-zoom-in overflow-hidden"
          >
            <img
              src={displayUrl}
              alt={caption ?? label}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="size-full object-cover"
              onError={() => setFailed(displayUrl)}
            />
          </button>
        ) : (
          <div className="flex size-full items-center justify-center bg-muted/40 text-3xs text-muted-foreground">
            {label.slice(0, 2).toUpperCase()}
          </div>
        )}
        {open && displayUrl && (
          <ExpandedImageDialog
            preview={{ images: [{ src: displayUrl, name: caption ?? label }], index: 0 }}
            onClose={() => setOpen(false)}
          />
        )}
      </>
    );
  }

  const buttonClass = frameless
    ? "block w-full cursor-zoom-in overflow-hidden"
    : "block w-full cursor-zoom-in overflow-hidden rounded-lg border border-border/60 bg-muted/30";
  const imgClass = natural
    ? "block max-h-[460px] w-full object-contain"
    : "block max-h-[380px] w-full object-contain";

  return (
    <figure className={frameless ? "min-w-0" : "min-w-0 space-y-1"}>
      {caption && !frameless && (
        <figcaption className="truncate text-xs text-muted-foreground">{caption}</figcaption>
      )}
      {displayUrl && failed !== displayUrl ? (
        <>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={gt`Zoom image`}
            className={buttonClass}
          >
            <img
              src={displayUrl}
              alt={caption ?? label}
              loading="lazy"
              referrerPolicy="no-referrer"
              className={imgClass}
              onError={() => setFailed(displayUrl)}
            />
          </button>
          {open && (
            <ExpandedImageDialog
              preview={{ images: [{ src: displayUrl, name: caption ?? label }], index: 0 }}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      ) : (
        <p className={`${muted} ${frameless ? "p-3" : ""}`}>
          {local && asset._tag === "Loading" ? gt`Loading image…` : gt`Image unavailable`}
        </p>
      )}
    </figure>
  );
}

export interface CommitDiffState {
  readonly ready: boolean;
  readonly truncated: boolean;
  readonly failed: boolean;
}

export function CommitDiffPreview({
  project,
  commitSha,
  onState,
}: {
  project: Project;
  commitSha: string;
  onState?: ((state: CommitDiffState) => void) | undefined;
}) {
  const publish = useEffectEvent((state: CommitDiffState) => {
    onState?.(state);
  });
  const query = useEnvironmentQuery(
    reviewEnvironment.diffPreview({
      environmentId: project.environmentId,
      input: { cwd: project.workspaceRoot, commitSha },
    }),
  );
  const source = query.data?.sources.find((s) => s.kind === "commit") ?? null;
  const truncated = Boolean(source?.truncated || query.data?.incomplete);
  const failed = Boolean(query.error) || (!query.isPending && query.isSuccess && !source);
  const ready = Boolean(source && !truncated && !failed);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- report pinned commit diff readiness to parent decision guard
  useEffect(() => {
    publish({ ready, truncated, failed });
  }, [ready, truncated, failed]);

  const files = source?.files ?? [];
  const additions = files.reduce((sum, f) => sum + f.additions, 0);
  const deletions = files.reduce((sum, f) => sum + f.deletions, 0);

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-medium">
          <GitCommitHorizontalIcon className="size-3.5 text-muted-foreground" />
          <code>{commitSha.slice(0, 10)}</code>
          <span className={muted}>
            <T>Single-commit diff (vs first parent)</T>
          </span>
        </div>
        {truncated && (
          <Badge variant="warning">
            <T>Truncated diff</T>
          </Badge>
        )}
        {failed && (
          <Badge variant="error">
            <T>Commit unavailable</T>
          </Badge>
        )}
      </div>
      {query.isPending && !source && (
        <p className={muted}>
          <T>Loading commit diff…</T>
        </p>
      )}
      {source && (
        <>
          {source.commitSubject && <p className="font-medium">{source.commitSubject}</p>}
          {files.length > 0 && (
            <p className={muted}>
              {files.length} <T>files</T> · +{additions} / -{deletions}
            </p>
          )}
          <details>
            <summary className="cursor-pointer font-medium">
              <T>Inspect diff</T>
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded border border-border/60 bg-background p-2 text-2xs leading-relaxed">
              {source.diff || "(empty diff)"}
            </pre>
          </details>
        </>
      )}
    </div>
  );
}
