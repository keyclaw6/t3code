import { T, useGT } from "gt-react";
import { ChevronDownIcon, HistoryIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import type { Workspace } from "./Dashboard";
import { reflowCopyText, type Before, type Earlier } from "./decisions";
import { FounderMarkdown, useDayLabel } from "./shared";

/** Longer than this, an earlier message shows its beginning first. */
const FOLD_FROM = 260;

/** One earlier mail, message, call or meeting. Ours stand to the right, as in a conversation. */
function EarlierMessage({ message, now }: { message: Earlier; now: number }) {
  const dayLabel = useDayLabel(now);
  const long = message.text.length > FOLD_FROM;
  const [open, setOpen] = useState(false);
  return (
    <li className={`min-w-0 ${message.ours ? "ml-8" : "mr-8"}`}>
      <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{message.who}</span>
        <span>{dayLabel(Date.parse(`${message.day}T12:00:00`))}</span>
      </p>
      <div
        className={`rounded-lg px-3.5 py-2.5 ${message.ours ? "bg-primary/12" : "bg-foreground/8"}`}
      >
        {/* As it was written, so nothing in it is taken for a list or a heading. */}
        <p className={`whitespace-pre-line ${long && !open ? "line-clamp-4" : ""}`}>
          {reflowCopyText(message.text)}
        </p>
        {long && (
          <Button
            size="xs"
            variant="ghost-muted"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="mt-1 -ml-2"
          >
            <ChevronDownIcon className={open ? "rotate-180" : ""} />
            {open ? <T>Show less</T> : <T>Read all of it</T>}
          </Button>
        )}
      </div>
    </li>
  );
}

/**
 * What has happened with the person this goes to, before he says yes to writing to them again. It has no
 * `data-about` of its own: what he says about a word in it belongs to the piece it stands in.
 */
export function WhatCameBefore({
  before,
  space,
  documentPath,
  now,
}: {
  before: Before;
  space: Workspace;
  documentPath: string;
  now: number;
}) {
  const gt = useGT();
  return (
    <section aria-label={gt`What happened before`} className="max-w-[640px] space-y-3">
      <div className="space-y-1">
        <h3 className="flex items-center gap-2 font-semibold">
          <HistoryIcon className="size-4 text-muted-foreground" aria-hidden />
          <T>What happened before</T>
        </h3>
        {before.summary && (
          <div className="leading-relaxed">
            <FounderMarkdown
              text={before.summary}
              project={space.project}
              documentPath={documentPath}
            />
          </div>
        )}
      </div>
      {before.messages.length > 0 && (
        <ol className="space-y-3">
          {before.messages.map((message) => (
            <EarlierMessage
              key={`${message.day}:${message.who}:${message.text.slice(0, 40)}`}
              message={message}
              now={now}
            />
          ))}
        </ol>
      )}
    </section>
  );
}
