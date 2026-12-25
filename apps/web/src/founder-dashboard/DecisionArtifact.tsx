import { T, useGT } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import { Badge } from "~/components/ui/badge";
import type { OriginalText, PieceDraft } from "./board";
import {
  parseHeaderedCopy,
  reflowCopyText,
  type ArtifactPlatform,
  type DecisionArtifact,
} from "./decisions";
import { FounderMarkdown } from "./FounderMarkdown";
import { PlatformMark } from "./needs";
import type { Project } from "./scope";
import { Visual } from "./shared";

export const PLATFORM_NAME: Record<ArtifactPlatform, string> = {
  facebook: "Facebook",
  linkedin: "LinkedIn",
};

export const LIGHT_PREVIEW_STYLE = {
  "--background": "#ffffff",
  "--card": "#ffffff",
  "--contrast-card-foreground": "#111827",
  "--contrast-foreground": "#111827",
  "--muted": "#f4f4f5",
  "--contrast-muted-foreground": "#52525b",
  "--contrast-border": "#e4e4e7",
} as CSSProperties;

/** Lets him change a text where he reads it. */
export interface CopyEdit {
  /** Names the text on the page, so a button elsewhere can put the cursor in it. */
  readonly id: string;
  readonly piece: PieceDraft | undefined;
  readonly onChange: (change: Partial<PieceDraft>) => void;
  readonly disabled: boolean;
}

const hasFields = (artifact: DecisionArtifact | null) =>
  artifact?.type === "email" || artifact?.type === "message" || artifact?.type === "page";

/** The text the agents bound to a question, split into its fields and its body. */
export function originalText(artifact: DecisionArtifact | null, copyText: string): OriginalText {
  const { headers, body } = hasFields(artifact)
    ? parseHeaderedCopy(copyText)
    : { headers: [], body: copyText };
  return { headers, body: reflowCopyText(body) };
}

/** Who it is from is the agents' to set, and a file cannot be attached by writing its name. */
function canChangeField(artifact: DecisionArtifact | null, key: string): boolean {
  return artifact?.type === "page" || /^(?:to|cc|bcc|subject)$/i.test(key);
}

