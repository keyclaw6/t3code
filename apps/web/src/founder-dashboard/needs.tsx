import { useGT } from "gt-react";
import {
  CheckCheckIcon,
  FileTextIcon,
  GlobeIcon,
  HandIcon,
  ImageIcon,
  LayersIcon,
  MailIcon,
  MessageCircleQuestionIcon,
  MessageSquareIcon,
  SplitIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Workspace } from "./Dashboard";
import { plainDisplayText } from "./decisions";
import {
  finishedPieces,
  type AttentionItem,
  type AttentionReason,
  type NeedKind,
  type Standstill,
} from "./scope";
import { useDuration } from "./shared";

type Item = AttentionItem<Workspace>;

export function useNeedKinds() {
  const gt = useGT();
  return {
    answer: {
      label: gt`Answer`,
      hint: gt`An agent waits for your reply`,
      Icon: MessageCircleQuestionIcon,
      tint: "text-warning",
    },
    decide: {
      label: gt`Decide`,
      hint: gt`A choice only you make`,
      Icon: SplitIcon,
      tint: "text-info",
    },
    approve: {
      label: gt`Approve`,
      hint: gt`Finished work that waits for your yes`,
      Icon: CheckCheckIcon,
      tint: "text-success",
    },
    do: {
      label: gt`Do yourself`,
      hint: gt`Only you can do this step`,
      Icon: HandIcon,
      tint: "text-foreground",
    },
  } satisfies Record<NeedKind, unknown>;
}

export function itemTitle(item: Item): string {
  if (item.kind === "decision") return plainDisplayText(item.entry.decision.title);
  if (item.kind === "thread") return item.question ?? item.thread.title;
  const { question, title, material, work, ref } = item.item;
  return plainDisplayText(question ?? title ?? material ?? work ?? ref);
}

/** When it started waiting for him, or null when the record does not say. */
export function waitingSince(item: Item): number | null {
  return item.readyMs === Number.MAX_SAFE_INTEGER ? null : item.readyMs;
}

type Stopped = Extract<Item, { kind: "decision" }> & { readonly stopped: Standstill };

function isStopped(item: Item): item is Stopped {
  return item.kind === "decision" && item.stopped !== null;
}

/** What stands still because of him, the few to begin with, and the rest by kind. */
export function splitFirst(items: readonly Item[]) {
  const others = items.filter((item) => !isStopped(item));
  return {
    stopped: items.filter(isStopped),
    /** False while something due by tomorrow goes before it. */
    stoppedLeads: items[0] !== undefined && isStopped(items[0]),
    first: others.filter((item) => item.first),
    rest: others.filter((item) => !item.first),
  };
}

/** One square for each day it has stood still, red after two weeks. */
export function StillDays({ days }: { days: number }) {
  return (
    <span aria-hidden className="flex flex-wrap gap-0.5">
      {Array.from({ length: Math.min(days, 30) }, (_, day) => (
        <span
          key={day}
          className={`h-3 w-1.5 rounded-xs ${day < 14 ? "bg-warning" : "bg-destructive"}`}
        />
      ))}
    </span>
  );
}

export function usePieces() {
  const gt = useGT();
  return (item: Item): string | null => {
    const asks = item.kind === "decision" ? item.entry.decision.asks : [];
    const finished = item.kind === "decision" ? finishedPieces(item.entry.decision) : 0;
    const parts = finished || asks.length;
    if (parts < 2) return null;
    return finished ? gt`${{ n: parts }} pieces` : gt`${{ n: parts }} short questions`;
  };
}

