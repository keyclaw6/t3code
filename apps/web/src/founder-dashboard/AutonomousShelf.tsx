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

/** Whether the shelf is open, and how many finished runs he has asked to see. */
export function useAutonomousShelfState() {
  const [expanded, setExpanded] = useLocalStorage(
    "t3code:sidebar:autonomous-expanded",
    false,
    Schema.Boolean,
  );
  const [limit, setLimit] = useState(0);
  return {
    expanded,
    limit: expanded ? limit : 0,
    toggle: () => {
      setExpanded((value) => !value);
      setLimit(0);
    },
    showMore: () => setLimit((value) => value + FINISHED_PAGE),
  };
}

/**
 * What the shelf lists. Closed, it shows only a thread that has stopped for him and the one he has
 * open. Finished runs wait behind their own line, so opening the shelf shows what goes on now.
 */
export function autonomousShelfView(input: {
  readonly state: ReturnType<typeof useAutonomousShelfState>;
  readonly open: readonly EnvironmentThreadShell[];
  readonly finished: readonly EnvironmentThreadShell[];
  /** Finished ones are listed only as far as every server's have been read. */
  readonly isListed: (thread: EnvironmentThreadShell) => boolean;
  readonly isRoute: (thread: EnvironmentThreadShell) => boolean;
  /** Settled threads the servers still hold back, his and the agents' alike. */
  readonly older: {
    readonly count: number;
    readonly loading: boolean;
    readonly failed: boolean;
    readonly retry: () => void;
  };
}) {
  const { state, older } = input;
  const listed = input.finished.filter(input.isListed);
  const shown = new Set(listed.slice(0, state.limit));
  const finished = input.finished.filter((thread) => shown.has(thread) || input.isRoute(thread));
  const short = listed.length < state.limit;
  return {
    ...state,
    count: input.open.length,
    empty: input.open.length + input.finished.length === 0,
    stopped: input.open.filter(stoppedForHim).length,
    open: state.expanded
      ? input.open
      : input.open.filter((thread) => stoppedForHim(thread) || input.isRoute(thread)),
    finished,
    more: state.expanded ? input.finished.length - finished.length + older.count : 0,
    /** Fewer finished runs than he asked for, so the next older page is needed. */
    short,
    loading: older.loading && short,
    failed: older.failed && short,
    showMore: () => {
      if (older.loading) return;
      // Reads a page again that could not be read.
      older.retry();
      if (!short || older.count === 0) state.showMore();
    },
  };
}

export function AutonomousShelf({
  shelf,
  dragging,
  renderRow,
  moreClassName,
}: {
  shelf: ReturnType<typeof autonomousShelfView>;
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
              {shelf.loading
                ? gt`Loading`
                : shelf.failed
                  ? gt`Could not load older threads. Retry`
                  : gt`Show ${{ n: more }} finished`}
            </button>
          </li>
        )}
      </ul>
    </li>
  );
}
