import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { MessageSquarePlusIcon, SendIcon, XIcon } from "lucide-react";
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Button } from "~/components/ui/button";
import { newMessageId } from "~/lib/utils";
import { readEnvironmentScope } from "~/state/session";
import { formatFeedback, type FeedbackNote } from "./board";
import type { Workspace } from "./Dashboard";
import { readSavedActor, recordSaid, saveActor } from "./local";
import { resolveReplyRoute, type CompanyPlanSummary } from "./scope";
import {
  muted,
  SendState,
  SpeechTextarea,
  useOneAtATime,
  useSendToThread,
  type SendStatus,
  type Thread,
} from "./shared";

export interface QuotedText {
  readonly quote: string;
  readonly about: string;
  readonly groupKey: string;
}

/**
 * Lets him select any text inside and comment on it. `data-about` and `data-company` on an ancestor
 * say what the text is part of.
 */
export function Commentable({
  onQuote,
  disabled = false,
  className,
  children,
}: {
  onQuote: (quoted: QuotedText) => void;
  disabled?: boolean | undefined;
  className?: string | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [bubble, setBubble] = useState<(QuotedText & { x: number; y: number }) | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the browser's text selection is external state
  useEffect(() => {
    if (disabled) return;
    const read = () => {
      const selection = window.getSelection();
      const root = ref.current;
      if (!root || !selection || selection.isCollapsed || selection.rangeCount === 0) {
        setBubble(null);
        return;
      }
      const range = selection.getRangeAt(0);
      const quote = selection.toString().replace(/\s+/g, " ").trim();
      const start =
        range.startContainer instanceof Element
          ? range.startContainer
          : range.startContainer.parentElement;
      // The innermost area owns a selection: a decision's own reply, not the dock around it.
      if (
        !start ||
        quote.length < 2 ||
        !root.contains(range.commonAncestorContainer) ||
        start.closest("[data-commentable]") !== root
      ) {
        setBubble(null);
        return;
      }
      const box = range.getBoundingClientRect();
      setBubble({
        quote: quote.length > 600 ? `${quote.slice(0, 600)}…` : quote,
        about: start.closest<HTMLElement>("[data-about]")?.dataset["about"] ?? "",
        groupKey: start.closest<HTMLElement>("[data-company]")?.dataset["company"] ?? "",
        x: Math.min(Math.max(box.left + box.width / 2, 60), window.innerWidth - 60),
        y: box.top > 90 ? box.top - 38 : box.bottom + 8,
      });
    };
    const onRelease = () => requestAnimationFrame(read);
    const onChange = () => {
      if (window.getSelection()?.isCollapsed) setBubble(null);
    };
    const hide = () => setBubble(null);
    const root = ref.current;
    root?.addEventListener("mouseup", onRelease);
    root?.addEventListener("keyup", onRelease);
    document.addEventListener("selectionchange", onChange);
    window.addEventListener("scroll", hide, true);
    return () => {
      root?.removeEventListener("mouseup", onRelease);
      root?.removeEventListener("keyup", onRelease);
      document.removeEventListener("selectionchange", onChange);
      window.removeEventListener("scroll", hide, true);
      setBubble(null);
    };
  }, [disabled]);

  return (
    <div ref={ref} className={className} data-commentable>
      {children}
      {bubble && (
        <div className="fixed z-50 -translate-x-1/2" style={{ left: bubble.x, top: bubble.y }}>
          <Button
            size="sm"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onQuote(bubble);
              window.getSelection()?.removeAllRanges();
              setBubble(null);
            }}
          >
            <MessageSquarePlusIcon />
            <T>Comment</T>
          </Button>
        </div>
      )}
    </div>
  );
}

/** Quoted passages, each with its own remark. Shared by the dock and a decision's reply. */
export function QuoteNotes({
  notes,
  onChange,
  onRemove,
  space,
  label,
}: {
  notes: readonly FeedbackNote[];
  onChange: (id: string, text: string) => void;
  onRemove: (id: string) => void;
  space: Workspace | undefined;
  label?: ((note: FeedbackNote) => string) | undefined;
}) {
  const gt = useGT();
  if (!notes.length || !space) return null;
  return (
    <ul className="space-y-2.5">
      {notes.map((note) => (
        <li key={note.id} className="space-y-1.5">
          <div className="flex items-start gap-2 border-l-2 border-primary pl-2.5 text-xs">
            <p className="min-w-0 flex-1 text-muted-foreground">
              {(label?.(note) ?? note.about) && (
                <span className="font-medium text-foreground">{label?.(note) ?? note.about} </span>
              )}
              {note.quote && <span className="line-clamp-2">“{note.quote}”</span>}
            </p>
            <Button
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt`Remove comment`}
              onClick={() => onRemove(note.id)}
            >
              <XIcon />
            </Button>
          </div>
          <SpeechTextarea
            autoFocus
            environmentId={space.project.environmentId}
            projectId={space.project.id}
            ownerKey={`founder-note:${note.id}`}
            label={gt`Your comment`}
            placeholder={gt`What should change?`}
            rows={1}
            value={note.text}
            onChange={(next) => onChange(note.id, next)}
          />
        </li>
      ))}
    </ul>
  );
}

