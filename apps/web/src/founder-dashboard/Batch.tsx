import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  MessageSquareIcon,
  PencilIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import {
  choiceLabel,
  isRecommended,
  whole,
  type Piece,
  type PieceDraft,
  type PieceState,
} from "./board";
import { WhatCameBefore } from "./Before";
import { SinceLast } from "./Changes";
import type { Workspace } from "./Dashboard";
import { DecisionArtifactPreview, LIGHT_PREVIEW_STYLE, originalText } from "./DecisionArtifact";
import {
  detectLegacyArtifact,
  plainDisplayText,
  type DecisionArtifact,
  type Before,
  type DecisionAsk,
  type ParsedDecision,
} from "./decisions";
import { PlatformMark } from "./needs";
import { muted, SpeechTextarea, Visual } from "./shared";

/** One piece of a campaign, with everything needed to show it and to answer it. */
export interface BatchPiece extends Piece {
  readonly title: string;
  readonly ask: DecisionAsk;
  readonly artifact: DecisionArtifact | null;
  readonly text: string | null;
  /** Its text could not be read, so there is nothing to say yes to. */
  readonly missing: boolean;
}

export function readPieces(
  decision: ParsedDecision,
  companyName: string,
  sections: Readonly<Record<string, { readonly text: string | null }>>,
): BatchPiece[] {
  return decision.asks.map((ask) => {
    const text = ask.copy ? (sections[`${ask.copy.path}#${ask.copy.heading}`]?.text ?? null) : null;
    const pictures = ask.images ?? [];
    const finished = Boolean(ask.copy || ask.artifact || pictures.length);
    const artifact =
      ask.artifact ??
      (finished
        ? detectLegacyArtifact(
            {
              artifact: null,
              title: `${decision.title} ${ask.key}`,
              copies: ask.copy ? [ask.copy] : [],
              images: pictures,
              raw: decision.raw,
            },
            companyName,
            text ? [text] : [],
          )
        : null);
    return {
      key: ask.key,
      title: plainDisplayText(ask.text || ask.key),
      ask,
      artifact,
      text,
      missing: Boolean(ask.copy) && !text,
      original: text && artifact?.type !== "web" ? originalText(artifact, text) : null,
      // A finished piece gets the board's own yes, edit, comment and no. Only a small choice has options.
      choices: finished ? [] : ask.replies,
    };
  });
}

export const editorId = (decisionId: string, key: string) => `text:${decisionId}:${key}`;

/** Puts the cursor in the text. One that is drawn with its marks first turns into plain text. */
export function startEditing(id: string, body: string, onBody: (body: string) => void) {
  const editor = document.getElementById(id);
  if (editor) editor.focus();
  else onBody(body);
}

function useStateLabel() {
  const gt = useGT();
  return (state: PieceState): string | null => {
    switch (state) {
      case "yes":
        return gt`Yes`;
      case "noted":
        return gt`Yes, and fix`;
      case "back":
        return gt`To change`;
      case "empty":
        return gt`The text is empty`;
      case "edited":
        return gt`Your changes`;
      case "no":
        return gt`No`;
      case "picked":
        return gt`Answered`;
      default:
        return null;
    }
  };
}

function StateMark({ state }: { state: PieceState }) {
  const Icon =
    state === "edited"
      ? PencilIcon
      : state === "back"
        ? MessageSquareIcon
        : state === "no"
          ? XIcon
          : CheckIcon;
  return state === "open" || state === "empty" ? null : (
    <Icon
      aria-hidden
      className={`size-3.5 shrink-0 ${
        state === "no"
          ? "text-muted-foreground"
          : state === "back"
            ? "text-warning"
            : "text-success"
      }`}
    />
  );
}