/** The second line of an item: its date when it has one, else how long it has waited. */
export function ItemFacts({
  item,
  showCompany,
  now,
  children,
}: {
  item: Item;
  showCompany: boolean;
  now: number;
  children?: ReactNode;
}) {
  const gt = useGT();
  const duration = useDuration();
  const due = useReasonLabel()(item.reason);
  const since = waitingSince(item);
  const pieces = usePieces()(item);
  return (
    <span className="mt-0.5 block text-xs text-muted-foreground">
      {due && (
        <span className={`font-medium ${item.urgent ? "text-warning" : "text-foreground"}`}>
          {due}
        </span>
      )}
      {[
        showCompany && item.companyName,
        pieces,
        // The same count of days as beside its squares.
        isStopped(item)
          ? !due && gt`${{ n: item.stopped.days }} days`
          : !due && since !== null && duration(now - since),
      ]
        .filter(Boolean)
        .map((part, index) => (
          <span key={String(part)}>
            {(index > 0 || due) && " · "}
            {part}
          </span>
        ))}
      {children}
    </span>
  );
}

export function groupByNeed(items: readonly Item[]) {
  const groups: { readonly need: NeedKind; readonly items: Item[] }[] = [];
  for (const item of items) {
    const group = groups.find((candidate) => candidate.need === item.need);
    if (group) group.items.push(item);
    else groups.push({ need: item.need, items: [item] });
  }
  return groups;
}

export function useReasonLabel() {
  const gt = useGT();
  return (reason: AttentionReason | null): string | null => {
    switch (reason?.kind) {
      case "overdue":
        return gt`Overdue`;
      case "due_today":
        return gt`Due today`;
      case "due_tomorrow":
        return gt`Due tomorrow`;
      case "due_date":
        return gt`Due ${{ date: reason.date }}`;
      case "deadline":
        return reason.text;
      default:
        return null;
    }
  };
}

const BRANDS = {
  facebook: { letter: "f", color: "#1877f2" },
  linkedin: { letter: "in", color: "#0a66c2" },
} as const;

export function PlatformMark({
  platform,
  small = false,
}: {
  platform: keyof typeof BRANDS;
  small?: boolean;
}) {
  const brand = BRANDS[platform];
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center font-bold text-white ${
        small ? "size-4 rounded-sm text-3xs" : "size-6 rounded-md text-xs"
      }`}
      style={{ backgroundColor: brand.color }}
    >
      {brand.letter}
    </span>
  );
}

/** What the item is about at a glance: the platform it goes to, a mail, a picture, a page. */
export function ItemMark({
  item,
  onlyOwn = false,
}: {
  item: Item;
  /** Nothing, where the only mark it has is the one of its group and that stands beside it. */
  onlyOwn?: boolean;
}) {
  const { Icon } = useNeedKinds()[item.need];
  if (item.kind === "decision") {
    const { artifact, asks, title, images } = item.entry.decision;
    const known = [artifact, ...asks.map((ask) => ask.artifact)].flatMap((made) =>
      made?.type === "post" ? made.platforms : made?.type === "page" ? [made.platform] : [],
    );
    const named = [...title.matchAll(/\b(facebook|linkedin)\b/gi)].map(
      (match) => match[1]!.toLowerCase() as keyof typeof BRANDS,
    );
    const platforms = [...new Set(known.length ? known : named)];
    if (platforms.length === 1) return <PlatformMark platform={platforms[0]!} />;
    // Going to more than one place is a campaign, not a Facebook matter.
    if (platforms.length > 1) return <Mark Icon={LayersIcon} />;
    const Known =
      artifact?.type === "email"
        ? MailIcon
        : artifact?.type === "message"
          ? MessageSquareIcon
          : artifact?.type === "web"
            ? GlobeIcon
            : images.length > 0
              ? ImageIcon
              : item.need === "approve"
                ? FileTextIcon
                : Icon;
    return onlyOwn && Known === Icon ? null : <Mark Icon={Known} />;
  }
  return onlyOwn ? null : <Mark Icon={Icon} />;
}

function Mark({ Icon }: { Icon: typeof MailIcon }) {
  return (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-md bg-foreground/10 text-foreground"
    >
      <Icon className="size-3.5" />
    </span>
  );
}
