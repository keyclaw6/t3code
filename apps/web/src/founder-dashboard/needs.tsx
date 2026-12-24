import { useGT } from "gt-react";
import {
  CheckCheckIcon,
  FileTextIcon,
  GlobeIcon,
  HandIcon,
  ImageIcon,
  MailIcon,
  MessageCircleQuestionIcon,
  SplitIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Workspace } from "./Dashboard";
import { plainDisplayText } from "./decisions";
import type { AttentionItem, AttentionReason, NeedKind } from "./scope";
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

/** The few to begin with, and the rest by kind. */
export function splitFirst(items: readonly Item[]) {
  return { first: items.filter((item) => item.first), rest: items.filter((item) => !item.first) };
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
  const parts = item.kind === "decision" ? item.entry.decision.asks.length : 1;
  return (
    <span className="mt-0.5 block text-xs text-muted-foreground">
      {due && (
        <span className={`font-medium ${item.urgent ? "text-warning" : "text-foreground"}`}>
          {due}
        </span>
      )}
      {[
        showCompany && item.companyName,
        parts > 1 && gt`${{ n: parts }} pieces`,
        !due && since !== null && duration(now - since),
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
export function ItemMark({ item }: { item: Item }) {
  const { Icon } = useNeedKinds()[item.need];
  if (item.kind === "decision") {
    const { artifact, title, images } = item.entry.decision;
    const platform =
      artifact?.type === "post"
        ? artifact.platforms[0]
        : artifact?.type === "page"
          ? artifact.platform
          : (/\b(facebook|linkedin)\b/i.exec(title)?.[1]?.toLowerCase() as
              | keyof typeof BRANDS
              | undefined);
    if (platform) return <PlatformMark platform={platform} />;
    const Known =
      artifact?.type === "email"
        ? MailIcon
        : artifact?.type === "web"
          ? GlobeIcon
          : images.length > 0
            ? ImageIcon
            : item.need === "approve"
              ? FileTextIcon
              : Icon;
    return <Mark Icon={Known} />;
  }
  return <Mark Icon={Icon} />;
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