/** Which board member is answering. Asked only when a company has more than one. */
export function ActingAs({
  members,
  value,
  onChange,
}: {
  members: readonly string[];
  value: string;
  onChange: (member: string) => void;
}) {
  if (members.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className={muted}>
        <T>Answering as</T>
      </span>
      {members.map((member) => (
        <Button
          key={member}
          size="xs"
          variant={value === member ? "secondary" : "ghost-muted"}
          aria-pressed={value === member}
          onClick={() => onChange(member)}
        >
          {member.split(" ")[0]}
        </Button>
      ))}
    </div>
  );
}

export function initialActor(groupKey: string, members: readonly string[]): string {
  if (members.length === 1) return members[0]!;
  // The board runs on one person's own machine, so the first name is his until he says otherwise.
  const saved = readSavedActor(groupKey);
  return members.includes(saved) ? saved : (members[0] ?? "");
}

interface FeedbackApi {
  /** Opens the dock on something specific, optionally with words already filled in. */
  readonly comment: (input: {
    readonly about: string;
    readonly groupKey: string;
    readonly quote?: string | undefined;
    readonly text?: string | undefined;
  }) => void;
}

const FeedbackContext = createContext<FeedbackApi>({ comment: () => {} });

export function useFeedback(): FeedbackApi {
  return use(FeedbackContext);
}

export function CommentButton({
  about,
  groupKey,
  text,
  children,
}: {
  about: string;
  groupKey: string;
  text?: string | undefined;
  children?: ReactNode;
}) {
  const gt = useGT();
  const { comment } = useFeedback();
  return children ? (
    <Button size="sm" variant="outline" onClick={() => comment({ about, groupKey, text })}>
      {children}
    </Button>
  ) : (
    <Button
      size="icon-xs"
      variant="ghost-muted"
      aria-label={gt`Comment on ${{ about }}`}
      title={gt`Comment on ${{ about }}`}
      onClick={() => comment({ about, groupKey, text })}
    >
      <MessageSquarePlusIcon />
    </Button>
  );
}

/**
 * Wraps the board with one way to talk back. The dock takes its own row under the scrolling page,
 * so it never covers what he is reading.
 */
