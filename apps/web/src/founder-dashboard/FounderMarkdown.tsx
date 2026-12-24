import type { EnvironmentId } from "@t3tools/contracts";
import { T } from "gt-react";
import type { Element as HastElement } from "hast";
import { CheckCircle2Icon, CircleDashedIcon, CircleDotIcon, OctagonAlertIcon } from "lucide-react";
import { createContext, use, useState, type ComponentProps, type ReactNode } from "react";
import { ExpandedImageDialog } from "~/components/chat/ExpandedImageDialog";
import { MarkdownMermaidCodeBlock } from "~/components/chat/MarkdownMermaidCodeBlock";
import { createMarkdownRenderer } from "~/components/chat/markdownRenderer";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { parseVisualFence, type VisualBlock } from "./decisions";
import { PictureView } from "./Pictures";
import type { Project } from "./scope";
import { Visual } from "./shared";

interface FounderMarkdownContextValue {
  readonly project: Project | undefined;
  readonly documentPath: string | undefined;
  readonly theme: "light" | "dark";
  readonly onDigest: ((path: string, blob: string | null) => void) | undefined;
  readonly onExpandSvg: (src: string) => void;
}

const FounderMarkdownContext = createContext<FounderMarkdownContextValue>({
  project: undefined,
  documentPath: undefined,
  theme: "dark",
  onDigest: undefined,
  onExpandSvg: () => {},
});

function resolveDocumentImagePath(
  rawSrc: string | undefined,
  documentPath: string | undefined,
): string | null {
  if (!rawSrc) return null;
  const trimmed = rawSrc.trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("/") || trimmed.includes("\\")) {
    return null;
  }
  const baseParts = documentPath ? documentPath.split("/").slice(0, -1) : [];
  const combined = [...baseParts, ...trimmed.split("/")];
  const resolved: string[] = [];
  for (const part of combined) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (resolved.length === 0) return null;
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }
  const joined = resolved.join("/");
  if (
    !joined ||
    /(?:credential|secret|password|token|\.key$|\.pem$)/i.test(joined) ||
    !/\.(?:png|jpe?g|gif|webp|avif)$/i.test(joined)
  ) {
    return null;
  }
  return joined;
}

function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/^(?:https?:|mailto:|tel:|#)/i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return "";
  return trimmed;
}

function hastPlainText(node: HastElement | undefined): string {
  if (!node) return "";
  const walk = (n: unknown): string => {
    if (!n || typeof n !== "object") return "";
    const rec = n as { type?: string; value?: string; children?: unknown[] };
    if (rec.type === "text" && typeof rec.value === "string") return rec.value;
    if (Array.isArray(rec.children)) return rec.children.map(walk).join("");
    return "";
  };
  return walk(node);
}

