import { T, useGT } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { Badge } from "~/components/ui/badge";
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

const LIGHT_PREVIEW_STYLE = {
  "--background": "#ffffff",
  "--card": "#ffffff",
  "--contrast-card-foreground": "#111827",
  "--contrast-foreground": "#111827",
  "--muted": "#f4f4f5",
  "--contrast-muted-foreground": "#52525b",
  "--contrast-border": "#e4e4e7",
} as CSSProperties;

export interface CopyEdit {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly disabled: boolean;
}

/** The part of a hashed copy section he may rewrite in the preview: never the mail headers. */
export function editableText(artifact: DecisionArtifact | null, copyText: string): string {
  return reflowCopyText(
    artifact?.type === "email" || artifact?.type === "page"
      ? parseHeaderedCopy(copyText).body
      : copyText,
  );
}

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

/** The text a reader sees. He can rewrite it right here instead of describing a change. */
function Copy({ text, edit }: { text: string; edit?: CopyEdit | undefined }) {
  const gt = useGT();
  if (edit) {
    return (
      <textarea
        autoFocus
        aria-label={gt`Edit the text`}
        className="-mx-2 block w-[calc(100%+1rem)] resize-none bg-muted px-2 py-1 text-sm leading-relaxed text-foreground field-sizing-content outline-2 outline-primary"
        value={edit.value}
        disabled={edit.disabled}
        onChange={(event) => edit.onChange(event.target.value)}
      />
    );
  }
  return (
    <div className="space-y-3 text-sm leading-relaxed whitespace-pre-line text-foreground">
      {text}
    </div>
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
            <Copy text={editableText(artifact, copyText)} edit={edit} />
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
    const nameField =
      parsed.headers.find((h) => /^(?:name|navn)$/i.test(h.key))?.value ?? publisher;
    const taglineField = parsed.headers.find((h) => /^(?:tagline|slogan)$/i.test(h.key))?.value;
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
                <div className="text-lg font-bold leading-tight text-foreground">{nameField}</div>
                {taglineField && (
                  <div className="mt-0.5 text-sm text-muted-foreground">{taglineField}</div>
                )}
              </div>
            </div>

            {otherFields.length > 0 && (
              <dl className="mt-4 grid gap-x-4 gap-y-2 border-t border-border pt-3 text-xs sm:grid-cols-2">
                {otherFields.map((f) => (
                  <div key={`${f.key}:${f.value}`}>
                    <dt className="font-medium text-muted-foreground">{f.key}</dt>
                    <dd className="text-foreground">{f.value}</dd>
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

  // 3. Email Preview (light surface, displays EVERY parsed header so Bcc/Reply-To/Attachments are never hidden)
  if (artifact?.type === "email") {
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
        data-artifact-preview="email"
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
                lower === "attachments";
              return (
                <div key={h.id} className={`flex gap-2 ${lower === "subject" ? "pt-1" : ""}`}>
                  <span className="w-20 shrink-0 font-medium text-muted-foreground">{h.key}</span>
                  <span
                    className={
                      prominent ? "font-semibold text-foreground" : "text-muted-foreground"
                    }
                  >
                    {h.value}
                  </span>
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
          {edit ? (
            <div style={LIGHT_PREVIEW_STYLE}>
              <Copy text={copyText} edit={edit} />
            </div>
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