/** Text with marks for bold, links or lists reads better drawn than as it is typed. */
const isMarkedUp = (text: string) => /\*\*|__|`|\]\(|^#{1,4}\s|^\s*\|/m.test(text);

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || "C"
  );
}

/**
 * What stands in an editable element, line for line. The browser's own `innerText` counts an empty
 * line in pasted text twice.
 */
function typed(element: HTMLElement): string {
  let text = "";
  const read = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) text += child.textContent ?? "";
      else if (child.nodeName === "BR") text += "\n";
      else {
        if (text && !text.endsWith("\n")) text += "\n";
        read(child);
      }
    }
  };
  read(element);
  return text.replace(/\n$/, "");
}

/** The text a reader sees. He clicks in it and types, with no mode to enter first. */
function Editable({
  id,
  label,
  value,
  onChange,
  disabled,
  oneLine = false,
  className = "",
}: {
  id?: string | undefined;
  label: string;
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
  oneLine?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  // The browser owns the text while he types, so the cursor stays put. Only a change from
  // elsewhere, such as an undo, is written back.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an editable element's text is DOM state outside React
  useEffect(() => {
    const element = ref.current;
    if (element && typed(element) !== value) element.textContent = value;
  }, [value]);
  return (
    <div
      ref={ref}
      id={id}
      role="textbox"
      aria-label={label}
      aria-multiline={!oneLine}
      contentEditable={disabled ? false : "plaintext-only"}
      suppressContentEditableWarning
      spellCheck={false}
      className={`-mx-1.5 min-h-[1lh] cursor-text rounded-sm px-1.5 whitespace-pre-wrap outline-primary hover:bg-primary/10 focus:bg-transparent focus:outline-2 ${className}`}
      onInput={(event) => onChange(typed(event.currentTarget))}
      onPaste={(event) => {
        if (!oneLine) return;
        // A line break in a field would end it, and the rest would read as another field.
        event.preventDefault();
        const line = event.clipboardData
          .getData("text/plain")
          .replace(/\s*[\r\n]+\s*/g, " ")
          .trim();
        document.execCommand("insertText", false, line);
      }}
      onKeyDown={(event) => {
        if (oneLine && event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
          event.preventDefault();
        }
        if (event.key === "Escape") event.currentTarget.blur();
      }}
    />
  );
}

function Copy({ text, edit }: { text: string; edit?: CopyEdit | undefined }) {
  const gt = useGT();
  if (edit) {
    return (
      <Editable
        id={edit.id}
        label={gt`The text. Click to change it.`}
        value={edit.piece?.body ?? text}
        onChange={(body) => edit.onChange({ body })}
        disabled={edit.disabled}
        className="text-sm leading-relaxed text-foreground"
      />
    );
  }
  return (
    <div className="space-y-3 text-sm leading-relaxed whitespace-pre-line text-foreground">
      {text}
    </div>
  );
}

/** One field of a mail or a page. An emptied one is left out of what is sent. */
function Field({
  artifact,
  name,
  value,
  edit,
  className = "",
}: {
  artifact: DecisionArtifact;
  name: string;
  value: string;
  edit?: CopyEdit | undefined;
  className?: string;
}) {
  if (!edit || !canChangeField(artifact, name)) return <span className={className}>{value}</span>;
  return (
    <Editable
      label={name}
      value={edit.piece?.headers?.[name] ?? value}
      onChange={(next) => edit.onChange({ headers: { ...edit.piece?.headers, [name]: next } })}
      disabled={edit.disabled}
      oneLine
      className={`min-w-0 flex-1 ${className}`}
    />
  );
}

function extraAssetCaption(path: string, gt: ReturnType<typeof useGT>): string {
  const file = path.split("/").pop() ?? path;
  if (/[-_]phone\./i.test(file)) return gt`Phone crop`;
  if (/[-_]mobile\./i.test(file)) return gt`Mobile crop`;
  if (/[-_]desktop\./i.test(file)) return gt`Desktop crop`;
  return file.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function DecisionArtifactPreview({
  artifact,
  companyName,
  project,
  copyText,
  copyUnavailable,
  images,
  previewUrl,
  edit,
  onDigest,
}: {
  artifact: DecisionArtifact | null;
  companyName: string;
  project: Project;
  copyText: string | null;
  copyUnavailable?: boolean | undefined;
  images: readonly string[];
  previewUrl?: string | null | undefined;
  edit?: CopyEdit | undefined;
  onDigest?: ((path: string, blob: string | null) => void) | undefined;
}) {
  const gt = useGT();
  if (copyUnavailable) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive-foreground">
        <T>Could not load the exact draft text. Inspect details before replying.</T>
      </div>
    );
  }

  // 1. Facebook / LinkedIn Post (light authentic surface inside dark T3)
  if (artifact?.type === "post") {
    const publisher = artifact.publisher || companyName;
    const first = artifact.platforms[0]!;
    const mediaImages = images.filter((p) => p !== artifact.logo);

    return (
      <div
        style={LIGHT_PREVIEW_STYLE}
        className="max-w-[560px] overflow-hidden rounded-xl border border-border bg-card text-foreground"
        data-artifact-preview={first}
      >
        <div className="flex items-center gap-3 px-4 pt-3.5 pb-2.5">
          {artifact.logo ? (
            <div className="size-10 shrink-0 overflow-hidden rounded-full border border-border bg-muted">
              <Visual
                project={project}
                path={artifact.logo}
                label={publisher}
                compact
                onDigest={onDigest}
              />
            </div>
          ) : (
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">
              {initials(publisher)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold leading-tight">{publisher}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {artifact.platforms.map((p) => PLATFORM_NAME[p]).join(" · ")}
            </div>
          </div>
          {artifact.platforms.map((p) => (
            <PlatformMark key={p} platform={p} />
          ))}
        </div>

        {copyText && (
          <div className="px-4 pb-4">
            <Copy text={originalText(artifact, copyText).body} edit={edit} />
          </div>
        )}

        {/* Attached natural-ratio media */}
        {mediaImages.length > 0 && (
          <div
            className={`border-t border-border bg-muted ${
              mediaImages.length > 1 ? "grid grid-cols-2 gap-0.5" : ""
            }`}
          >
            {mediaImages.map((path, idx) => (
              <Visual
                key={path}
                project={project}
                path={path}
                label={`${publisher} media ${idx + 1}`}
                natural
                frameless
                onDigest={onDigest}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // 2. Facebook / LinkedIn Page Setup (real aspect-ratio cover + overlapping logo + fields)
  if (artifact?.type === "page") {
    const publisher = artifact.publisher || companyName;
    const isLinkedIn = artifact.platform === "linkedin";
    const parsed = copyText ? parseHeaderedCopy(copyText) : { headers: [], body: "" };
    const coverPath = artifact.cover ?? images.find((p) => /cover|\/li-|\/fb-/i.test(p));
    const logoPath = artifact.logo ?? images.find((p) => /logo/i.test(p));
    const extraImages = images.filter((p) => p !== coverPath && p !== logoPath);
    const nameHeader = parsed.headers.find((h) => /^(?:name|navn)$/i.test(h.key));
    const nameField = nameHeader?.value ?? publisher;
    const tagline = parsed.headers.find((h) => /^(?:tagline|slogan)$/i.test(h.key));
    const otherFields = parsed.headers.filter(
      (h) => !/^(?:name|navn|tagline|slogan)$/i.test(h.key),
    );

    return (
      <div className="space-y-3">
        <div
          style={LIGHT_PREVIEW_STYLE}
          className="max-w-[680px] overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-sm"
          data-artifact-preview={`${artifact.platform}-page`}
        >
          {/* Real aspect-ratio cover banner */}
          {coverPath ? (
            <div className="w-full border-b border-border bg-muted">
              <Visual
                project={project}
                path={coverPath}
                label={`${nameField} cover`}
                natural
                frameless
                onDigest={onDigest}
              />
            </div>
          ) : (
            <div className="h-20 w-full bg-muted" />
          )}

          {/* Profile header */}
          <div className="px-5 pt-3 pb-4">
            <div className="flex items-end gap-3.5">
              <div
                style={{ borderColor: "#ffffff", backgroundColor: "#111827", color: "#ffffff" }}
                className={`-mt-9 size-16 shrink-0 overflow-hidden border-2 shadow-sm ${
                  isLinkedIn ? "rounded-lg" : "rounded-full"
                }`}
              >
                {logoPath ? (
                  <Visual
                    project={project}
                    path={logoPath}
                    label={`${nameField} logo`}
                    compact
                    onDigest={onDigest}
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-lg font-bold">
                    {initials(nameField)}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 pb-0.5">
                <div className="text-lg font-bold leading-tight text-foreground">
                  {nameHeader ? (
                    <Field
                      artifact={artifact}
                      name={nameHeader.key}
                      value={nameHeader.value}
                      edit={edit}
                    />
                  ) : (
                    nameField
                  )}
                </div>
                {tagline && (
                  <div className="mt-0.5 text-sm text-muted-foreground">
                    <Field
                      artifact={artifact}
                      name={tagline.key}
                      value={tagline.value}
                      edit={edit}
                    />
                  </div>
                )}
              </div>
            </div>

            {otherFields.length > 0 && (
              <dl className="mt-4 grid gap-x-4 gap-y-2 border-t border-border pt-3 text-xs sm:grid-cols-2">
                {otherFields.map((f) => (
                  <div key={`${f.key}:${f.value}`}>
                    <dt className="font-medium text-muted-foreground">{f.key}</dt>
                    <dd className="text-foreground">
                      <Field artifact={artifact} name={f.key} value={f.value} edit={edit} />
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            {parsed.body && (
              <div className="mt-4 border-t border-border pt-3">
                <div className="mb-1.5 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <T>About</T>
                </div>
                <Copy text={reflowCopyText(parsed.body)} edit={edit} />
              </div>
            )}
          </div>
        </div>

        {extraImages.length > 0 && (
          <div className="grid max-w-[680px] gap-3 sm:grid-cols-2">
            {extraImages.map((path, idx) => (
              <Visual
                key={path}
                project={project}
                path={path}
                label={`${nameField} image ${idx + 1}`}
                caption={extraAssetCaption(path, gt)}
                natural
                onDigest={onDigest}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // 3. Email and direct message (light surface, displays EVERY parsed header so Bcc/Reply-To/Attachments are never hidden)
  if (artifact?.type === "email" || artifact?.type === "message") {
    const parsed = copyText ? parseHeaderedCopy(copyText) : { headers: [], body: "" };
    const headerCounts = new Map<string, number>();
    const keyedHeaders = parsed.headers.map((h) => {
      const base = `${h.key}:${h.value}`;
      const n = (headerCounts.get(base) ?? 0) + 1;
      headerCounts.set(base, n);
      return { ...h, id: `${n}:${base}` };
    });

    return (
      <div
        style={LIGHT_PREVIEW_STYLE}
        className="max-w-[640px] overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-sm"
        data-artifact-preview={artifact.type}
      >
        {keyedHeaders.length > 0 && (
          <div className="space-y-1.5 border-b border-border bg-muted px-4 py-3 text-xs">
            {keyedHeaders.map((h) => {
              const lower = h.key.toLowerCase();
              const prominent =
                lower === "to" ||
                lower === "cc" ||
                lower === "bcc" ||
                lower === "subject" ||
                lower === "channel" ||
                lower === "attachments";
              return (
                <div key={h.id} className={`flex gap-2 ${lower === "subject" ? "pt-1" : ""}`}>
                  <span className="w-20 shrink-0 font-medium text-muted-foreground">{h.key}</span>
                  <Field
                    artifact={artifact}
                    name={h.key}
                    value={h.value}
                    edit={edit}
                    className={
                      prominent ? "font-semibold text-foreground" : "text-muted-foreground"
                    }
                  />
                </div>
              );
            })}
          </div>
        )}
        {parsed.body && (
          <div className="px-4 py-4">
            <Copy text={reflowCopyText(parsed.body)} edit={edit} />
          </div>
        )}
        {images.length > 0 && (
          <div
            className={`border-t border-border bg-muted ${images.length > 1 ? "grid grid-cols-2 gap-0.5" : ""}`}
          >
            {images.map((path, idx) => (
              <Visual
                key={path}
                project={project}
                path={path}
                label={gt`Picture ${{ n: idx + 1 }}`}
                natural
                frameless
                onDigest={onDigest}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // 4. Website / UI Preview (T3 native surface, natural pixels, before/after side by side + any bound copy)
  if (artifact?.type === "web") {
    return (
      <div className="space-y-2.5" data-artifact-preview="web">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          {previewUrl && (
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs font-medium text-foreground hover:bg-muted/50"
            >
              <T>Open preview</T> · {hostnameOf(previewUrl)}
              <ExternalLinkIcon className="size-3" />
            </a>
          )}
        </div>
        <div className={artifact.before ? "grid gap-3 md:grid-cols-2" : ""}>
          {artifact.before && (
            <div className="space-y-1.5">
              <Badge variant="outline">
                <T>Before</T>
              </Badge>
              <Visual
                project={project}
                path={artifact.before}
                label={gt`Before`}
                natural
                onDigest={onDigest}
              />
            </div>
          )}
          <div className="space-y-1.5">
            {artifact.before && (
              <Badge variant="secondary">
                <T>Proposed</T>
              </Badge>
            )}
            <Visual
              project={project}
              path={artifact.after}
              label={gt`Proposed`}
              natural
              onDigest={onDigest}
            />
          </div>
        </div>
        {copyText && (
          <div className="rounded-lg border border-border/80 bg-muted/25 p-4">
            <FounderMarkdown text={copyText.trimEnd()} project={project} onDigest={onDigest} />
          </div>
        )}
      </div>
    );
  }

  // 5. Honest Neutral Fallback (standalone images + clean reflowed text; never guesses a platform)
  return (
    <div className="space-y-3" data-artifact-preview="neutral">
      {images.length > 0 && (
        <div className={`grid gap-3 ${images.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {images.map((path, idx) => (
            <Visual
              key={path}
              project={project}
              path={path}
              label={`${companyName} visual ${idx + 1}`}
              natural
              onDigest={onDigest}
            />
          ))}
        </div>
      )}
      {copyText && (
        <div className="rounded-lg border border-border/80 bg-muted/25 p-4">
          {edit && (!isMarkedUp(copyText) || edit.piece?.body !== undefined) ? (
            <Copy text={originalText(artifact, copyText).body} edit={edit} />
          ) : (
            <FounderMarkdown text={copyText.trimEnd()} project={project} onDigest={onDigest} />
          )}
        </div>
      )}
      {previewUrl && (
        <a
          href={previewUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted/50"
        >
          <T>Open preview</T> · {hostnameOf(previewUrl)}
          <ExternalLinkIcon className="size-3" />
        </a>
      )}
    </div>
  );
}
