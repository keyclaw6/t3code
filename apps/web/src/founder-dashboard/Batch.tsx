import { T, useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, PencilIcon, Undo2Icon, XIcon } from "lucide-react";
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
import { SinceLast } from "./Changes";
import type { Workspace } from "./Dashboard";
import { DecisionArtifactPreview, LIGHT_PREVIEW_STYLE, originalText } from "./DecisionArtifact";
import {
  detectLegacyArtifact,
  plainDisplayText,
  type DecisionArtifact,
  type DecisionAsk,
  type ParsedDecision,
} from "./decisions";
import { PlatformMark } from "./needs";
import { muted, Visual } from "./shared";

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
      // A finished text gets the board's own yes, edit and leave out. Only a small choice has options.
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
        return gt`With your comment`;
      case "empty":
        return gt`The text is empty`;
      case "edited":
        return gt`With your changes`;
      case "out":
        return gt`Left out`;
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
    state === "edited" ? PencilIcon : state === "out" || state === "no" ? XIcon : CheckIcon;
  return state === "open" || state === "empty" ? null : (
    <Icon
      aria-hidden
      className={`size-3.5 shrink-0 ${state === "out" || state === "no" ? "text-muted-foreground" : "text-success"}`}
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
              state === "out" || state === "no" ? "opacity-50" : ""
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

/** Every piece, each with its own way to change it or leave it out. */
export function BatchPieces({
  decisionId,
  pieces,
  states,
  drafts,
  seen,
  companyName,
  space,
  disabled,
  onPiece,
  onDigest,
}: {
  decisionId: string;
  pieces: readonly BatchPiece[];
  states: readonly PieceState[];
  drafts: Readonly<Record<string, PieceDraft>>;
  /** Each text as it was when he last answered. */
  seen: Readonly<Record<string, string>>;
  companyName: string;
  space: Workspace;
  disabled: boolean;
  onPiece: (key: string, change: Partial<PieceDraft>) => void;
  onDigest: (path: string, blob: string | null) => void;
}) {
  const gt = useGT();
  const stateLabel = useStateLabel();
  const [allOpen, setAllOpen] = useState(false);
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
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h3
                className={`min-w-0 flex-1 leading-snug ${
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
              {(state === "edited" || state === "out" || state === "empty") && (
                <span
                  className={`flex items-center gap-1 text-xs ${state === "empty" ? "text-warning" : "text-muted-foreground"}`}
                >
                  <StateMark state={state} />
                  {stateLabel(state)}
                </span>
              )}
              {!draft?.out && (draft?.body !== undefined || draft?.headers) && (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  disabled={disabled}
                  onClick={() => change({ body: undefined, headers: undefined })}
                >
                  <Undo2Icon />
                  <T>Undo</T>
                </Button>
              )}
              {!draft?.out && piece.original && state !== "edited" && state !== "empty" && (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  disabled={disabled}
                  onClick={() => startEditing(id, piece.original!.body, (body) => change({ body }))}
                >
                  <PencilIcon />
                  <T>Edit</T>
                </Button>
              )}
              {!piece.choices.length && pieces.length > 1 && (
                <Button
                  size="xs"
                  variant={draft?.out ? "outline" : "ghost-muted"}
                  disabled={disabled}
                  onClick={() => change({ out: !draft?.out })}
                >
                  {draft?.out ? <Undo2Icon /> : <XIcon />}
                  {draft?.out ? <T>Put back</T> : <T>Leave out</T>}
                </Button>
              )}
            </div>

            {piece.original && !draft?.out && state !== "edited" && (
              <SinceLast before={seen[piece.key]} after={whole(piece.original, undefined)} />
            )}
            {draft?.out ? (
              <input
                type="text"
                value={draft.words ?? ""}
                disabled={disabled}
                aria-label={gt`Why leave it out?`}
                placeholder={gt`Why? (optional, it teaches the agents)`}
                className="h-8 w-full rounded-md border border-input bg-background px-2.5"
                onChange={(event) => change({ words: event.target.value })}
              />
            ) : piece.choices.length ? (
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
              (piece.artifact || piece.ask.copy || (piece.ask.images?.length ?? 0) > 0) && (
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
          </section>
        );
      })}
      {pieces.some((piece) => piece.missing) && (
        <p className={`${muted} pt-4`}>
          <T>
            One text could not be read. Leave it out, or wait until the agents have repaired it.
          </T>
        </p>
      )}
    </div>
  );
}
