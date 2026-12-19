import { T } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import type { Workspace } from "./Dashboard";
import { parseAuthority, parsePlan } from "./records";
import { card, muted } from "./shared";
import { AUTHORITY, METRICS, PLAN } from "./workspace";

function Source({ path, contents }: { path: string; contents: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {path}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{path}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <pre className="whitespace-pre-wrap text-xs leading-relaxed wrap-anywhere">
              {contents}
            </pre>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function Sections({ sections }: { sections: { title: string; body: string }[] }) {
  return sections.map((section) => (
    <details key={section.title} className="border-t py-2">
      <summary className="cursor-pointer font-medium">{section.title}</summary>
      <p className="mt-2 leading-relaxed whitespace-pre-wrap">
        {section.body.replaceAll("**", "").replaceAll("`", "")}
      </p>
    </details>
  ));
}

function Missing({ path }: { path: string }) {
  return (
    <p className={muted}>
      <T>Not wired yet</T> · <code>{path}</code>
    </p>
  );
}

export function Overview({ space }: { space: Workspace }) {
  const { files, label } = space;
  if (!files) return null;
  const { sections, planUrl } = parseAuthority(files.authority ?? "");
  const horizons = parsePlan(files.plan ?? "");
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight">{label}</h2>
      <article className={card}>
        <h3 className="font-semibold">
          <T>Metrics</T>
        </h3>
        {files.metrics === null && <Missing path={METRICS} />}
        {files.metrics?.length === 0 && (
          <p className={muted}>
            <T>No readings yet.</T>
          </p>
        )}
        <div className="grid gap-4 @sm:grid-cols-2 @3xl:grid-cols-4">
          {files.metrics?.map((metric) => (
            <div key={metric.label}>
              <div className={muted}>{metric.label}</div>
              <div className="text-2xl font-semibold tabular-nums">
                {metric.value.toLocaleString()} {metric.unit}
              </div>
              {metric.previous !== undefined && (
                <span className="text-xs tabular-nums">
                  <T>Previous</T> · {metric.previous.toLocaleString()}
                </span>
              )}
              <p className={muted}>
                {[metric.quality, metric.asOf, metric.source].filter(Boolean).join(" · ")}
              </p>
            </div>
          ))}
        </div>
      </article>
      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        <article className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              <T>Living Horizons & Pivot Log</T>
            </h3>
            {files.plan && <Source path={PLAN} contents={files.plan} />}
          </div>
          {planUrl && (
            <a
              className="inline-flex items-center gap-1 underline"
              href={planUrl}
              target="_blank"
              rel="noreferrer"
            >
              <T>Business plan in ClickUp</T>
              <ExternalLinkIcon className="size-3" />
            </a>
          )}
          {files.plan === null && !planUrl && <Missing path={PLAN} />}
          <Sections sections={horizons} />
        </article>
        <article className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              <T>Autonomy Map</T>
            </h3>
            {files.authority && <Source path={AUTHORITY} contents={files.authority} />}
          </div>
          {files.authority === null && <Missing path={AUTHORITY} />}
          {files.authority && !sections.length && (
            <p className={muted}>
              <T>See the source for this format.</T>
            </p>
          )}
          <Sections sections={sections} />
        </article>
      </div>
    </section>
  );
}