/** All the pieces side by side, so he sees the whole campaign before he reads any of it. */
export function BatchTiles({
  pieces,
  states,
  space,
  onOpen,
}: {
  pieces: readonly BatchPiece[];
  states: readonly PieceState[];
  space: Workspace;
  onOpen: (key: string) => void;
}) {
  const stateLabel = useStateLabel();
  return (
    <ul className="grid grid-cols-2 gap-2.5 @md:grid-cols-3 @5xl:grid-cols-4">
      {pieces.map((piece, index) => {
        const state = states[index] ?? "open";
        const { artifact } = piece;
        if (piece.choices.length) return null;
        const logo = artifact?.type === "post" ? artifact.logo : undefined;
        const picture =
          artifact?.type === "page"
            ? artifact.cover
            : piece.ask.images?.find((path) => path !== logo);
        const platforms =
          artifact?.type === "post"
            ? artifact.platforms
            : artifact?.type === "page"
              ? [artifact.platform]
              : [];
        const label = stateLabel(state);
        return (
          <li
            key={piece.key}
            className={`relative min-w-0 overflow-hidden rounded-lg border border-border has-[button:hover]:border-foreground/40 ${
              state === "no" ? "opacity-50" : ""
            }`}
          >
            <div
              inert
              style={LIGHT_PREVIEW_STYLE}
              className={`h-20 overflow-hidden bg-card text-foreground [&_img]:w-full [&_img]:object-cover ${
                artifact?.type === "page" ? "[&_img]:h-auto" : "[&_img]:h-20"
              }`}
            >
              {picture ? (
                <>
                  <Visual project={space.project} path={picture} label={piece.title} compact />
                  {artifact?.type === "page" && (
                    <p className="truncate px-2.5 pt-1.5 text-xs font-semibold">
                      {artifact.publisher ?? piece.title}
                    </p>
                  )}
                </>
              ) : (
                <p className="mx-2.5 mt-2 line-clamp-4 text-2xs leading-snug whitespace-pre-line">
                  {(piece.original?.body ?? piece.title).slice(0, 220)}
                </p>
              )}
            </div>
            <div className="px-2.5 py-2">
              <p className="line-clamp-2 text-xs leading-snug font-medium">{piece.title}</p>
              <p className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
                {label && <StateMark state={state} />}
                <span className="min-w-0 flex-1">{label ?? piece.ask.when}</span>
                {platforms.map((platform) => (
                  <PlatformMark key={platform} platform={platform} small />
                ))}
              </p>
            </div>
            <button
              type="button"
              aria-label={piece.title}
              className="absolute inset-0"
              onClick={() => onOpen(piece.key)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Longer than this, a text in a large campaign shows its beginning first. */
const FOLD_FROM = 420;

/** The beginning of a long text, with the rest one click away. Editing it opens it too. */
function Folded({
  long,
  all,
  children,
}: {
  long: boolean;
  /** Every text is open at once. */
  all: boolean;
  children: ReactNode;
}) {
  const [mine, setOpen] = useState(false);
  const open = all || mine;
  if (!long) return children;
  return (
    <div onFocusCapture={() => setOpen(true)}>
      <div className={open ? "" : "relative max-h-72 overflow-hidden"}>
        {children}
        {!open && (
          // In the paper's own colour: a preview is light, whatever theme the board has.
          <div
            aria-hidden
            style={LIGHT_PREVIEW_STYLE}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 rounded-b-lg bg-linear-to-t from-card to-transparent"
          />
        )}
      </div>
      {!all && (
        <Button
          size="xs"
          variant="ghost-muted"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-1"
        >
          <ChevronDownIcon className={open ? "rotate-180" : ""} />
          {open ? <T>Show less</T> : <T>Read all of it</T>}
        </Button>
      )}
    </div>
  );
}

/** What will happen to a piece as it stands, in one line. */
function useConsequence() {
  const gt = useGT();
  return (state: PieceState, again: boolean): string | null => {
    switch (state) {
      case "yes":
        return gt`Approved as it is`;
      case "noted":
        return gt`Approved, once they have done what you write`;
      case "back":
        return gt`They change it and show you again`;
      case "edited":
        return again ? gt`They finish it and show you again` : gt`Approved with your changes`;
      case "empty":
        return gt`Write what should go out, or undo`;
      case "no":
        return gt`Not approved`;
      default:
        return null;
    }
  };
}

/** His answer to one piece: yes, change it himself, say what is wrong, or no. */
function PieceAnswer({
  piece,
  state,
  again,
  draft,
  sole,
  space,
  ownerKey,
  disabled,
  onChange,
  onEdit,
}: {
  piece: BatchPiece;
  state: PieceState;
  again: boolean;
  draft: PieceDraft | undefined;
  /** With one piece left, the yes and no beside it are the ones to this piece. */
  sole: boolean;
  space: Workspace;
  ownerKey: string;
  disabled: boolean;
  onChange: (change: Partial<PieceDraft>) => void;
  onEdit: () => void;
}) {
  const gt = useGT();
  const consequence = useConsequence()(state, again);
  const [writing, setWriting] = useState(false);
  const changed = draft?.body !== undefined || draft?.headers !== undefined;
  const approved = state === "yes" || state === "noted" || (state === "edited" && !again);
  const refused = state === "no";
  // A no to all the others is not about this one until he says so, and he may still pick it out.
  const mine = Boolean(draft?.out);
  const open = writing || Boolean(draft?.words) || Boolean(draft?.out);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={piece.title}>
        {!sole && (
          <Button
            size="sm"
            variant={approved ? "default" : "outline"}
            aria-pressed={approved}
            disabled={disabled || piece.missing}
            onClick={() => onChange({ yes: !draft?.yes, out: undefined })}
          >
            <CheckIcon />
            <T>Yes</T>
          </Button>
        )}
        {piece.original &&
          !mine &&
          (changed ? (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => onChange({ body: undefined, headers: undefined })}
            >
              <Undo2Icon />
              <T>Undo my changes</T>
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={disabled} onClick={onEdit}>
              <PencilIcon />
              <T>Edit</T>
            </Button>
          ))}
        {!mine && (
          <Button
            size="sm"
            variant="outline"
            aria-expanded={open}
            disabled={disabled}
            onClick={() => setWriting(!writing)}
          >
            <MessageSquareIcon />
            <T>Comment</T>
          </Button>
        )}
        {!sole && (
          <Button
            size="sm"
            variant={refused ? "default" : "outline"}
            aria-pressed={refused}
            disabled={disabled}
            onClick={() => onChange({ out: !draft?.out, yes: undefined })}
          >
            <XIcon />
            <T>No</T>
          </Button>
        )}
        {consequence && (
          <span
            role="status"
            className={`ml-1 text-xs ${state === "empty" ? "text-warning" : "text-muted-foreground"}`}
          >
            {consequence}
          </span>
        )}
      </div>
      {open && (
        <SpeechTextarea
          environmentId={space.project.environmentId}
          projectId={space.project.id}
          ownerKey={ownerKey}
          label={mine ? gt`Why not?` : gt`What is wrong with it?`}
          placeholder={mine ? gt`Why not? It teaches the agents.` : gt`What should be different?`}
          rows={1}
          autoFocus={writing}
          value={draft?.words ?? ""}
          onChange={(words) => onChange({ words })}
          disabled={disabled}
        />
      )}
    </div>
  );
}

/** Every piece, each with its own answer. */
export function BatchPieces({
  decisionId,
  pieces,
  states,
  again,
  drafts,
  seen,
  before,
  documentPath,
  now,
  companyName,
  space,
  disabled,
  onPiece,
  onDigest,
}: {
  decisionId: string;
  pieces: readonly BatchPiece[];
  states: readonly PieceState[];
  /** Which of them he sees once more before they go out. */
  again: readonly boolean[];
  drafts: Readonly<Record<string, PieceDraft>>;
  /** Each text as it was when he last answered. */
  seen: Readonly<Record<string, string>>;
  before: Readonly<Record<string, Before>>;
  documentPath: string;
  now: number;
  companyName: string;
  space: Workspace;
  disabled: boolean;
  onPiece: (key: string, change: Partial<PieceDraft>) => void;
  onDigest: (path: string, blob: string | null) => void;
}) {
  const [allOpen, setAllOpen] = useState(false);
  const sole = pieces.filter((piece) => !piece.choices.length).length === 1;
  const isLong = (piece: BatchPiece) =>
    pieces.length > 3 && (piece.original?.body.length ?? 0) > FOLD_FROM;
  return (
    <div className="divide-y divide-border">
      {pieces.filter(isLong).length > 1 && (
        <div className="pb-3">
          <Button
            size="sm"
            variant="outline"
            aria-pressed={allOpen}
            onClick={() => setAllOpen(!allOpen)}
          >
            <ChevronDownIcon className={allOpen ? "rotate-180" : ""} />
            {allOpen ? <T>Show only the beginnings</T> : <T>Open all the texts</T>}
          </Button>
        </div>
      )}
      {pieces.map((piece, index) => {
        const state = states[index] ?? "open";
        const draft = drafts[piece.key];
        const id = editorId(decisionId, piece.key);
        const change = (next: Partial<PieceDraft>) => onPiece(piece.key, next);
        return (
          <section
            key={piece.key}
            id={`piece:${decisionId}:${piece.key}`}
            aria-label={piece.title}
            data-about={piece.title}
            className={`scroll-mt-4 last:pb-0 ${
              piece.choices.length ? "space-y-2 py-3.5" : "space-y-3 py-5"
            }`}
          >
            <h3
              className={`leading-snug ${
                piece.choices.length ? "font-medium" : "text-base font-semibold"
              } ${draft?.out ? "text-muted-foreground" : ""}`}
            >
              {piece.title}
              {piece.ask.when && (
                <span className="ml-2 text-xs font-normal whitespace-nowrap text-muted-foreground">
                  {piece.ask.when}
                </span>
              )}
            </h3>

            {before[piece.key] && !draft?.out && (
              <WhatCameBefore
                before={before[piece.key]!}
                space={space}
                documentPath={documentPath}
                now={now}
              />
            )}
            {piece.original && !draft?.out && state !== "edited" && (
              <SinceLast before={seen[piece.key]} after={whole(piece.original, undefined)} />
            )}
            {piece.choices.length ? (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={piece.title}>
                {piece.choices.map((option) => (
                  <Button
                    key={option}
                    size="sm"
                    variant={draft?.choice === option ? "default" : "outline"}
                    aria-pressed={draft?.choice === option}
                    disabled={disabled}
                    onClick={() =>
                      change({ choice: draft?.choice === option ? undefined : option })
                    }
                  >
                    {choiceLabel(option)}
                    {isRecommended(option, "") && (
                      <span className={`text-xs ${draft?.choice === option ? "" : "text-success"}`}>
                        <T>Recommended</T>
                      </span>
                    )}
                  </Button>
                ))}
              </div>
            ) : (
              !draft?.out && (
                <Folded long={isLong(piece)} all={allOpen}>
                  <DecisionArtifactPreview
                    artifact={piece.artifact}
                    companyName={companyName}
                    project={space.project}
                    copyText={piece.text}
                    copyUnavailable={piece.missing}
                    images={piece.ask.images ?? []}
                    previewUrl={piece.ask.link}
                    edit={
                      piece.original ? { id, piece: draft, onChange: change, disabled } : undefined
                    }
                    onDigest={onDigest}
                  />
                </Folded>
              )
            )}
            {!piece.choices.length && (
              <PieceAnswer
                piece={piece}
                state={state}
                again={again[index] ?? false}
                draft={draft}
                sole={sole}
                space={space}
                ownerKey={`piece:${decisionId}:${piece.key}`}
                disabled={disabled}
                onChange={change}
                onEdit={() => startEditing(id, piece.original!.body, (body) => change({ body }))}
              />
            )}
          </section>
        );
      })}
      {pieces.some((piece) => piece.missing) && (
        <p className={`${muted} pt-4`}>
          <T>
            One text could not be read. Say no to it, or wait until the agents have repaired it.
          </T>
        </p>
      )}
    </div>
  );
}