export function FeedbackProvider({
  companies,
  focusedCompany,
  docked,
  inputRef,
  onSaid,
  children,
}: {
  companies: readonly CompanyPlanSummary<Workspace>[];
  focusedCompany: string;
  /** False while a decision is open: that page has its own reply box. */
  docked: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onSaid: () => void;
  children: ReactNode;
}) {
  const gt = useGT();
  const send = useSendToThread();
  const once = useOneAtATime();
  const [allNotes, setNotes] = useState<readonly FeedbackNote[]>([]);
  // What he has written stays with the company it was written to when he looks at another.
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [target, setTarget] = useState("");
  const [actors, setActors] = useState<Readonly<Record<string, string>>>({});
  // How his last message went, for each company he was looking at when he sent it.
  const [ends, setEnds] = useState<
    Readonly<Record<string, { readonly status: SendStatus; readonly thread?: Thread | undefined }>>
  >({});

  const only = companies.length === 1 ? companies[0]!.groupKey : "";
  const view = focusedCompany || "all";
  const { status, thread: sentTo } = ends[view] ?? { status: "idle" as const };
  const setEnd = (status: SendStatus, thread?: Thread) =>
    setEnds((old) => ({ ...old, [view]: { status, thread } }));
  const draft = drafts[view] ?? "";
  const setDraft = (text: string) => setDrafts((old) => ({ ...old, [view]: text }));
  const notes = focusedCompany
    ? allNotes.filter((note) => note.groupKey === focusedCompany)
    : allNotes;
  const draftCompany = focusedCompany || only || target;
  const byKey = new Map(companies.map((company) => [company.groupKey, company] as const));
  const actorOf = (groupKey: string) =>
    actors[groupKey] ?? initialActor(groupKey, byKey.get(groupKey)?.boardMembers ?? []);

  // Only what he can see goes out. While comments are open the general draft is out of sight, so it
  // waits and comes back after them.
  const written = notes.length
    ? notes.filter((note) => note.text.trim())
    : draft.trim() && draftCompany
      ? [{ id: "draft", groupKey: draftCompany, about: "", quote: "", text: draft }]
      : [];
  const recipients = [...new Set(written.map((note) => note.groupKey))];
  const unnamed = recipients.find(
    (key) => (byKey.get(key)?.boardMembers.length ?? 0) > 1 && !actorOf(key),
  );
  const composing = notes.length > 0 || draft.trim().length > 0;
  const activeCompany = byKey.get(draftCompany) ?? companies[0];

  const comment: FeedbackApi["comment"] = ({ about, groupKey, quote = "", text = "" }) => {
    const key = groupKey || focusedCompany || only;
    if (!byKey.has(key)) return;
    setNotes((old) => [...old, { id: newMessageId(), groupKey: key, about, quote, text }]);
    if (status === "sent") setEnd("idle");
  };

  async function submit() {
    if (!written.length || unnamed) return;
    setEnd("sending");
    let failed = false;
    let sentTo: Thread | undefined;
    for (const key of recipients) {
      const company = byKey.get(key);
      const mine = written.filter((note) => note.groupKey === key);
      if (!company) {
        failed = true;
        continue;
      }
      const route = resolveReplyRoute<Thread>({
        origin: null,
        members: company.members,
        recordedLead: company.recordedLead,
        held: null,
      });
      const allowed =
        route && readEnvironmentScope(route.thread.environmentId, AuthOrchestrationOperateScope);
      const ok =
        allowed &&
        (await send(
          route.thread,
          formatFeedback({
            actor: actorOf(key),
            company: company.companyName,
            notes: mine,
            fallback: route.guessed,
          }),
          { queue: route.guessed },
        ));
      if (!ok) {
        failed = true;
        continue;
      }
      sentTo = route.thread;
      for (const note of mine) {
        recordSaid({
          groupKey: key,
          about: note.about || note.quote || gt`Note to ${{ company: company.companyName }}`,
          text: note.text.trim(),
          environmentId: route.thread.environmentId,
          threadId: route.thread.id,
        });
      }
      const sentIds = new Set(mine.map((note) => note.id));
      setNotes((old) => old.filter((note) => !sentIds.has(note.id)));
      if (sentIds.has("draft")) setDraft("");
    }
    setEnd(failed ? "failed" : "sent", sentTo);
    onSaid();
  }

  return (
    <FeedbackContext value={{ comment }}>
      <Commentable
        className="flex min-h-0 flex-1 flex-col"
        disabled={!docked || status === "sending"}
        onQuote={(quoted) => comment(quoted)}
      >
        {children}
      </Commentable>
      {(docked || notes.length > 0) && activeCompany && (
        <form
          aria-label={gt`Comment on the company`}
          className="shrink-0 border-t border-border bg-background"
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
          <fieldset
            disabled={status === "sending"}
            className="mx-auto max-w-6xl space-y-2.5 px-4 py-2.5 text-sm @2xl:px-8"
          >
            {notes.length > 0 && (
              <div className="max-h-[40vh] overflow-y-auto">
                <QuoteNotes
                  notes={notes}
                  space={activeCompany.primarySpace}
                  label={(note) =>
                    [
                      ...new Set([
                        focusedCompany ? "" : byKey.get(note.groupKey)?.companyName,
                        note.about,
                      ]),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  }
                  onChange={(id, text) =>
                    setNotes((old) =>
                      old.map((note) => (note.id === id ? { ...note, text } : note)),
                    )
                  }
                  onRemove={(id) => setNotes((old) => old.filter((note) => note.id !== id))}
                />
              </div>
            )}
            {composing && !focusedCompany && !only && notes.length === 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={muted}>
                  <T>Send to</T>
                </span>
                {companies.map((company) => (
                  <Button
                    key={company.groupKey}
                    size="xs"
                    variant={draftCompany === company.groupKey ? "secondary" : "ghost-muted"}
                    aria-pressed={draftCompany === company.groupKey}
                    onClick={() => setTarget(company.groupKey)}
                  >
                    {company.companyName}
                  </Button>
                ))}
              </div>
            )}
            {composing &&
              recipients.map((key) => (
                <ActingAs
                  key={key}
                  members={byKey.get(key)?.boardMembers ?? []}
                  value={actorOf(key)}
                  onChange={(member) => {
                    saveActor(key, member);
                    setActors((old) => ({ ...old, [key]: member }));
                  }}
                />
              ))}
            <div className="flex items-end gap-2">
              {notes.length === 0 && activeCompany.primarySpace && (
                <div className="min-w-0 flex-1">
                  <SpeechTextarea
                    textareaRef={inputRef}
                    environmentId={activeCompany.primarySpace.project.environmentId}
                    projectId={activeCompany.primarySpace.project.id}
                    ownerKey="founder-dock"
                    label={gt`Comment on the company`}
                    placeholder={
                      focusedCompany || only
                        ? gt`Tell ${{ company: activeCompany.companyName }} what to change, or select any text to comment on it`
                        : gt`Tell a company what to change, or select any text to comment on it`
                    }
                    rows={1}
                    value={draft}
                    onChange={(next) => {
                      setDraft(next);
                      if (status === "sent") setEnd("idle");
                    }}
                  />
                </div>
              )}
              {composing && (
                <Button
                  type="submit"
                  disabled={!written.length || Boolean(unnamed) || status === "sending"}
                >
                  <SendIcon />
                  {recipients.length > 1
                    ? gt`Send to ${{ n: recipients.length }} companies`
                    : recipients[0]
                      ? gt`Send to ${{ company: byKey.get(recipients[0])?.companyName ?? "" }}`
                      : gt`Send`}
                </Button>
              )}
            </div>
            {status !== "idle" && !composing && <SendState status={status} thread={sentTo} />}
            {status === "failed" && composing && <SendState status="failed" />}
          </fieldset>
        </form>
      )}
    </FeedbackContext>
  );
}
