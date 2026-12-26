import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CollapsibleSectionHeader } from "~/components/ui/collapsible-section-header";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { stoppedForHim } from "./autonomous";

const FINISHED_PAGE = 25;

/**
 * What the shelf lists. Closed, it shows only a thread that has stopped for him and the one he has
 * open. Finished runs wait behind their own line, so opening the shelf shows what goes on now.
 */
export function useAutonomousShelf(input: {
  readonly open: readonly EnvironmentThreadShell[];
  readonly finished: readonly EnvironmentThreadShell[];
  readonly isRoute: (thread: EnvironmentThreadShell) => boolean;
}) {
  const [expanded, setExpanded] = useLocalStorage(
    "t3code:sidebar:autonomous-expanded",
    false,
    Schema.Boolean,
  );
  const [limit, setLimit] = useState(0);
  const shown = expanded ? limit : 0;
  return {
    count: input.open.length,
    empty: input.open.length + input.finished.length === 0,
    stopped: input.open.filter(stoppedForHim).length,
    expanded,
    toggle: () => {
      setExpanded((value) => !value);
      setLimit(0);
    },
    open: expanded
      ? input.open
      : input.open.filter((thread) => stoppedForHim(thread) || input.isRoute(thread)),
    finished: input.finished.filter((thread, index) => index < shown || input.isRoute(thread)),
    more: expanded ? Math.max(0, input.finished.length - shown) : 0,
    showMore: () => setLimit((value) => value + FINISHED_PAGE),
  };
}

export function AutonomousShelf({
  shelf,
  dragging,
  renderRow,
  moreClassName,
}: {
  shelf: ReturnType<typeof useAutonomousShelf>;
  /** Nothing can be dropped here, and the Settled hint needs the room while a row is dragged. */
  dragging: boolean;
  renderRow: (thread: EnvironmentThreadShell, section: "working" | "settled") => ReactNode;
  moreClassName: string;
}) {
  const gt = useGT();
  if (shelf.empty) return null;
  const more = Math.min(shelf.more, FINISHED_PAGE);
  return (
    // One list item, so T3's drag and motion code sees no new rows. It stands last, after the button
    // that loads more settled threads.
    <li className={cn("order-1 list-none", dragging && "invisible")}>
      <ul role="presentation" className="flex flex-col gap-px">
        <li
          data-thread-selection-safe
          data-testid="sidebar-autonomous-header"
          className="relative mx-0.5 h-8 list-none"
        >
          <CollapsibleSectionHeader
            data-sidebar-row="shelf:autonomous"
            data-testid="sidebar-autonomous-shelf-toggle"
            onClick={shelf.toggle}
            expanded={shelf.expanded}
            accessory={
              shelf.stopped > 0 ? (
                <span className="shrink-0 text-primary">
                  {gt`${{ n: shelf.stopped }} waiting for you`}
                </span>
              ) : (
                <span className="font-normal tabular-nums">{shelf.count}</span>
              )
            }
          >
            {gt({ context: "sidebar section" })`Autonomous`}
          </CollapsibleSectionHeader>
        </li>
        {shelf.open.map((thread) => renderRow(thread, "working"))}
        {shelf.finished.length > 0 && (
          <li className="px-2.5 pt-2 pb-1 text-xs text-sidebar-muted-foreground">
            {gt({ context: "sidebar section" })`Finished`}
          </li>
        )}
        {shelf.finished.map((thread) => renderRow(thread, "settled"))}
        {more > 0 && (
          <li className="list-none">
            <button
              type="button"
              data-sidebar-row="autonomous:more"
              data-sidebar-parent="shelf:autonomous"
              onClick={shelf.showMore}
              className={moreClassName}
            >
              <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
              {gt`Show ${{ n: more }} finished`}
            </button>
          </li>
        )}
      </ul>
    </li>
  );
}