function VisualBlockView({ block }: { block: VisualBlock }) {
  if (block.kind === "kpi") {
    return (
      <div className="my-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4" data-founder-visual="kpi">
        {block.rows.map((row) => (
          <div
            key={`${row.label}:${row.value}`}
            className="rounded-lg border border-border/80 bg-muted/25 px-3 py-2.5"
          >
            <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
              {row.label}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {row.value}
            </div>
            {row.note && <div className="mt-0.5 text-2xs text-muted-foreground">{row.note}</div>}
          </div>
        ))}
      </div>
    );
  }

  if (block.kind === "bars") {
    return (
      <div className="my-3 space-y-2.5" data-founder-visual="bars">
        {block.rows.map((row) => {
          const pct = Math.max(0, Math.min(100, Math.round((row.value / row.max) * 100)));
          return (
            <div key={row.label} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">{row.label}</span>
                <span className="tabular-nums text-muted-foreground">{row.display}</span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-foreground/15 ring-1 ring-inset ring-foreground/15"
                role="progressbar"
                aria-label={row.label}
                aria-valuenow={row.value}
                aria-valuemin={0}
                aria-valuemax={row.max}
              >
                <div
                  className="h-full rounded-full bg-primary/80 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (block.kind === "timeline") {
    const seen = new Map<string, number>();
    const keyedRows = block.rows.map((row) => {
      const base = `${row.date}:${row.event}:${row.status}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { row, key: `${n}:${base}` };
    });
    return (
      <ol className="my-3 space-y-2" data-founder-visual="timeline">
        {keyedRows.map(({ row, key }) => {
          const Icon =
            row.status === "done"
              ? CheckCircle2Icon
              : row.status === "now"
                ? CircleDotIcon
                : row.status === "blocked"
                  ? OctagonAlertIcon
                  : CircleDashedIcon;
          const color =
            row.status === "done"
              ? "text-success"
              : row.status === "now"
                ? "text-info"
                : row.status === "blocked"
                  ? "text-warning"
                  : "text-muted-foreground";
          const looksSwapped = row.date.length > 20 && row.event.length <= 16;
          const dateText = looksSwapped ? row.event : row.date;
          const eventText = looksSwapped ? row.date : row.event;
          return (
            <li key={key} className="flex items-start gap-2.5 text-xs leading-relaxed">
              <Icon className={`mt-0.5 size-3.5 shrink-0 ${color}`} aria-label={row.status} />
              <span className="w-16 shrink-0 font-medium tabular-nums text-muted-foreground">
                {dateText}
              </span>
              <span className="min-w-0 flex-1 text-foreground">{eventText}</span>
            </li>
          );
        })}
      </ol>
    );
  }

  if (block.kind !== "compare") {
    return (
      <div className="my-3 rounded-lg border border-border/80 p-4" data-founder-visual={block.kind}>
        <PictureView picture={block} />
      </div>
    );
  }

  const headerCounts = new Map<string, number>();
  const keyedHeaders = block.headers.map((header) => {
    const n = (headerCounts.get(header) ?? 0) + 1;
    headerCounts.set(header, n);
    return { header, key: `${n}:${header}` };
  });
  // A column of figures lines up on the right, so he can compare them down the page.
  const numeric = new Set(
    block.headers.flatMap((_, column) =>
      column > 0 &&
      block.rows.every((row) => /^[-+~€$]?\s?\d[\d.,\s]*\D{0,5}$/.test(row[column] ?? ""))
        ? [column]
        : [],
    ),
  );
  const rowCounts = new Map<string, number>();
  const keyedRows = block.rows.map((row) => {
    const base = row.join("|");
    const n = (rowCounts.get(base) ?? 0) + 1;
    rowCounts.set(base, n);
    const cellCounts = new Map<string, number>();
    const cells = row.map((cell, cIdx) => {
      const ck = `${keyedHeaders[cIdx]?.key ?? cIdx}:${cell}`;
      const cn = (cellCounts.get(ck) ?? 0) + 1;
      cellCounts.set(ck, cn);
      return { cell, isFirst: cIdx === 0, right: numeric.has(cIdx), key: `${cn}:${ck}` };
    });
    return { key: `${n}:${base}`, cells };
  });

  return (
    <div
      className="my-3 overflow-x-auto rounded-lg border border-border/80 bg-muted/15"
      data-founder-visual="compare"
    >
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-border/80 bg-muted/35">
            {keyedHeaders.map(({ header, key }, column) => {
              const recommended = /\(recommended\)/i.test(header);
              return (
                <th
                  key={key}
                  className={`px-3 py-2 font-semibold ${recommended ? "text-foreground" : "text-muted-foreground"} ${numeric.has(column) ? "text-right" : ""}`}
                >
                  {header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {keyedRows.map((row) => (
            <tr key={row.key} className="align-top">
              {row.cells.map((cell) => (
                <td
                  key={cell.key}
                  className={`px-3 py-2 leading-relaxed text-foreground ${cell.isFirst ? "font-medium" : ""} ${cell.right ? "text-right tabular-nums" : ""}`}
                >
                  {cell.cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FounderPre(props: ComponentProps<"pre"> & { node?: HastElement | undefined }) {
  const ctx = use(FounderMarkdownContext);
  const codeNode = props.node?.children?.find(
    (c): c is HastElement => c.type === "element" && c.tagName === "code",
  );
  const classList = Array.isArray(codeNode?.properties?.className)
    ? codeNode.properties.className.map(String)
    : [];
  const langClass = classList.find((c) => c.startsWith("language-")) ?? "";
  const language = langClass.slice("language-".length).toLowerCase();
  const codeMeta =
    typeof codeNode?.properties?.dataCodeMeta === "string"
      ? codeNode.properties.dataCodeMeta.trim()
      : "";
  const codeText = hastPlainText(codeNode);

  if (language === "visual" && codeMeta) {
    const parsed = parseVisualFence(codeMeta, codeText);
    if (parsed) {
      return <VisualBlockView block={parsed} />;
    }
  }

  if (language === "mermaid" && codeText.trim()) {
    return (
      <div className="my-3">
        <MarkdownMermaidCodeBlock
          code={codeText}
          fenceTitle={null}
          theme={ctx.theme}
          isStreaming={false}
          onExpand={ctx.onExpandSvg}
        >
          <pre className="overflow-x-auto rounded-lg border border-border/70 bg-muted/30 p-3 text-xs leading-relaxed">
            <code>{codeText}</code>
          </pre>
        </MarkdownMermaidCodeBlock>
      </div>
    );
  }

  return (
    <pre className="my-2.5 overflow-x-auto rounded-lg border border-border/70 bg-muted/30 p-3 text-xs leading-relaxed">
      {props.children}
    </pre>
  );
}

function FounderImg(props: ComponentProps<"img"> & { node?: HastElement | undefined }) {
  const ctx = use(FounderMarkdownContext);
  const resolved = resolveDocumentImagePath(props.src, ctx.documentPath);
  if (resolved && ctx.project) {
    return (
      <div className="my-3">
        <Visual
          project={ctx.project}
          path={resolved}
          label={props.alt || resolved}
          caption={props.alt || undefined}
          onDigest={ctx.onDigest}
        />
      </div>
    );
  }
  return (
    <span className="inline-block rounded border border-border/70 bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
      {props.alt || <T>Image</T>}
    </span>
  );
}

function FounderParagraph(props: ComponentProps<"p"> & { node?: HastElement | undefined }) {
  const hasImage = Boolean(
    props.node?.children?.some((c) => c.type === "element" && c.tagName === "img"),
  );
  if (hasImage) {
    return <div className="my-2 leading-relaxed">{props.children}</div>;
  }
  return <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{props.children}</p>;
}

function FounderAnchor(props: ComponentProps<"a"> & { node?: HastElement | undefined }) {
  const href = props.href ?? "";
  if (!href) return <span>{props.children}</span>;
  const external = /^https?:\/\//i.test(href);
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer noopener" : undefined}
      className="font-medium text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
    >
      {props.children}
    </a>
  );
}

function FounderTable(props: ComponentProps<"table">) {
  return (
    <div className="my-3 overflow-x-auto rounded-lg border border-border/70">
      <table className="w-full border-collapse text-left text-xs">{props.children}</table>
    </div>
  );
}

const founderMarkdownComponents = {
  pre: FounderPre,
  img: FounderImg,
  p: FounderParagraph,
  a: FounderAnchor,
  table: FounderTable,
  thead: (props: ComponentProps<"thead">) => (
    <thead className="border-b border-border/70 bg-muted/35 text-muted-foreground">
      {props.children}
    </thead>
  ),
  tbody: (props: ComponentProps<"tbody">) => (
    <tbody className="divide-y divide-border/60">{props.children}</tbody>
  ),
  th: (props: ComponentProps<"th">) => (
    <th className="px-3 py-2 font-semibold">{props.children}</th>
  ),
  td: (props: ComponentProps<"td">) => (
    <td className="px-3 py-2 align-top leading-relaxed">{props.children}</td>
  ),
  ul: (props: ComponentProps<"ul">) => (
    <ul className="my-2 list-disc space-y-1 pl-5 leading-relaxed">{props.children}</ul>
  ),
  ol: (props: ComponentProps<"ol">) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 leading-relaxed">{props.children}</ol>
  ),
  li: (props: ComponentProps<"li">) => <li className="leading-relaxed">{props.children}</li>,
  blockquote: (props: ComponentProps<"blockquote">) => (
    <blockquote className="my-2.5 border-l-2 border-border pl-3 text-muted-foreground">
      {props.children}
    </blockquote>
  ),
  code: (props: ComponentProps<"code">) => (
    <code className="rounded bg-muted/60 px-1 py-0.5 font-mono text-xs">{props.children}</code>
  ),
  h1: (props: ComponentProps<"h1">) => (
    <h3 className="mt-4 mb-1.5 text-base font-semibold first:mt-0">{props.children}</h3>
  ),
  h2: (props: ComponentProps<"h2">) => (
    <h4 className="mt-3.5 mb-1.5 text-sm font-semibold first:mt-0">{props.children}</h4>
  ),
  h3: (props: ComponentProps<"h3">) => (
    <h5 className="mt-3 mb-1 text-sm font-medium first:mt-0">{props.children}</h5>
  ),
  hr: () => <hr className="my-3 border-border/60" />,
};

const founderRenderer = createMarkdownRenderer({
  markdown: {
    breaks: false,
    escapeHtml: true,
    math: false,
    insights: false,
    extensions: {},
  },
  components: founderMarkdownComponents,
  urlTransform: safeUrlTransform,
});

export function FounderMarkdown({
  text,
  cwd,
  environmentId,
  project,
  documentPath,
  onDigest,
  className,
}: {
  text: string;
  cwd?: string | undefined;
  environmentId?: EnvironmentId | undefined;
  project?: Project | undefined;
  documentPath?: string | undefined;
  onDigest?: ((path: string, blob: string | null) => void) | undefined;
  className?: string | undefined;
}): ReactNode {
  const appearance = useRenderedAppearance();
  const theme: "light" | "dark" = appearance === "light" ? "light" : "dark";
  const [expandedSvg, setExpandedSvg] = useState<string | null>(null);

  const effectiveProject: Project | undefined =
    project ??
    (cwd && environmentId
      ? { id: "" as Project["id"], environmentId, workspaceRoot: cwd }
      : undefined);

  const entry = founderRenderer.parse(text);
  const renderedElement = founderRenderer.element(entry);
  founderRenderer.remember(entry);

  const ctxValue: FounderMarkdownContextValue = {
    project: effectiveProject,
    documentPath,
    theme,
    onDigest,
    onExpandSvg: (src) => setExpandedSvg(src),
  };

  return (
    <FounderMarkdownContext value={ctxValue}>
      <div
        className={className ? `text-sm leading-relaxed ${className}` : "text-sm leading-relaxed"}
      >
        {renderedElement}
      </div>
      {expandedSvg && (
        <ExpandedImageDialog
          preview={{
            images: [{ src: expandedSvg, name: "Diagram", mimeType: "image/svg+xml" }],
            index: 0,
          }}
          onClose={() => setExpandedSvg(null)}
        />
      )}
    </FounderMarkdownContext>
  );
}
